import { describe, expect, it } from "vitest";
import { MAX_FIT_SESSIONS } from "../../src/lib/steering";
import { createEvent, signedInProUser } from "./helpers";

// The garage logbook: consumable parts + wear, per-event-day setup sheets,
// and the event → vehicle link they hang off.
//
// Everything here except the vehicle list is Pro since phase D, so the users
// are entitled ones — including the second user in the ownership cases, who
// would otherwise meet the 402 before the 404 those tests are about.

async function garageUser() {
  const u = await signedInProUser();
  const veh = await u.api("POST", "/vehicles", { name: "Corvette Z06" });
  return { ...u, vehicleId: veh.body.id as number };
}

const PAST = "2026-05-01"; // fixed past date (tests run "today")

describe("event ↔ vehicle link", () => {
  it("matches the car text to a garage vehicle case-insensitively", async () => {
    const { api, vehicleId } = await garageUser();
    const id = await createEvent(api, { car: "corvette z06" });
    const e = (await api("GET", `/events/${id}`)).body;
    expect(e.vehicle_id).toBe(vehicleId);
  });

  it("clears the link when the car no longer names a garage vehicle", async () => {
    const { api, vehicleId } = await garageUser();
    const id = await createEvent(api, { car: "Corvette Z06" });
    await api("PUT", `/events/${id}`, { car: "Rental Miata" });
    const e = (await api("GET", `/events/${id}`)).body;
    expect(e.vehicle_id).toBeNull();
    expect(e.car).toBe("Rental Miata");
    expect(vehicleId).toBeTypeOf("number");
  });

  it("never links across users", async () => {
    const a = await garageUser();
    const b = await signedInProUser();
    const id = await createEvent(b.api, { car: "Corvette Z06" });
    expect((await b.api("GET", `/events/${id}`)).body.vehicle_id).toBeNull();
  });
});

describe("adding a car links the events logged before it", () => {
  it("claims every unlinked event whose car text names it, trimmed and case-insensitive", async () => {
    const { api } = await signedInProUser();
    const a = await createEvent(api, { car: "NA Miata" });
    const b = await createEvent(api, { car: "  na miata " });
    const other = await createEvent(api, { car: "Rental Civic" });
    const none = await createEvent(api);
    const veh = await api("POST", "/vehicles", { name: "NA Miata" });
    expect(veh.status).toBe(201);
    expect(veh.body.name).toBe("NA Miata");
    for (const id of [a, b]) expect((await api("GET", `/events/${id}`)).body.vehicle_id).toBe(veh.body.id);
    for (const id of [other, none]) expect((await api("GET", `/events/${id}`)).body.vehicle_id).toBeNull();
    // The car text itself is left as each event spelled it.
    expect((await api("GET", `/events/${b}`)).body.car).toBe("  na miata ");
  });

  it("leaves an event already linked to another car alone", async () => {
    const { api } = await signedInProUser();
    const first = await api("POST", "/vehicles", { name: "Miata" });
    const id = await createEvent(api, { car: "Miata" });
    // A second car can't share the name, so a collision changes nothing.
    expect((await api("POST", "/vehicles", { name: "Miata" })).status).toBe(409);
    expect((await api("GET", `/events/${id}`)).body.vehicle_id).toBe(first.body.id);
  });

  it("never claims another user's events", async () => {
    const a = await signedInProUser();
    const b = await signedInProUser();
    const id = await createEvent(b.api, { car: "Corvette Z06" });
    await a.api("POST", "/vehicles", { name: "Corvette Z06" });
    expect((await b.api("GET", `/events/${id}`)).body.vehicle_id).toBeNull();
  });
});

