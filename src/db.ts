// Data access helpers. All take (db, userId, ...) explicitly so ownership
// scoping is visible at every call site and the functions are testable
// without a Hono context.
//
// D1 pays a network round trip per statement, so helpers that back a single
// endpoint expose prepared *statements* (…Stmt) where useful — routes combine
// them with db.batch() into one round trip instead of awaiting each in turn.

import type { EventCosts } from "./lib/costs";
import type { SetupSheet } from "./lib/validate";
import { type SetupRow, carrySetup, resolveSetups } from "./lib/setups";
import { CLEAN_FACTOR, type ComputedEvent, type EventRow, withComputed } from "./lib/stats";

// The session-conditions aggregates (#191) are MIN/MAX rather than an average
// for two reasons. The laps LEFT JOIN repeats a session's row once per lap, so
// AVG(s.ambient_c) would silently weight each session by how many laps it ran,
// while MIN and MAX are duplicate-proof. And a day that started at 15 °C and
// finished at 32 °C is precisely the confounder the band exists to show, so the
// honest event-level figure is the range, not a number that hides it.
// `elevation_m` is a per-recording max−min altitude, so its event figure is the
// largest one seen — the track's elevation change, not a sum.
//
// Event rows with lap aggregates, computed in a single pass: LEFT JOINs plus
// GROUP BY read each session and lap once, where the correlated-subquery
// version rescanned an event's laps once per aggregate. `where` must filter on
// e.* columns; `orderBy` lands after the GROUP BY.
//
// Consistency is computed over *clean* laps — within CLEAN_FACTOR of their own
// session's best (NS-42) — so each lap needs its session's best. That comes
// from the `sb` CTE, which is scoped to the caller's events through `ev`: a
// derived table over the whole laps table would scan every user's laps, and a
// correlated subquery would re-read a session's laps once per lap (D1 bills
// rows read). `where` appears once, inside `ev`, so callers' binds are
// unchanged. lap_count / lap_avg stay over every lap: the hours rule reads them.
// A lap within CLEAN_FACTOR of its session's best — the cleanLaps rule in
// public/js/lap-stats.js, compared the same way (inclusive, in doubles).
const CLEAN_LAP = `l.time_ms <= sb.sbest * ${CLEAN_FACTOR}`;

export const eventSelect = (where: string, orderBy = "") => `
  WITH ev AS (SELECT e.* FROM events e ${where}),
  sb AS (
    SELECT l.session_id, MIN(l.time_ms) AS sbest
    FROM ev JOIN sessions s ON s.event_id = ev.id JOIN laps l ON l.session_id = s.id
    GROUP BY l.session_id
  )
  SELECT e.id, e.track_id, t.name AS track_name,
         e.start_date, e.days, e.club, e.run_group, e.car, e.vehicle_id, e.notes,
         e.conditions, e.temp_f, e.checklist, e.best_time_ms, e.track_hours, e.updated_at,
         e.cost_entry_cents, e.cost_fuel_cents, e.cost_travel_cents, e.cost_misc_cents,
         MIN(s.ambient_c) AS ambient_lo_c,
         MAX(s.ambient_c) AS ambient_hi_c,
         MAX(s.elevation_m) AS elevation_m,
         MIN(l.time_ms) AS lap_best_ms,
         COUNT(l.id) AS lap_count,
         AVG(l.time_ms * 1.0) AS lap_avg,
         AVG(l.time_ms * 1.0 * l.time_ms) AS lap_avg_sq,
         COUNT(CASE WHEN ${CLEAN_LAP} THEN 1 END) AS clean_count,
         AVG(CASE WHEN ${CLEAN_LAP} THEN l.time_ms * 1.0 END) AS clean_avg,
         AVG(CASE WHEN ${CLEAN_LAP} THEN l.time_ms * 1.0 * l.time_ms END) AS clean_avg_sq,
         COUNT(DISTINCT s.id) AS session_count
  FROM ev e JOIN tracks t ON t.id = e.track_id
  LEFT JOIN sessions s ON s.event_id = e.id
  LEFT JOIN laps l ON l.session_id = s.id
  LEFT JOIN sb ON sb.session_id = s.id
  GROUP BY e.id
  ${orderBy}
`;

