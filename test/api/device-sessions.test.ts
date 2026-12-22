// NS-62: sessions from a paired device land where they belong. This file
// covers ticket 1, the device's car: chosen on the /device approval page,
// carried onto the token, changed in Settings (PUT /api/me/tokens/:id), and
// used by a paired device's event writes when its own name for the car
// matches nothing in the garage; and ticket 2, placement: a device's
// POST /events for a weekend the driver already logged at that track is
// answered with the driver's event; and ticket 3, duplicates: a session the
// device sends again is answered with the stored one, and a laps-only session
// re-sent with telemetry gets its line and channels. A token made in Settings
// is unchanged.
import { describe, expect, it } from "vitest";
import { env, SELF } from "cloudflare:test";
import { apiClient, signedInUser } from "./helpers";
import { DEVICE_GRANT_TYPE } from "../../src/lib/device";
import { LAP_MS, circleSamples, deviceLaps } from "../samples-fixture";

const ORIGIN = "https://example.com";
const DEVICE = "Reagent on Garmin Catalyst";
const DEVICE_CAR_TEXT = "2018 Chevrolet Corvette Z06";

const cookieValue = (res: Response, name: string) =>
  (res.headers as unknown as { getSetCookie(): string[] })
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .find((c) => c.startsWith(`${name}=`))
    ?.slice(name.length + 1);

// The approval page for a fresh pairing code, as the driver's browser sees it.
async function openPairing(session: string) {
  const start = await SELF.fetch(`${ORIGIN}/oauth/device_authorization`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: DEVICE }),
  });
  const codes = (await start.json()) as { device_code: string; user_code: string };
  const page = await SELF.fetch(`${ORIGIN}/device?code=${encodeURIComponent(codes.user_code)}`, {
    headers: { Cookie: `session=${session}` },
  });
  return { codes, page, html: await page.text(), csrf: cookieValue(page, "device_csrf") ?? "" };
}

// Pairs a device end to end: approve (with a car, or the form's choice left
// out) and collect the token the way the device does.
async function pairDevice(session: string, vehicleId?: number | string) {
  const { codes, csrf } = await openPairing(session);
  const form: Record<string, string> = { code: codes.user_code, csrf, action: "allow" };
  if (vehicleId !== undefined) form.vehicle_id = String(vehicleId);
  const approved = await SELF.fetch(`${ORIGIN}/device`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: `session=${session}; device_csrf=${csrf}` },
    body: new URLSearchParams(form),
  });
  expect(approved.status).toBe(200);
  const res = await SELF.fetch(`${ORIGIN}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: DEVICE_GRANT_TYPE, device_code: codes.device_code, client_id: DEVICE }),
  });
  const body = (await res.json()) as { access_token: string };
  expect(res.status).toBe(200);
  return body.access_token;
}

async function withToken(token: string, method: string, path: string, body?: unknown) {
  const res = await SELF.fetch(`${ORIGIN}/api${path}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
}

const eventCar = (id: number) =>
  env.DB.prepare("SELECT vehicle_id, car FROM events WHERE id = ?").bind(id).first<{ vehicle_id: number | null; car: string | null }>();

const tokenCar = async (api: ReturnType<typeof apiClient>) => (await api("GET", "/me/tokens")).body[0].vehicle_id;

async function garage(api: ReturnType<typeof apiClient>, ...names: string[]) {
  const ids: number[] = [];
  for (const [i, name] of names.entries()) {
    const res = await api("POST", "/vehicles", { name, is_default: i === 0 });
    expect(res.status).toBe(201);
    ids.push(res.body.id);
  }
  return ids;
}

