// Heart rate on laps (NS-63, docs/specs/native/NS-63-heart-rate.md): off until
// the driver turns it on, and only ever the driver's own.
//
// Who can't reach it is as much of this file as who can. The router is in
// apiApp's list and nowhere else: not in TOKEN_ROUTERS, so an API token or a
// paired device gets a 403, and none of its paths is in COACH_ROUTES, so a
// coach gets a 404. No other response carries heart rate (GET /me says only
// whether the switch is on), which is what keeps the coach views, share links,
// leaderboards, public track pages and MCP tools as they were.
// test/api/heart-rate.test.ts walks all of them.
//
// Reading it is Pro, like every trace beyond speed, throttle and brake.
// Writing, deleting and exporting it are free: no write route checks
// entitlement, and a lapsed driver can always remove it.
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { AppContext } from "../types";
import { requireEntitlement } from "../middleware";
import { parseHeartRate, parseLapStarts } from "../lib/heartRate";
import { importedFile, recordingClock } from "../../public/js/heart-rate.js";

export const heartRate = new Hono<AppContext>();

export const MAX_HEART_BODY_BYTES = 1024 * 1024;

// The laps of the signed-in driver, and of one of their sessions: what every
// delete below is scoped by.
const OWN_LAPS =
  "SELECT l.id FROM laps l JOIN sessions s ON s.id = l.session_id JOIN events e ON e.id = s.event_id WHERE e.user_id = ?1";

const deleteAllStmt = (db: D1Database, userId: number) =>
  db.prepare(`DELETE FROM lap_heart_rate WHERE lap_id IN (${OWN_LAPS})`).bind(userId);

// Both reads are answered live and kept by nothing. `Vary: *` is for a service
// worker older than this route: it stores every GET under /api, whatever
// Cache-Control says, and it runs the page until the new one takes over. Cache
// Storage refuses an answer that varies on everything (test/api/heart-rate.test.ts).
const live = (c: Context<AppContext>) => {
  c.header("Cache-Control", "no-store");
  c.header("Vary", "*");
};

// What Settings shows: the switch, and the latest session with a reading and
// where it came from. No figures, so it isn't gated.
heartRate.get("/me/heart-rate", async (c) => {
  const userId = c.get("userId");
  const [user, last] = await c.env.DB.batch([
    c.env.DB.prepare("SELECT heart_rate_on_at FROM users WHERE id = ?").bind(userId),
    c.env.DB
      .prepare(
        `SELECT e.id AS event_id, s.id AS session_id, s.label AS session_label, t.name AS track_name, e.start_date, h.source
           FROM lap_heart_rate h JOIN laps l ON l.id = h.lap_id JOIN sessions s ON s.id = l.session_id
           JOIN events e ON e.id = s.event_id JOIN tracks t ON t.id = e.track_id
          WHERE e.user_id = ? ORDER BY e.start_date DESC, s.id DESC LIMIT 1`
      )
      .bind(userId),
  ]);
  live(c);
  const row = user.results[0] as { heart_rate_on_at: number | null } | undefined;
  return c.json({ on: row?.heart_rate_on_at != null, last: last.results[0] ?? null });
});

// The switch. Turning it on stamps when (kept if it is on already). Turning it
// off clears that and deletes every stored reading, in the same batch.
heartRate.put("/me/heart-rate", async (c) => {
  const userId = c.get("userId");
  const body = await c.req.json<{ on?: unknown }>().catch(() => null);
  if (typeof body?.on !== "boolean") return c.json({ error: "on must be true or false" }, 400);
  if (body.on) {
    await c.env.DB.prepare("UPDATE users SET heart_rate_on_at = COALESCE(heart_rate_on_at, ?) WHERE id = ?")
      .bind(Date.now(), userId)
      .run();
  } else {
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE users SET heart_rate_on_at = NULL WHERE id = ?").bind(userId),
      deleteAllStmt(c.env.DB, userId),
    ]);
  }
  return c.json({ ok: true });
});

// Every stored reading, with the switch left as it is.
heartRate.delete("/me/heart-rate", async (c) => {
  await deleteAllStmt(c.env.DB, c.get("userId")).run();
  return c.json({ ok: true });
});