export async function ownedEvent(db: D1Database, userId: number, eventId: string | number) {
  return db
    .prepare("SELECT id FROM events WHERE id = ? AND user_id = ?")
    .bind(eventId, userId)
    .first<{ id: number }>();
}

export async function ownedSession(db: D1Database, userId: number, sessionId: string | number) {
  return db
    .prepare(
      "SELECT s.id, s.event_id FROM sessions s JOIN events e ON e.id = s.event_id WHERE s.id = ? AND e.user_id = ?"
    )
    .bind(sessionId, userId)
    .first<{ id: number; event_id: number }>();
}

// The canonical id for a track name, or null when the seeded track_catalog
// doesn't know it. The catalog gives the same physical track a stable identity
// across users; user tracks stay free-text and per-user.
export async function catalogIdForName(db: D1Database, name: string): Promise<number | null> {
  const row = await db
    .prepare("SELECT id FROM track_catalog WHERE name = ? COLLATE NOCASE")
    .bind(name)
    .first<{ id: number }>();
  return row ? row.id : null;
}

// Resolve a track by id, or find-or-create by name (COLLATE NOCASE). The name
// carries the layout ("Virginia International Raceway (Full)" vs "(Patriot)")
// — different layouts are separate tracks so bests and goals never mix.
export async function resolveTrack(
  db: D1Database,
  userId: number,
  body: { track_id?: number; track_name?: string }
): Promise<number | null> {
  if (body.track_id) {
    const t = await db
      .prepare("SELECT id FROM tracks WHERE id = ? AND user_id = ?")
      .bind(body.track_id, userId)
      .first<{ id: number }>();
    return t ? t.id : null;
  }
  const name = body.track_name?.trim();
  if (!name) return null;
  const existing = await db
    .prepare("SELECT id FROM tracks WHERE user_id = ? AND name = ? COLLATE NOCASE")
    .bind(userId, name)
    .first<{ id: number }>();
  if (existing) return existing.id;
  const created = await db
    .prepare("INSERT INTO tracks (user_id, name, catalog_id) VALUES (?, ?, ?) RETURNING id")
    .bind(userId, name, await catalogIdForName(db, name))
    .first<{ id: number }>();
  return created!.id;
}

// Totals count past events only — an upcoming event isn't a track day driven
// yet. Matches the frontend's isUpcoming (start_date strictly after today,
// both in UTC), so an event counts from its start date onward.
export function userTotalsStmt(db: D1Database, userId: number) {
  return db
    .prepare(
      "SELECT COUNT(*) AS events, COALESCE(SUM(days), 0) AS track_days FROM events WHERE user_id = ? AND start_date <= date('now')"
    )
    .bind(userId);
}

export async function userTotals(db: D1Database, userId: number) {
  return userTotalsStmt(db, userId).first();
}

export function eventListStmt(db: D1Database, userId: number, trackId?: string | number) {
  return trackId
    ? db
        .prepare(eventSelect("WHERE e.user_id = ? AND e.track_id = ?", "ORDER BY e.start_date DESC"))
        .bind(userId, trackId)
    : db
        .prepare(eventSelect("WHERE e.user_id = ?", "ORDER BY e.start_date DESC"))
        .bind(userId);
}

export async function listEvents(db: D1Database, userId: number, trackId?: string | number) {
  return (await eventListStmt(db, userId, trackId).all<EventRow>()).results.map(withComputed);
}

export type TrackRow = {
  id: number;
  name: string;
  goal_ms: number | null;
  notes: string | null;
  catalog_id: number | null;
  updated_at: number;
};

export function trackRowsStmt(db: D1Database, userId: number) {
  return db
    .prepare(
      "SELECT id, name, goal_ms, notes, catalog_id, updated_at FROM tracks WHERE user_id = ? ORDER BY name"
    )
    .bind(userId);
}

