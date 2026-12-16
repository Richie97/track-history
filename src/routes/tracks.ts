import { Hono } from "hono";
import type { AppContext } from "../types";
import {
  type BaselineRow,
  type TrackRow,
  catalogIdForName,
  eventListStmt,
  parseBaseline,
  parseSetupRows,
  vehicleSetupsStmt,
  pastEventsAscStmt,
  summarizeTracks,
  traceDonorForTrackStmt,
  trackPlacesStmt,
  trackRowsStmt,
} from "../db";
import { type DonorRow, parseTrace, parseTraceGeo, resolveTraceGeo, trackPlace } from "../lib/geo";
import { type EventRow, withComputed } from "../lib/stats";
import { isValidGoal } from "../lib/validate";
import { isEntitled, stripProFields } from "../lib/entitlement";
import { parseStoredChannels, publicLapChannels } from "../lib/leaderboard";
import { requireEntitlement } from "../middleware";
import { activeBaseline, resolveSetups } from "../lib/setups";
import { buildCornerTrends } from "../../public/js/corner-trends.js";

export const tracks = new Hono<AppContext>();

// Setup sheets across all events at a track, joined with each event's
// outcome stats — the raw material for the track page's "setup vs. lap
// times" table. Sheets are resolved (NS-61), so a row is the complete setup
// the car ran. One row per event day that has its own override, and one for
// an event that only inherited the car's baseline — a visit on an unchanged
// car still belongs in the table. Outcome columns repeat per event since laps
// aren't attributed to days.
tracks.get("/tracks/:id/setups", requireEntitlement, async (c) => {
  const userId = c.get("userId");
  const trackId = c.req.param("id");
  // The event list, the stored overrides and the cars' baselines are
  // independent — one round trip.
  const [eventsRes, setupsRes, baselinesRes] = await c.env.DB.batch([
    eventListStmt(c.env.DB, userId, trackId),
    c.env.DB.prepare(
      `SELECT s.event_id, s.day, s.data FROM setups s
       JOIN events e ON e.id = s.event_id
       WHERE e.user_id = ? AND e.track_id = ?
       ORDER BY e.start_date ASC, s.day ASC`
    ).bind(userId, trackId),
    vehicleSetupsStmt(c.env.DB, userId),
  ]);
  const events = (eventsRes.results as EventRow[]).map(withComputed);
  const rows = setupsRes.results as { event_id: number; day: number; data: string }[];
  const baselines = baselinesRes.results as (BaselineRow & { vehicle_id: number })[];
  return c.json(
    [...events]
      .sort((a, b) => a.start_date.localeCompare(b.start_date) || a.id - b.id)
      .flatMap((e) => {
        const own = parseSetupRows(rows.filter((r) => r.event_id === e.id));
        const baseline = parseBaseline(
          e.vehicle_id == null ? null : activeBaseline(baselines.filter((b) => b.vehicle_id === e.vehicle_id), e.start_date)
        );
        const resolved = resolveSetups(baseline?.data, own, e.days);
        const shown = own.length ? resolved.filter((r) => !r.inherited) : resolved.slice(0, 1);
        return shown.map((r) => ({
          event_id: e.id,
          day: r.day,
          start_date: e.start_date,
          car: e.car,
          conditions: e.conditions,
          temp_f: e.temp_f,
          best_ms: e.best_ms,
          consistency: e.consistency,
          data: r.data,
        }));
      })
  );
});

// Corner trends (NS-59): one lap per event at this track — the event's fastest
// lap that has a channel entry — cut into one corner list, with each corner's
// minimum speed and time on every visit. Computed on read by the same pure
// module a client could run (public/js/corner-trends.js); nothing is stored,
// because the corner list depends on which laps vote and moves when an event
// is added.
//
// One batch. The lap statement picks the lap in SQL: the join to
// json_each(s.channels, '$.laps') on the lap's time is the 0018 trigger's
// rule for "this lap has an entry", `device_timed` narrows the laps before the
// JSON is opened, and MIN(l.time_ms) under GROUP BY e.id carries the winning
// row's bare columns with it (SQLite's documented min/max behavior, the
// property the leaderboard above relies on too). It reads four arrays out of
// that one entry — never a whole channels blob, which at forty events would be
// megabytes. Ownership is the statement's `e.user_id = ?`; whether the track
// exists at all is the second statement, so another user's track is a 404 and
// an owned track with no telemetry is an empty answer.
//
// A trend is one car's (`events.vehicle_id`; null is its own group, "no car
// linked"): `?vehicle_id=<id>` picks one, `none` the null group, and absent
// picks the car of the most recent event here that has telemetry.
type CornerLapRow = {
  event_id: number;
  start_date: string;
  conditions: string | null;
  temp_f: number | null;
  vehicle_id: number | null;
  vehicle_name: string | null;
  session_id: number;
  lap_id: number;
  time_ms: number;
  step_m: number | null;
  speed: string | null;
  lat_g: string | null;
  yaw: string | null;
  steering: string | null;
  trace: string | null;
};