describe("the approval page's car question", () => {
  it("lists the garage with the default car chosen, and None", async () => {
    const user = await signedInUser();
    const [z06, miata] = await garage(user.api, "2018 Corvette Z06", "Miata <NA>");
    const { html } = await openPairing(user.token);
    expect(html).toContain("Which car is this device in?");
    expect(html).toContain(`<option value="${z06}" selected>2018 Corvette Z06</option>`);
    // Names are escaped like everything else on the page.
    expect(html).toContain(`<option value="${miata}">Miata &lt;NA&gt;</option>`);
    expect(html).toContain(`<option value="">None</option>`);
  });

  it("chooses None when no car is the default", async () => {
    const user = await signedInUser();
    const res = await user.api("POST", "/vehicles", { name: "Track Miata" });
    // The garage's first car is made the default; take that back.
    await env.DB.prepare("UPDATE vehicles SET is_default = 0 WHERE id = ?").bind(res.body.id).run();
    const { html } = await openPairing(user.token);
    expect(html).toContain(`<option value="${res.body.id}">Track Miata</option>`);
    expect(html).toContain(`<option value="" selected>None</option>`);
  });

  it("isn't asked with an empty garage", async () => {
    const user = await signedInUser();
    const { html } = await openPairing(user.token);
    expect(html).not.toContain("Which car is this device in?");
    expect(html).not.toContain("<select");
  });

  it("puts the chosen car on the token the device collects", async () => {
    const user = await signedInUser();
    const [, miata] = await garage(user.api, "2018 Corvette Z06", "Track Miata");
    await pairDevice(user.token, miata);
    expect(await tokenCar(user.api)).toBe(miata);
  });

  it("keeps no car for None, a missing answer, or another driver's car", async () => {
    const other = await signedInUser();
    const [theirs] = await garage(other.api, "Their car");
    for (const choice of ["", undefined, theirs, "12abc"]) {
      const user = await signedInUser();
      await garage(user.api, "2018 Corvette Z06");
      await pairDevice(user.token, choice);
      expect(await tokenCar(user.api), String(choice)).toBeNull();
    }
  });
});

describe("a paired device's events", () => {
  it("go on the device's car, under the garage's name, when the device's name for it is unknown", async () => {
    const user = await signedInUser();
    const [z06] = await garage(user.api, "2018 Corvette Z06");
    const token = await pairDevice(user.token, z06);

    const ev = await withToken(token, "POST", "/events", { track_name: "VIR Full", start_date: "2026-03-20", car: DEVICE_CAR_TEXT });
    expect(ev.status).toBe(201);
    expect(await eventCar(ev.body.id)).toEqual({ vehicle_id: z06, car: "2018 Corvette Z06" });

    // With no car text at all, too.
    const bare = await withToken(token, "POST", "/events", { track_name: "VIR Full", start_date: "2026-03-21" });
    expect(await eventCar(bare.body.id)).toEqual({ vehicle_id: z06, car: "2018 Corvette Z06" });
  });

  it("keep a car the garage knows by the device's name, whatever the device's car", async () => {
    const user = await signedInUser();
    const [z06, miata] = await garage(user.api, "2018 Corvette Z06", "Track Miata");
    const token = await pairDevice(user.token, z06);
    const ev = await withToken(token, "POST", "/events", { track_name: "VIR Full", start_date: "2026-03-20", car: "track miata" });
    expect(await eventCar(ev.body.id)).toEqual({ vehicle_id: miata, car: "track miata" });
  });

  it("stay unlinked, as today, when the device has no car", async () => {
    const user = await signedInUser();
    await garage(user.api, "2018 Corvette Z06");
    const token = await pairDevice(user.token, "");
    const ev = await withToken(token, "POST", "/events", { track_name: "VIR Full", start_date: "2026-03-20", car: DEVICE_CAR_TEXT });
    expect(await eventCar(ev.body.id)).toEqual({ vehicle_id: null, car: DEVICE_CAR_TEXT });
  });

  it("follow the same rule when the device changes an event's car", async () => {
    const user = await signedInUser();
    const [z06, miata] = await garage(user.api, "2018 Corvette Z06", "Track Miata");
    const token = await pairDevice(user.token, z06);
    const ev = await withToken(token, "POST", "/events", { track_name: "VIR Full", start_date: "2026-03-20", car: "Track Miata" });
    expect(await eventCar(ev.body.id)).toEqual({ vehicle_id: miata, car: "Track Miata" });

    expect((await withToken(token, "PUT", `/events/${ev.body.id}`, { car: DEVICE_CAR_TEXT })).status).toBe(200);
    expect(await eventCar(ev.body.id)).toEqual({ vehicle_id: z06, car: "2018 Corvette Z06" });

    // An edit that doesn't name the car leaves it alone.
    await withToken(token, "PUT", `/events/${ev.body.id}`, { notes: "Wet morning" });
    expect(await eventCar(ev.body.id)).toEqual({ vehicle_id: z06, car: "2018 Corvette Z06" });
  });

  it("lose the device's car once it is deleted from the garage", async () => {
    const user = await signedInUser();
    const [z06] = await garage(user.api, "2018 Corvette Z06");
    const token = await pairDevice(user.token, z06);
    expect((await user.api("DELETE", `/vehicles/${z06}`)).status).toBe(200);
    expect(await tokenCar(user.api)).toBeNull();
    const ev = await withToken(token, "POST", "/events", { track_name: "VIR Full", start_date: "2026-03-20", car: DEVICE_CAR_TEXT });
    expect(await eventCar(ev.body.id)).toEqual({ vehicle_id: null, car: DEVICE_CAR_TEXT });
  });
});

