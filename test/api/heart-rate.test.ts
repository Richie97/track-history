import { SELF, env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { TOOLS, runTool } from "../../src/ai/tools";
import { trackSlug } from "../../src/lib/trackPages";
import { apiClient, createEvent, signedInProUser, signedInUser } from "./helpers";
import { circleTrace, telemetrySession } from "./telemetry-fixture";

// Heart rate on laps (NS-63): the switch, storing and reading it, and the
// privacy test at the end, which stores some and then looks for it everywhere
// anyone else can see. Every reading is made up.

type User = Awaited<ReturnType<typeof signedInUser>>;

const LAPS = [106_000, 104_500, 104_000];
// A reading every five seconds, so a lap has a peak and a trace.
const readings = (timeMs: number, bpm = 150) => {
  const out: [number, number][] = [];
  for (let s = 1; s < timeMs / 1000; s += 5) out.push([s, bpm + (s % 3)]);
  return out;
};
const bodyFor = (times: number[], over: Record<string, unknown> = {}) => ({
  source: "Test Watch",
  laps: times.map((t, i) => ({ lap_num: i + 1, time_ms: t, readings: readings(t) })),
  ...over,
});

async function session(user: User, times = LAPS, event: Record<string, unknown> = {}) {
  const eventId = await createEvent(user.api, event);
  const res = await user.api("POST", `/events/${eventId}/sessions`, { ...telemetrySession(times), trace: circleTrace() });
  expect(res.status).toBe(201);
  return { eventId, sessionId: res.body.id as number };
}

const switchOn = (user: User) => user.api("PUT", "/me/heart-rate", { on: true });
const rowsOf = async (user: User) =>
  (await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM lap_heart_rate h JOIN laps l ON l.id = h.lap_id JOIN sessions s ON s.id = l.session_id JOIN events e ON e.id = s.event_id WHERE e.user_id = ?"
  )
    .bind(user.id)
    .first<{ n: number }>())!.n;

describe("the switch", () => {
  it("is off until the driver turns it on, and keeps when they did", async () => {
    const user = await signedInUser();
    const me = await user.api("GET", "/me");
    expect(me.body.user.heart_rate).toBe(false);
    expect(me.body.user).not.toHaveProperty("heart_rate_on_at");
    expect((await user.api("GET", "/me/heart-rate")).body).toEqual({ on: false, last: null });

    expect((await switchOn(user)).body).toEqual({ ok: true });
    expect((await user.api("GET", "/me")).body.user.heart_rate).toBe(true);
    const stamp = () => env.DB.prepare("SELECT heart_rate_on_at AS t FROM users WHERE id = ?").bind(user.id).first<{ t: number }>();
    await env.DB.prepare("UPDATE users SET heart_rate_on_at = 1000 WHERE id = ?").bind(user.id).run();
    await switchOn(user);
    expect((await stamp())!.t).toBe(1000);

    for (const body of [{}, { on: 1 }, null]) expect((await user.api("PUT", "/me/heart-rate", body)).status).toBe(400);
    expect((await apiClient()("PUT", "/me/heart-rate", { on: true })).status).toBe(401);
  });

  it("refuses readings while it is off, and stores nothing", async () => {
    const user = await signedInUser();
    const { sessionId } = await session(user);
    expect((await user.api("PUT", `/sessions/${sessionId}/heart-rate`, bodyFor(LAPS))).status).toBe(409);
    expect(await rowsOf(user)).toBe(0);
  });

  it("deletes every reading when it is turned off, and only the driver's own", async () => {
    const [user, other] = [await signedInProUser(), await signedInProUser()];
    for (const u of [user, other]) {
      const { sessionId } = await session(u);
      await switchOn(u);
      expect((await u.api("PUT", `/sessions/${sessionId}/heart-rate`, bodyFor(LAPS))).body).toEqual({ ok: true, laps: 3 });
    }
    expect((await user.api("PUT", "/me/heart-rate", { on: false })).body).toEqual({ ok: true });
    expect((await user.api("GET", "/me")).body.user.heart_rate).toBe(false);
    expect(await rowsOf(user)).toBe(0);
    expect(await rowsOf(other)).toBe(3);
  });

  it("deletes every reading on its own, leaving the switch on", async () => {
    const user = await signedInUser();
    const { sessionId } = await session(user);
    await switchOn(user);
    await user.api("PUT", `/sessions/${sessionId}/heart-rate`, bodyFor(LAPS));
    expect((await user.api("DELETE", "/me/heart-rate")).body).toEqual({ ok: true });
    expect(await rowsOf(user)).toBe(0);
    expect((await user.api("GET", "/me/heart-rate")).body).toEqual({ on: true, last: null });
  });
});

