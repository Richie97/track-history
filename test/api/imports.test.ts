import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { MAX_IMPORT_EVENTS } from "../../src/lib/imports";
import { apiClient, createEvent, signedInProUser, signedInUser } from "./helpers";

// Past track days from a spreadsheet (NS-64): POST / GET / DELETE /imports.

const row = (over: Record<string, unknown> = {}) => ({ start_date: "2024-06-08", days: 2, track_name: "Road Atlanta", ...over });
const newKey = () => crypto.randomUUID();
const count = async (table: "events" | "tracks" | "event_imports", userId: number) =>
  (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?`).bind(userId).first<{ n: number }>())!.n;

describe("POST /api/imports", () => {
  it("adds every event with what the list said, on a free account", async () => {
    const { api } = await signedInUser();
    await api("POST", "/vehicles", { name: "2019 Mazda MX-5 Miata" });
    const res = await api("POST", "/imports", {
      key: newKey(),
      events: [
        row({ club: " Some Club ", run_group: "Blue", car: "2019 mazda mx-5 miata", best_time_ms: 104_200, conditions: "damp", temp_f: 61, notes: "Fun", cost_entry_cents: 45_000, cost_misc_cents: 0 }),
        row({ start_date: "2024-07-20", days: 0.5, track_name: "Club test" }),
      ],
    });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: expect.any(Number), event_count: 2 });
    const events = (await api("GET", "/events")).body;
    expect(events).toHaveLength(2);
    expect(events[1]).toMatchObject({
      start_date: "2024-06-08", days: 2, track_name: "Road Atlanta", club: "Some Club", run_group: "Blue", car: "2019 mazda mx-5 miata",
      best_time_ms: 104_200, best_ms: 104_200, conditions: "damp", temp_f: 61, notes: "Fun", cost_entry_cents: 45_000, cost_fuel_cents: null,
      cost_misc_cents: 0, cost_cents: 45_000, lap_count: 0, session_count: 0,
    });
    // The garage car by name, whatever its case, as the event form links one.
    expect(events[1].vehicle_id).toEqual(expect.any(Number));
    expect(events[0]).toMatchObject({ track_name: "Club test", days: 0.5, club: null, best_ms: null, vehicle_id: null });
    // No response says which import an event came from.
    expect(events[0]).not.toHaveProperty("import_id");
    expect((await api("GET", "/tracks")).body[0]).not.toHaveProperty("import_id");
  });

  it("finds the driver's tracks whatever the case, and makes each missing one once", async () => {
    const { api, id } = await signedInUser();
    await createEvent(api, { track_name: "Home Track" });
    await api("POST", "/imports", {
      key: newKey(),
      events: [row({ track_name: "home track" }), row({ track_name: "Club test" }), row({ track_name: "CLUB TEST", start_date: "2024-08-01" }), row({ track_name: "road atlanta" })],
    });
    const tracks = (await api("GET", "/tracks")).body as { name: string; catalog_id: number | null }[];
    expect(tracks.map((t) => t.name).sort()).toEqual(["Club test", "Home Track", "road atlanta"]);
    // A new track the catalog knows is linked to it, as POST /events links one.
    expect(tracks.find((t) => t.name === "road atlanta")!.catalog_id).toEqual(expect.any(Number));
    expect(await count("events", id)).toBe(5);
  });

  it("makes one import of the same key sent twice, one after the other or at once", async () => {
    const { api, id } = await signedInUser();
    const body = { key: newKey(), events: [row(), row({ start_date: "2024-07-08" })] };
    const first = await api("POST", "/imports", body);
    const second = await api("POST", "/imports", body);
    expect([first.status, second.status]).toEqual([201, 200]);
    expect(second.body).toEqual(first.body);
    expect(await count("events", id)).toBe(2);

    const both = { key: newKey(), events: [row({ start_date: "2025-01-04" })] };
    const [a, b] = await Promise.all([api("POST", "/imports", both), api("POST", "/imports", both)]);
    expect([a.status, b.status].every((s) => s === 200 || s === 201)).toBe(true);
    expect(a.body.id).toBe(b.body.id);
    expect(await count("events", id)).toBe(3);
  });

  it("keeps one driver's key apart from another's", async () => {
    const [a, b] = [await signedInUser(), await signedInUser()];
    const body = { key: newKey(), events: [row()] };
    expect((await a.api("POST", "/imports", body)).status).toBe(201);
    expect((await b.api("POST", "/imports", body)).status).toBe(201);
    expect(await count("events", b.id)).toBe(1);
  });

  it("writes nothing when one line is wrong, and names it", async () => {
    const { api, id } = await signedInUser();
    const bad: [Record<string, unknown>, string][] = [
      [{ start_date: "2024-02-30" }, "invalid date"],
      [{ start_date: "June 8" }, "invalid date"],
      [{ days: 0.25 }, "days must be 0.5 to 14"],
      [{ days: 15 }, "days must be 0.5 to 14"],
      [{ days: "2" }, "days must be 0.5 to 14"],
      [{ track_name: "  " }, "track required"],
      [{ track_name: "x".repeat(201) }, "invalid track"],
      [{ best_time_ms: 19_999 }, "invalid best lap"],
      [{ best_time_ms: 1_200_001 }, "invalid best lap"],
      [{ conditions: "snow" }, "invalid conditions"],
      [{ temp_f: 70.5 }, "invalid temperature"],
      [{ cost_fuel_cents: -1 }, "invalid cost"],
      [{ notes: "x".repeat(10_001) }, "notes too long"],
      [{ club: 7 }, "invalid organizer"],
    ];
    for (const [over, error] of bad) {
      const res = await api("POST", "/imports", { key: newKey(), events: [row(), row({ line: 31, ...over })] });
      expect([res.status, res.body.error], JSON.stringify(over).slice(0, 60)).toEqual([400, `line 31: ${error}`]);
    }
    // With no line given, its place in the list.
    expect((await api("POST", "/imports", { key: newKey(), events: [row(), row({ days: 0 })] })).body.error).toBe("line 2: days must be 0.5 to 14");
    expect([await count("events", id), await count("tracks", id), await count("event_imports", id)]).toEqual([0, 0, 0]);
  });

  it("refuses a body that isn't an import", async () => {
    const { api } = await signedInUser();
    for (const body of [{}, { key: newKey() }, { key: newKey(), events: [] }, { key: newKey(), events: {} }, { events: [row()] }, { key: "short", events: [row()] }, { key: newKey(), events: [null] }]) {
      expect((await api("POST", "/imports", body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await api("POST", "/imports", { key: newKey(), events: [row({ notes: "x".repeat(1_100_000) })] })).status).toBe(413);
  });

  it("takes 500 events and not 501", { timeout: 20_000 }, async () => {
    const { api, id } = await signedInUser();
    const many = (n: number) => Array.from({ length: n }, (_, i) => row({ start_date: new Date(Date.UTC(2010, 0, 1 + i * 3)).toISOString().slice(0, 10), days: 1, track_name: `Track ${i % 40}` }));
    expect((await api("POST", "/imports", { key: newKey(), events: many(MAX_IMPORT_EVENTS + 1) })).status).toBe(400);
    expect(await count("events", id)).toBe(0);
    expect((await api("POST", "/imports", { key: newKey(), events: many(MAX_IMPORT_EVENTS) })).body.event_count).toBe(500);
    expect([await count("events", id), await count("tracks", id)]).toEqual([500, 40]);
  });

  it("counts toward the driver's own bests and never ranks on a leaderboard", async () => {
    const { api } = await signedInUser();
    await api("PUT", "/me/leaderboard", { opt_in: true, share_laps: false });
    await api("POST", "/imports", { key: newKey(), events: [row({ best_time_ms: 90_000 })] });
    const [track] = (await api("GET", "/tracks")).body;
    expect(track.best_ms).toBe(90_000);
    const board = (await api("GET", `/tracks/${track.id}/leaderboard`)).body;
    expect(board.opted_in).toBe(true);
    expect(board.entries).toEqual([]);
  });

  it("needs a session, and isn't open to an API token or a coach", async () => {
    expect((await apiClient()("POST", "/imports", { key: newKey(), events: [row()] })).status).toBe(401);
    const { api, id } = await signedInUser();
    const token = (await api("POST", "/me/tokens", { name: "script" })).body.token;
    const asToken = (method: string, path: string, body?: unknown) => apiClient()(method, path, body, { Authorization: `Bearer ${token}` });
    expect((await asToken("POST", "/imports", { key: newKey(), events: [row()] })).status).toBe(403);
    expect((await asToken("GET", "/imports")).status).toBe(403);

    const [student, coach] = [await signedInProUser(), await signedInUser()];
    const invite = (await student.api("POST", "/coaching/invites")).body.url.split("/coach/")[1];
    await coach.api("POST", `/coaching/invites/${invite}/accept`);
    expect((await coach.api("GET", `/students/${student.id}/events`)).status).toBe(200);
    expect((await coach.api("GET", `/students/${student.id}/imports`)).status).toBe(404);
    expect((await coach.api("POST", `/students/${student.id}/imports`, { key: newKey(), events: [row()] })).status).toBe(404);
    expect(await count("events", id)).toBe(0);
  });
});

describe("DELETE /api/imports/:id", () => {
  it("leaves the account as it was", async () => {
    const { api, id } = await signedInUser();
    await createEvent(api, { track_name: "Road Atlanta" });
    const before = [(await api("GET", "/events")).body, (await api("GET", "/tracks")).body];
    const { body } = await api("POST", "/imports", { key: newKey(), events: [row(), row({ track_name: "Club test", start_date: "2023-06-08" })] });
    const undo = await api("DELETE", `/imports/${body.id}`);
    expect([undo.status, undo.body]).toEqual([200, { deleted: 2, kept: 0 }]);
    expect([(await api("GET", "/events")).body, (await api("GET", "/tracks")).body]).toEqual(before);
    expect((await api("GET", "/imports")).body).toEqual([]);
    expect(await count("event_imports", id)).toBe(0);
    expect((await api("DELETE", `/imports/${body.id}`)).status).toBe(404);
  });

  it("keeps an event that gained a session or a setup sheet, and a track that is still used", async () => {
    const { api } = await signedInProUser();
    const { body } = await api("POST", "/imports", {
      key: newKey(),
      events: [row({ track_name: "A" }), row({ track_name: "B" }), row({ track_name: "C" }), row({ track_name: "D" })],
    });
    const byTrack = Object.fromEntries((await api("GET", "/events")).body.map((e: { track_name: string; id: number }) => [e.track_name, e.id]));
    await api("POST", `/events/${byTrack.A}/sessions`, { label: "Session 1", laps: [100_000] });
    expect((await api("PUT", `/events/${byTrack.B}/setups/1`, { fuel: 10 })).status).toBe(200);
    await createEvent(api, { track_name: "C", start_date: "2025-05-05" });
    // Something typed on an event isn't a reason to keep it.
    await api("PUT", `/events/${byTrack.D}`, { notes: "typed later" });

    expect((await api("GET", "/imports")).body).toEqual([{ id: body.id, event_count: 4, remaining: 4, kept: 2, created_at: expect.any(Number) }]);
    expect((await api("DELETE", `/imports/${body.id}`)).body).toEqual({ deleted: 2, kept: 2 });
    expect((await api("GET", "/events")).body.map((e: { track_name: string }) => e.track_name).sort()).toEqual(["A", "B", "C"]);
    expect((await api("GET", "/tracks")).body.map((t: { name: string }) => t.name)).toEqual(["A", "B", "C"]);
    // What stayed belongs to no import now.
    expect((await api("GET", "/imports")).body).toEqual([]);
  });

  it("never touches a track the driver had before, even when it is left empty", async () => {
    const { api } = await signedInUser();
    await api("POST", "/tracks", { name: "Road Atlanta" });
    const { body } = await api("POST", "/imports", { key: newKey(), events: [row()] });
    await api("DELETE", `/imports/${body.id}`);
    expect((await api("GET", "/tracks")).body.map((t: { name: string }) => t.name)).toEqual(["Road Atlanta"]);
  });

  it("is a 404 for another driver's import", async () => {
    const [a, b] = [await signedInUser(), await signedInUser()];
    const { body } = await a.api("POST", "/imports", { key: newKey(), events: [row()] });
    expect((await b.api("GET", "/imports")).body).toEqual([]);
    expect((await b.api("DELETE", `/imports/${body.id}`)).status).toBe(404);
    expect(await count("events", a.id)).toBe(1);
  });
});