tracks.get("/tracks/:id/corners", requireEntitlement, async (c) => {
  const userId = c.get("userId");
  const trackId = c.req.param("id");
  const [lapsRes, trackRes] = await c.env.DB.batch([
    c.env.DB.prepare(
      `SELECT e.id AS event_id, e.start_date, e.conditions, e.temp_f,
              e.vehicle_id, v.name AS vehicle_name,
              s.id AS session_id, l.id AS lap_id, MIN(l.time_ms) AS time_ms,
              json_extract(s.channels, '$.dStepM') AS step_m,
              json_extract(j.value, '$.speed') AS speed,
              json_extract(j.value, '$.latG') AS lat_g,
              json_extract(j.value, '$.yaw') AS yaw,
              json_extract(j.value, '$.steering') AS steering,
              s.trace
         FROM events e
         JOIN sessions s ON s.event_id = e.id
         JOIN laps l ON l.session_id = s.id AND l.device_timed = 1
         JOIN json_each(s.channels, '$.laps') j
           ON json_extract(j.value, '$.timeMs') = l.time_ms
         LEFT JOIN vehicles v ON v.id = e.vehicle_id
        WHERE e.user_id = ?1 AND e.track_id = ?2
        GROUP BY e.id
        ORDER BY e.start_date ASC, e.id ASC`
    ).bind(userId, trackId),
    c.env.DB.prepare("SELECT id FROM tracks WHERE id = ? AND user_id = ?").bind(trackId, userId),
  ]);
  const track = trackRes.results[0] as { id: number } | undefined;
  if (!track) return c.json({ error: "not found" }, 404);
  const rows = lapsRes.results as CornerLapRow[];

  // Every car with a telemetry event here, most recent visit first — the
  // order the picker shows, and whose first entry is the default.
  const groups = new Map<number | null, { vehicle_id: number | null; name: string | null; events: number }>();
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    const g = groups.get(r.vehicle_id);
    if (g) g.events++;
    else groups.set(r.vehicle_id, { vehicle_id: r.vehicle_id, name: r.vehicle_name, events: 1 });
  }
  const vehicles = [...groups.values()];

  const asked = c.req.query("vehicle_id");
  let vehicleId: number | null;
  if (asked === undefined || asked === "") vehicleId = vehicles[0]?.vehicle_id ?? null;
  else if (asked === "none") vehicleId = null;
  else {
    vehicleId = Number(asked);
    if (!Number.isInteger(vehicleId) || vehicleId < 1) return c.json({ error: "invalid vehicle_id" }, 400);
  }

  const arr = (json: string | null) => (json ? (JSON.parse(json) as number[]) : undefined);
  const candidates = rows
    .filter((r) => r.vehicle_id === vehicleId)
    .map((r) => ({
      event_id: r.event_id,
      start_date: r.start_date,
      conditions: r.conditions,
      temp_f: r.temp_f,
      session_id: r.session_id,
      lap_id: r.lap_id,
      time_ms: r.time_ms,
      stepM: r.step_m ?? 0,
      entry: { n: 0, timeMs: r.time_ms, speed: arr(r.speed), latG: arr(r.lat_g), yaw: arr(r.yaw), steering: arr(r.steering) },
      trace: parseTrace(r.trace),
    }));
  return c.json({ track_id: track.id, vehicle_id: vehicleId, vehicles, ...buildCornerTrends(candidates) });
});

