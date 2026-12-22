// Pairing a device (RFC 8628, the OAuth device authorization grant; migration
// 0045). A lap timer or in-car screen that can't host a sign-in:
//
//   1. POST /oauth/device_authorization { client_id }  → a device_code it keeps,
//      a user_code and a /device URL (and a QR-able one with the code in it);
//   2. the driver opens /device on their phone, signs in, checks the code and
//      the device's name, and allows it (this file's `device` router);
//   3. the device polls POST /oauth/token with the device_code grant and, once
//      allowed, gets a personal API token (migration 0044) named after itself.
//
// So a paired device holds exactly what a token made in Settings holds: the
// logbook routers on the token mount, the same limits, listed in Settings with
// Revoke. No Pro gate — pairing grants logbook writes, which every account has.
//
// The approval page also asks which garage car the device rides in (NS-62):
// the choice travels on the device_codes row to the poll that mints the token,
// and an event the device writes falls back to it when the device's own name
// for the car matches nothing in the garage (routes/events.ts).
//
// The flow's known weakness is phishing (someone sends you a code they asked
// for): the approval page names the device and says to approve only a code on
// a screen in front of you, and what a token can do is bounded anyway.

import { Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import type { AppContext, Ctx } from "../types";
import { SESSION_COOKIE, randomToken, sessionUser, sha256Hex } from "../lib/session";
import {
  DEVICE_CODE_TTL_MS,
  DEVICE_POLL_INTERVAL_S,
  DEVICE_SLOW_DOWN_S,
  formatUserCode,
  newUserCode,
  normalizeUserCode,
  sanitizeDeviceClientId,
} from "../lib/device";
import { MAX_API_TOKENS, mintApiToken } from "../lib/apiTokens";
import { API_TOKEN_LOGBOOK } from "../lib/apiTokens";
import { RATE_LIMIT_RETRY_AFTER_S, withinLimit } from "../lib/ratelimit";
import { esc, page } from "../lib/oauthPage";
import { appleConfig } from "./auth";

const originOf = (url: string) => new URL(url).origin;
const ipOf = (c: Ctx) => c.req.header("CF-Connecting-IP") ?? null;

// RFC 6749 §5.2-shaped errors, never cached.
const oauthError = (error: string, description: string, status: 400 | 429 = 400, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify({ error, error_description: description }), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extra },
  });

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", Pragma: "no-cache" },
  });

const rateLimited = () =>
  oauthError("slow_down", "too many requests; try again in a minute", 429, { "Retry-After": String(RATE_LIMIT_RETRY_AFTER_S) });

// ---------- step 1: the device asks for codes -----------------------------------

