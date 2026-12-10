// Pairing a device (RFC 8628, routes/device.ts, migration 0045): a device asks
// for codes, the driver approves at /device, the device's poll ends with a
// personal API token.
import { describe, expect, it } from "vitest";
import { env, SELF } from "cloudflare:test";
import { signedInUser } from "./helpers";
import { sweepOAuth } from "../../src/routes/oauth";
import { DEVICE_GRANT_TYPE } from "../../src/lib/device";
import { MAX_API_TOKENS } from "../../src/lib/apiTokens";
import { sha256Hex } from "../../src/lib/session";

const ORIGIN = "https://example.com";

const cookieValue = (res: Response, name: string) =>
  (res.headers as unknown as { getSetCookie(): string[] })
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .find((c) => c.startsWith(`${name}=`))
    ?.slice(name.length + 1);

async function start(clientId: string | null = "Catalyst Lap Sync") {
  const res = await SELF.fetch(`${ORIGIN}/oauth/device_authorization`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(clientId == null ? {} : { client_id: clientId }),
  });
  return { status: res.status, body: (await res.json()) as any, headers: res.headers };
}

async function poll(deviceCode: string, clientId = "Catalyst Lap Sync") {
  const res = await SELF.fetch(`${ORIGIN}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: DEVICE_GRANT_TYPE, device_code: deviceCode, client_id: clientId }),
  });
  return { status: res.status, body: (await res.json()) as any };
}

const devicePage = (session: string | null, query = "") =>
  SELF.fetch(`${ORIGIN}/device${query}`, { redirect: "manual", headers: session ? { Cookie: `session=${session}` } : {} });

// What a browser does: open the approval page, then post its form back.
async function approve(code: string, session: string, action: "allow" | "deny" = "allow") {
  const page = await devicePage(session, `?code=${encodeURIComponent(code)}`);
  const html = await page.text();
  const csrf = cookieValue(page, "device_csrf");
  const res = await SELF.fetch(`${ORIGIN}/device`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: `session=${session}; device_csrf=${csrf}` },
    body: new URLSearchParams({ code, csrf: csrf ?? "", action }),
  });
  return { page, html, res, text: await res.text() };
}

// Clears a code's last poll, standing in for the five seconds a device waits.
const waitInterval = async (deviceCode: string) =>
  env.DB.prepare("UPDATE device_codes SET last_polled_at = NULL WHERE device_code = ?").bind(await sha256Hex(deviceCode)).run();

describe("discovery", () => {
  it("advertises the device endpoint and grant", async () => {
    const res = await SELF.fetch(`${ORIGIN}/.well-known/oauth-authorization-server`);
    const meta = (await res.json()) as any;
    expect(meta.device_authorization_endpoint).toBe(`${ORIGIN}/oauth/device_authorization`);
    expect(meta.grant_types_supported).toContain(DEVICE_GRANT_TYPE);
  });
});

describe("POST /oauth/device_authorization", () => {
  it("answers the codes, the page and the pace", async () => {
    const { status, body, headers } = await start();
    expect(status).toBe(200);
    expect(headers.get("Cache-Control")).toBe("no-store");
    expect(body.device_code).toMatch(/^te_dc_[0-9a-f]{64}$/);
    expect(body.user_code).toMatch(/^[BCDFGHJKLMNPQRSTVWXZ]{4}-[BCDFGHJKLMNPQRSTVWXZ]{4}$/);
    expect(body.verification_uri).toBe(`${ORIGIN}/device`);
    expect(body.verification_uri_complete).toBe(`${ORIGIN}/device?code=${body.user_code}`);
    expect(body.expires_in).toBe(600);
    expect(body.interval).toBe(5);
  });

  it("stores only hashes", async () => {
    const { body } = await start();
    const row = await env.DB.prepare("SELECT device_code, user_code FROM device_codes WHERE device_code = ?")
      .bind(await sha256Hex(body.device_code))
      .first<{ device_code: string; user_code: string }>();
    expect(row).not.toBeNull();
    expect(row!.user_code).toBe(await sha256Hex(body.user_code.replace("-", "")));
  });

  it("needs a plain client_id", async () => {
    for (const id of [null, "", "<b>hi</b>", "x".repeat(61)]) {
      const res = await start(id);
      expect(res.status, String(id)).toBe(400);
      expect(res.body.error).toBe("invalid_request");
    }
  });
});

describe("pairing end to end", () => {
  it("pends, slows a hasty device down, then hands a free account's device a working API token once", async () => {
    const user = await signedInUser();
    const { body: codes } = await start();

    expect((await poll(codes.device_code)).body.error).toBe("authorization_pending");
    const hasty = await poll(codes.device_code);
    expect(hasty.body.error).toBe("slow_down");
    expect(hasty.body.error_description).toMatch(/10 seconds/);

    const { html, res, text } = await approve(codes.user_code, user.token);
    expect(html).toContain("Pair Catalyst Lap Sync?");
    expect(html).toContain(codes.user_code);
    expect(html).toMatch(/Only continue if this code is on a device in front of you/);
    expect(res.status).toBe(200);
    expect(text).toContain("Paired");

    await waitInterval(codes.device_code);
    const done = await poll(codes.device_code);
    expect(done.status).toBe(200);
    expect(done.body.token_type).toBe("Bearer");
    expect(done.body.access_token).toMatch(/^te_pat_/);
    // Single use.
    expect((await poll(codes.device_code)).body.error).toBe("invalid_grant");

    // It's an ordinary API token: it writes the logbook, and Settings lists it.
    const ev = await SELF.fetch(`${ORIGIN}/api/events`, {
      method: "POST",
      headers: { Authorization: `Bearer ${done.body.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ track_name: "Road Atlanta", start_date: "2026-05-02" }),
    });
    expect(ev.status).toBe(201);
    const me = await SELF.fetch(`${ORIGIN}/api/me`, { headers: { Authorization: `Bearer ${done.body.access_token}` } });
    expect(me.status).toBe(403);
    const [listed] = (await user.api("GET", "/me/tokens")).body;
    expect(listed).toMatchObject({ name: "Catalyst Lap Sync", client_id: "Catalyst Lap Sync" });
  });

  it("reads the code however it was typed", async () => {
    const user = await signedInUser();
    const { body: codes } = await start();
    const typed = codes.user_code.replace("-", " ").toLowerCase();
    const res = await devicePage(user.token, `?code=${encodeURIComponent(typed)}`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("Pair Catalyst Lap Sync?");
  });

  it("tells the device when the driver cancels", async () => {
    const user = await signedInUser();
    const { body: codes } = await start();
    const { text } = await approve(codes.user_code, user.token, "deny");
    expect(text).toContain("Cancelled");
    expect((await poll(codes.device_code)).body.error).toBe("access_denied");
    expect((await poll(codes.device_code)).body.error).toBe("invalid_grant");
    expect((await user.api("GET", "/me/tokens")).body).toEqual([]);
  });

  it("expires after ten minutes", async () => {
    const user = await signedInUser();
    const { body: codes } = await start();
    await env.DB.prepare("UPDATE device_codes SET expires_at = ? WHERE device_code = ?")
      .bind(Date.now() - 1, await sha256Hex(codes.device_code))
      .run();
    const page = await devicePage(user.token, `?code=${codes.user_code}`);
    expect(page.status).toBe(400);
    expect(await page.text()).toMatch(/or it has expired/);
    expect((await poll(codes.device_code)).body.error).toBe("expired_token");
  });

  it("won't hand the token to another client_id", async () => {
    const user = await signedInUser();
    const { body: codes } = await start();
    await approve(codes.user_code, user.token);
    expect((await poll(codes.device_code, "Someone Else")).body.error).toBe("invalid_grant");
    expect((await poll(codes.device_code)).status).toBe(200);
  });

  it("refuses an account already at the token cap", async () => {
    const user = await signedInUser();
    for (let i = 0; i < MAX_API_TOKENS; i++) await user.api("POST", "/me/tokens", { name: `t${i}` });
    const { body: codes } = await start();
    const page = await devicePage(user.token, `?code=${codes.user_code}`);
    expect(page.status).toBe(400);
    expect(await page.text()).toMatch(/already has 10 API tokens/);
    await waitInterval(codes.device_code);
    expect((await poll(codes.device_code)).body.error).toBe("authorization_pending");
  });
});

