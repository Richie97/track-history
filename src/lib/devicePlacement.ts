// NS-62: where a paired device's writes land. A device (Reagent on a Garmin
// Catalyst, say) makes "one event per day, track and car" of its own; these
// rules put what it sends into the driver's event for that weekend instead.
// They run only for a paired device's token (a non-null `apiClientId`), never
// for a session or a Settings token, so a script's writes are unchanged.
//
// The date window is the web importer's (`eventForDate` in
// public/js/import/locate.js): an event's days, widened by DATE_SLACK_DAYS on
// each side because a device's date may be local or UTC. Frontend and backend
// share no code, so the constant and the day arithmetic are mirrored here and
// test/unit/devicePlacement.test.ts pins the constant to the importer's.

export const DATE_SLACK_DAYS = 1;

export type PlacementCandidate = {
  id: number;
  start_date: string;
  days: number | null;
  vehicle_id: number | null;
};

// A device's `start_date` as a plain day, or null when it isn't one (no
// placement then: the event is inserted as today). Accepts a full timestamp
// too, keeping its date part.
export function deviceDay(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v.trim());
  if (!m) return null;
  const day = `${m[1]}-${m[2]}-${m[3]}`;
  return addDays(day, 0) === day ? day : null;
}

// Date-only arithmetic in UTC, so a DST change can't skip or repeat a day.
export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

const dayGap = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

// An event's whole days: `days` is REAL (half days exist), and a day started
// counts, the importer's rule.
const wholeDays = (days: number | null) => Math.max(1, Math.trunc(Number(days)) || 1);

// Whether the event's days, widened by `slack` on each side, cover `date`.
export function eventCoversDate(e: PlacementCandidate, date: string, slack = DATE_SLACK_DAYS): boolean {
  if (!e.start_date) return false;
  const start = e.start_date.slice(0, 10);
  return date >= addDays(start, -slack) && date <= addDays(start, wholeDays(e.days) - 1 + slack);
}

// The event a device's write dated `date` joins, out of the driver's events at
// that track: one whose window covers the date. Several: the one on the car
// the write is for, then the nearest start date, then the lowest id.
export function pickEventForDevice(
  candidates: PlacementCandidate[],
  date: string,
  vehicleId: number | null
): PlacementCandidate | null {
  const onCar = (e: PlacementCandidate) => (vehicleId != null && e.vehicle_id === vehicleId ? 0 : 1);
  const gap = (e: PlacementCandidate) => Math.abs(dayGap(e.start_date.slice(0, 10), date));
  let best: PlacementCandidate | null = null;
  for (const e of candidates) {
    if (!eventCoversDate(e, date)) continue;
    if (
      !best ||
      onCar(e) < onCar(best) ||
      (onCar(e) === onCar(best) && (gap(e) < gap(best) || (gap(e) === gap(best) && e.id < best.id)))
    )
      best = e;
  }
  return best;
}

// The driver's event that a paired device's POST /events for `trackId` on
// `startDate` belongs in, or null. One read: the SQL narrows to the window
// (start ≤ date + slack, last day + slack ≥ date), and pickEventForDevice
// re-checks it and breaks ties, so the rule lives in one tested place.
export async function findEventForDevice(
  db: D1Database,
  userId: number,
  trackId: number,
  startDate: unknown,
  vehicleId: number | null
): Promise<number | null> {
  const date = deviceDay(startDate);
  if (!date) return null;
  const { results } = await db
    .prepare(
      `SELECT id, start_date, days, vehicle_id FROM events
        WHERE user_id = ?1 AND track_id = ?2
          AND date(start_date) <= ?4
          AND date(start_date, '+' || (MAX(1, CAST(days AS INTEGER)) - 1 + ?5) || ' days') >= ?3`
    )
    .bind(userId, trackId, date, addDays(date, DATE_SLACK_DAYS), DATE_SLACK_DAYS)
    .all<PlacementCandidate>();
  return pickEventForDevice(results ?? [], date, vehicleId)?.id ?? null;
}