const eventRow = (id: number) =>
  env.DB.prepare("SELECT id, track_id, start_date, days, club, run_group, car, vehicle_id, notes, cost_entry_cents FROM events WHERE id = ?")
    .bind(id)
    .first();
const eventCount = (userId: number) =>
  env.DB.prepare("SELECT COUNT(*) AS n FROM events WHERE user_id = ?").bind(userId).first<number>("n");

describe("a paired device's event for a weekend the driver logged", () => {
  // The driver's own two-day weekend, Mon 16 and Tue 17 March, with the
  // details a device knows nothing about.
  async function driverWeekend(user: Awaited<ReturnType<typeof signedInUser>>, car = "2018 Corvette Z06") {
    const res = await user.api("POST", "/events", {
      track_name: "VIR Full",
      start_date: "2026-03-16",
      days: 2,
      club: "Chin Track Days",
      run_group: "Advanced",
      car,
      notes: "Rain Tuesday morning",
      cost_entry_cents: 52500,
    });
    expect(res.status).toBe(201);
    return res.body.id as number;
  }

  it("is answered with the driver's event, which stays as it was", async () => {
    const user = await signedInUser();
    const [z06] = await garage(user.api, "2018 Corvette Z06");
    const mine = await driverWeekend(user);
    const before = await eventRow(mine);
    const token = await pairDevice(user.token, z06);

    // The weekend's days and a day either side, whatever the device calls the
    // car or the track's case, and a timestamp for a date.
    for (const start_date of ["2026-03-15", "2026-03-16", "2026-03-17", "2026-03-18", "2026-03-18T20:31:00Z"]) {
      const ev = await withToken(token, "POST", "/events", {
        track_name: "vir full",
        start_date,
        car: DEVICE_CAR_TEXT,
        notes: "Imported from Garmin Catalyst by Reagent",
        club: "Somebody else",
      });
      expect(ev, start_date).toEqual({ status: 200, body: { id: mine, existing: true } });
    }
    expect(await eventRow(mine)).toEqual(before);
    expect(await eventCount(user.id)).toBe(1);
  });

  it("is a new event outside the weekend, at another track, or with no usable date", async () => {
    const user = await signedInUser();
    await driverWeekend(user);
    const token = await pairDevice(user.token);
    const sends = [
      { track_name: "VIR Full", start_date: "2026-03-19" },
      { track_name: "VIR Full", start_date: "2026-03-14" },
      { track_name: "VIR North", start_date: "2026-03-16" },
      { track_name: "VIR Full", start_date: "March 16" },
    ];
    for (const send of sends) {
      const ev = await withToken(token, "POST", "/events", send);
      expect(ev.status, JSON.stringify(send)).toBe(201);
      expect(ev.body.existing).toBeUndefined();
    }
    expect(await eventCount(user.id)).toBe(1 + sends.length);
  });

  it("finds the event the device made itself, so a second send makes no second event", async () => {
    const user = await signedInUser();
    const token = await pairDevice(user.token);
    const first = await withToken(token, "POST", "/events", { track_name: "Mid-Ohio", start_date: "2026-05-09" });
    expect(first.status).toBe(201);
    const again = await withToken(token, "POST", "/events", { track_name: "Mid-Ohio", start_date: "2026-05-09" });
    expect(again).toEqual({ status: 200, body: { id: first.body.id, existing: true } });
  });

  it("prefers the event on the device's car, then the nearest start", async () => {
    const user = await signedInUser();
    const [z06] = await garage(user.api, "2018 Corvette Z06", "Track Miata");
    const miataDay = (await user.api("POST", "/events", { track_name: "VIR Full", start_date: "2026-03-17", car: "Track Miata" })).body.id;
    const z06Weekend = await driverWeekend(user);
    const token = await pairDevice(user.token, z06);
    // The Miata's event starts nearer, but the device rides in the Z06.
    expect((await withToken(token, "POST", "/events", { track_name: "VIR Full", start_date: "2026-03-17" })).body.id).toBe(z06Weekend);
    // A car text the garage knows picks that car's event.
    expect((await withToken(token, "POST", "/events", { track_name: "VIR Full", start_date: "2026-03-17", car: "Track Miata" })).body.id).toBe(
      miataDay
    );
    // A device with no car: the nearest start.
    const bare = await pairDevice(user.token);
    expect((await withToken(bare, "POST", "/events", { track_name: "VIR Full", start_date: "2026-03-17" })).body.id).toBe(miataDay);
  });

  it("never finds another driver's event", async () => {
    const other = await signedInUser();
    await driverWeekend(other);
    const user = await signedInUser();
    const token = await pairDevice(user.token);
    expect((await withToken(token, "POST", "/events", { track_name: "VIR Full", start_date: "2026-03-16" })).status).toBe(201);
  });
});

