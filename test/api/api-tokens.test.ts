import { describe, expect, it } from "vitest";
import { env, SELF } from "cloudflare:test";
import { apiClient, createEvent, mcpTokenFor, signedInProUser, signedInUser } from "./helpers";
import { MAX_API_TOKENS, MAX_TOKEN_LAPS } from "../../src/lib/apiTokens";

// A request to /api/* that authenticates with a personal API token.
async function withToken(token: string, method: string, path: string, body?: unknown) {
  const res = await SELF.fetch(`https://example.com/api${path}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
}

async function mintToken(api: ReturnType<typeof apiClient>, name = "Lap timer") {
  const res = await api("POST", "/me/tokens", { name });
  expect(res.status).toBe(201);
  return res.body as { id: number; name: string; hint: string; created_at: number; last_used_at: null; token: string };
}

describe("POST /api/me/tokens", () => {
  it("answers the secret once, and lists the token without it", async () => {
    const { api } = await signedInUser();
    const created = await mintToken(api, "  Lap timer  ");
    expect(created.token).toMatch(/^te_pat_[0-9a-f]{64}$/);
    expect(created.name).toBe("Lap timer");
    expect(created.hint).toBe(created.token.slice(-4));
    expect(created.last_used_at).toBeNull();

    const list = await api("GET", "/me/tokens");
    expect(list.status).toBe(200);
    expect(list.body).toEqual([
      { id: created.id, name: "Lap timer", hint: created.hint, created_at: created.created_at, last_used_at: null, client_id: null, vehicle_id: null },
    ]);
  });

  it("stores only the hash", async () => {
    const { api, id } = await signedInUser();
    const { token } = await mintToken(api);
    const row = await env.DB.prepare("SELECT token FROM api_tokens WHERE user_id = ?").bind(id).first<{ token: string }>();
    expect(row!.token).not.toContain(token);
    expect(row!.token).toMatch(/^[0-9a-f]{64}$/);
  });

  it("needs a name of 1–60 characters", async () => {
    const { api } = await signedInUser();
    for (const name of [undefined, null, "", "   ", 7, "x".repeat(61)]) {
      expect((await api("POST", "/me/tokens", { name })).status, JSON.stringify(name)).toBe(400);
    }
    expect((await api("POST", "/me/tokens", "not json" as any)).status).toBe(400);
  });

  it(`caps an account at ${MAX_API_TOKENS}`, async () => {
    const { api } = await signedInUser();
    for (let i = 0; i < MAX_API_TOKENS; i++) await mintToken(api, `t${i}`);
    const res = await api("POST", "/me/tokens", { name: "one too many" });
    expect(res.status).toBe(409);
    expect((await api("GET", "/me/tokens")).body).toHaveLength(MAX_API_TOKENS);
  });

  it("is free and needs a session", async () => {
    expect((await apiClient()("POST", "/me/tokens", { name: "x" })).status).toBe(401);
    const { api } = await signedInUser();
    expect((await api("POST", "/me/tokens", { name: "x" })).status).toBe(201);
  });
});

describe("DELETE /api/me/tokens/:id", () => {
  it("revokes the token: its next call is a 401", async () => {
    const { api } = await signedInUser();
    const { id, token } = await mintToken(api);
    expect((await withToken(token, "GET", "/events")).status).toBe(200);
    expect((await api("DELETE", `/me/tokens/${id}`)).status).toBe(200);
    expect((await withToken(token, "GET", "/events")).status).toBe(401);
    expect((await api("GET", "/me/tokens")).body).toEqual([]);
  });

  it("404s on another user's token, and leaves it working", async () => {
    const a = await signedInUser();
    const b = await signedInUser();
    const { id, token } = await mintToken(a.api);
    expect((await b.api("DELETE", `/me/tokens/${id}`)).status).toBe(404);
    expect((await withToken(token, "GET", "/events")).status).toBe(200);
  });
});

describe("writing the logbook with a token", () => {
  it("adds an event, a session with laps, and more laps", async () => {
    const { api } = await signedInUser();
    const { token } = await mintToken(api);

    const ev = await withToken(token, "POST", "/events", { track_name: "Script Raceway", start_date: "2026-06-01", car: "Miata" });
    expect(ev.status).toBe(201);
    const s = await withToken(token, "POST", `/events/${ev.body.id}/sessions`, { label: "S1", laps: [95000, 93500] });
    expect(s.status).toBe(201);
    expect((await withToken(token, "POST", `/sessions/${s.body.id}/laps`, { laps: [92800] })).status).toBe(201);

    // …and the app sees exactly what the script wrote.
    const detail = (await api("GET", `/events/${ev.body.id}`)).body;
    expect(detail.track_name).toBe("Script Raceway");
    expect(detail.sessions[0].laps.map((l: any) => [l.lap_num, l.time_ms])).toEqual([
      [1, 95000],
      [2, 93500],
      [3, 92800],
    ]);
  });

  it("edits and deletes too", async () => {
    const { api } = await signedInUser();
    const { token } = await mintToken(api);
    const eventId = await createEvent(api);
    expect((await withToken(token, "PUT", `/events/${eventId}`, { notes: "from a script" })).status).toBe(200);
    expect((await api("GET", `/events/${eventId}`)).body.notes).toBe("from a script");
    expect((await withToken(token, "DELETE", `/events/${eventId}`)).status).toBe(200);
    expect((await api("GET", `/events/${eventId}`)).status).toBe(404);
  });

  it("is scoped to its owner: another user's event is a 404", async () => {
    const a = await signedInUser();
    const b = await signedInUser();
    const { token } = await mintToken(b.api);
    const eventId = await createEvent(a.api);
    expect((await withToken(token, "GET", `/events/${eventId}`)).status).toBe(404);
    expect((await withToken(token, "POST", `/events/${eventId}/sessions`, { laps: [90000] })).status).toBe(404);
  });

  it("carries the owner's entitlement, like a session", async () => {
    const free = await signedInUser();
    const pro = await signedInProUser();
    const freeToken = (await mintToken(free.api)).token;
    const proToken = (await mintToken(pro.api)).token;
    expect((await withToken(freeToken, "GET", "/tracks/1/setups")).status).toBe(402);
    expect((await withToken(proToken, "GET", "/tracks/1/setups")).status).not.toBe(402);
  });

  it("answers a malformed body with a 400, not a 500", async () => {
    const { api } = await signedInUser();
    const { token } = await mintToken(api);
    const res = await withToken(token, "POST", "/events", "{not json");
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalid JSON body");
  });

  it("records when it was last used", async () => {
    const { api } = await signedInUser();
    const { token } = await mintToken(api);
    await withToken(token, "GET", "/tracks");
    const [row] = (await api("GET", "/me/tokens")).body;
    expect(typeof row.last_used_at).toBe("number");
  });
});

describe("what a token can't reach", () => {
  it("is refused outside tracks, events, sessions and laps", async () => {
    const { api } = await signedInUser();
    const { token } = await mintToken(api);
    for (const [method, path] of [
      ["GET", "/me"],
      ["GET", "/me/tokens"],
      ["POST", "/me/tokens"],
      ["GET", "/export/json"],
      ["GET", "/coaching"],
      ["PUT", "/vehicles/1"],
      ["DELETE", "/vehicles/1"],
      ["GET", "/garage"],
      ["POST", "/vehicles/1/parts"],
      ["GET", "/clips/1/url"],
      ["GET", "/clips/1/download"],
      ["DELETE", "/clips/1"],
      ["POST", "/billing/stripe/checkout"],
      ["POST", "/ai/coach"],
    ]) {
      const res = await withToken(token, method, path, method === "POST" ? { name: "x" } : undefined);
      expect(res.status, `${method} ${path}`).toBe(403);
      expect(res.body.error).toMatch(/only tracks, events, sessions and laps/);
    }
  });

  it("is not an app session, and a session is not a token", async () => {
    const { api, token: session } = await signedInUser();
    const { token } = await mintToken(api);
    // A token sent as the cookie opens nothing.
    expect((await apiClient(token)("GET", "/events")).status).toBe(401);
    // A session sent as a te_pat_ bearer is just an unknown token.
    expect((await withToken(`te_pat_${session}`, "GET", "/events")).status).toBe(401);
    // An unknown token is a 401, not a fall-through to the session check.
    expect((await withToken("te_pat_nope", "GET", "/events")).status).toBe(401);
  });

  it("doesn't open /mcp, and an MCP token doesn't open the token mount", async () => {
    const { api, id } = await signedInUser();
    const { token } = await mintToken(api);
    const mcp = await SELF.fetch("https://example.com/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(mcp.status).toBe(401);
    const { token: mcpToken } = await mcpTokenFor(id);
    expect((await withToken(mcpToken, "POST", "/events", { track_name: "X", start_date: "2026-01-01" })).status).toBe(401);
  });
});

// A clip part is raw bytes, not JSON.
async function putPartWithToken(token: string, clipId: number, n: number, size: number) {
  const res = await SELF.fetch(`https://example.com/api/clips/${clipId}/parts/${n}`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream" },
    body: Uint8Array.from({ length: size }, (_, i) => i & 0xff),
  });
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
}

