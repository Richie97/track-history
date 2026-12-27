import { Hono, type Context } from "hono";
import type { AppContext } from "../types";
import { insertLaps, ownedSession } from "../db";
import { sanitizeChannels, sanitizeLaps, sanitizeLapStarts, sanitizeTrace } from "../lib/validate";
import { sanitizeTraceGeo, trackPlace, type TraceGeo } from "../lib/geo";
import { buildSamplesSession, channelNames, parseSamplesRequest } from "../lib/samples";
import { findDuplicateSession } from "../lib/devicePlacement";

export const sessions = new Hono<AppContext>();

// Ownership check, next sort value, and insert in one statement: the SELECT
// yields no row for an event that isn't this user's, so nothing is inserted
// and RETURNING comes back empty.
function insertSession(
  c: Context<AppContext>,
  eventId: string,
  s: { label: string | null; notes: string | null; trace: unknown; channels: unknown; traceGeo: TraceGeo | null }
) {
  return c.env.DB.prepare(
    `INSERT INTO sessions (event_id, label, notes, sort, trace, channels, trace_geo)
     SELECT e.id, ?2, ?3, (SELECT COALESCE(MAX(sort), 0) + 1 FROM sessions WHERE event_id = e.id), ?4, ?5, ?7
     FROM events e WHERE e.id = ?1 AND e.user_id = ?6
     RETURNING id`
  )
    .bind(
      eventId,
      s.label,
      s.notes,
      s.trace ? JSON.stringify(s.trace) : null,
      s.channels ? JSON.stringify(s.channels) : null,
      c.get("userId"),
      s.traceGeo ? JSON.stringify(s.traceGeo) : null
    )
    .first<{ id: number }>();
}

sessions.post("/events/:id/sessions", async (c) => {
  const eventId = c.req.param("id");
  const body = await c.req.json<{ label?: string; notes?: string; laps?: number[]; lap_starts?: unknown; trace?: unknown; trace_geo?: unknown; channels?: unknown }>();
  const trace = sanitizeTrace(body.trace);
  if (trace === undefined) return c.json({ error: "invalid trace" }, 400);
  const channels = sanitizeChannels(body.channels);
  if (channels === undefined) return c.json({ error: "invalid channels" }, 400);
  // Where the trace lies (NS-53). Anything implausible is stored as null
  // rather than refused: a map backdrop is not worth a session.
  const traceGeo = sanitizeTraceGeo(body.trace_geo, trace);
  const laps = sanitizeLaps(body.laps);
  // A paired device (NS-62) re-sends what it forgot it sent: the same laps at
  // the same track and weekend are answered with the stored session, and
  // nothing is written. 200, not 201. A Settings token always inserts.
  if (c.get("apiClientId")) {
    const dup = await findDuplicateSession(c.env.DB, c.get("userId"), eventId, laps);
    if (dup) return c.json({ id: dup.id, duplicate: true }, 200);
  }
  const session = await insertSession(c, eventId, {
    label: body.label ?? null,
    notes: body.notes ?? null,
    trace,
    channels,
    traceGeo,
  });
  if (!session) return c.json({ error: "not found" }, 404);
  await insertLaps(c.env.DB, session.id, laps, sanitizeLapStarts(body.lap_starts, body.laps));
  return c.json({ id: session.id }, 201);
});