export async function startDeviceAuthorization(c: Ctx, p: Record<string, string>) {
  // Per IP: each call writes a row, and nothing else stands in front of it.
  if (!(await withinLimit(c.env.DEVICE_FLOW, ipOf(c) && `start:${ipOf(c)}`))) return rateLimited();
  const clientId = sanitizeDeviceClientId(p.client_id);
  if (!clientId)
    return oauthError("invalid_request", "client_id must be 1–60 letters, digits, spaces, dots, dashes or underscores");
  const origin = originOf(c.req.url);
  const deviceCode = `te_dc_${randomToken()}`;
  const now = Date.now();
  // user_code is UNIQUE; a collision (one in billions, or an unswept expired
  // row) just draws again.
  for (let attempt = 0; attempt < 3; attempt++) {
    const userCode = newUserCode();
    try {
      await c.env.DB.prepare(
        `INSERT INTO device_codes (device_code, user_code, client_id, interval_s, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
        .bind(await sha256Hex(deviceCode), await sha256Hex(userCode), clientId, DEVICE_POLL_INTERVAL_S, now + DEVICE_CODE_TTL_MS, now)
        .run();
    } catch {
      continue;
    }
    const shown = formatUserCode(userCode);
    return json({
      device_code: deviceCode,
      user_code: shown,
      verification_uri: `${origin}/device`,
      verification_uri_complete: `${origin}/device?code=${shown}`,
      expires_in: DEVICE_CODE_TTL_MS / 1000,
      interval: DEVICE_POLL_INTERVAL_S,
    });
  }
  return oauthError("invalid_request", "couldn't issue a code; try again");
}

// ---------- step 3: the device polls -----------------------------------------------

type DeviceRow = {
  client_id: string;
  status: "pending" | "approved" | "denied";
  interval_s: number;
  expires_at: number;
  last_polled_at: number | null;
};

export async function deviceTokenGrant(c: Ctx, p: Record<string, string>) {
  // Per IP, generous: a device polls every five seconds, and a garage may
  // have two. Its own pace is enforced per code below (slow_down).
  if (!(await withinLimit(c.env.DEVICE_FLOW, ipOf(c) && `poll:${ipOf(c)}`))) return rateLimited();
  if (!p.device_code) return oauthError("invalid_request", "device_code is required");
  const db = c.env.DB;
  const hash = await sha256Hex(p.device_code);
  const row = await db
    .prepare("SELECT client_id, status, interval_s, expires_at, last_polled_at FROM device_codes WHERE device_code = ?")
    .bind(hash)
    .first<DeviceRow>();
  if (!row) return oauthError("invalid_grant", "unknown device_code");
  if (p.client_id && p.client_id.trim() !== row.client_id) return oauthError("invalid_grant", "device_code was issued to another client");

  const now = Date.now();
  const drop = () => db.prepare("DELETE FROM device_codes WHERE device_code = ?").bind(hash).run();
  if (row.expires_at <= now) {
    await drop();
    return oauthError("expired_token", "the code expired; start pairing again");
  }
  if (row.status === "denied") {
    await drop();
    return oauthError("access_denied", "the driver cancelled pairing");
  }
  if (row.status === "pending") {
    if (row.last_polled_at != null && now - row.last_polled_at < row.interval_s * 1000) {
      await db
        .prepare("UPDATE device_codes SET interval_s = interval_s + ?, last_polled_at = ? WHERE device_code = ?")
        .bind(DEVICE_SLOW_DOWN_S, now, hash)
        .run();
      return oauthError("slow_down", `poll at most every ${row.interval_s + DEVICE_SLOW_DOWN_S} seconds`);
    }
    await db.prepare("UPDATE device_codes SET last_polled_at = ? WHERE device_code = ?").bind(now, hash).run();
    return oauthError("authorization_pending", "waiting for the driver to approve on their phone");
  }

  // Approved. Claiming deletes the row, so two racing polls can't both mint.
  const claimed = await db
    .prepare("DELETE FROM device_codes WHERE device_code = ? AND status = 'approved' RETURNING user_id, client_id, vehicle_id")
    .bind(hash)
    .first<{ user_id: number; client_id: string; vehicle_id: number | null }>();
  if (!claimed) return oauthError("invalid_grant", "this code was already used");
  const minted = await mintApiToken(db, claimed.user_id, claimed.client_id, claimed.client_id, claimed.vehicle_id);
  if (!minted)
    return oauthError("access_denied", `the account already has ${MAX_API_TOKENS} API tokens; revoke one in Settings and pair again`);
  return json({ access_token: minted.token, token_type: "Bearer" });
}

// ---------- step 2: the driver approves, at /device ---------------------------------

export const device = new Hono<AppContext>();

const CSRF_COOKIE = "device_csrf";

const pairPage = (c: Ctx, title: string, body: string, status: 200 | 400 = 200) => page(c, title, body, status);

const codeForm = (code: string, error?: string) => `<h1>Pair a device</h1>
<p>Enter the code your device is showing.</p>
${error ? `<p class="error-banner">${esc(error)}</p>` : ""}
<form method="get" action="/device" class="consent-form">
<input class="device-code-input" name="code" value="${esc(code)}" placeholder="BCDF-GHJK" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="12" aria-label="Pairing code" />
<div class="login-buttons"><button class="btn primary" type="submit">Continue</button></div>
</form>`;

type Pending = { client_id: string; expires_at: number };

async function pendingByCode(db: D1Database, code: string): Promise<Pending | null> {
  return db
    .prepare("SELECT client_id, expires_at FROM device_codes WHERE user_code = ? AND status = 'pending' AND expires_at > ?")
    .bind(await sha256Hex(code), Date.now())
    .first<Pending>();
}

const tokenCount = async (db: D1Database, userId: number) =>
  (await db.prepare("SELECT COUNT(*) AS n FROM api_tokens WHERE user_id = ?").bind(userId).first<{ n: number }>())?.n ?? 0;

type GarageCar = { id: number; name: string; is_default: number };

// "Which car is this device in?" (NS-62): the garage's cars, the default one
// preselected, and None (preselected when no car is the default, rather than
// guessing). A garage with no cars gets no question.
const carPicker = (cars: GarageCar[]) =>
  cars.length
    ? `<label class="device-car">Which car is this device in?
<select name="vehicle_id">
${cars.map((v) => `<option value="${v.id}"${v.is_default ? " selected" : ""}>${esc(v.name)}</option>`).join("\n")}
<option value=""${cars.some((v) => v.is_default) ? "" : " selected"}>None</option>
</select>
</label>
<p class="consent-fine">Events it sends go on this car when the device names the car differently from your garage. Change it any time in Settings.</p>`
    : "";

// The car a form posted, as an id or null. Ownership is checked where it is
// written, so a forged id stores nothing.
const postedVehicleId = (v: unknown): number | null => {
  const n = typeof v === "string" && /^[1-9][0-9]{0,15}$/.test(v) ? Number(v) : NaN;
  return Number.isSafeInteger(n) ? n : null;
};

const BAD_CODE = "That code isn't right, or it has expired. Check the device for a fresh one.";
const TOO_MANY = "Too many tries. Wait a minute, then try again.";
const AT_CAP = `Your account already has ${MAX_API_TOKENS} API tokens. Revoke one in Settings → Your data → API tokens, then pair again.`;

device.get("/", async (c) => {
  const raw = c.req.query("code") ?? "";
  const code = normalizeUserCode(raw);
  const token = getCookie(c, SESSION_COOKIE);
  const user = token ? await sessionUser(c.env.DB, token) : null;

  if (!user) {
    const next = encodeURIComponent(code ? `/device?code=${formatUserCode(code)}` : "/device");
    const apple = appleConfig(c.env) ? `<a class="btn apple" href="/auth/apple/login?next=${next}">Sign in with Apple</a>` : "";
    return pairPage(
      c,
      "Sign in",
      `<h1>Sign in to pair a device</h1>
<p>A device wants to add to your Track Evolution logbook. Sign in first, then check its code.</p>
<div class="login-buttons">
<a class="btn primary" href="/auth/login?next=${next}">Sign in with Google</a>
${apple}
</div>`
    );
  }

  if (!raw) return pairPage(c, "Pair a device", codeForm(""));
  // Every lookup by code counts: the codes are short, so guessing is what this
  // stops.
  if (!(await withinLimit(c.env.DEVICE_VERIFY, `user:${user.userId}`))) return pairPage(c, "Pair a device", codeForm(raw, TOO_MANY), 400);
  const pending = code ? await pendingByCode(c.env.DB, code) : null;
  if (!code || !pending) return pairPage(c, "Pair a device", codeForm(raw, BAD_CODE), 400);
  if ((await tokenCount(c.env.DB, user.userId)) >= MAX_API_TOKENS)
    return pairPage(c, "Pair a device", `<h1>Pair a device</h1><p>${esc(AT_CAP)}</p>`, 400);

  const [profileRes, carsRes] = await c.env.DB.batch([
    c.env.DB.prepare("SELECT name, email FROM users WHERE id = ?").bind(user.userId),
    c.env.DB.prepare("SELECT id, name, is_default FROM vehicles WHERE user_id = ? ORDER BY name COLLATE NOCASE, id").bind(user.userId),
  ]);
  const profile = profileRes.results[0] as { name: string | null; email: string } | undefined;
  const cars = carsRes.results as GarageCar[];
  const who = esc(profile?.name || profile?.email || "you");
  const name = esc(pending.client_id);
  const shown = esc(formatUserCode(code));

  const csrf = randomToken();
  setCookie(c, CSRF_COOKIE, csrf, {
    httpOnly: true,
    secure: originOf(c.req.url).startsWith("https:"),
    sameSite: "Strict",
    path: "/device",
    maxAge: 600,
  });
  return pairPage(
    c,
    "Pair a device",
    `<h1>Pair ${name}?</h1>
<p class="device-code">${shown}</p>
<p><strong>Only continue if this code is on a device in front of you.</strong> If someone sent you this code or this link, cancel.</p>
<p><strong>${name}</strong> will be able to:</p>
<ul class="consent-list">
<li>add, change and delete ${esc(API_TOKEN_LOGBOOK)}</li>
<li>read your ${esc(API_TOKEN_LOGBOOK)}</li>
<li>see the cars in your garage, add one, and put events on it</li>
<li>save a lap's video (with Pro)</li>
</ul>
<p>Nothing else: not your account, your garage's parts and setups, coaches, share links or exports, and it can't play or delete your videos.</p>
<form method="post" action="/device" class="consent-form">
<input type="hidden" name="code" value="${shown}" />
<input type="hidden" name="csrf" value="${csrf}" />
${carPicker(cars)}
<div class="login-buttons">
<button class="btn primary" type="submit" name="action" value="allow">Allow</button>
<button class="btn" type="submit" name="action" value="deny">Cancel</button>
</div>
</form>
<p class="consent-fine">Signed in as ${who}. It appears in Settings → Your data → API tokens, where you can revoke it any time.</p>`
  );
});

device.post("/", async (c) => {
  const body = await c.req.parseBody();
  // SameSite=Lax on the session cookie already keeps a cross-site post from
  // arriving signed in; the double-submit token is the second lock.
  const csrf = getCookie(c, CSRF_COOKIE);
  if (!csrf || body.csrf !== csrf)
    return pairPage(c, "Pair a device", codeForm("", "This page expired. Enter the code again."), 400);
  setCookie(c, CSRF_COOKIE, "", { path: "/device", maxAge: 0 });

  const token = getCookie(c, SESSION_COOKIE);
  const user = token ? await sessionUser(c.env.DB, token) : null;
  if (!user) return pairPage(c, "Pair a device", codeForm("", "You were signed out. Sign in and enter the code again."), 400);
  if (!(await withinLimit(c.env.DEVICE_VERIFY, `user:${user.userId}`))) return pairPage(c, "Pair a device", codeForm("", TOO_MANY), 400);
  const code = normalizeUserCode(body.code);
  if (!code) return pairPage(c, "Pair a device", codeForm("", BAD_CODE), 400);
  const codeHash = await sha256Hex(code);
  const now = Date.now();

  if (body.action !== "allow") {
    await c.env.DB.prepare("UPDATE device_codes SET status = 'denied' WHERE user_code = ? AND status = 'pending'")
      .bind(codeHash)
      .run();
    return pairPage(c, "Cancelled", `<h1>Cancelled</h1><p>The device wasn't paired. It will say so in a few seconds.</p>`);
  }

  // Pending, unexpired, and the account under the token cap, in one statement:
  // the cap is checked again when the device collects its token. The chosen
  // car is kept only if it is this driver's (the subquery yields null
  // otherwise), and checked again when the token is minted.
  const res = await c.env.DB.prepare(
    `UPDATE device_codes SET status = 'approved', user_id = ?1,
            vehicle_id = (SELECT id FROM vehicles WHERE id = ?5 AND user_id = ?1)
      WHERE user_code = ?2 AND status = 'pending' AND expires_at > ?3
        AND (SELECT COUNT(*) FROM api_tokens WHERE user_id = ?1) < ?4
      RETURNING client_id`
  )
    .bind(user.userId, codeHash, now, MAX_API_TOKENS, postedVehicleId(body.vehicle_id))
    .first<{ client_id: string }>();
  if (!res) {
    const atCap = (await tokenCount(c.env.DB, user.userId)) >= MAX_API_TOKENS;
    return pairPage(c, "Pair a device", atCap ? `<h1>Pair a device</h1><p>${esc(AT_CAP)}</p>` : codeForm("", BAD_CODE), 400);
  }
  return pairPage(
    c,
    "Paired",
    `<h1>Paired</h1>
<p><strong>${esc(res.client_id)}</strong> can now add to your logbook. It will finish on its own in a few seconds; you can close this page.</p>
<p class="consent-fine">Revoke it any time in Settings → Your data → API tokens.</p>`
  );
});