describe("renaming a car", () => {
  it("carries its events' car text with it, so a later event edit keeps the link", async () => {
    const { api, vehicleId } = await garageUser();
    const id = await createEvent(api, { car: "corvette z06" });
    expect((await api("PUT", `/vehicles/${vehicleId}`, { name: "Z06" })).status).toBe(200);
    const e = (await api("GET", `/events/${id}`)).body;
    expect(e.car).toBe("Z06");
    expect(e.vehicle_id).toBe(vehicleId);
    // The event form sends the car back on every save, which re-matches.
    await api("PUT", `/events/${id}`, { car: e.car, notes: "dry" });
    expect((await api("GET", `/events/${id}`)).body.vehicle_id).toBe(vehicleId);
  });

  it("claims unlinked events that already use the new name", async () => {
    const { api, vehicleId } = await garageUser();
    const id = await createEvent(api, { car: "Z06" });
    expect((await api("GET", `/events/${id}`)).body.vehicle_id).toBeNull();
    await api("PUT", `/vehicles/${vehicleId}`, { name: "Z06" });
    expect((await api("GET", `/events/${id}`)).body.vehicle_id).toBe(vehicleId);
  });

  it("changes nothing when the new name collides with another car", async () => {
    const { api, vehicleId } = await garageUser();
    await api("POST", "/vehicles", { name: "Miata" });
    const id = await createEvent(api, { car: "Corvette Z06" });
    expect((await api("PUT", `/vehicles/${vehicleId}`, { name: "Miata" })).status).toBe(409);
    const e = (await api("GET", `/events/${id}`)).body;
    expect(e.car).toBe("Corvette Z06");
    expect(e.vehicle_id).toBe(vehicleId);
  });

  it("leaves events alone on an edit that isn't a rename", async () => {
    const { api, vehicleId } = await garageUser();
    const id = await createEvent(api, { car: "corvette z06" });
    await api("PUT", `/vehicles/${vehicleId}`, { notes: "new pads" });
    expect((await api("GET", `/events/${id}`)).body.car).toBe("corvette z06");
  });
});

describe("event track_hours and computed hours", () => {
  it("defaults hours to 1h15m per day and accepts an override", async () => {
    const { api } = await signedInProUser();
    const id = await createEvent(api, { start_date: PAST, days: 2 });
    expect((await api("GET", `/events/${id}`)).body.hours).toBe(2.5);
    await api("PUT", `/events/${id}`, { track_hours: 5.5 });
    expect((await api("GET", `/events/${id}`)).body.hours).toBe(5.5);
  });

  it("rejects implausible overrides", async () => {
    const { api } = await signedInProUser();
    const id = await createEvent(api);
    expect((await api("PUT", `/events/${id}`, { track_hours: -1 })).status).toBe(400);
    expect((await api("PUT", `/events/${id}`, { track_hours: 500 })).status).toBe(400);
    expect((await api("PUT", `/events/${id}`, { track_hours: "3h" })).status).toBe(400);
  });
});

describe("vehicle spend (#147)", () => {
  it("sums the car's past events' costs and every part ever fitted, zero when nothing was entered", async () => {
    const { api, vehicleId } = await garageUser();
    let [v] = (await api("GET", "/garage")).body;
    expect(v.event_cost_cents).toBe(0);
    expect(v.parts_cost_cents).toBe(0);

    await createEvent(api, { car: "Corvette Z06", start_date: PAST, cost_entry_cents: 45_000, cost_fuel_cents: 8_000 });
    await createEvent(api, { car: "Corvette Z06", start_date: "2026-06-01", cost_entry_cents: 40_000 });
    // Upcoming, so not spent yet — same rule as the hours; and a costed event
    // on a car the garage doesn't know stays off every car.
    await createEvent(api, { car: "Corvette Z06", start_date: "2099-01-01", cost_entry_cents: 99_999 });
    await createEvent(api, { car: "Rental Miata", start_date: PAST, cost_entry_cents: 50_000 });
    const pads = await api("POST", `/vehicles/${vehicleId}/parts`, {
      kind: "pads_front", name: "DTC-60", installed_on: PAST, retired_on: "2026-06-02", cost_cents: 32_000,
    });
    await api("POST", `/vehicles/${vehicleId}/parts`, { kind: "tires", name: "RE-71RS", installed_on: PAST, cost_cents: 120_000 });
    expect(pads.status).toBe(201);

    [v] = (await api("GET", "/garage")).body;
    expect(v.event_cost_cents).toBe(93_000);
    expect(v.parts_cost_cents).toBe(152_000);
  });
});