describe("a paired device's session it already sent", () => {
  const LAPS = [120800, 121400, 122050];
  const newEvent = async (api: ReturnType<typeof apiClient>, start_date: string, track_name = "VIR Full", days = 1) => {
    const res = await api("POST", "/events", { track_name, start_date, days });
    expect(res.status).toBe(201);
    return res.body.id as number;
  };
  const sessionCount = (userId: number) =>
    env.DB.prepare("SELECT COUNT(*) AS n FROM sessions s JOIN events e ON e.id = s.event_id WHERE e.user_id = ?")
      .bind(userId)
      .first<{ n: number }>()
      .then((r) => r!.n);
  const sessionRow = (id: number) =>
    env.DB.prepare("SELECT event_id, label, trace, trace_geo, channels FROM sessions WHERE id = ?").bind(id).first<any>();
  const lapRows = (sessionId: number) =>
    env.DB.prepare("SELECT id, lap_num, time_ms, device_timed FROM laps WHERE session_id = ? ORDER BY lap_num")
      .bind(sessionId)
      .all<{ id: number; lap_num: number; time_ms: number; device_timed: number }>()
      .then((r) => r.results);
  const telemetry = (laps = 3) => ({ label: "20:31 session", samples: circleSamples({ laps: laps + 1 }), laps: deviceLaps(laps) });

  it("is answered with the stored session, and nothing is written", async () => {
    const user = await signedInUser();
    const eventId = await newEvent(user.api, "2026-03-20");
    const token = await pairDevice(user.token);
    const first = await withToken(token, "POST", `/events/${eventId}/sessions`, { label: "20:31 session", laps: LAPS });
    expect(first.status).toBe(201);
    const again = await withToken(token, "POST", `/events/${eventId}/sessions`, { label: "Again", laps: LAPS });
    expect(again).toEqual({ status: 200, body: { id: first.body.id, duplicate: true } });
    expect(await sessionCount(user.id)).toBe(1);
    expect((await sessionRow(first.body.id)).label).toBe("20:31 session");
  });

  it("is found in another event at the track that weekend, but not two days out or at another track", async () => {
    const user = await signedInUser();
    const weekend = await newEvent(user.api, "2026-03-16", "VIR Full", 2);
    const stored = await user.api("POST", `/events/${weekend}/sessions`, { laps: LAPS });
    const token = await pairDevice(user.token);
    // A device-made event the day after the weekend: the driver's session is it.
    const nextDay = await newEvent(user.api, "2026-03-18");
    expect(await withToken(token, "POST", `/events/${nextDay}/sessions`, { laps: LAPS })).toEqual({
      status: 200,
      body: { id: stored.body.id, duplicate: true },
    });
    for (const eventId of [await newEvent(user.api, "2026-03-19"), await newEvent(user.api, "2026-03-17", "VIR North")]) {
      expect((await withToken(token, "POST", `/events/${eventId}/sessions`, { laps: LAPS })).status).toBe(201);
    }
  });

  it("needs every lap the same: an extra lap, another time or one lap is a new session", async () => {
    const user = await signedInUser();
    const eventId = await newEvent(user.api, "2026-03-20");
    const token = await pairDevice(user.token);
    await withToken(token, "POST", `/events/${eventId}/sessions`, { laps: LAPS });
    for (const laps of [[...LAPS, 123000], [LAPS[0], LAPS[1], LAPS[2] + 1], [LAPS[1], LAPS[0], LAPS[2]]])
      expect((await withToken(token, "POST", `/events/${eventId}/sessions`, { laps })).status, JSON.stringify(laps)).toBe(201);
    for (let i = 0; i < 2; i++) expect((await withToken(token, "POST", `/events/${eventId}/sessions`, { laps: [120800] })).status).toBe(201);
    expect(await sessionCount(user.id)).toBe(6);
  });

  it("never matches another driver's session, and another driver's event is still a 404", async () => {
    const other = await signedInUser();
    const theirs = await newEvent(other.api, "2026-03-20");
    await other.api("POST", `/events/${theirs}/sessions`, { laps: LAPS });
    const user = await signedInUser();
    const eventId = await newEvent(user.api, "2026-03-20");
    const token = await pairDevice(user.token);
    expect((await withToken(token, "POST", `/events/${eventId}/sessions`, { laps: LAPS })).status).toBe(201);
    expect((await withToken(token, "POST", `/events/${theirs}/sessions`, { laps: LAPS })).status).toBe(404);
    expect((await withToken(token, "POST", `/events/${theirs}/sessions/telemetry`, telemetry())).status).toBe(404);
  });

  it("gets its line and channels when it came with lap times only, keeping its laps", async () => {
    const user = await signedInUser();
    const eventId = await newEvent(user.api, "2026-03-20");
    const token = await pairDevice(user.token);
    const bare = await withToken(token, "POST", `/events/${eventId}/sessions`, { label: "20:31 session", laps: [LAP_MS, LAP_MS, LAP_MS] });
    expect(bare.status).toBe(201);
    const lapsBefore = await lapRows(bare.body.id);
    expect(lapsBefore.map((l) => l.device_timed)).toEqual([0, 0, 0]);

    const res = await withToken(token, "POST", `/events/${eventId}/sessions/telemetry`, telemetry());
    expect(res).toEqual({
      status: 200,
      body: {
        id: bare.body.id,
        duplicate: true,
        upgraded: true,
        laps: [LAP_MS, LAP_MS, LAP_MS],
        timing: "laps",
        channels: expect.arrayContaining(["speed"]),
        trace: true,
      },
    });
    expect(await sessionCount(user.id)).toBe(1);
    const row = await sessionRow(bare.body.id);
    expect(row.label).toBe("20:31 session");
    expect(JSON.parse(row.trace).length).toBeGreaterThan(100);
    expect(JSON.parse(row.trace_geo)).toEqual({ lat: expect.any(Number), lon: expect.any(Number) });
    expect(JSON.parse(row.channels).laps).toHaveLength(3);
    // Same lap rows, same ids; the 0018 trigger now counts them device-timed.
    const lapsAfter = await lapRows(bare.body.id);
    expect(lapsAfter.map(({ id, lap_num, time_ms }) => ({ id, lap_num, time_ms }))).toEqual(
      lapsBefore.map(({ id, lap_num, time_ms }) => ({ id, lap_num, time_ms }))
    );
    expect(lapsAfter.map((l) => l.device_timed)).toEqual([1, 1, 1]);
  });

  it("is never overwritten once it has telemetry", async () => {
    const user = await signedInUser();
    const eventId = await newEvent(user.api, "2026-03-20");
    const token = await pairDevice(user.token);
    const first = await withToken(token, "POST", `/events/${eventId}/sessions/telemetry`, telemetry());
    expect(first.status).toBe(201);
    const before = await sessionRow(first.body.id);
    const again = await withToken(token, "POST", `/events/${eventId}/sessions/telemetry`, { ...telemetry(), label: "Again" });
    expect(again).toEqual({ status: 200, body: { id: first.body.id, duplicate: true } });
    // Nor by a laps-only send of the same laps.
    expect(await withToken(token, "POST", `/events/${eventId}/sessions`, { laps: [LAP_MS, LAP_MS, LAP_MS] })).toEqual({
      status: 200,
      body: { id: first.body.id, duplicate: true },
    });
    expect(await sessionRow(first.body.id)).toEqual(before);
    expect(await sessionCount(user.id)).toBe(1);
  });
});