describe("a paired device's garage cars", () => {
  it("lists the garage, adds a car, and claims the events sent under another spelling", async () => {
    const { api } = await signedInUser();
    const { token } = await mintToken(api, "Garmin Catalyst");
    const created = await api("POST", "/vehicles", { name: "Corvette Z06" });
    expect(created.status).toBe(201);

    const list = await withToken(token, "GET", "/vehicles");
    expect(list.status).toBe(200);
    expect(list.body.map((v: any) => v.name)).toEqual(["Corvette Z06"]);

    // An event sent under the device's own spelling isn't linked…
    const ev = await withToken(token, "POST", "/events", {
      track_name: "Road Atlanta", start_date: "2026-05-02", car: "2018 Chevrolet Corvette Z06",
    });
    expect(ev.status).toBe(201);
    const link = () => env.DB.prepare("SELECT vehicle_id, car FROM events WHERE id = ?").bind(ev.body.id)
      .first<{ vehicle_id: number | null; car: string }>();
    expect((await link())!.vehicle_id).toBeNull();
    // …until the device claims it for the garage car.
    const claim = await withToken(token, "POST", `/vehicles/${created.body.id}/claim`, { car: "2018 Chevrolet Corvette Z06" });
    expect(claim.status).toBe(200);
    expect(await link()).toEqual({ vehicle_id: created.body.id, car: "Corvette Z06" });

    // Adding a car by the events' name links them too.
    const ev2 = await withToken(token, "POST", "/events", { track_name: "Road Atlanta", start_date: "2026-05-03", car: "2019 Mazda MX-5 Miata" });
    const added = await withToken(token, "POST", "/vehicles", { name: "2019 Mazda MX-5 Miata" });
    expect(added.status).toBe(201);
    const row = await env.DB.prepare("SELECT vehicle_id FROM events WHERE id = ?").bind(ev2.body.id).first<{ vehicle_id: number }>();
    expect(row!.vehicle_id).toBe(added.body.id);
  });

  it("can't claim for another user's car", async () => {
    const owner = await signedInUser();
    const car = await owner.api("POST", "/vehicles", { name: "Theirs" });
    const { api } = await signedInUser();
    const { token } = await mintToken(api);
    expect((await withToken(token, "POST", `/vehicles/${car.body.id}/claim`, { car: "x" })).status).toBe(404);
  });
});