describe("parts CRUD", () => {
  it("creates, lists via /garage, updates and deletes a part", async () => {
    const { api, vehicleId } = await garageUser();
    const created = await api("POST", `/vehicles/${vehicleId}/parts`, {
      kind: "pads_front",
      name: "Hawk DTC-60",
      installed_on: "2026-01-15",
      cost_cents: 38900,
      wear_limit: 3,
    });
    expect(created.status).toBe(201);

    const garage = (await api("GET", "/garage")).body;
    expect(garage).toHaveLength(1);
    const part = garage[0].parts[0];
    expect(part.name).toBe("Hawk DTC-60");
    expect(part.wear).toMatchObject({ hours: 0, events: 0 });

    expect((await api("PUT", `/parts/${part.id}`, { retired_on: "2026-06-01" })).status).toBe(200);
    expect((await api("DELETE", `/parts/${part.id}`)).status).toBe(200);
    expect((await api("GET", "/garage")).body[0].parts).toHaveLength(0);
  });

  it("validates kind, name and dates", async () => {
    const { api, vehicleId } = await garageUser();
    const post = (body: any) => api("POST", `/vehicles/${vehicleId}/parts`, body);
    expect((await post({ kind: "wing", name: "X", installed_on: PAST })).status).toBe(400);
    expect((await post({ kind: "wheels", name: "Apex EC-7", size: "19x10 ET40", installed_on: PAST })).status).toBe(201);
    expect((await post({ kind: "tires", name: "  ", installed_on: PAST })).status).toBe(400);
    expect((await post({ kind: "tires", name: "RE-71RS", installed_on: "soon" })).status).toBe(400);
    expect((await post({ kind: "tires", name: "RE-71RS", installed_on: PAST, cost_cents: -5 })).status).toBe(400);
  });

  it("isolates parts between users", async () => {
    const a = await garageUser();
    const b = await signedInProUser();
    await a.api("POST", `/vehicles/${a.vehicleId}/parts`, {
      kind: "tires",
      name: "Private Tires",
      installed_on: PAST,
    });
    const partId = (await a.api("GET", "/garage")).body[0].parts[0].id;
    expect((await b.api("GET", "/garage")).body).toHaveLength(0);
    expect((await b.api("PUT", `/parts/${partId}`, { name: "stolen" })).status).toBe(404);
    expect((await b.api("DELETE", `/parts/${partId}`)).status).toBe(404);
    expect((await b.api("POST", `/vehicles/${a.vehicleId}/parts`, { kind: "oil", name: "X", installed_on: PAST })).status).toBe(404);
    expect((await b.api("POST", `/parts/${partId}/measurements`, { measured_on: PAST, value: 5 })).status).toBe(404);
  });
});

