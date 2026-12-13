import { describe, expect, it } from "vitest";
import { createEvent, signedInProUser, signedInUser } from "./helpers";
import { circleTrace, syntheticLap } from "./telemetry-fixture";

// GET /api/tracks/:id/corners (NS-59). The analysis is unit-tested in
// test/unit/corner-trends.test.js; what is asserted here is the route's own
// half: which lap stands for an event, the car filter, the gate and the 404s.

type Api = Awaited<ReturnType<typeof signedInProUser>>["api"];

// A session whose laps all carry telemetry. `slow[i]` takes that many km/h off
// every corner of lap i, so a faster lap is faster *in the corners*.
const session = (times: number[], slow: number[], extra: Record<string, unknown> = {}) => ({
  label: "Session",
  laps: times,
  channels: { v: 1, dStepM: 20, laps: times.map((t, i) => syntheticLap(i + 1, t, { slowKph: slow[i] ?? 0 })) },
  ...extra,
});

async function addEvent(api: Api, date: string, body: Record<string, unknown>, overrides: Record<string, unknown> = {}) {
  const eventId = await createEvent(api, { track_name: "Corner Ring", start_date: date, car: "Corvette C7", ...overrides });
  const res = await api("POST", `/events/${eventId}/sessions`, body);
  expect(res.status).toBe(201);
  return { eventId, sessionId: res.body.id as number };
}

async function logbook() {
  const user = await signedInProUser();
  const car = await user.api("POST", "/vehicles", { name: "Corvette C7", is_default: true });
  expect(car.status).toBe(201);
  const first = await addEvent(user.api, "2025-03-08", session([106000, 105000], [0, 12], { trace: circleTrace() }));
  const second = await addEvent(user.api, "2025-06-21", session([104000], [6]), { conditions: "wet", temp_f: 61 });
  // The fastest lap here is typed, and has no channel entry: the event is
  // stood for by its fastest lap that does.
  const third = await addEvent(user.api, "2025-09-13", session([103500, 103000], [4, 0], { trace: circleTrace() }));
  const typed = await user.api("POST", `/events/${third.eventId}/sessions`, { label: "Typed", laps: [99000] });
  expect(typed.status).toBe(201);
  // An event with no telemetry at all is absent.
  await createEvent(user.api, { track_name: "Corner Ring", start_date: "2025-10-01", car: "Corvette C7" });
  const trackId = (await user.api("GET", "/tracks")).body.find((t: any) => t.name === "Corner Ring").id as number;
  return { user, carId: car.body.id as number, trackId, first, second, third };
}