describe("a session's readings", () => {
  it("come back per lap with the server's own average and peak", async () => {
    const user = await signedInProUser();
    const { eventId, sessionId } = await session(user, LAPS, { track_name: "Heart Ring" });
    await switchOn(user);
    // The figures a client sends are not taken: only its readings are.
    const body = bodyFor(LAPS) as any;
    body.laps[0] = { ...body.laps[0], readings: [[10, 150], [70, 161]], avg: 99, max: 99 };
    expect((await user.api("PUT", `/sessions/${sessionId}/heart-rate`, body)).body).toEqual({ ok: true, laps: 3 });
    const laps = (await user.api("GET", `/events/${eventId}`)).body.sessions[0].laps as { id: number }[];
    const got = await user.api("GET", `/events/${eventId}/heart-rate`);
    expect(got.status).toBe(200);
    expect(got.body.laps.map((l: any) => l.lap_id)).toEqual(laps.map((l) => l.id));
    expect(got.body.laps[0]).toEqual({ lap_id: laps[0].id, source: "Test Watch", avg: 156, max: 161, readings: [[10, 150], [70, 161]] });
    expect(got.body.laps[1].readings).toEqual(readings(LAPS[1]));
    expect((await user.api("GET", "/me/heart-rate")).body).toEqual({
      on: true,
      last: { event_id: eventId, session_id: sessionId, session_label: "Session 1", track_name: "Heart Ring", start_date: "2026-05-01", source: "Test Watch" },
    });
  });

  it("are replaced whole by a second send, and a lap whose time changed is skipped", async () => {
    const user = await signedInProUser();
    const { eventId, sessionId } = await session(user);
    await switchOn(user);
    await user.api("PUT", `/sessions/${sessionId}/heart-rate`, bodyFor(LAPS));
    const second = bodyFor([LAPS[0], 104_501, LAPS[2]], { source: "Test Ring", again: true });
    expect((await user.api("PUT", `/sessions/${sessionId}/heart-rate`, second)).body).toEqual({ ok: true, laps: 2 });
    const { laps } = (await user.api("GET", `/events/${eventId}/heart-rate`)).body;
    expect(laps).toHaveLength(2);
    expect(laps.every((l: any) => l.source === "Test Ring")).toBe(true);
  });

  it("don't come back once deleted, however late the phone syncs", async () => {
    const user = await signedInUser();
    const { sessionId } = await session(user);
    await switchOn(user);
    const path = `/sessions/${sessionId}/heart-rate`;
    await user.api("PUT", path, bodyFor(LAPS));
    expect((await user.api("DELETE", path)).body).toEqual({ ok: true });
    expect(await rowsOf(user)).toBe(0);
    expect((await user.api("PUT", path, bodyFor(LAPS, { again: true }))).status).toBe(409);
    expect(await rowsOf(user)).toBe(0);
  });

  it("are refused when a reading can't be one", async () => {
    const user = await signedInUser();
    const { sessionId } = await session(user);
    await switchOn(user);
    const lap = (r: unknown, over = {}) => ({ source: "Test Watch", laps: [{ lap_num: 1, time_ms: LAPS[0], readings: r, ...over }] });
    for (const bad of [
      lap([[10, 29]]), lap([[10, 241]]), lap([[-1, 150]]), lap([[106.1, 150]]), lap([[10]]), lap(["x"]), lap([]), lap("x"),
      lap([[10, 150]], { lap_num: 0 }), lap([[10, 150]], { time_ms: "106000" }),
      { ...lap([[10, 150]]), source: "  " }, { ...lap([[10, 150]]), source: undefined }, { ...lap([[10, 150]]), again: 1 },
      { source: "Test Watch", laps: [] }, { source: "Test Watch" }, null, [],
      { source: "Test Watch", laps: [lap([[10, 150]]).laps[0], lap([[10, 150]]).laps[0]] },
    ])
      expect((await user.api("PUT", `/sessions/${sessionId}/heart-rate`, bad)).status, JSON.stringify(bad)).toBe(400);
    expect(await rowsOf(user)).toBe(0);
    // The lap's own two ends are inside it, and a long name is cut, not refused.
    const ok = { ...lap([[0, 30], [106, 240]]), source: "x".repeat(60) };
    expect((await user.api("PUT", `/sessions/${sessionId}/heart-rate`, ok)).status).toBe(200);
    expect((await user.api("GET", "/me/heart-rate")).body.last.source).toHaveLength(40);
  });

  it("belong to one driver: anyone else's session or event is a 404", async () => {
    const [user, other] = [await signedInProUser(), await signedInProUser()];
    const { eventId, sessionId } = await session(user);
    await switchOn(user);
    await switchOn(other);
    await user.api("PUT", `/sessions/${sessionId}/heart-rate`, bodyFor(LAPS));
    expect((await other.api("PUT", `/sessions/${sessionId}/heart-rate`, bodyFor(LAPS))).status).toBe(404);
    expect((await other.api("DELETE", `/sessions/${sessionId}/heart-rate`)).status).toBe(404);
    expect((await other.api("GET", `/events/${eventId}/heart-rate`)).status).toBe(404);
    expect(await rowsOf(user)).toBe(3);
  });

  it("are free to store and delete, and Pro to read", async () => {
    const user = await signedInUser();
    const { eventId, sessionId } = await session(user);
    await switchOn(user);
    expect((await user.api("PUT", `/sessions/${sessionId}/heart-rate`, bodyFor(LAPS))).status).toBe(200);
    const read = await user.api("GET", `/events/${eventId}/heart-rate`);
    expect([read.status, read.body]).toEqual([402, { error: "pro required" }]);
    expect((await user.api("DELETE", `/sessions/${sessionId}/heart-rate`)).status).toBe(200);
  });

  it("can't be stored by a service worker, one from before heart rate included", async () => {
    const user = await signedInProUser();
    const { eventId, sessionId } = await session(user);
    await switchOn(user);
    await user.api("PUT", `/sessions/${sessionId}/heart-rate`, bodyFor(LAPS));
    // What public/sw.js does with every other GET under /api: `cache.put(req, res.clone())`.
    const store = async (path: string) => {
      const url = `https://example.com/api${path}`;
      const res = await SELF.fetch(url, { headers: { Cookie: `session=${user.token}` } });
      expect(res.status).toBe(200);
      const cache = await caches.open("th-data-v1");
      return cache.put(url, res.clone());
    };
    await expect(store(`/events/${eventId}`)).resolves.toBeUndefined();
    for (const path of [`/events/${eventId}/heart-rate`, "/me/heart-rate"]) {
      await expect(store(path)).rejects.toThrow(/Vary/);
      expect((await user.api("GET", path)).headers.get("Cache-Control")).toBe("no-store");
    }
  });

  it("go with their lap and their event, and bump the event's updated_at", async () => {
    const user = await signedInProUser();
    const { eventId, sessionId } = await session(user);
    await switchOn(user);
    const updatedAt = async () => (await user.api("GET", `/events/${eventId}`)).body.updated_at as number;
    await env.DB.prepare("UPDATE events SET updated_at = 5 WHERE id = ?").bind(eventId).run();
    await user.api("PUT", `/sessions/${sessionId}/heart-rate`, bodyFor(LAPS));
    expect(await updatedAt()).toBeGreaterThan(5);
    const lapId = (await user.api("GET", `/events/${eventId}/heart-rate`)).body.laps[0].lap_id;
    expect((await user.api("DELETE", `/laps/${lapId}`)).status).toBe(200);
    expect(await rowsOf(user)).toBe(2);
    expect((await user.api("DELETE", `/events/${eventId}`)).status).toBe(200);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM lap_heart_rate WHERE lap_id = ?").bind(lapId).first<{ n: number }>())!.n).toBe(0);
    expect(await rowsOf(user)).toBe(0);
  });

  it("are in the driver's own JSON export, on any plan", async () => {
    const user = await signedInUser();
    const { sessionId } = await session(user);
    await switchOn(user);
    await user.api("PUT", `/sessions/${sessionId}/heart-rate`, { ...bodyFor(LAPS), laps: bodyFor(LAPS).laps.slice(0, 1) });
    const res = await SELF.fetch("https://example.com/api/export/logbook.json", { headers: { Authorization: `Bearer ${user.token}` } });
    const doc = (await res.json()) as any;
    expect(doc.profile.heart_rate_on_at).toEqual(expect.any(Number));
    const laps = doc.events[0].sessions[0].laps;
    expect(laps[0].heart_rate).toEqual({ source: "Test Watch", avg: 151, max: 152, readings: readings(LAPS[0]) });
    expect(laps[1].heart_rate).toBeNull();
    expect(laps[0]).not.toHaveProperty("hr_source");
  });
});