tracks.get("/tracks", async (c) => {
  // `geo` (NS-57) is where the track is — the newest anchored session's lap —
  // so an import can recognise the place. It is added here and not in
  // summarizeTracks, which the public share page also builds from: a track's
  // place is the owner's, like trace_geo.
  const db = c.env.DB;
  const userId = c.get("userId");
  const [tracksRes, eventsRes, placesRes] = await db.batch([
    trackRowsStmt(db, userId),
    pastEventsAscStmt(db, userId),
    trackPlacesStmt(db, userId),
  ]);
  const summary = summarizeTracks(tracksRes.results as TrackRow[], (eventsRes.results as EventRow[]).map(withComputed));
  type PlaceRow = { track_id: number; trace: string | null; trace_geo: string | null };
  const geo = new Map((placesRes.results as PlaceRow[]).map((r) => [r.track_id, trackPlace(r.trace, r.trace_geo)]));
  return c.json(summary.map((t) => ({ ...t, geo: geo.get(t.id) ?? null })));
});

// The per-track community leaderboard: every opted-in user's best
// device-timed lap at the same physical track, matched across users by
// tracks.catalog_id (a track the catalog doesn't know has no cross-user
// identity, so no leaderboard). Strictly opt-in on both sides of the data:
// only leaderboard_opt_in users appear, and only their display name, best lap
// and its event date — never notes, laps or anything else user-entered.
// `opted_in` and `share_laps` are the viewer's own flags so the UI can offer
// both consents without a second request.
//
// An entry's `lap_id` is non-null only when *that row's owner* turned on
// leaderboard_share_laps (NS-35) — it is what makes the row openable, through
// the /laps/:lapId sibling below. Null is the normal case and means the row is
// a time, not a lap.
tracks.get("/tracks/:id/leaderboard", async (c) => {
  const userId = c.get("userId");
  // The owned-track row and the viewer's flags are independent — one round trip.
  const [trackRes, meRes] = await c.env.DB.batch([
    c.env.DB.prepare("SELECT catalog_id FROM tracks WHERE id = ? AND user_id = ?").bind(
      c.req.param("id"),
      userId
    ),
    c.env.DB.prepare(
      "SELECT leaderboard_opt_in, leaderboard_share_laps FROM users WHERE id = ?"
    ).bind(userId),
  ]);
  const track = (trackRes.results[0] ?? null) as { catalog_id: number | null } | null;
  if (!track) return c.json({ error: "not found" }, 404);
  const meRow = meRes.results[0] as
    | { leaderboard_opt_in?: number; leaderboard_share_laps?: number }
    | undefined;
  const optedIn = Boolean(meRow?.leaderboard_opt_in);
  const shareLaps = Boolean(meRow?.leaderboard_share_laps);
  if (track.catalog_id == null)
    return c.json({ catalog_id: null, opted_in: optedIn, share_laps: shareLaps, entries: [] });

  // Best per user = MIN over *device-timed* laps only (NS-33): laps whose
  // session's channel data carries an entry with the same time, i.e. laps the
  // GPS recorder or a telemetry import produced (laps.device_timed, trigger-
  // maintained by migration 0018). This deliberately does NOT follow
  // withComputed's MIN(manual best, best lap) rule — an event's manual
  // best_time_ms and hand-entered laps stay in the logbook and never rank,
  // because a typed number is free and a ranking has to cost something.
  // "Fixing" the discrepancy reopens that hole. The bare `d` and `lap` columns
  // ride along with MIN(ms): SQLite's documented min/max behavior picks them
  // from the winning row — which is exactly the property the /laps/:lapId
  // route relies on, since the lap it will serve has to be *this* row's lap.
  const rows = await c.env.DB.prepare(
    `SELECT b.user_id, u.name, MIN(b.ms) AS best_ms, b.d AS date, b.lap AS lap_id,
            u.leaderboard_share_laps AS shares
     FROM (
       SELECT t.user_id AS user_id, l.time_ms AS ms, e.start_date AS d, l.id AS lap
         FROM tracks t
         JOIN events e ON e.track_id = t.id
         JOIN sessions s ON s.event_id = e.id
         JOIN laps l ON l.session_id = s.id
        WHERE t.catalog_id = ?1 AND l.device_timed = 1
     ) b
     JOIN users u ON u.id = b.user_id
     WHERE u.leaderboard_opt_in = 1
     GROUP BY b.user_id
     ORDER BY best_ms ASC
     LIMIT 100`
  )
    .bind(track.catalog_id)
    .all<{
      user_id: number;
      name: string | null;
      best_ms: number;
      date: string;
      lap_id: number;
      shares: number;
    }>();

  return c.json({
    catalog_id: track.catalog_id,
    opted_in: optedIn,
    share_laps: shareLaps,
    entries: rows.results.map((r) => ({
      name: r.name,
      best_ms: r.best_ms,
      date: r.date,
      you: r.user_id === userId,
      // Withheld unless the owner published the lap. Your own row is openable
      // whatever your setting — it is your lap, and being able to see what the
      // leaderboard is about to publish before you publish it is the point.
      lap_id: r.shares || r.user_id === userId ? r.lap_id : null,
    })),
  });
});