describe("wear accrual & measurements", () => {
  it("accrues hours from the vehicle's past events inside the service window", async () => {
    const { api, vehicleId } = await garageUser();
    await createEvent(api, { start_date: "2026-02-14", days: 2, car: "Corvette Z06" });
    await createEvent(api, { start_date: "2026-04-18", days: 1, car: "Corvette Z06", track_hours: 3 });
    await createEvent(api, { start_date: "2099-01-01", days: 2, car: "Corvette Z06" }); // upcoming — no wear
    await api("POST", `/vehicles/${vehicleId}/parts`, {
      kind: "pads_front",
      name: "DTC-70",
      installed_on: "2026-01-15",
      expected_hours: 10,
    });
    const part = (await api("GET", "/garage")).body[0].parts[0];
    expect(part.wear.hours).toBe(5.5); // 2 days × 1.25 + 3
    expect(part.wear.events).toBe(2);
    expect(part.wear.source).toBe("expected");
    expect(part.wear.remaining_hours).toBe(4.5);
  });

  it("switches to a measured projection with two measurements", async () => {
    const { api, vehicleId } = await garageUser();
    await createEvent(api, { start_date: "2026-02-14", days: 2, car: "Corvette Z06" });
    await createEvent(api, { start_date: "2026-04-18", days: 2, car: "Corvette Z06" });
    await api("POST", `/vehicles/${vehicleId}/parts`, {
      kind: "pads_front",
      name: "DTC-70",
      installed_on: "2026-01-15",
      wear_limit: 3,
    });
    const partId = (await api("GET", "/garage")).body[0].parts[0].id;
    expect(
      (await api("POST", `/parts/${partId}/measurements`, { measured_on: "2026-02-20", value: 16, unit: "mm" })).status
    ).toBe(201);
    await api("POST", `/parts/${partId}/measurements`, { measured_on: "2026-04-20", value: 12, unit: "mm" });
    const part = (await api("GET", "/garage")).body[0].parts[0];
    expect(part.wear.source).toBe("measured");
    expect(part.wear.wear_per_hour).toBeCloseTo(1.6); // 4mm over 2.5h
    expect(part.wear.remaining_hours).toBe(5.6); // (12-3)/1.6, to 1dp
    expect(part.measurements).toHaveLength(2);
  });

  it("defaults a new part's expected life from retired lifecycles of the same kind", async () => {
    const { api, vehicleId } = await garageUser();
    await createEvent(api, { start_date: "2026-02-14", days: 2, car: "Corvette Z06" });
    await createEvent(api, { start_date: "2026-04-18", days: 2, car: "Corvette Z06" });
    await api("POST", `/vehicles/${vehicleId}/parts`, {
      kind: "pads_front",
      name: "DTC-60",
      installed_on: "2026-01-01",
      retired_on: "2026-06-01", // lived through both events → 5h
    });
    await api("POST", `/vehicles/${vehicleId}/parts`, {
      kind: "pads_front",
      name: "DTC-70",
      installed_on: "2026-06-02",
    });
    const parts = (await api("GET", "/garage")).body[0].parts;
    const fresh = parts.find((p: any) => p.name === "DTC-70");
    expect(fresh.expected_hours).toBe(5);
  });

  it("validates and deletes measurements", async () => {
    const { api, vehicleId } = await garageUser();
    await api("POST", `/vehicles/${vehicleId}/parts`, { kind: "tires", name: "RE-71RS", installed_on: PAST });
    const partId = (await api("GET", "/garage")).body[0].parts[0].id;
    expect((await api("POST", `/parts/${partId}/measurements`, { measured_on: "later", value: 5 })).status).toBe(400);
    expect((await api("POST", `/parts/${partId}/measurements`, { measured_on: PAST, value: -1 })).status).toBe(400);
    const m = await api("POST", `/parts/${partId}/measurements`, { measured_on: PAST, value: 6, unit: "32nds" });
    expect((await api("DELETE", `/parts/${partId}/measurements/${m.body.id}`)).status).toBe(200);
    expect((await api("GET", "/garage")).body[0].parts[0].measurements).toHaveLength(0);
  });
});