// Per-track aggregates, computed from the track rows plus the user's *past*
// events in ascending date order (same rule as userTotals — upcoming events live
// in the dashboard's upcoming section, not the tracks list). Pure so the share
// endpoint can feed it the events it already fetched instead of querying them a
// second time.
export function summarizeTracks(tracks: TrackRow[], events: ComputedEvent[]) {
  const byTrack = new Map<number, ComputedEvent[]>();
  for (const ev of events) {
    if (!byTrack.has(ev.track_id)) byTrack.set(ev.track_id, []);
    byTrack.get(ev.track_id)!.push(ev);
  }
  return tracks.map((t) => {
    const evs = byTrack.get(t.id) ?? [];
    const bests = evs.map((e) => e.best_ms).filter((v): v is number => v != null);
    return {
      ...t,
      event_count: evs.length,
      track_days: evs.reduce((sum, e) => sum + (e.days ?? 0), 0),
      best_ms: bests.length ? Math.min(...bests) : null,
      last_date: evs.length ? evs[evs.length - 1].start_date : null,
      // The chronological best-per-event series. **Nothing renders it any more** —
      // it fed the track cards' sparkline, which came off every client because a
      // track usually holds two or three events and two points is not a trend.
      //
      // It stays because removing it would break the apps already on people's
      // phones: through 1.27, `series` was a non-optional field on `Track` and
      // `SharedTrack` in both the Swift and Kotlin models, so those builds stop
      // decoding GET /api/tracks the day the server leaves it out. The models
      // made it optional in the release after 1.27. It costs one array per
      // track out of events already in memory, not a query. Drop it — here, on
      // the four native models, then `npm run contracts:generate` — once 1.27
      // and earlier have aged out.
      series: evs
        .filter((e) => e.best_ms != null)
        .map((e) => ({ date: e.start_date, best_ms: e.best_ms })),
    };
  });
}

export function pastEventsAscStmt(db: D1Database, userId: number) {
  return db
    .prepare(
      eventSelect("WHERE e.user_id = ? AND e.start_date <= date('now')", "ORDER BY e.start_date ASC")
    )
    .bind(userId);
}

export async function tracksSummary(db: D1Database, userId: number) {
  const [tracksRes, eventsRes] = await db.batch([
    trackRowsStmt(db, userId),
    pastEventsAscStmt(db, userId),
  ]);
  return summarizeTracks(
    tracksRes.results as TrackRow[],
    (eventsRes.results as EventRow[]).map(withComputed)
  );
}

// The garage's vehicle link for a free-text car name (COLLATE NOCASE), or
// null when the garage doesn't know it. events.car stays the display string;
// this is what ties events to parts and setups.
export async function vehicleIdForCar(
  db: D1Database,
  userId: number,
  car: string | null | undefined
): Promise<number | null> {
  if (!car?.trim()) return null;
  const row = await db
    .prepare("SELECT id FROM vehicles WHERE user_id = ? AND name = ? COLLATE NOCASE")
    .bind(userId, car.trim())
    .first<{ id: number }>();
  return row ? row.id : null;
}

export type VehicleHoursEvent = EventCosts & {
  id: number;
  vehicle_id: number;
  start_date: string;
  days: number;
  track_hours: number | null;
  lap_ms_sum: number | null;
  lap_count: number | null;
};

// Past vehicle-linked events with the raw inputs for eventHours — the ledger
// the garage's wear math runs over (lib/wear.ts) — plus their cost line items,
// so the garage can say what a car's track days cost beside its parts (#147).
export function vehicleHoursEventsStmt(db: D1Database, userId: number) {
  return db
    .prepare(
      `SELECT e.id, e.vehicle_id, e.start_date, e.days, e.track_hours,
         e.cost_entry_cents, e.cost_fuel_cents, e.cost_travel_cents, e.cost_misc_cents,
         (SELECT SUM(l.time_ms) FROM laps l JOIN sessions s ON l.session_id = s.id WHERE s.event_id = e.id) AS lap_ms_sum,
         (SELECT COUNT(*) FROM laps l JOIN sessions s ON l.session_id = s.id WHERE s.event_id = e.id) AS lap_count
       FROM events e
       WHERE e.user_id = ? AND e.vehicle_id IS NOT NULL AND e.start_date <= date('now')
       ORDER BY e.start_date ASC`
    )
    .bind(userId);
}