describe("the /device page", () => {
  it("asks a signed-out visitor to sign in, and brings them back to the code", async () => {
    const res = await devicePage(null, "?code=bcdf-ghjk");
    const html = await res.text();
    expect(html).toContain("Sign in to pair a device");
    expect(html).toContain(`/auth/login?next=${encodeURIComponent("/device?code=BCDF-GHJK")}`);
    expect(res.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("offers a code box to a signed-in driver who came without one", async () => {
    const user = await signedInUser();
    const html = await (await devicePage(user.token)).text();
    expect(html).toContain('name="code"');
  });

  it("refuses a code that doesn't exist", async () => {
    const user = await signedInUser();
    const res = await devicePage(user.token, "?code=BCDF-GHJK");
    expect(res.status).toBe(400);
  });

  it("won't approve without the page's CSRF token", async () => {
    const user = await signedInUser();
    const { body: codes } = await start();
    const res = await SELF.fetch(`${ORIGIN}/device`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: `session=${user.token}` },
      body: new URLSearchParams({ code: codes.user_code, action: "allow" }),
    });
    expect(res.status).toBe(400);
    await waitInterval(codes.device_code);
    expect((await poll(codes.device_code)).body.error).toBe("authorization_pending");
  });

  it("limits how many codes an account can try", async () => {
    const user = await signedInUser();
    // Fixed windows (see ratelimit.test.ts): the first refusal comes after the
    // limit and within two windows' worth.
    for (let tries = 0; tries <= 20; tries++) {
      const res = await devicePage(user.token, "?code=BCDF-GHJK");
      const html = await res.text();
      if (html.includes("Too many tries")) {
        expect(tries).toBeGreaterThanOrEqual(10);
        return;
      }
    }
    throw new Error("never limited");
  });
});

describe("the daily sweep", () => {
  it("drops pairing attempts that expired", async () => {
    const { body: codes } = await start();
    await sweepOAuth(env.DB, Date.now() + 11 * 60 * 1000);
    expect(await env.DB.prepare("SELECT 1 FROM device_codes WHERE device_code = ?").bind(await sha256Hex(codes.device_code)).first()).toBeNull();
  });
});