describe("part refresh", () => {
  const addPads = (api: any, vehicleId: number, extra: Record<string, unknown> = {}) =>
    api("POST", `/vehicles/${vehicleId}/parts`, {
      kind: "pads_front",
      name: "DTC-70",
      installed_on: "2026-01-15",
      cost_cents: 38900,
      wear_limit: 3,
      notes: "with shims",
      ...extra,
    });

  it("retires the old part and installs a same-spec successor with hours reset", async () => {
    const { api, vehicleId } = await garageUser();
    await createEvent(api, { start_date: "2026-02-14", days: 2, car: "Corvette Z06" }); // 2.5h
    await addPads(api, vehicleId);
    const oldId = (await api("GET", "/garage")).body[0].parts[0].id;

    const res = await api("POST", `/parts/${oldId}/refresh`, { installed_on: "2026-05-01" });
    expect(res.status).toBe(201);
    expect(res.body.retired_id).toBe(oldId);

    const parts = (await api("GET", "/garage")).body[0].parts;
    expect(parts).toHaveLength(2);
    const retired = parts.find((p: any) => p.id === oldId);
    const fresh = parts.find((p: any) => p.id === res.body.id);
    expect(retired.retired_on).toBe("2026-05-01");
    expect(fresh).toMatchObject({
      kind: "pads_front",
      name: "DTC-70",
      installed_on: "2026-05-01",
      retired_on: null,
      cost_cents: 38900,
      wear_limit: 3,
      notes: "with shims",
    });
    expect(fresh.wear.hours).toBe(0);
    expect(fresh.measurements).toHaveLength(0);
    // Expected life self-calibrates from the just-retired lifecycle (2.5h).
    expect(fresh.expected_hours).toBe(2.5);
  });

  it("defaults the swap date to today and accepts a new cost", async () => {
    const { api, vehicleId } = await garageUser();
    await addPads(api, vehicleId);
    const oldId = (await api("GET", "/garage")).body[0].parts[0].id;
    const res = await api("POST", `/parts/${oldId}/refresh`, { cost_cents: 42000 });
    expect(res.status).toBe(201);
    const today = new Date().toISOString().slice(0, 10);
    const parts = (await api("GET", "/garage")).body[0].parts;
    expect(parts.find((p: any) => p.id === oldId).retired_on).toBe(today);
    const fresh = parts.find((p: any) => p.id === res.body.id);
    expect(fresh.installed_on).toBe(today);
    expect(fresh.cost_cents).toBe(42000);
    // No driven lifecycle to average → keeps the old part's (null) expected life.
    expect(fresh.expected_hours).toBeNull();
  });

  it("rejects bad swap dates and foreign parts, and refreshes a retired part into a new set", async () => {
    const a = await garageUser();
    const b = await signedInProUser();
    await addPads(a.api, a.vehicleId, { installed_on: PAST });
    const partId = (await a.api("GET", "/garage")).body[0].parts[0].id;
    expect((await b.api("POST", `/parts/${partId}/refresh`)).status).toBe(404);
    expect((await a.api("POST", `/parts/${partId}/refresh`, { installed_on: "soon" })).status).toBe(400);
    // Swap date before the part was even installed makes a negative window.
    expect((await a.api("POST", `/parts/${partId}/refresh`, { installed_on: "2026-04-01" })).status).toBe(400);
    // A retired part is "buy another set of those" (part-mounts.test.ts has
    // the details): a successor, and the retired row left as it was.
    await a.api("PUT", `/parts/${partId}`, { retired_on: "2026-06-01" });
    expect((await a.api("POST", `/parts/${partId}/refresh`)).status).toBe(201);
    expect((await a.api("GET", "/garage")).body[0].parts.find((p: { id: number }) => p.id === partId).retired_on).toBe("2026-06-01");
  });
});