describe("a paired device's lap videos", () => {
  it("creates, uploads and completes a best-lap clip", async () => {
    const { api } = await signedInProUser();
    const { token } = await mintToken(api, "Garmin Catalyst");
    const eventId = await createEvent(api);
    const s = await withToken(token, "POST", `/events/${eventId}/sessions`, { laps: [104_500, 101_234, 102_000] });
    // Over the mount's 1 MiB cap for any other body, so this also proves the part cap.
    const size = 1024 * 1024 + 4096;
    const created = await withToken(token, "POST", `/sessions/${s.body.id}/clip`, {
      time_ms: 101_234, lap_num: 2, size_bytes: size, duration_ms: 108_234, lap_offset_ms: 3_000,
    });
    expect(created.status).toBe(201);
    expect(created.body.parts).toBe(1);
    expect((await putPartWithToken(token, created.body.clip_id, 1, size)).status).toBe(200);
    const done = await withToken(token, "POST", `/clips/${created.body.clip_id}/complete`);
    expect(done.status).toBe(200);
    expect(done.body).toEqual({ id: created.body.clip_id, duration_ms: 108_234, lap_offset_ms: 3_000, size_bytes: size });
    const laps = (await api("GET", `/events/${eventId}`)).body.sessions[0].laps;
    expect(laps.map((l: any) => l.clip?.id ?? null)).toEqual([null, created.body.clip_id, null]);
  });

  it("is Pro, as in the app: a free account's create is a 402", async () => {
    const { api } = await signedInUser();
    const { token } = await mintToken(api);
    const eventId = await createEvent(api);
    const s = await withToken(token, "POST", `/events/${eventId}/sessions`, { laps: [101_234] });
    const res = await withToken(token, "POST", `/sessions/${s.body.id}/clip`, {
      time_ms: 101_234, size_bytes: 100, duration_ms: 108_234, lap_offset_ms: 3_000,
    });
    expect(res.status).toBe(402);
    expect(res.body.error).toBe("pro required");
  });
});