describe("a Settings token's events", () => {
  it("are written exactly as before: no fallback, the text untouched", async () => {
    const user = await signedInUser();
    await garage(user.api, "2018 Corvette Z06");
    const minted = await user.api("POST", "/me/tokens", { name: "Lap timer script" });
    const ev = await withToken(minted.body.token, "POST", "/events", { track_name: "VIR Full", start_date: "2026-03-20", car: DEVICE_CAR_TEXT });
    expect(ev.status).toBe(201);
    expect(await eventCar(ev.body.id)).toEqual({ vehicle_id: null, car: DEVICE_CAR_TEXT });
  });

  it("always make a new event, even on a day the driver logged", async () => {
    const user = await signedInUser();
    const mine = await user.api("POST", "/events", { track_name: "VIR Full", start_date: "2026-03-16", days: 2 });
    const minted = await user.api("POST", "/me/tokens", { name: "Lap timer script" });
    for (let i = 0; i < 2; i++) {
      const ev = await withToken(minted.body.token, "POST", "/events", { track_name: "VIR Full", start_date: "2026-03-16" });
      expect(ev.status).toBe(201);
      expect(ev.body).toEqual({ id: expect.any(Number) });
      expect(ev.body.id).not.toBe(mine.body.id);
    }
  });
});

describe("a Settings token's sessions", () => {
  it("are always new, even with the same laps, and never filled in", async () => {
    const user = await signedInUser();
    const eventId = (await user.api("POST", "/events", { track_name: "VIR Full", start_date: "2026-03-20" })).body.id;
    const minted = await user.api("POST", "/me/tokens", { name: "Lap timer script" });
    const token = minted.body.token;
    for (let i = 0; i < 2; i++) {
      const res = await withToken(token, "POST", `/events/${eventId}/sessions`, { laps: [LAP_MS, LAP_MS, LAP_MS] });
      expect(res.status).toBe(201);
      expect(res.body).toEqual({ id: expect.any(Number) });
    }
    const tel = await withToken(token, "POST", `/events/${eventId}/sessions/telemetry`, {
      samples: circleSamples(),
      laps: deviceLaps(3),
    });
    expect(tel.status).toBe(201);
    expect(tel.body.duplicate).toBeUndefined();
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM sessions WHERE event_id = ?").bind(eventId).first<{ n: number }>();
    expect(n!.n).toBe(3);
  });
});