// Every odometer reading (#192, migration 0027) on the user's past
// vehicle-linked sessions, ordered for `carReadings` in lib/odometer.ts: by the
// event's date, then by the reading itself — sessions within a day are not
// reliably in the order they ran, and the odometer is.
export type VehicleOdometerReading = { vehicle_id: number; start_date: string; km: number };

export function vehicleOdometerStmt(db: D1Database, userId: number) {
  return db
    .prepare(
      `SELECT e.vehicle_id, e.start_date, s.odometer_km AS km
       FROM sessions s JOIN events e ON e.id = s.event_id
       WHERE e.user_id = ? AND e.vehicle_id IS NOT NULL AND s.odometer_km IS NOT NULL
         AND e.start_date <= date('now')
       ORDER BY e.start_date ASC, s.odometer_km ASC`
    )
    .bind(userId);
}

// The sessions of those same events in running order, each with its logged lap
// time — what a mount that starts or ends at a session (migration 0030) divides
// an event by. No channel blob is read.
export type VehicleHoursSession = { id: number; event_id: number; lap_ms_sum: number | null };

export function vehicleHoursSessionsStmt(db: D1Database, userId: number) {
  return db
    .prepare(
      `SELECT s.id, s.event_id, (SELECT SUM(l.time_ms) FROM laps l WHERE l.session_id = s.id) AS lap_ms_sum
       FROM sessions s JOIN events e ON e.id = s.event_id
       WHERE e.user_id = ? AND e.vehicle_id IS NOT NULL AND e.start_date <= date('now')
       ORDER BY s.event_id, s.sort, s.id`
    )
    .bind(userId);
}

// Hang each event's sessions on it, in the order the statement gave them.
export function withHoursSessions<E extends { id: number }>(
  events: E[],
  sessions: VehicleHoursSession[]
): (E & { sessions: { id: number; lap_ms_sum: number | null }[] })[] {
  const byEvent = new Map<number, { id: number; lap_ms_sum: number | null }[]>();
  for (const { id, event_id, lap_ms_sum } of sessions) {
    const list = byEvent.get(event_id) ?? [];
    list.push({ id, lap_ms_sum });
    byEvent.set(event_id, list);
  }
  return events.map((e) => ({ ...e, sessions: byEvent.get(e.id) ?? [] }));
}

// Lap numbers continue from the session's current MAX(lap_num), computed
// inside each INSERT so no separate lookup round trip is needed. db.batch runs
// its statements in order inside one transaction, so consecutive laps see the
// rows inserted before them and number sequentially.
// `starts` is where in its recording each lap began (ms), for an import (NS-63).
export async function insertLaps(db: D1Database, sessionId: number, laps: number[], starts: (number | null)[] = []) {
  if (!laps.length) return;
  await db.batch(
    laps.map((ms, i) =>
      db
        .prepare(
          "INSERT INTO laps (session_id, lap_num, time_ms, start_ms) VALUES (?1, (SELECT COALESCE(MAX(lap_num), 0) + 1 FROM laps WHERE session_id = ?1), ?2, ?3)"
        )
        .bind(sessionId, ms, starts[i] ?? null)
    )
  );
}

// The newest session at a track that kept its trace's anchor (NS-53) — the
// donor an unanchored trace at the same track borrows its place from
// (borrowAnchor in lib/geo.ts). Scoped to one user: an anchor is never lent
// across accounts. Two forms, by the event being read and by the track.
const TRACE_DONOR = `SELECT s.trace, s.trace_geo FROM sessions s JOIN events e ON e.id = s.event_id
  WHERE e.user_id = ?1 AND s.trace_geo IS NOT NULL AND s.trace IS NOT NULL AND e.track_id = `;
const TRACE_DONOR_ORDER = " ORDER BY e.start_date DESC, s.id DESC LIMIT 1";
export const traceDonorForEventStmt = (db: D1Database, userId: number, eventId: number | string) =>
  db
    .prepare(`${TRACE_DONOR}(SELECT track_id FROM events WHERE id = ?2 AND user_id = ?1)${TRACE_DONOR_ORDER}`)
    .bind(userId, eventId);