const limit = bodyLimit({
  maxSize: MAX_HEART_BODY_BYTES,
  onError: (c) => c.json({ error: "request body over 1 MiB" }, 413),
});

// One session's readings, replacing whatever it had. A lap is matched on its
// number and its time together, so a list edited since the phone saved it
// can't put one lap's readings on another; a lap that matches nothing is
// skipped. The consent is checked in the insert itself, so a switch turned off
// at the same moment wins.
//
// `again` says the phone has sent this session before. If nothing is stored
// for it now, the driver has deleted it, here or on another device, and a late
// sync must not bring it back: 409, and the phone stops looking.
//
// `clock_shift_min` comes with an imported session: how far the driver moved
// the car's clock to line it up. Kept with the session for the next look.
heartRate.put("/sessions/:id/heart-rate", limit, async (c) => {
  const db = c.env.DB;
  const userId = c.get("userId");
  const id = c.req.param("id");
  const parsed = parseHeartRate(await c.req.json().catch(() => null));
  const state = await db
    .prepare(
      `SELECT u.heart_rate_on_at AS on_at,
              EXISTS (SELECT 1 FROM lap_heart_rate h JOIN laps l ON l.id = h.lap_id WHERE l.session_id = s.id) AS stored
         FROM sessions s JOIN events e ON e.id = s.event_id JOIN users u ON u.id = e.user_id
        WHERE s.id = ? AND e.user_id = ?`
    )
    .bind(id, userId)
    .first<{ on_at: number | null; stored: number }>();
  if (!state) return c.json({ error: "not found" }, 404);
  if (state.on_at == null) return c.json({ error: "Heart rate is off." }, 409);
  if (!parsed.ok) return c.json({ error: parsed.error }, 400);
  const { source, laps, again, clockShiftMin } = parsed.value;
  if (again && !state.stored) return c.json({ error: "This session's heart rate was deleted." }, 409);
  const [, added] = await db.batch<{ lap_id: number }>([
    db.prepare(`DELETE FROM lap_heart_rate WHERE lap_id IN (${OWN_LAPS} AND s.id = ?2)`).bind(userId, id),
    db
      .prepare(
        `INSERT INTO lap_heart_rate (lap_id, source, avg_bpm, max_bpm, readings)
         SELECT l.id, ?3, j.value ->> '$.avg', j.value ->> '$.max', j.value -> '$.readings'
           FROM json_each(?4) j
           JOIN laps l ON l.session_id = ?2 AND l.lap_num = j.value ->> '$.lap_num' AND l.time_ms = j.value ->> '$.time_ms'
           JOIN sessions s ON s.id = l.session_id JOIN events e ON e.id = s.event_id JOIN users u ON u.id = e.user_id
          WHERE u.id = ?1 AND u.heart_rate_on_at IS NOT NULL
         RETURNING lap_id`
      )
      .bind(userId, id, source, JSON.stringify(laps)),
    ...(clockShiftMin === null ? [] : [db.prepare("UPDATE sessions SET clock_shift_min = ? WHERE id = ?").bind(clockShiftMin, id)]),
  ]);
  return c.json({ ok: true, laps: added.results.length });
});

heartRate.delete("/sessions/:id/heart-rate", async (c) => {
  const userId = c.get("userId");
  const id = c.req.param("id");
  const [found] = await c.env.DB.batch([
    c.env.DB
      .prepare("SELECT 1 FROM sessions s JOIN events e ON e.id = s.event_id WHERE s.id = ? AND e.user_id = ?")
      .bind(id, userId),
    c.env.DB.prepare(`DELETE FROM lap_heart_rate WHERE lap_id IN (${OWN_LAPS} AND s.id = ?2)`).bind(userId, id),
  ]);
  if (!found.results.length) return c.json({ error: "not found" }, 404);
  return c.json({ ok: true });
});