// ── Duplicates (ticket 3) ──────────────────────────────────────────────────
// A device remembers what it sent on the device, so a reinstall, a second
// unit or a reset sends it all again. A paired device's session is already
// there when one of the driver's sessions at the same track, in an event whose
// days (widened by DATE_SLACK_DAYS) meet the target event's days, has exactly
// the same lap times in the same order. Device times are integer ms, so two
// different sessions with the same two-plus times don't happen; one lap could
// match a typed-in lap, so a one-lap session never counts as a duplicate.
export const MIN_DUPLICATE_LAPS = 2;

export function sameLaps(a: readonly number[], b: readonly number[]): boolean {
  if (a.length < MIN_DUPLICATE_LAPS || a.length !== b.length) return false;
  return a.every((ms, i) => ms === b[i]);
}

// A stored session's laps from the duplicate query's `lap_num:time_ms` pairs,
// in lap order. The order is set here, so it doesn't rest on group_concat's.
export function lapList(pairs: string | null): number[] {
  if (!pairs) return [];
  return pairs
    .split(",")
    .map((p) => p.split(":").map(Number))
    .sort((x, y) => x[0] - y[0])
    .map((p) => p[1]);
}

export type DuplicateCandidate = { id: number; event_id: number; bare: number | boolean; laps: string | null };
export type DuplicateSession = { id: number; bare: boolean };

// The stored session `laps` duplicates, out of the candidates the query
// found: one with the same list, preferring one already in the target event,
// then the lowest id. `bare` is true when it has no trace and no channels,
// the only case a telemetry re-send may fill in.
export function pickDuplicate(
  candidates: DuplicateCandidate[],
  laps: readonly number[],
  eventId: number
): DuplicateSession | null {
  let best: DuplicateCandidate | null = null;
  const here = (s: DuplicateCandidate) => (s.event_id === eventId ? 0 : 1);
  for (const s of candidates) {
    if (!sameLaps(laps, lapList(s.laps))) continue;
    if (!best || here(s) < here(best) || (here(s) === here(best) && s.id < best.id)) best = s;
  }
  return best ? { id: best.id, bare: !!best.bare } : null;
}

// The session a paired device's new session for event `eventId` duplicates,
// or null. One read: the target event (ownership in the WHERE, so another
// driver's event finds nothing and the route's own insert answers its 404),
// the driver's sessions at its track in events that meet its days within the
// slack and have as many laps, and each one's laps.
export async function findDuplicateSession(
  db: D1Database,
  userId: number,
  eventId: number | string,
  laps: readonly number[]
): Promise<DuplicateSession | null> {
  if (laps.length < MIN_DUPLICATE_LAPS) return null;
  const { results } = await db
    .prepare(
      `WITH t AS (
         SELECT track_id, date(start_date) AS first,
                date(start_date, '+' || (MAX(1, CAST(days AS INTEGER)) - 1) || ' days') AS last
           FROM events WHERE id = ?2 AND user_id = ?1
       )
       SELECT s.id, s.event_id, (s.trace IS NULL AND s.channels IS NULL) AS bare,
              (SELECT group_concat(l.lap_num || ':' || l.time_ms) FROM laps l WHERE l.session_id = s.id) AS laps
         FROM t
         JOIN events e ON e.user_id = ?1 AND e.track_id = t.track_id
         JOIN sessions s ON s.event_id = e.id
        WHERE date(e.start_date) <= date(t.last, '+' || ?3 || ' days')
          AND date(e.start_date, '+' || (MAX(1, CAST(e.days AS INTEGER)) - 1 + ?3) || ' days') >= t.first
          AND (SELECT COUNT(*) FROM laps l WHERE l.session_id = s.id) = ?4`
    )
    .bind(userId, eventId, DATE_SLACK_DAYS, laps.length)
    .all<DuplicateCandidate>();
  return pickDuplicate(results ?? [], laps, Number(eventId));
}