// One leaderboard lap, opened from a row above (NS-35). Everything about this
// route is a re-check rather than a lookup: `lap_id` came from a response and a
// client can send any number, so every condition the leaderboard row satisfied
// is asserted again here, and a lap that fails any of them is a 404 — never a
// 403, which would confirm the lap exists.
//
// The conditions, and why each one:
//   1. The viewer owns `:id` and it has a catalog identity — the same gate the
//      leaderboard itself passes, so a lap is only reachable from a track the
//      viewer actually has.
//   2. The lap is at *that* catalog track, is device-timed, and its owner has
//      both consents (or is the viewer).
//   3. **It is that owner's ranked lap** — its time equals their minimum
//      device-timed time at the catalog track. This is the condition that keeps
//      the leaderboard from becoming a read handle on a stranger's logbook: one
//      lap per driver per track is published, and it is the one already named
//      on the board. (Two of their laps tied at exactly that time would both
//      open. They are the same published time, so nothing beyond it is
//      disclosed.)
//
// What comes back is decided by lib/leaderboard.ts, and `channels` is the one
// Pro field, stripped for a free account exactly as it is on the event detail
// (NS-32 rule 4) — the racing line and the times are free.
tracks.get("/tracks/:id/leaderboard/laps/:lapId", async (c) => {
  const userId = c.get("userId");
  const lapId = Number(c.req.param("lapId"));
  if (!Number.isInteger(lapId)) return c.json({ error: "not found" }, 404);

  const track = (await c.env.DB.prepare(
    "SELECT catalog_id FROM tracks WHERE id = ? AND user_id = ?"
  )
    .bind(c.req.param("id"), userId)
    .first()) as { catalog_id: number | null } | null;
  if (!track || track.catalog_id == null) return c.json({ error: "not found" }, 404);

  const lap = (await c.env.DB.prepare(
    `SELECT l.id AS lap_id, l.time_ms, t.user_id AS owner_id, u.name,
            e.start_date AS date, e.track_id,
            s.trace, s.trace_geo, s.channels, s.ambient_c, s.elevation_m
       FROM laps l
       JOIN sessions s ON s.id = l.session_id
       JOIN events e ON e.id = s.event_id
       JOIN tracks t ON t.id = e.track_id
       JOIN users u ON u.id = t.user_id
      WHERE l.id = ?1
        AND t.catalog_id = ?2
        AND l.device_timed = 1
        AND u.leaderboard_opt_in = 1
        AND (u.leaderboard_share_laps = 1 OR t.user_id = ?3)`
  )
    .bind(lapId, track.catalog_id, userId)
    .first()) as {
    lap_id: number;
    time_ms: number;
    owner_id: number;
    name: string | null;
    date: string;
    track_id: number;
    trace: string | null;
    trace_geo: string | null;
    channels: string | null;
    ambient_c: number | null;
    elevation_m: number | null;
  } | null;
  if (!lap) return c.json({ error: "not found" }, 404);

  // Condition 3: this must be the owner's *ranked* lap, not merely one of
  // theirs. Same predicate as the leaderboard's MIN, scoped to the one user.
  const best = await c.env.DB.prepare(
    `SELECT MIN(l.time_ms) AS ms
       FROM tracks t
       JOIN events e ON e.track_id = t.id
       JOIN sessions s ON s.event_id = e.id
       JOIN laps l ON l.session_id = s.id
      WHERE t.catalog_id = ?1 AND t.user_id = ?2 AND l.device_timed = 1`
  )
    .bind(track.catalog_id, lap.owner_id)
    .first<{ ms: number | null }>();
  if (!best || best.ms !== lap.time_ms) return c.json({ error: "not found" }, 404);

  const channels = publicLapChannels(parseStoredChannels(lap.channels), lap.time_ms);
  // Where the line lies (NS-53). A leaderboard is always a catalog circuit, so
  // the coordinate says nothing the track's name doesn't. The lap's own
  // anchor, else one borrowed from its *owner's* sessions at their track —
  // never the viewer's — and read only when it is needed.
  const trace = parseTrace(lap.trace);
  let donor: DonorRow | null = null;
  if (trace && !parseTraceGeo(lap.trace_geo)) {
    donor = await traceDonorForTrackStmt(c.env.DB, lap.owner_id, lap.track_id).first<DonorRow>();
  }
  return c.json(
    stripProFields(
      {
        lap_id: lap.lap_id,
        name: lap.name,
        you: lap.owner_id === userId,
        time_ms: lap.time_ms,
        date: lap.date,
        // Device-measured context, the same two columns the logbook shows
        // outside the Pro strip (migration 0020). A temperature is context for
        // a lap time, and neither is user-entered — `events.temp_f`, which is
        // typed, deliberately does not appear here.
        ambient_c: lap.ambient_c,
        elevation_m: lap.elevation_m,
        // Local-meter [x, y, v] points (migration 0005), so the racing line
        // ports to the track map with no new decoder; `trace_geo` beside it
        // is where those metres are measured from.
        trace: lap.trace ? (JSON.parse(lap.trace) as unknown) : null,
        trace_geo: resolveTraceGeo(trace, lap.trace_geo, donor),
        channels,
      },
      isEntitled(c.get("entitledUntil"), Date.now())
    )
  );
});