describe("PUT /api/me/tokens/:id", () => {
  it("changes and clears a paired device's car, and the device's next event follows", async () => {
    const user = await signedInUser();
    const [z06, miata] = await garage(user.api, "2018 Corvette Z06", "Track Miata");
    const token = await pairDevice(user.token, z06);
    const id = (await user.api("GET", "/me/tokens")).body[0].id;

    const changed = await user.api("PUT", `/me/tokens/${id}`, { vehicle_id: miata });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({ id, client_id: DEVICE, vehicle_id: miata });
    expect(changed.body.token).toBeUndefined();
    const ev = await withToken(token, "POST", "/events", { track_name: "VIR Full", start_date: "2026-03-20", car: DEVICE_CAR_TEXT });
    expect(await eventCar(ev.body.id)).toEqual({ vehicle_id: miata, car: "Track Miata" });

    expect((await user.api("PUT", `/me/tokens/${id}`, { vehicle_id: null })).body.vehicle_id).toBeNull();
    expect(await tokenCar(user.api)).toBeNull();
  });

  it("404s on another driver's car or token", async () => {
    const other = await signedInUser();
    const [theirCar] = await garage(other.api, "Their car");
    await pairDevice(other.token);
    const theirToken = (await other.api("GET", "/me/tokens")).body[0].id;

    const user = await signedInUser();
    const [z06] = await garage(user.api, "2018 Corvette Z06");
    await pairDevice(user.token, z06);
    const mine = (await user.api("GET", "/me/tokens")).body[0].id;

    expect((await user.api("PUT", `/me/tokens/${mine}`, { vehicle_id: theirCar })).status).toBe(404);
    expect(await tokenCar(user.api)).toBe(z06);
    expect((await user.api("PUT", `/me/tokens/${theirToken}`, { vehicle_id: z06 })).status).toBe(404);
    expect(await tokenCar(other.api)).toBeNull();
  });

  it("refuses a Settings token and a malformed body", async () => {
    const user = await signedInUser();
    const [z06] = await garage(user.api, "2018 Corvette Z06");
    const minted = await user.api("POST", "/me/tokens", { name: "Lap timer script" });
    const res = await user.api("PUT", `/me/tokens/${minted.body.id}`, { vehicle_id: z06 });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("only a paired device has a car");

    await pairDevice(user.token);
    const paired = (await user.api("GET", "/me/tokens")).body.find((t: any) => t.client_id).id;
    for (const body of [{}, { vehicle_id: "1" }, { vehicle_id: 0 }, { vehicle_id: 1.5 }]) {
      expect((await user.api("PUT", `/me/tokens/${paired}`, body)).status, JSON.stringify(body)).toBe(400);
    }
  });

  it("isn't on the token mount", async () => {
    const user = await signedInUser();
    const token = await pairDevice(user.token);
    const id = (await user.api("GET", "/me/tokens")).body[0].id;
    expect((await withToken(token, "PUT", `/me/tokens/${id}`, { vehicle_id: null })).status).toBe(403);
  });
});