describe("setup sheets", () => {
  const SHEET = { tp_cold: { fl: 31, fr: 31, rl: 30, rr: 30 }, camber: { f: -2.5, r: -2 }, notes: "baseline" };

  it("upserts, returns in event detail, and deletes", async () => {
    const { api } = await signedInProUser();
    const id = await createEvent(api, { days: 2 });
    expect((await api("PUT", `/events/${id}/setups/1`, SHEET)).status).toBe(200);
    expect((await api("PUT", `/events/${id}/setups/1`, { ...SHEET, camber: { f: -3.2, r: -2 } })).status).toBe(200);
    const e = (await api("GET", `/events/${id}`)).body;
    // Day 1 is the sheet; day 2 has none of its own and inherits what carries
    // (NS-61) — everything but the day's notes.
    expect(e.setups).toHaveLength(2);
    expect(e.setups[0]).toMatchObject({ day: 1, inherited: false });
    expect(e.setups[0].data.camber.f).toBe(-3.2);
    expect(e.setups[1]).toEqual({ day: 2, inherited: true, data: { tp_cold: SHEET.tp_cold, camber: { f: -3.2, r: -2 } } });
    expect(e.setup_baseline).toBeNull();
    expect((await api("DELETE", `/events/${id}/setups/1`)).status).toBe(200);
    expect((await api("GET", `/events/${id}`)).body.setups).toHaveLength(0);
  });

  it("rejects invalid sheets, days, and foreign events", async () => {
    const a = await signedInProUser();
    const b = await signedInProUser();
    const id = await createEvent(a.api);
    expect((await a.api("PUT", `/events/${id}/setups/0`, SHEET)).status).toBe(400);
    expect((await a.api("PUT", `/events/${id}/setups/1`, { tp_cold: { fl: 900 } })).status).toBe(400);
    expect((await a.api("PUT", `/events/${id}/setups/1`, {})).status).toBe(400);
    expect((await b.api("PUT", `/events/${id}/setups/1`, SHEET)).status).toBe(404);
    expect((await b.api("DELETE", `/events/${id}/setups/1`)).status).toBe(404);
  });

  it("prefills from the previous day, then from the vehicle's last event", async () => {
    const { api } = await garageUser();
    const first = await createEvent(api, { start_date: "2026-04-18", days: 2, car: "Corvette Z06" });
    await api("PUT", `/events/${first}/setups/2`, SHEET);
    // Same event, later day → what the previous day carries: its values, not
    // its notes.
    const sameEvent = (await api("GET", `/events/${first}/setups/prefill?day=3`)).body;
    expect(sameEvent.data).toEqual({ tp_cold: SHEET.tp_cold, camber: SHEET.camber });
    // Next event on the same vehicle → that event's latest sheet.
    const next = await createEvent(api, { start_date: "2026-06-13", days: 2, car: "Corvette Z06" });
    const crossEvent = (await api("GET", `/events/${next}/setups/prefill?day=1`)).body;
    expect(crossEvent.data.camber).toEqual({ f: -2.5, r: -2 });
    // No vehicle link → nothing to prefill from.
    const unlinked = await createEvent(api, { start_date: "2026-06-20", car: "Rental" });
    expect((await api("GET", `/events/${unlinked}/setups/prefill?day=1`)).body.data).toBeNull();
  });

  it("lists sheets with outcome stats per track", async () => {
    const { api } = await garageUser();
    const id = await createEvent(api, {
      track_name: "Setup Ring",
      start_date: "2026-04-18",
      best_time_ms: 128600,
      car: "Corvette Z06",
    });
    await api("PUT", `/events/${id}/setups/1`, SHEET);
    const trackId = (await api("GET", `/events/${id}`)).body.track_id;
    const rows = (await api("GET", `/tracks/${trackId}/setups`)).body;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ event_id: id, day: 1, best_ms: 128600 });
    expect(rows[0].data.notes).toBe("baseline");
  });
});

describe("share privacy", () => {
  it("keeps garage linkage and setups out of the public payload", async () => {
    const { api } = await garageUser();
    const id = await createEvent(api, { car: "Corvette Z06", track_hours: 5 });
    await api("PUT", `/events/${id}/setups/1`, { fuel: 12, notes: "secret damper settings" });
    await api("PUT", "/share", { slug: "garage-privacy" });
    const pub = await api("GET", "/share/garage-privacy");
    expect(pub.status).toBe(200);
    const json = JSON.stringify(pub.body);
    expect(json).not.toContain("vehicle_id");
    expect(json).not.toContain("track_hours");
    expect(json).not.toContain("secret damper settings");
    expect(json).not.toContain("setup");
  });
});