// The rule the feature rests on: only the driver. Store it, publish and share
// everything there is to share, and read every way in that isn't theirs.
describe("the privacy test", () => {
  const TRACK = "Road Atlanta";
  // By name, by source, or by the readings themselves.
  const SECRET = /heart|bpm|SecretPulse|\[1,237\],\[6,237\]/i;

  async function sharedEverywhere() {
    const driver = await signedInProUser();
    const times = [98_100, 97_000, 98_200];
    const { eventId, sessionId } = await session(driver, times, { track_name: TRACK, car: "Test Car" });
    await switchOn(driver);
    const stored = await driver.api("PUT", `/sessions/${sessionId}/heart-rate`, {
      source: "SecretPulse",
      laps: times.map((t, i) => ({ lap_num: i + 1, time_ms: t, readings: readings(t).map(([s]) => [s, 237]) })),
    });
    expect(stored.body).toEqual({ ok: true, laps: 3 });
    // It is there, for the driver.
    expect(JSON.stringify((await driver.api("GET", `/events/${eventId}/heart-rate`)).body)).toMatch(SECRET);
    await driver.api("PUT", "/me/leaderboard", { opt_in: true, share_laps: true });
    const laps = (await driver.api("GET", `/events/${eventId}`)).body.sessions[0].laps as { id: number; time_ms: number }[];
    return { driver, eventId, sessionId, laps };
  }

  it("finds none in what a coach can open", async () => {
    const { driver, eventId, sessionId } = await sharedEverywhere();
    const coach = await signedInProUser();
    const invite = await driver.api("POST", "/coaching/invites");
    expect((await coach.api("POST", `/coaching/invites/${invite.body.url.split("/coach/")[1]}/accept`)).status).toBe(201);
    const base = `/students/${driver.id}`;
    for (const path of ["/me/profile", "/events", `/events/${eventId}`, "/tracks", "/vehicles"]) {
      const res = await coach.api("GET", base + path);
      expect(res.status, path).toBe(200);
      expect(JSON.stringify(res.body), path).not.toMatch(SECRET);
    }
    for (const path of ["/me", "/me/heart-rate", `/events/${eventId}/heart-rate`, "/export/logbook.json"])
      expect((await coach.api("GET", base + path)).status, path).toBe(404);
    for (const [method, path] of [["PUT", "/me/heart-rate"], ["DELETE", "/me/heart-rate"], ["DELETE", `/sessions/${sessionId}/heart-rate`]])
      expect((await coach.api(method, base + path, method === "PUT" ? { on: false } : undefined)).status, path).toBeGreaterThanOrEqual(400);
    const comments = await coach.api("GET", `/coaching/students/${driver.id}/events/${eventId}/comments`);
    expect(JSON.stringify(comments.body)).not.toMatch(SECRET);
    expect(await rowsOf(driver)).toBe(3);
  });

  it("finds none in any share link or the public pages", async () => {
    const { driver, eventId, sessionId, laps } = await sharedEverywhere();
    const urls: string[] = [];
    for (const path of [`/events/${eventId}/share`, `/sessions/${sessionId}/share`, `/laps/${laps[0].id}/share`, `/laps/${laps[0].id}/compare/${laps[1].id}/share`]) {
      const res = await driver.api("POST", path);
      expect(res.status, path).toBe(201);
      const [kind, token] = (res.body.url as string).split("/").slice(-2);
      urls.push(`/api/share/${kind}/${token}`, `/share/${kind}/${token}`);
    }
    const slug = `pulse-${driver.id}`;
    expect((await driver.api("PUT", "/share", { slug })).status).toBe(200);
    urls.push(`/api/share/${slug}`, `/share/${slug}`, `/api/share/${slug}/wrapped/2026`, `/tracks/${trackSlug(TRACK)}`, "/tracks");
    for (const url of urls) {
      const res = await SELF.fetch(`https://example.com${url}`);
      expect(res.status, url).toBe(200);
      expect(await res.text(), url).not.toMatch(url.startsWith("/share/") ? /SecretPulse|heart rate/i : SECRET);
    }
  });

  it("finds none on the leaderboard, or in the lap opened from it", async () => {
    const { driver, laps } = await sharedEverywhere();
    const viewer = await signedInProUser();
    await viewer.api("PUT", "/me/leaderboard", { opt_in: true });
    await session(viewer, [101_000, 102_000], { track_name: TRACK });
    const trackId = (await viewer.api("GET", "/tracks")).body[0].id;
    const board = await viewer.api("GET", `/tracks/${trackId}/leaderboard`);
    expect(JSON.stringify(board.body)).not.toMatch(SECRET);
    const lapId = laps.find((l) => l.time_ms === 97_000)!.id;
    const lap = await viewer.api("GET", `/tracks/${trackId}/leaderboard/laps/${lapId}`);
    expect(lap.status).toBe(200);
    expect(JSON.stringify(lap.body)).not.toMatch(SECRET);
    expect(await rowsOf(driver)).toBe(3);
  });

  it("finds none through any MCP tool, the list of them included", async () => {
    const { driver, eventId, sessionId, laps } = await sharedEverywhere();
    const trackId = (await driver.api("GET", "/tracks")).body[0].id;
    const args: Record<string, unknown> = {
      event_id: eventId, session_id: sessionId, track_id: trackId, lap_id: laps[0].id, lap_a_id: laps[0].id, lap_b_id: laps[1].id, year: 2026,
    };
    for (const tool of TOOLS) {
      expect(JSON.stringify(tool), tool.name).not.toMatch(/heart|bpm/i);
      const mine = Object.fromEntries((tool.inputSchema.required ?? []).map((k) => [k, args[k]]));
      const result = await runTool(env, { userId: driver.id, entitledUntil: Number.MAX_SAFE_INTEGER }, tool.name, mine);
      expect(JSON.stringify(result), tool.name).not.toMatch(SECRET);
    }
  });

  it("finds none in the driver's own ordinary reads, so nothing that copies them can copy it", async () => {
    const { driver, eventId } = await sharedEverywhere();
    for (const path of ["/events", `/events/${eventId}`, "/tracks", "/vehicles", "/garage", "/wrapped/2026", `/events/${eventId}/comments`])
      expect(JSON.stringify((await driver.api("GET", path)).body), path).not.toMatch(SECRET);
    // GET /me says only that the switch is on.
    expect((await driver.api("GET", "/me")).body.user).toMatchObject({ heart_rate: true });
  });

  it("refuses an API token, whichever way it asks", async () => {
    const { driver, eventId, sessionId } = await sharedEverywhere();
    const { token } = (await driver.api("POST", "/me/tokens", { name: "script" })).body;
    const asToken = (method: string, path: string, body?: unknown) =>
      apiClient()(method, path, body, { Authorization: `Bearer ${token}` });
    for (const [method, path, body] of [
      ["GET", "/me/heart-rate"],
      ["PUT", "/me/heart-rate", { on: false }],
      ["DELETE", "/me/heart-rate"],
      ["GET", `/events/${eventId}/heart-rate`],
      ["PUT", `/sessions/${sessionId}/heart-rate`, bodyFor(LAPS)],
      ["DELETE", `/sessions/${sessionId}/heart-rate`],
    ] as const)
      expect((await asToken(method, path, body)).status, `${method} ${path}`).toBe(403);
    expect(JSON.stringify((await asToken("GET", `/events/${eventId}`)).body)).not.toMatch(SECRET);
    expect(await rowsOf(driver)).toBe(3);
  });
});