// Every track's newest anchored session (NS-57): where the track is, for the
// owner's own GET /tracks. One row per track that has one.
export const trackPlacesStmt = (db: D1Database, userId: number) =>
  db
    .prepare(
      `SELECT track_id, trace, trace_geo FROM (
         SELECT e.track_id, s.trace, s.trace_geo,
                ROW_NUMBER() OVER (PARTITION BY e.track_id ORDER BY e.start_date DESC, s.id DESC) AS rn
         FROM sessions s JOIN events e ON e.id = s.event_id
         WHERE e.user_id = ? AND s.trace_geo IS NOT NULL AND s.trace IS NOT NULL
       ) WHERE rn = 1`
    )
    .bind(userId);
export const traceDonorForTrackStmt = (db: D1Database, userId: number, trackId: number | string) =>
  db.prepare(`${TRACE_DONOR}?2${TRACE_DONOR_ORDER}`).bind(userId, trackId);

// ---------- setup sheets (NS-61) ----------------------------------------------

export type BaselineRow = { effective_on: string; note: string | null; data: string };
export type Baseline = { effective_on: string; note: string | null; data: SetupSheet };

// The car baseline an event's sheets resolve against: the latest entry on the
// event's vehicle dated on or before the event starts. No row for an event
// with no garage car, or one that isn't this user's.
export const eventBaselineStmt = (db: D1Database, userId: number, eventId: number | string) =>
  db
    .prepare(
      `SELECT vs.effective_on, vs.note, vs.data FROM vehicle_setups vs
       JOIN events e ON e.vehicle_id = vs.vehicle_id
       WHERE e.id = ? AND e.user_id = ? AND vs.effective_on <= e.start_date
       ORDER BY vs.effective_on DESC LIMIT 1`
    )
    .bind(eventId, userId);

export const parseBaseline = (row: BaselineRow | undefined | null): Baseline | null =>
  row ? { effective_on: row.effective_on, note: row.note, data: JSON.parse(row.data) } : null;

export const parseSetupRows = (rows: unknown[]): SetupRow[] =>
  (rows as { day: number; data: string }[]).map((r) => ({ day: r.day, data: JSON.parse(r.data) }));

// Every baseline entry on the user's cars, newest first within a car.
export const vehicleSetupsStmt = (db: D1Database, userId: number) =>
  db
    .prepare(
      `SELECT vs.vehicle_id, vs.effective_on, vs.note, vs.data FROM vehicle_setups vs
       JOIN vehicles v ON v.id = vs.vehicle_id
       WHERE v.user_id = ? ORDER BY vs.effective_on DESC`
    )
    .bind(userId);

// What a car last ran: the carry of the final day of its most recent event
// with a sheet, resolved against the baseline that event had. `before` /
// `except` narrow it to events up to a date, other than one event. This seeds
// a blank form — an event's on a car with no baseline, and a car's first
// baseline — so nobody starts from nothing.
export async function lastEventSetup(
  db: D1Database,
  userId: number,
  vehicleId: number,
  opts: { before?: string; except?: number } = {}
): Promise<SetupSheet | null> {
  const event = await db
    .prepare(
      `SELECT e.id, e.days FROM events e
       WHERE e.user_id = ?1 AND e.vehicle_id = ?2 AND e.id != ?3 AND e.start_date <= ?4
         AND EXISTS (SELECT 1 FROM setups s WHERE s.event_id = e.id)
       ORDER BY e.start_date DESC, e.id DESC LIMIT 1`
    )
    .bind(userId, vehicleId, opts.except ?? -1, opts.before ?? "9999-12-31")
    .first<{ id: number; days: number }>();
  if (!event) return null;
  const [rowsRes, baselineRes] = await db.batch([
    db.prepare("SELECT day, data FROM setups WHERE event_id = ? ORDER BY day").bind(event.id),
    eventBaselineStmt(db, userId, event.id),
  ]);
  const baseline = parseBaseline(baselineRes.results[0] as BaselineRow | undefined);
  const last = resolveSetups(baseline?.data, parseSetupRows(rowsRes.results), event.days).pop();
  return last ? carrySetup(last.data) : null;
}