describe("GET /vehicles/:id/steering-fit (#223)", () => {
  // A lap generated from the bicycle model — yaw = v·(δ/R) / (L·(1 + K·v²)) —
  // with a known ratio, wheelbase and understeer gradient.
  const R = 16.25, L = 2.71, KUS = 0.0014, N = 24;
  const bicycleLap = (ratio = R) => {
    const speed: number[] = [], steering: number[] = [], yaw: number[] = [];
    for (let k = 0; k < N; k++) {
      const kph = 60 + ((175 - 60) * k) / (N - 1);
      const v = kph / 3.6;
      const deg = (15 + (k % 5) * 10) * (k % 2 ? -1 : 1);
      speed.push(kph);
      steering.push(deg);
      yaw.push((v * (deg / ratio)) / (L * (1 + KUS * v * v)));
    }
    return { n: 1, timeMs: 100_000, speed, steering, yaw };
  };
  const channelSession = (label: string, lap = bicycleLap()) => ({
    label,
    laps: [lap.timeMs],
    channels: { dStepM: 20, laps: [lap] },
  });

  it("fits the car's channel-carrying sessions, newest first, and skips what doesn't fit", async () => {
    const { api, vehicleId } = await garageUser();
    const older = await createEvent(api, { car: "Corvette Z06", start_date: "2026-04-01" });
    const newer = await createEvent(api, { car: "Corvette Z06", start_date: "2026-06-01" });
    const s1 = await api("POST", `/events/${older}/sessions`, channelSession("Older"));
    const s2 = await api("POST", `/events/${newer}/sessions`, channelSession("Newer", bicycleLap(12)));
    // No yaw: nothing to fit — present in the read, absent from the answer.
    const lapNoYaw = bicycleLap();
    await api("POST", `/events/${newer}/sessions`, {
      label: "Recorded",
      laps: [99_000],
      channels: { dStepM: 20, laps: [{ n: 1, timeMs: 99_000, speed: lapNoYaw.speed, steering: lapNoYaw.steering }] },
    });
    // A plain hand-entered session has no channels at all.
    await api("POST", `/events/${newer}/sessions`, { label: "Typed", laps: [101_000] });

    const res = await api("GET", `/vehicles/${vehicleId}/steering-fit`);
    expect(res.status).toBe(200);
    expect(res.body.fits.map((f: any) => f.session_id)).toEqual([s2.body.id, s1.body.id]);
    const [newest, oldest] = res.body.fits;
    expect(newest.event_id).toBe(newer);
    expect(newest.start_date).toBe("2026-06-01");
    expect(newest.samples).toBe(N);
    // The arithmetic is pinned by the unit tests; here the numbers pass through
    // `sanitizeChannels`, which rounds the stored yaw and steering to a tenth.
    expect(newest.gain0).toBeCloseTo(1 / (12 * L), 4);
    expect(newest.K).toBeCloseTo(KUS, 4);
    expect(newest.r2).toBeCloseTo(1, 3);
    expect(oldest.gain0).toBeCloseTo(1 / (R * L), 4);
    // The shape the clients decode: ids, the date, and the four fit numbers.
    expect(Object.keys(newest).sort()).toEqual(["K", "event_id", "gain0", "r2", "samples", "session_id", "start_date"]);
  });

  it("answers an empty list for a car with nothing to measure", async () => {
    const { api, vehicleId } = await garageUser();
    await createEvent(api, { car: "Corvette Z06" });
    expect((await api("GET", `/vehicles/${vehicleId}/steering-fit`)).body).toEqual({ fits: [] });
  });

  it("reads only the most recent MAX_FIT_SESSIONS sessions", async () => {
    const { api, vehicleId } = await garageUser();
    const eventId = await createEvent(api, { car: "Corvette Z06" });
    const ids: number[] = [];
    for (let i = 0; i < MAX_FIT_SESSIONS + 2; i++) {
      ids.push((await api("POST", `/events/${eventId}/sessions`, channelSession(`S${i}`))).body.id);
    }
    const res = await api("GET", `/vehicles/${vehicleId}/steering-fit`);
    expect(res.body.fits).toHaveLength(MAX_FIT_SESSIONS);
    // Newest first, so the two oldest are the ones left out.
    expect(res.body.fits.map((f: any) => f.session_id)).toEqual(ids.slice(2).reverse());
  });

  it("never reads another user's car or another user's sessions", async () => {
    const a = await garageUser();
    const b = await garageUser();
    // b's event names a car of the same name — its own — so a's link never fires.
    const bEvent = await createEvent(b.api, { car: "Corvette Z06" });
    await b.api("POST", `/events/${bEvent}/sessions`, channelSession("B"));
    expect((await a.api("GET", `/vehicles/${b.vehicleId}/steering-fit`)).status).toBe(404);
    expect((await a.api("GET", `/vehicles/${a.vehicleId}/steering-fit`)).body).toEqual({ fits: [] });
    expect((await b.api("GET", `/vehicles/${b.vehicleId}/steering-fit`)).body.fits).toHaveLength(1);
  });
});

