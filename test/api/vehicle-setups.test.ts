import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createEvent, signedInProUser } from "./helpers";

// The car's own setup (NS-61): dated baselines on the vehicle, and the event
// sheets that resolve against them. Pro, like the notebook it feeds.

async function garageUser() {
  const u = await signedInProUser();
  const veh = await u.api("POST", "/vehicles", { name: "Corvette Z06" });
  return { ...u, vehicleId: veh.body.id as number };
}

const JAN = { tp_cold: { fl: 30, fr: 30, rl: 28, rr: 28 }, camber: { f: -2.5, r: -1.8 }, sway: { f: 2, r: 1 } };
const APRIL = { ...JAN, camber: { f: -3.2, r: -2.1 } };

describe("a car's baseline setup", () => {
  it("is saved per date, listed newest first on the garage, and deleted", async () => {
    const { api, vehicleId } = await garageUser();
    expect((await api("PUT", `/vehicles/${vehicleId}/setups/2026-01-10`, { data: JAN })).status).toBe(200);
    expect((await api("PUT", `/vehicles/${vehicleId}/setups/2026-04-12`, { data: APRIL, note: "  Alignment  " })).status).toBe(200);
    // The same date again replaces the entry.
    expect((await api("PUT", `/vehicles/${vehicleId}/setups/2026-01-10`, { data: { ...JAN, sway: { f: 3, r: 1 } } })).status).toBe(200);
    const car = (await api("GET", "/garage")).body.find((v: { id: number }) => v.id === vehicleId);
    expect(car.setups).toEqual([
      { effective_on: "2026-04-12", note: "Alignment", data: APRIL },
      { effective_on: "2026-01-10", note: null, data: { ...JAN, sway: { f: 3, r: 1 } } },
    ]);
    expect((await api("DELETE", `/vehicles/${vehicleId}/setups/2026-01-10`)).status).toBe(200);
    expect((await api("DELETE", `/vehicles/${vehicleId}/setups/2026-01-10`)).status).toBe(404);
    expect((await api("GET", "/garage")).body.find((v: { id: number }) => v.id === vehicleId).setups).toHaveLength(1);
  });

  it("keeps only what lives on a car", async () => {
    const { api, vehicleId } = await garageUser();
    const res = await api("PUT", `/vehicles/${vehicleId}/setups/2026-04-12`, {
      data: { ...APRIL, tp_hot: { fl: 34 }, fuel: 10, tires_id: 3, notes: "a day's note" },
    });
    expect(res.status).toBe(200);
    expect((await api("GET", "/garage")).body[0].setups[0].data).toEqual(APRIL);
  });

  it("rejects bad dates, empty and invalid sheets, and other users' cars", async () => {
    const a = await garageUser();
    const b = await signedInProUser();
    const path = `/vehicles/${a.vehicleId}/setups`;
    expect((await a.api("PUT", `${path}/April`, { data: APRIL })).status).toBe(400);
    expect((await a.api("PUT", `${path}/2026-04-12`, { data: {} })).status).toBe(400);
    expect((await a.api("PUT", `${path}/2026-04-12`, { data: { fuel: 10 } })).status).toBe(400);
    expect((await a.api("PUT", `${path}/2026-04-12`, { data: { camber: { f: 90 } } })).status).toBe(400);
    expect((await a.api("PUT", `${path}/2026-04-12`, { data: APRIL, note: "x".repeat(201) })).status).toBe(400);
    expect((await b.api("PUT", `${path}/2026-04-12`, { data: APRIL })).status).toBe(404);
    await a.api("PUT", `${path}/2026-04-12`, { data: APRIL });
    expect((await b.api("DELETE", `${path}/2026-04-12`)).status).toBe(404);
    expect((await b.api("GET", `${path}/prefill`)).status).toBe(404);
  });

  it("starts a first baseline from the car's last event sheet", async () => {
    const { api, vehicleId } = await garageUser();
    expect((await api("GET", `/vehicles/${vehicleId}/setups/prefill`)).body).toEqual({ data: null });
    const id = await createEvent(api, { start_date: "2026-03-01", car: "Corvette Z06" });
    await api("PUT", `/events/${id}/setups/1`, { ...JAN, tp_hot: { fl: 35 }, fuel: 8, notes: "cold day" });
    expect((await api("GET", `/vehicles/${vehicleId}/setups/prefill`)).body).toEqual({ data: JAN });
  });
});