// The seeded track catalog — backs the track-name suggestions in the event form.
tracks.get("/catalog", async (c) => {
  // lat / lon (the layout's centre) and length_m are what an import matches a
  // recording's place against (NS-57).
  const rows = await c.env.DB.prepare("SELECT id, name, lat, lon, length_m FROM track_catalog ORDER BY name").all<{
    id: number;
    name: string;
    lat: number | null;
    lon: number | null;
    length_m: number | null;
  }>();
  return c.json(rows.results);
});

tracks.post("/tracks", async (c) => {
  const body = await c.req.json<{ name?: string }>();
  const name = body.name?.trim();
  if (!name) return c.json({ error: "name required" }, 400);
  try {
    const row = await c.env.DB.prepare(
      "INSERT INTO tracks (user_id, name, catalog_id) VALUES (?, ?, ?) RETURNING id, name, catalog_id"
    )
      .bind(c.get("userId"), name, await catalogIdForName(c.env.DB, name))
      .first();
    return c.json(row, 201);
  } catch {
    return c.json({ error: "track already exists" }, 409);
  }
});

tracks.put("/tracks/:id", async (c) => {
  const body = await c.req.json<{
    name?: string;
    notes?: string | null;
    goal_ms?: number | null;
  }>();
  const sets: string[] = [];
  const binds: unknown[] = [];
  if (body.name !== undefined) {
    const name = body.name.trim();
    if (!name) return c.json({ error: "name required" }, 400);
    sets.push("name = ?");
    binds.push(name);
    // Renaming can change which canonical track this is — re-match the catalog.
    sets.push("catalog_id = ?");
    binds.push(await catalogIdForName(c.env.DB, name));
  }
  if ("notes" in body) {
    sets.push("notes = ?");
    binds.push(typeof body.notes === "string" && body.notes.trim() ? body.notes : null);
  }
  if ("goal_ms" in body) {
    if (!isValidGoal(body.goal_ms)) return c.json({ error: "invalid goal" }, 400);
    sets.push("goal_ms = ?");
    binds.push(body.goal_ms ?? null);
  }
  if (!sets.length) return c.json({ error: "nothing to update" }, 400);
  binds.push(c.req.param("id"), c.get("userId"));
  try {
    const res = await c.env.DB.prepare(
      `UPDATE tracks SET ${sets.join(", ")} WHERE id = ? AND user_id = ?`
    )
      .bind(...binds)
      .run();
    if (!res.meta.changes) return c.json({ error: "not found" }, 404);
  } catch {
    // UNIQUE(user_id, name) — the new name collides with another track.
    return c.json({ error: "a track with that name already exists" }, 409);
  }
  return c.json({ ok: true });
});

tracks.delete("/tracks/:id", async (c) => {
  const id = c.req.param("id");
  const userId = c.get("userId");
  const inUse = await c.env.DB.prepare(
    "SELECT COUNT(*) AS n FROM events WHERE track_id = ? AND user_id = ?"
  )
    .bind(id, userId)
    .first<{ n: number }>();
  if (inUse && inUse.n > 0) return c.json({ error: "track has events" }, 409);
  const res = await c.env.DB.prepare("DELETE FROM tracks WHERE id = ? AND user_id = ?")
    .bind(id, userId)
    .run();
  if (!res.meta.changes) return c.json({ error: "not found" }, 404);
  return c.json({ ok: true });
});