// Sync rates (ticket 4). The file names are made up.
describe("past sessions", () => {
  const FILE = "260501_091500_00001_.mp4";
  async function imported(user: User, over: Record<string, unknown> = {}) {
    const eventId = await createEvent(user.api, { track_name: "Heart Ring" });
    const res = await user.api("POST", `/events/${eventId}/sessions`, { label: "PDR 09:15:00", notes: `Imported from ${FILE}`, laps: LAPS, ...over });
    expect(res.status).toBe(201);
    return { eventId, sessionId: res.body.id as number };
  }
  const past = async (user: User) => (await user.api("GET", "/me/heart-rate/past")).body.sessions as any[];
  const starts = async (user: User) => (await past(user))[0].laps.map((l: any) => l.start_ms);

  it("are the driver's own imports whose file name has a date and a time", async () => {
    const [user, other] = [await signedInUser(), await signedInUser()];
    const { eventId, sessionId } = await imported(user, { lap_starts: [60_000, 166_000, 270_500] });
    await imported(user, { notes: "Imported from GX010042.MP4" });
    await imported(user, { notes: "Traffic all morning" });
    await imported(user, { laps: [] });
    await imported(other);
    expect(await past(user)).toEqual([
      {
        id: sessionId, label: "PDR 09:15:00", event_id: eventId, track_name: "Heart Ring", start_date: "2026-05-01", days: 1,
        file: FILE, recorded: { date: "2026-05-01", time: "09:15:00" }, has_heart_rate: false, clock_shift_min: null,
        laps: LAPS.map((t, i) => ({ lap_num: i + 1, time_ms: t, start_ms: [60_000, 166_000, 270_500][i] })),
      },
    ]);
    await switchOn(user);
    await user.api("PUT", `/sessions/${sessionId}/heart-rate`, bodyFor(LAPS));
    expect((await past(user))[0].has_heart_rate).toBe(true);
    expect((await apiClient()("GET", "/me/heart-rate/past")).status).toBe(401);
  });

  it("remember how far the driver moved the car's clock", async () => {
    const user = await signedInUser();
    const { eventId, sessionId } = await imported(user);
    const put = (over: object) => user.api("PUT", `/sessions/${sessionId}/heart-rate`, { ...bodyFor(LAPS), ...over });
    await switchOn(user);
    expect((await put({ clock_shift_min: -63 })).status).toBe(200);
    expect((await past(user))[0].clock_shift_min).toBe(-63);
    // A send that doesn't say leaves it, and so does deleting the readings.
    await put({});
    await user.api("DELETE", `/sessions/${sessionId}/heart-rate`);
    expect((await past(user))[0].clock_shift_min).toBe(-63);
    await put({ clock_shift_min: 0 });
    expect((await past(user))[0].clock_shift_min).toBe(0);
    for (const bad of [1.5, "3", 721, -721, true]) expect((await put({ clock_shift_min: bad })).status, String(bad)).toBe(400);
    expect(JSON.stringify((await user.api("GET", `/events/${eventId}`)).body)).not.toContain("clock_shift");
    expect(JSON.stringify((await user.api("GET", "/export/logbook.json")).body)).toContain('"clock_shift_min":0');
  });

  it("keep starts only when there is one plausible start per lap", async () => {
    for (const lap_starts of [undefined, null, "x", [1, 2], [3, 2, 1], [1, 1, 2], [-1, 2, 3], [1, 2, 1e12], [1, "2", 3]]) {
      const user = await signedInUser();
      await imported(user, { lap_starts });
      expect(await starts(user), JSON.stringify(lap_starts)).toEqual([null, null, null]);
    }
    const user = await signedInUser();
    await imported(user, { lap_starts: [1000.4, null, 270_500] });
    expect(await starts(user)).toEqual([1000, null, 270_500]);
    // A time the server drops would shift every start after it.
    const odd = await signedInUser();
    await imported(odd, { laps: [LAPS[0], -5, LAPS[2]], lap_starts: [1, 2, 3] });
    expect(await starts(odd)).toEqual([null, null]);
  });

  it("take their starts from the recording later, by number and time together", async () => {
    const [user, other] = [await signedInUser(), await signedInUser()];
    const { sessionId } = await imported(user);
    const path = `/sessions/${sessionId}/lap-starts`;
    const laps = [
      { lap_num: 1, time_ms: LAPS[0], start_ms: 60_000 },
      { lap_num: 2, time_ms: LAPS[1] + 1, start_ms: 166_000 },
      { lap_num: 3, time_ms: LAPS[2], start_ms: 270_500 },
    ];
    expect((await user.api("PUT", path, { laps })).body).toEqual({ ok: true, laps: 2 });
    expect(await starts(user)).toEqual([60_000, null, 270_500]);
    expect((await other.api("PUT", path, { laps })).status).toBe(404);
    for (const bad of [null, {}, { laps: [] }, { laps: [{ lap_num: 1, time_ms: 1 }] }, { laps: [laps[2], laps[0]] }, { laps: [{ ...laps[0], start_ms: -1 }] }])
      expect((await user.api("PUT", path, bad)).status, JSON.stringify(bad)).toBe(400);
  });

  it("show their starts to nobody else, and to the driver in the export", async () => {
    const user = await signedInProUser();
    const { eventId } = await imported(user, { lap_starts: [60_000, 166_000, 270_500] });
    expect(JSON.stringify((await user.api("GET", `/events/${eventId}`)).body)).not.toContain("start_ms");
    const file = (await user.api("GET", "/export/logbook.json")).body;
    expect(JSON.stringify(file)).toContain('"start_ms":166000');
  });
});