describe("an event's sheets resolve against the car", () => {
  it("inherits the baseline in force on the event's date", async () => {
    const { api, vehicleId } = await garageUser();
    await api("PUT", `/vehicles/${vehicleId}/setups/2026-01-10`, { data: JAN });
    await api("PUT", `/vehicles/${vehicleId}/setups/2026-04-12`, { data: APRIL, note: "Alignment" });
    const march = await createEvent(api, { start_date: "2026-03-01", car: "Corvette Z06" });
    const may = await createEvent(api, { start_date: "2026-05-01", days: 2, car: "Corvette Z06" });
    const before = await createEvent(api, { start_date: "2025-12-01", car: "Corvette Z06" });
    const rental = await createEvent(api, { start_date: "2026-05-01", car: "Rental" });

    const m = (await api("GET", `/events/${march}`)).body;
    expect(m.setup_baseline).toEqual({ effective_on: "2026-01-10", note: null, data: JAN });
    expect(m.setups).toEqual([{ day: 1, data: JAN, inherited: true }]);

    const y = (await api("GET", `/events/${may}`)).body;
    expect(y.setup_baseline).toMatchObject({ effective_on: "2026-04-12", note: "Alignment" });
    expect(y.setups).toEqual([
      { day: 1, data: APRIL, inherited: true },
      { day: 2, data: APRIL, inherited: true },
    ]);

    // Before the first entry, and on a car that isn't in the garage: nothing.
    for (const id of [before, rental]) {
      const e = (await api("GET", `/events/${id}`)).body;
      expect(e.setup_baseline).toBeNull();
      expect(e.setups).toEqual([]);
    }
  });

  it("stores only what a day changes, and carries it to the next day", async () => {
    const { api, vehicleId, id: userId } = await garageUser();
    await api("PUT", `/vehicles/${vehicleId}/setups/2026-04-12`, { data: APRIL });
    const id = await createEvent(api, { start_date: "2026-05-01", days: 2, car: "Corvette Z06" });
    // The client sends the whole sheet it showed: the car's values, one
    // changed corner, and the day's readings.
    const day1 = { ...APRIL, tp_cold: { ...APRIL.tp_cold, rl: 27 }, tp_hot: { fl: 35 }, notes: "Rear down a psi." };
    expect((await api("PUT", `/events/${id}/setups/1`, day1)).status).toBe(200);
    const stored = await storedSetups(id, userId);
    expect(stored).toEqual([{ day: 1, data: { tp_cold: { rl: 27 }, tp_hot: { fl: 35 }, notes: "Rear down a psi." } }]);

    const e = (await api("GET", `/events/${id}`)).body;
    expect(e.setups[0]).toEqual({ day: 1, data: day1, inherited: false });
    // Day 2 inherits the changed corner, not the hot pressures or the notes.
    expect(e.setups[1]).toEqual({ day: 2, data: { ...APRIL, tp_cold: { ...APRIL.tp_cold, rl: 27 } }, inherited: true });

    // A later change on the car reaches the values the day left alone.
    await api("PUT", `/vehicles/${vehicleId}/setups/2026-04-20`, { data: { ...APRIL, camber: { f: -3.5, r: -2.1 } } });
    const after = (await api("GET", `/events/${id}`)).body;
    expect(after.setups[0].data.camber.f).toBe(-3.5);
    expect(after.setups[0].data.tp_cold.rl).toBe(27);
  });

  it("stores nothing for a sheet that matches what it inherits, and resets on delete", async () => {
    const { api, vehicleId, id: userId } = await garageUser();
    await api("PUT", `/vehicles/${vehicleId}/setups/2026-04-12`, { data: APRIL });
    const id = await createEvent(api, { start_date: "2026-05-01", car: "Corvette Z06" });
    expect((await api("PUT", `/events/${id}/setups/1`, APRIL)).status).toBe(200);
    expect(await storedSetups(id, userId)).toEqual([]);

    await api("PUT", `/events/${id}/setups/1`, { ...APRIL, sway: { f: 4, r: 1 } });
    expect((await api("GET", `/events/${id}`)).body.setups[0]).toMatchObject({ inherited: false, data: { sway: { f: 4, r: 1 } } });
    // Setting it back to the car's value removes the override again.
    await api("PUT", `/events/${id}/setups/1`, APRIL);
    expect(await storedSetups(id, userId)).toEqual([]);

    await api("PUT", `/events/${id}/setups/1`, { ...APRIL, sway: { f: 4, r: 1 } });
    expect((await api("DELETE", `/events/${id}/setups/1`)).status).toBe(200);
    expect((await api("GET", `/events/${id}`)).body.setups).toEqual([{ day: 1, data: APRIL, inherited: true }]);
  });

  it("puts an unchanged visit in the track's setup table, and a changed one as it ran", async () => {
    const { api, vehicleId } = await garageUser();
    await api("PUT", `/vehicles/${vehicleId}/setups/2026-04-12`, { data: APRIL });
    const first = await createEvent(api, { track_name: "Baseline Ring", start_date: "2026-05-01", days: 2, car: "Corvette Z06" });
    const second = await createEvent(api, { track_name: "Baseline Ring", start_date: "2026-06-01", days: 2, car: "Corvette Z06" });
    await api("PUT", `/events/${second}/setups/2`, { ...APRIL, rebound: { f: 9 } });
    const trackId = (await api("GET", `/events/${first}`)).body.track_id;
    const rows = (await api("GET", `/tracks/${trackId}/setups`)).body;
    expect(rows.map((r: { event_id: number; day: number }) => [r.event_id, r.day])).toEqual([
      [first, 1],
      [second, 2],
    ]);
    expect(rows[0].data).toEqual(APRIL);
    expect(rows[1].data).toEqual({ ...APRIL, rebound: { f: 9 } });
  });

  it("touches the car's events from the entry's date on, so cached details go stale", async () => {
    const { api, vehicleId } = await garageUser();
    const early = await createEvent(api, { start_date: "2026-03-01", car: "Corvette Z06" });
    const late = await createEvent(api, { start_date: "2026-05-01", car: "Corvette Z06" });
    const stamp = async (id: number) => (await api("GET", `/events/${id}`)).body.updated_at as number;
    const [earlyBefore, lateBefore] = [await stamp(early), await stamp(late)];
    await new Promise((r) => setTimeout(r, 5));
    await api("PUT", `/vehicles/${vehicleId}/setups/2026-04-12`, { data: APRIL });
    expect(await stamp(early)).toBe(earlyBefore);
    expect(await stamp(late)).toBeGreaterThan(lateBefore);
  });

  it("exports the car's entries and each event's resolved sheets", async () => {
    const { api, vehicleId } = await garageUser();
    await api("PUT", `/vehicles/${vehicleId}/setups/2026-04-12`, { data: APRIL, note: "Alignment" });
    const id = await createEvent(api, { start_date: "2026-05-01", car: "Corvette Z06" });
    const doc = (await api("GET", "/export/logbook.json")).body;
    expect(doc.garage.vehicles[0].setups).toEqual([
      { effective_on: "2026-04-12", note: "Alignment", data: APRIL, updated_at: expect.any(Number) },
    ]);
    const event = doc.events.find((e: { id: number }) => e.id === id);
    expect(event.setups).toEqual([{ day: 1, data: APRIL, inherited: true, updated_at: null }]);
  });
});

async function storedSetups(eventId: number, userId: number) {
  const res = await env.DB.prepare(
    "SELECT s.day, s.data FROM setups s JOIN events e ON e.id = s.event_id WHERE s.event_id = ? AND e.user_id = ? ORDER BY s.day"
  )
    .bind(eventId, userId)
    .all<{ day: number; data: string }>();
  return res.results.map((r) => ({ day: r.day, data: JSON.parse(r.data) }));
}

describe("removing a day's sheet", () => {
  it("succeeds on a day that only inherits, and 404s only for someone else's event", async () => {
    const a = await garageUser();
    const b = await signedInProUser();
    const id = await createEvent(a.api, { start_date: "2026-05-01", car: "Corvette Z06" });
    expect((await a.api("DELETE", `/events/${id}/setups/1`)).status).toBe(200);
    expect((await b.api("DELETE", `/events/${id}/setups/1`)).status).toBe(404);
  });
});