// A session from raw telemetry samples (lib/samples.ts): the device sends
// what it logged and the server does what the web importer does with a file.
// The samples are not stored, only the session derived from them. The track's
// known start/finish line is read only when the request brings no timing.
sessions.post("/events/:id/sessions/telemetry", async (c) => {
  const eventId = c.req.param("id");
  const userId = c.get("userId");
  const parsed = parseSamplesRequest(await c.req.json());
  if (!parsed.ok) return c.json({ error: parsed.error }, 400);
  const req = parsed.value;
  const event = await c.env.DB.prepare("SELECT track_id FROM events WHERE id = ? AND user_id = ?")
    .bind(eventId, userId)
    .first<{ track_id: number }>();
  if (!event) return c.json({ error: "not found" }, 404);
  let trackSf = null;
  if (!req.laps && !req.startFinish) {
    const place = await c.env.DB.prepare(
      `SELECT s.trace, s.trace_geo FROM sessions s JOIN events e ON e.id = s.event_id
       WHERE e.user_id = ? AND e.track_id = ? AND s.trace IS NOT NULL AND s.trace_geo IS NOT NULL
       ORDER BY e.start_date DESC, s.id DESC LIMIT 1`
    )
      .bind(userId, event.track_id)
      .first<{ trace: string; trace_geo: string }>();
    trackSf = place ? (trackPlace(place.trace, place.trace_geo)?.sf ?? null) : null;
  }
  const built = buildSamplesSession(req, trackSf);
  if (!built.ok) return c.json({ error: built.error }, 422);
  const s = built.value;
  // A paired device's duplicate (NS-62): nothing is inserted. When the stored
  // session came in with lap times only, this send's line and channels are
  // written onto it, so the driver gets the telemetry and keeps the session's
  // lap ids (and the comments and clips on them). One that has either already
  // is never overwritten: the guard is in the UPDATE, so a race can't either.
  // The triggers on `channels` re-derive laps.device_timed, the conditions
  // and the odometer, as for an insert.
  if (c.get("apiClientId")) {
    const dup = await findDuplicateSession(c.env.DB, userId, eventId, s.laps);
    if (dup) {
      let upgraded = false;
      if (dup.bare && (s.trace || s.channels)) {
        const res = await c.env.DB.prepare(
          `UPDATE sessions SET trace = ?1, channels = ?2, trace_geo = ?3
            WHERE id = ?4 AND trace IS NULL AND channels IS NULL
              AND event_id IN (SELECT id FROM events WHERE user_id = ?5)`
        )
          .bind(
            s.trace ? JSON.stringify(s.trace) : null,
            s.channels ? JSON.stringify(s.channels) : null,
            s.traceGeo ? JSON.stringify(s.traceGeo) : null,
            dup.id,
            userId
          )
          .run();
        upgraded = res.meta.changes > 0;
      }
      if (!upgraded) return c.json({ id: dup.id, duplicate: true }, 200);
      return c.json(
        { id: dup.id, duplicate: true, upgraded: true, laps: s.laps, timing: s.timing, channels: channelNames(s.channels), trace: !!s.trace },
        200
      );
    }
  }
  const session = await insertSession(c, eventId, {
    label: req.label,
    notes: req.notes,
    trace: s.trace,
    channels: s.channels,
    traceGeo: s.traceGeo,
  });
  if (!session) return c.json({ error: "not found" }, 404);
  await insertLaps(c.env.DB, session.id, s.laps);
  return c.json({ id: session.id, laps: s.laps, timing: s.timing, channels: channelNames(s.channels), trace: !!s.trace }, 201);
});

// Writes only the keys present (NS-40), the PUT /events/:id rule: a body
// carrying just `notes` leaves the label alone, and an explicit null — or an
// empty string, after trimming — clears. Every offline mirror (offline.js and
// both native OfflinePatch) applies the same rule.
sessions.put("/sessions/:id", async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return c.json({ error: "invalid body" }, 400);
  const sets: string[] = [];
  const binds: (string | null)[] = [];
  for (const key of ["label", "notes"] as const) {
    if (!(key in body)) continue;
    const v = body[key];
    if (v !== null && typeof v !== "string") return c.json({ error: `${key} must be a string or null` }, 400);
    sets.push(`${key} = ?`);
    binds.push(typeof v === "string" && v.trim() ? v.trim() : null);
  }
  if (!sets.length) return c.json({ error: "nothing to update" }, 400);
  const res = await c.env.DB.prepare(
    `UPDATE sessions SET ${sets.join(", ")} WHERE id = ? AND event_id IN (SELECT id FROM events WHERE user_id = ?)`
  )
    .bind(...binds, c.req.param("id"), c.get("userId"))
    .run();
  if (!res.meta.changes) return c.json({ error: "not found" }, 404);
  return c.json({ ok: true });
});

sessions.delete("/sessions/:id", async (c) => {
  const res = await c.env.DB.prepare(
    "DELETE FROM sessions WHERE id = ? AND event_id IN (SELECT id FROM events WHERE user_id = ?)"
  )
    .bind(c.req.param("id"), c.get("userId"))
    .run();
  if (!res.meta.changes) return c.json({ error: "not found" }, 404);
  return c.json({ ok: true });
});

sessions.post("/sessions/:id/laps", async (c) => {
  const s = await ownedSession(c.env.DB, c.get("userId"), c.req.param("id"));
  if (!s) return c.json({ error: "not found" }, 404);
  const body = await c.req.json<{ laps?: number[] }>();
  const laps = sanitizeLaps(body.laps);
  if (!laps.length) return c.json({ error: "laps required" }, 400);
  await insertLaps(c.env.DB, s.id, laps);
  return c.json({ ok: true }, 201);
});

sessions.delete("/laps/:id", async (c) => {
  const res = await c.env.DB.prepare(
    `DELETE FROM laps WHERE id = ? AND session_id IN (
       SELECT s.id FROM sessions s JOIN events e ON e.id = s.event_id WHERE e.user_id = ?
     )`
  )
    .bind(c.req.param("id"), c.get("userId"))
    .run();
  if (!res.meta.changes) return c.json({ error: "not found" }, 404);
  return c.json({ ok: true });
});