describe("the token mount's limits", () => {
  it(`takes at most ${MAX_TOKEN_LAPS} laps a request`, async () => {
    const { api } = await signedInUser();
    const { token } = await mintToken(api);
    const eventId = await createEvent(api);
    const laps = (n: number) => Array.from({ length: n }, (_, i) => 90000 + i);
    const tooMany = await withToken(token, "POST", `/events/${eventId}/sessions`, { laps: laps(MAX_TOKEN_LAPS + 1) });
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.error).toMatch(/at most/);
    expect((await api("GET", `/events/${eventId}`)).body.sessions).toEqual([]);
    const s = await withToken(token, "POST", `/events/${eventId}/sessions`, { laps: laps(3) });
    expect(s.status).toBe(201);
    expect((await withToken(token, "POST", `/sessions/${s.body.id}/laps`, { laps: laps(MAX_TOKEN_LAPS + 1) })).status).toBe(400);
    // The app's own writes are unchanged.
    expect((await api("POST", `/sessions/${s.body.id}/laps`, { laps: laps(MAX_TOKEN_LAPS + 1) })).status).toBe(201);
  });

  it("refuses a body over 1 MiB", async () => {
    const { api } = await signedInUser();
    const { token } = await mintToken(api);
    const res = await withToken(token, "POST", "/events", { track_name: "T", start_date: "2026-01-01", notes: "x".repeat(1024 * 1024) });
    expect(res.status).toBe(413);
    expect((await api("GET", "/events")).body).toEqual([]);
  });

  // Up to ~240 sequential requests: 2.4–3.3 s on CI, and once 5.06 s on a
  // slow runner (main, Dec 22), over Vitest's 5 s default. The work is the
  // point of the test, so it gets room rather than fewer requests.
  it("rate-limits an account's tokens together", { timeout: 20_000 }, async () => {
    const { api } = await signedInUser();
    const a = (await mintToken(api, "a")).token;
    const b = (await mintToken(api, "b")).token;
    // Fixed windows: call until the first refusal, which must come after the
    // limit and within two windows' worth (the pattern ratelimit.test.ts uses).
    for (let sent = 0; sent <= 240; sent++) {
      const res = await SELF.fetch("https://example.com/api/tracks", {
        headers: { Authorization: `Bearer ${sent % 2 ? a : b}` },
      });
      if (res.status === 429) {
        expect(sent).toBeGreaterThanOrEqual(120);
        expect(res.headers.get("Retry-After")).toBe("60");
        // …and the app itself is not limited by it.
        expect((await api("GET", "/tracks")).status).toBe(200);
        return;
      }
      expect(res.status).toBe(200);
      await res.arrayBuffer();
    }
    throw new Error("never limited");
  });
});