describe("handing unmatched events to a garage car", () => {
  it("links the events that spell the car another way and renames them", async () => {
    const { api, vehicleId } = await garageUser();
    const a = await createEvent(api, { start_date: "2026-03-01", car: "2018 Chevrolet Corvette Z06" });
    const b = await createEvent(api, { start_date: "2026-04-01", car: "  2018 chevrolet corvette z06 " });
    const other = await createEvent(api, { start_date: "2026-05-01", car: "BMW M2 Comp" });
    expect((await api("POST", `/vehicles/${vehicleId}/claim`, { car: "2018 Chevrolet Corvette Z06" })).body).toEqual({ ok: true });
    for (const id of [a, b]) {
      const e = (await api("GET", `/events/${id}`)).body;
      expect(e.vehicle_id).toBe(vehicleId);
      expect(e.car).toBe("Corvette Z06");
    }
    const left = (await api("GET", `/events/${other}`)).body;
    expect(left.vehicle_id).toBeNull();
    expect(left.car).toBe("BMW M2 Comp");
    // The link survives the next save of the event, which re-matches by name.
    await api("PUT", `/events/${a}`, { car: "Corvette Z06", notes: "edited" });
    expect((await api("GET", `/events/${a}`)).body.vehicle_id).toBe(vehicleId);
  });

  it("leaves events already on another car alone", async () => {
    const { api, vehicleId } = await garageUser();
    const m2 = (await api("POST", "/vehicles", { name: "BMW M2 Comp" })).body.id;
    const id = await createEvent(api, { car: "BMW M2 Comp" });
    await api("POST", `/vehicles/${vehicleId}/claim`, { car: "BMW M2 Comp" });
    const e = (await api("GET", `/events/${id}`)).body;
    expect(e.vehicle_id).toBe(m2);
    expect(e.car).toBe("BMW M2 Comp");
  });

  it("needs a car name, and 404s for another user's car without touching their events", async () => {
    const a = await garageUser();
    const b = await signedInProUser();
    const mine = await createEvent(b.api, { car: "Track Rat" });
    expect((await a.api("POST", `/vehicles/${a.vehicleId}/claim`, {})).status).toBe(400);
    expect((await a.api("POST", `/vehicles/${a.vehicleId}/claim`, { car: "  " })).status).toBe(400);
    expect((await b.api("POST", `/vehicles/${a.vehicleId}/claim`, { car: "Track Rat" })).status).toBe(404);
    const e = (await b.api("GET", `/events/${mine}`)).body;
    expect(e.vehicle_id).toBeNull();
    expect(e.car).toBe("Track Rat");
  });
});