describe("GET /tracks/:id/corners", () => {
  it("returns one corner list and a visit per corner per event, oldest first", async () => {
    const { user, carId, trackId, first, second, third } = await logbook();
    const res = await user.api("GET", `/tracks/${trackId}/corners`);
    expect(res.status).toBe(200);
    const b = res.body;
    expect(Object.keys(b).sort()).toEqual(
      ["corners", "events", "excluded", "headline", "length_m", "line", "step_m", "track_id", "vehicle_id", "vehicles"].sort()
    );
    expect(b.track_id).toBe(trackId);
    expect(b.vehicle_id).toBe(carId);
    expect(b.vehicles).toEqual([{ vehicle_id: carId, name: "Corvette C7", events: 3 }]);
    expect(b.step_m).toBe(20);
    expect(b.length_m).toBe(2980);
    expect(b.excluded).toEqual([]);

    expect(b.events.map((e: any) => [e.event_id, e.start_date, e.time_ms])).toEqual([
      [first.eventId, "2025-03-08", 105000],
      [second.eventId, "2025-06-21", 104000],
      [third.eventId, "2025-09-13", 103000], // not the typed 99000
    ]);
    expect(b.events[1]).toMatchObject({ conditions: "wet", temp_f: 61, session_id: second.sessionId });
    const detail = (await user.api("GET", `/events/${third.eventId}`)).body;
    const lap = detail.sessions.flatMap((s: any) => s.laps).find((l: any) => l.time_ms === 103000);
    expect(b.events[2].lap_id).toBe(lap.id);
    expect(b.events[2].session_id).toBe(third.sessionId);

    // The fixture's three corners, on the reference lap's grid.
    expect(b.corners.map((c: any) => c.n)).toEqual([1, 2, 3]);
    expect(b.corners[0].start_m).toBeGreaterThanOrEqual(30 * 20);
    expect(b.corners[0].end_m).toBeLessThanOrEqual(44 * 20);
    for (const c of b.corners) {
      expect(c.visits).toHaveLength(3);
      for (const v of c.visits) expect(Object.keys(v).sort()).toEqual(["min_speed_kph", "time_ms"]);
      expect(c.peak_g).toBeCloseTo(1.2, 1);
    }
    // 12 km/h off, then 6 (wet), then none.
    expect(b.corners[0].visits.map((v: any) => v.min_speed_kph)).toEqual([83, 89, 95]);
    // The wet visit is in the rows and out of the figures: first dry − latest dry.
    const t1 = b.corners[0];
    expect(t1.gained_ms).toBe(t1.visits[0].time_ms - t1.visits[2].time_ms);
    expect(t1.gained_ms).toBeGreaterThan(0);
    expect(t1.best_event_id).toBe(third.eventId);
    expect(t1.left_ms).toBe(0);
    expect(b.headline.most_gained).not.toBeNull();
    expect(b.headline.most_left).toBeNull();

    // The reference lap's session line, with a distance per point.
    expect(b.line.points).toHaveLength(300);
    expect(b.line.distance_m).toHaveLength(300);
    expect(b.line.points[0]).toHaveLength(2);
    expect(b.line.distance_m[0]).toBe(0);
    expect(b.line.distance_m[299]).toBe(2980);
  });

  it("never returns a channel array", async () => {
    const { user, trackId } = await logbook();
    const text = JSON.stringify((await user.api("GET", `/tracks/${trackId}/corners`)).body);
    for (const key of ["speed", "latG", "yaw", "steering", "channels", "throttle"]) expect(text).not.toContain(`"${key}"`);
  });

  it("is one car's trend, and the car can be chosen", async () => {
    const { user, carId, trackId } = await logbook();
    const other = await user.api("POST", "/vehicles", { name: "Miata" });
    const miata = await addEvent(user.api, "2025-12-01", session([120000], [20]), { car: "Miata" });
    const unlinked = await addEvent(user.api, "2025-11-01", session([118000], [15]), { car: "A borrowed car" });

    // Default: the car of the most recent event with telemetry.
    const def = (await user.api("GET", `/tracks/${trackId}/corners`)).body;
    expect(def.vehicle_id).toBe(other.body.id);
    expect(def.vehicles).toEqual([
      { vehicle_id: other.body.id, name: "Miata", events: 1 },
      { vehicle_id: null, name: null, events: 1 },
      { vehicle_id: carId, name: "Corvette C7", events: 3 },
    ]);
    // One event is not a trend: listed, with no corners.
    expect(def.events.map((e: any) => e.event_id)).toEqual([miata.eventId]);
    expect(def.corners).toEqual([]);
    expect(def.headline).toEqual({ most_gained: null, most_left: null });

    const vette = (await user.api("GET", `/tracks/${trackId}/corners?vehicle_id=${carId}`)).body;
    expect(vette.vehicle_id).toBe(carId);
    expect(vette.events).toHaveLength(3);
    expect(vette.corners).toHaveLength(3);

    const none = (await user.api("GET", `/tracks/${trackId}/corners?vehicle_id=none`)).body;
    expect(none.vehicle_id).toBeNull();
    expect(none.events.map((e: any) => e.event_id)).toEqual([unlinked.eventId]);

    // A car with no telemetry here: that car, with nothing.
    const never = await user.api("POST", "/vehicles", { name: "Trailer queen" });
    const empty = (await user.api("GET", `/tracks/${trackId}/corners?vehicle_id=${never.body.id}`)).body;
    expect(empty).toMatchObject({ vehicle_id: never.body.id, events: [], excluded: [], corners: [], line: null, step_m: null });
    expect(empty.vehicles).toHaveLength(3);

    expect((await user.api("GET", `/tracks/${trackId}/corners?vehicle_id=abc`)).status).toBe(400);
  });

  it("answers an owned track with no telemetry with an empty trend", async () => {
    const user = await signedInProUser();
    await createEvent(user.api, { track_name: "Typed Only" });
    const trackId = (await user.api("GET", "/tracks")).body[0].id;
    const res = await user.api("GET", `/tracks/${trackId}/corners`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      track_id: trackId, vehicle_id: null, vehicles: [], step_m: null, length_m: null,
      events: [], excluded: [], corners: [], headline: { most_gained: null, most_left: null }, line: null,
    });
  });

  it("is a 404 for another user's track and for one that does not exist", async () => {
    const { trackId } = await logbook();
    const stranger = await signedInProUser();
    const res = await stranger.api("GET", `/tracks/${trackId}/corners`);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "not found" });
    expect((await stranger.api("GET", "/tracks/99999999/corners")).status).toBe(404);
  });

  it("is a 402 offer for a free account, before anything is read", async () => {
    const { trackId } = await logbook();
    const free = await signedInUser();
    const mine = await createEvent(free.api, { track_name: "Free Ring" });
    expect(mine).toBeGreaterThan(0);
    const own = (await free.api("GET", "/tracks")).body[0].id;
    for (const id of [own, trackId]) {
      const res = await free.api("GET", `/tracks/${id}/corners`);
      expect(res.status).toBe(402);
      expect(res.body).toEqual({ error: "pro required" });
    }
  });
});