// An event's laps that have heart rate, for its own driver. A read of its own
// and never part of the event detail; no client keeps it in its offline cache.
heartRate.get("/events/:id/heart-rate", requireEntitlement, async (c) => {
  const binds = [c.req.param("id"), c.get("userId")];
  const [found, rows] = await c.env.DB.batch([
    c.env.DB.prepare("SELECT 1 FROM events WHERE id = ? AND user_id = ?").bind(...binds),
    c.env.DB
      .prepare(
        `SELECT h.lap_id, h.source, h.avg_bpm, h.max_bpm, h.readings
           FROM lap_heart_rate h JOIN laps l ON l.id = h.lap_id JOIN sessions s ON s.id = l.session_id
           JOIN events e ON e.id = s.event_id
          WHERE e.id = ? AND e.user_id = ? ORDER BY s.sort, s.id, l.lap_num`
      )
      .bind(...binds),
  ]);
  if (!found.results.length) return c.json({ error: "not found" }, 404);
  const laps = (rows.results as { lap_id: number; source: string; avg_bpm: number; max_bpm: number; readings: string }[]).map(
    (r) => ({ lap_id: r.lap_id, source: r.source, avg: r.avg_bpm, max: r.max_bpm, readings: JSON.parse(r.readings) })
  );
  live(c);
  return c.json({ laps });
});

// Past sessions a phone can look for heart rate in (Sync rates): the driver's
// imported ones whose recording's file name carries a date and a time, newest
// event first. `recorded` is that date and time as the recorder's clock had
// them, so it has no zone and may be wrong; the phone shows it against the
// heart rate it finds and lets the driver move it, and `clock_shift_min` is how
// far they last did (null if never). `start_ms` is null for a lap
// whose place in the recording isn't known: the phone asks for the recording,
// reads it where it is, and sends the places to the route below.
type PastRow = {
  id: number; label: string | null; notes: string | null; event_id: number; track_name: string;
  start_date: string; days: number; clock_shift_min: number | null; stored: number; laps: string;
};
heartRate.get("/me/heart-rate/past", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT s.id, s.label, s.notes, e.id AS event_id, t.name AS track_name, e.start_date, e.days, s.clock_shift_min,
            EXISTS (SELECT 1 FROM lap_heart_rate h JOIN laps l ON l.id = h.lap_id WHERE l.session_id = s.id) AS stored,
            (SELECT json_group_array(json_object('lap_num', l.lap_num, 'time_ms', l.time_ms, 'start_ms', l.start_ms) ORDER BY l.lap_num)
               FROM laps l WHERE l.session_id = s.id) AS laps
       FROM sessions s JOIN events e ON e.id = s.event_id JOIN tracks t ON t.id = e.track_id
      WHERE e.user_id = ? AND s.notes LIKE 'Imported from %' AND EXISTS (SELECT 1 FROM laps l WHERE l.session_id = s.id)
      ORDER BY e.start_date DESC, e.id DESC, s.sort, s.id`
  )
    .bind(c.get("userId"))
    .all<PastRow>();
  live(c);
  const sessions = results.flatMap(({ notes, stored, laps, ...s }) => {
    const file = importedFile(notes);
    const recorded = recordingClock(file);
    return file && recorded ? [{ ...s, file, recorded, has_heart_rate: !!stored, laps: JSON.parse(laps) }] : [];
  });
  return c.json({ sessions });
});

// Where in its recording each of a session's laps began, for a session imported
// before that was kept. Matched on number and time together, as the readings
// are; a lap that matches nothing is skipped. No heart rate is in it, so the
// switch isn't asked.
heartRate.put("/sessions/:id/lap-starts", limit, async (c) => {
  const userId = c.get("userId");
  const id = c.req.param("id");
  const parsed = parseLapStarts(await c.req.json().catch(() => null));
  const owned = await c.env.DB.prepare("SELECT 1 FROM sessions s JOIN events e ON e.id = s.event_id WHERE s.id = ? AND e.user_id = ?")
    .bind(id, userId)
    .first();
  if (!owned) return c.json({ error: "not found" }, 404);
  if (!parsed.ok) return c.json({ error: parsed.error }, 400);
  const res = await c.env.DB.prepare(
    `UPDATE laps SET start_ms = j.value ->> '$.start_ms' FROM json_each(?1) j
      WHERE laps.session_id = ?2 AND laps.lap_num = j.value ->> '$.lap_num' AND laps.time_ms = j.value ->> '$.time_ms'
      RETURNING laps.id`
  )
    .bind(JSON.stringify(parsed.value), id)
    .all();
  return c.json({ ok: true, laps: res.results.length });
});
