import { Hono } from "hono";
import { clipYouTube } from "../lib/youtube";
import type { AppContext, Ctx } from "../types";
import {
  type BaselineRow,
  eventBaselineStmt,
  eventSelect,
  lastEventSetup,
  listEvents,
  ownedEvent,
  parseBaseline,
  parseSetupRows,
  resolveTrack,
  traceDonorForEventStmt,
  vehicleIdForCar,
} from "../db";
import { type DonorRow, resolveTraceGeo } from "../lib/geo";
import { type EventRow, withComputed } from "../lib/stats";
import { isValidConditions, isValidTemp, sanitizeChecklist, sanitizeSetup } from "../lib/validate";
import { carriedInto, overrideOf, resolveSetups } from "../lib/setups";
import { COST_FIELDS, isValidCostCents } from "../lib/costs";
import { requireEntitlement } from "../middleware";
import { isEntitled, stripProFields } from "../lib/entitlement";
import { deviceVehicle } from "../lib/apiTokens";
import { findEventForDevice } from "../lib/devicePlacement";

export const events = new Hono<AppContext>();

// Validate conditions/temp_f/checklist/track_hours and the four cost line
// items off `body`, returning either the normalized values or an error
// message. checklist is stored as JSON text.
function validateExtras(body: any): { error: string } | { values: Record<string, unknown> } {
  const values: Record<string, unknown> = {};
  if ("conditions" in body) {
    if (!isValidConditions(body.conditions)) return { error: "invalid conditions" };
    values.conditions = body.conditions ?? null;
  }
  if ("temp_f" in body) {
    if (!isValidTemp(body.temp_f)) return { error: "invalid temp_f" };
    values.temp_f = body.temp_f ?? null;
  }
  if ("checklist" in body) {
    const checklist = sanitizeChecklist(body.checklist);
    if (checklist === undefined) return { error: "invalid checklist" };
    values.checklist = checklist ? JSON.stringify(checklist) : null;
  }
  if ("track_hours" in body) {
    const v = body.track_hours;
    if (v != null && (typeof v !== "number" || !Number.isFinite(v) || v <= 0 || v > 200))
      return { error: "invalid track_hours" };
    values.track_hours = v ?? null;
  }
  // Costs (#147): whole non-negative cents, each line item independent, null
  // meaning "not entered" rather than free.
  for (const field of COST_FIELDS) {
    if (!(field in body)) continue;
    if (!isValidCostCents(body[field])) return { error: `invalid ${field}` };
    values[field] = body[field] ?? null;
  }
  return { values };
}

// The garage link for an event's car text, and the text to store with it.
// The usual rule first: the garage car the text names (vehicleIdForCar).
// A paired device (NS-62) spells the car its own way, so when the text names
// no garage car its request falls back to the car the driver chose for the
// device, and the text is rewritten to that car's name — the link is
// re-derived from the text on every save, so the text must back it (the rule
// POST /vehicles/:id/claim follows). A Settings token or a session never
// falls back, and gets `car` back unchanged.
async function eventCar(c: Ctx, userId: number, car: unknown): Promise<{ vehicleId: number | null; car: unknown }> {
  const db = c.env.DB;
  const text = typeof car === "string" ? car : null;
  if (!c.get("apiClientId")) return { vehicleId: await vehicleIdForCar(db, userId, text), car };
  const [named, device] = await Promise.all([vehicleIdForCar(db, userId, text), deviceVehicle(db, userId, c.get("apiTokenId"))]);
  if (named != null) return { vehicleId: named, car };
  if (device) return { vehicleId: device.id, car: device.name };
  return { vehicleId: null, car };
}

events.get("/events", async (c) => {
  return c.json(await listEvents(c.env.DB, c.get("userId"), c.req.query("track_id")));
});

events.post("/events", async (c) => {
  const body = await c.req.json<any>();
  if (!body.start_date) return c.json({ error: "start_date required" }, 400);
  const extras = validateExtras(body);
  if ("error" in extras) return c.json({ error: extras.error }, 400);
  // car is free text; the garage link is matched by name so parts and setups
  // can hang off a real vehicle row. Independent of the track lookup, so the
  // two queries run concurrently.
  const [trackId, { vehicleId, car }] = await Promise.all([
    resolveTrack(c.env.DB, c.get("userId"), body),
    eventCar(c, c.get("userId"), body.car),
  ]);
  if (!trackId) return c.json({ error: "track required" }, 400);
  // A paired device (NS-62) makes an event per day and track of its own; when
  // the driver already has one there that covers the date, the device is
  // answered that event and nothing is written, so the driver's club, notes,
  // costs and car stay as they are. 200, not 201: nothing was created.
  if (c.get("apiClientId")) {
    const existing = await findEventForDevice(c.env.DB, c.get("userId"), trackId, body.start_date, vehicleId);
    if (existing != null) return c.json({ id: existing, existing: true }, 200);
  }
  const row = await c.env.DB.prepare(
    `INSERT INTO events (user_id, track_id, start_date, days, club, run_group, car, vehicle_id, notes,
                         conditions, temp_f, checklist, best_time_ms, track_hours,
                         cost_entry_cents, cost_fuel_cents, cost_travel_cents, cost_misc_cents)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`
  )
    .bind(
      c.get("userId"),
      trackId,
      body.start_date,
      body.days ?? 1,
      body.club ?? null,
      body.run_group ?? null,
      car ?? null,
      vehicleId,
      body.notes ?? null,
      extras.values.conditions ?? null,
      extras.values.temp_f ?? null,
      extras.values.checklist ?? null,
      body.best_time_ms ?? null,
      extras.values.track_hours ?? null,
      ...COST_FIELDS.map((field) => extras.values[field] ?? null)
    )
    .first<{ id: number }>();
  return c.json({ id: row!.id }, 201);
});

events.get("/events/:id", async (c) => {
  const userId = c.get("userId");
  const id = c.req.param("id");
  const db = c.env.DB;
  // One round trip for the whole page; child rows are discarded on the 404
  // path, so nothing leaks when the event isn't this user's.
  const [eventRes, sessionRes, lapRes, setupRes, donorRes, baselineRes] = await db.batch([
    db.prepare(eventSelect("WHERE e.user_id = ? AND e.id = ?")).bind(userId, id),
    db
      .prepare(
        "SELECT id, label, notes, sort, trace, trace_geo, channels, ambient_c, elevation_m FROM sessions WHERE event_id = ? ORDER BY sort, id"
      )
      .bind(id),
    db
      .prepare(
        `SELECT l.id, l.session_id, l.lap_num, l.time_ms,
                k.id AS clip_id, k.duration_ms AS clip_duration_ms, k.lap_offset_ms AS clip_lap_offset_ms, k.size_bytes AS clip_size_bytes,
                y.status AS yt_status, y.privacy AS yt_privacy, y.video_id AS yt_video_id
           FROM laps l JOIN sessions s ON s.id = l.session_id
           LEFT JOIN lap_clips k ON k.lap_id = l.id AND k.status = 'ready'
           LEFT JOIN youtube_uploads y ON y.clip_id = k.id
          WHERE s.event_id = ? ORDER BY l.session_id, l.lap_num`
      )
      .bind(id),
    db.prepare("SELECT day, data FROM setups WHERE event_id = ? ORDER BY day").bind(id),
    traceDonorForEventStmt(db, userId, id),
    eventBaselineStmt(db, userId, id),
  ]);
  const event = eventRes.results[0] as EventRow | undefined;
  if (!event) return c.json({ error: "not found" }, 404);

  // `channels` is the one Pro field (NS-32 rule 4): a free account gets the
  // session, its laps and its `trace` — the track map is free — with the
  // per-lap channel arrays nulled, which is exactly the shape every client
  // already renders as "no channel data".
  const entitled = isEntitled(c.get("entitledUntil"), Date.now());
  // `ambient_c` / `elevation_m` (migration 0020) ride alongside and are *not*
  // stripped: they are conditions, not analysis (#191).
  const donor = donorRes.results[0] as DonorRow | undefined;
  const sessions = (
    sessionRes.results as {
      id: number;
      label: string | null;
      notes: string | null;
      sort: number;
      trace: string | null;
      trace_geo: string | null;
      channels: string | null;
      ambient_c: number | null;
      elevation_m: number | null;
    }[]
  ).map((s) => {
    const trace = s.trace ? JSON.parse(s.trace) : null;
    return stripProFields(
      {
        ...s,
        trace,
        // Where the trace lies (NS-53): the session's own anchor, else one
        // borrowed from the newest anchored session at this track and marked
        // `approx`, else null. Free, like the trace.
        trace_geo: resolveTraceGeo(trace, s.trace_geo, donor),
        channels: s.channels ? JSON.parse(s.channels) : null,
      },
      entitled
    );
  });
  // `clip` (NS-45): a ready best-lap video, or null. Not stripped for a free
  // account — the clip's existence is the driver's data, and the locked player
  // is the offer; only the URL to play it is Pro. Its `youtube` (NS-46) is the
  // upload of it, or null — not stripped either: the link is the driver's. The
  // coach mount's COACH_CLIP_FIELDS allow-list drops it without an edit.
  const laps = (
    lapRes.results as {
      id: number;
      session_id: number;
      lap_num: number;
      time_ms: number;
      clip_id: number | null;
      clip_duration_ms: number | null;
      clip_lap_offset_ms: number | null;
      clip_size_bytes: number | null;
      yt_status: "queued" | "uploading" | "done" | "failed" | null;
      yt_privacy: "private" | "unlisted" | "public" | null;
      yt_video_id: string | null;
    }[]
  ).map(({ clip_id, clip_duration_ms, clip_lap_offset_ms, clip_size_bytes, yt_status, yt_privacy, yt_video_id, ...l }) => ({
    ...l,
    clip:
      clip_id == null
        ? null
        : {
            id: clip_id,
            duration_ms: clip_duration_ms,
            lap_offset_ms: clip_lap_offset_ms,
            size_bytes: clip_size_bytes,
            youtube: yt_status ? clipYouTube({ status: yt_status, privacy: yt_privacy!, video_id: yt_video_id }) : null,
          },
  }));

  const sessionsWithLaps = sessions.map((s) => ({
    ...s,
    laps: laps.filter((l) => l.session_id === s.id),
  }));
  // Setup sheets arrive resolved (NS-61): the car's baseline active on the
  // event's date, each day's stored override laid on it and carried forward.
  // `inherited` marks a day with no override of its own; `setup_baseline` is
  // what the days were resolved against, so a client can mark what differs.
  const baseline = parseBaseline(baselineRes.results[0] as BaselineRow | undefined);
  const setups = resolveSetups(baseline?.data, parseSetupRows(setupRes.results), event.days);
  return c.json({ ...withComputed(event), sessions: sessionsWithLaps, setups, setup_baseline: baseline });
});

events.put("/events/:id", async (c) => {
  const id = c.req.param("id");
  const userId = c.get("userId");
  if (!(await ownedEvent(c.env.DB, userId, id))) return c.json({ error: "not found" }, 404);
  const body = await c.req.json<any>();
  // The track lookup and the garage-link re-match are independent — run them
  // concurrently. A car change re-matches the garage link (clearing it when
  // the name no longer names a garage vehicle; a paired device falls back to
  // its own car, see eventCar).
  const [trackId, carLink] = await Promise.all([
    body.track_id || body.track_name ? resolveTrack(c.env.DB, userId, body) : undefined,
    "car" in body ? eventCar(c, userId, body.car) : undefined,
  ]);
  if (trackId === null) return c.json({ error: "invalid track" }, 400);

  const fields: string[] = [];
  const values: unknown[] = [];
  const set = (col: string, val: unknown) => {
    fields.push(`${col} = ?`);
    values.push(val);
  };
  if (trackId !== undefined) set("track_id", trackId);
  for (const col of ["start_date", "days", "club", "run_group", "notes", "best_time_ms"]) {
    if (col in body) set(col, body[col]);
  }
  if (carLink) {
    set("car", carLink.car);
    set("vehicle_id", carLink.vehicleId);
  }
  const extras = validateExtras(body);
  if ("error" in extras) return c.json({ error: extras.error }, 400);
  for (const [col, val] of Object.entries(extras.values)) set(col, val);
  if (!fields.length) return c.json({ ok: true });
  values.push(id);
  await c.env.DB.prepare(`UPDATE events SET ${fields.join(", ")} WHERE id = ?`)
    .bind(...values)
    .run();
  return c.json({ ok: true });
});

events.delete("/events/:id", async (c) => {
  const res = await c.env.DB.prepare("DELETE FROM events WHERE id = ? AND user_id = ?")
    .bind(c.req.param("id"), c.get("userId"))
    .run();
  if (!res.meta.changes) return c.json({ error: "not found" }, 404);
  return c.json({ ok: true });
});

// ---------- setup sheets (one per event day) ----------------------------------

const parseDay = (raw: string): number | null => {
  const day = Number(raw);
  return Number.isInteger(day) && day >= 1 && day <= 14 ? day : null;
};

// The body is the complete sheet the driver saw and edited. What is stored is
// only its difference from what the day inherits (NS-61) — the car's baseline
// and the days before — so a value left as inherited keeps following the car,
// and every client, old or new, sends the same thing.
events.put("/events/:id/setups/:day", requireEntitlement, async (c) => {
  const id = c.req.param("id");
  const userId = c.get("userId");
  const day = parseDay(c.req.param("day"));
  if (day == null) return c.json({ error: "invalid day" }, 400);
  const setup = sanitizeSetup(await c.req.json());
  if (setup === undefined) return c.json({ error: "invalid setup" }, 400);
  if (setup === null) return c.json({ error: "empty setup — delete it instead" }, 400);
  const db = c.env.DB;
  const [eventRes, earlierRes, baselineRes] = await db.batch([
    db.prepare("SELECT id FROM events WHERE id = ? AND user_id = ?").bind(id, userId),
    db.prepare("SELECT day, data FROM setups WHERE event_id = ? AND day < ? ORDER BY day").bind(id, day),
    eventBaselineStmt(db, userId, id),
  ]);
  if (!eventRes.results.length) return c.json({ error: "not found" }, 404);
  const baseline = parseBaseline(baselineRes.results[0] as BaselineRow | undefined);
  const override = overrideOf(setup, carriedInto(baseline?.data, parseSetupRows(earlierRes.results), day));
  // Ownership rides in the write as well as the read above: the SELECT yields
  // no row for an event that isn't this user's. A sheet that says nothing the
  // day doesn't already inherit stores no row at all.
  if (override == null) {
    await db
      .prepare("DELETE FROM setups WHERE event_id = ?1 AND day = ?2 AND EXISTS (SELECT 1 FROM events WHERE id = ?1 AND user_id = ?3)")
      .bind(id, day, userId)
      .run();
    return c.json({ ok: true });
  }
  const res = await db
    .prepare(
      `INSERT INTO setups (event_id, day, data)
       SELECT id, ?2, ?3 FROM events WHERE id = ?1 AND user_id = ?4
       ON CONFLICT(event_id, day) DO UPDATE SET data = excluded.data`
    )
    .bind(id, day, JSON.stringify(override), userId)
    .run();
  if (!res.meta.changes) return c.json({ error: "not found" }, 404);
  return c.json({ ok: true });
});

// Removes a day's own sheet, which puts the day back on what it inherits.
// A day with nothing of its own is already there, so that is a success, not a
// 404 — a client showing an inherited sheet cannot tell the two apart, and a
// replayed offline delete must not fail. Only an event that isn't this user's
// is not found.
events.delete("/events/:id/setups/:day", requireEntitlement, async (c) => {
  const id = c.req.param("id");
  const userId = c.get("userId");
  const day = parseDay(c.req.param("day"));
  if (day == null) return c.json({ error: "invalid day" }, 400);
  const [eventRes] = await c.env.DB.batch([
    c.env.DB.prepare("SELECT id FROM events WHERE id = ? AND user_id = ?").bind(id, userId),
    c.env.DB.prepare(
      "DELETE FROM setups WHERE event_id = ?1 AND day = ?2 AND EXISTS (SELECT 1 FROM events WHERE id = ?1 AND user_id = ?3)"
    ).bind(id, day, userId),
  ]);
  if (!eventRes.results.length) return c.json({ error: "not found" }, 404);
  return c.json({ ok: true });
});

// Copy-forward prefill for a day's blank setup form. Since NS-61 a day with
// anything to inherit already has a resolved sheet in the event detail, so
// this answers the case that is left: no baseline on the car and no earlier
// day — where the form still starts from the car's last event. It returns the
// day's inherited sheet when there is one, so a client that asks anyway gets
// the same answer as the event page.
events.get("/events/:id/setups/prefill", requireEntitlement, async (c) => {
  const id = c.req.param("id");
  const userId = c.get("userId");
  const day = parseDay(c.req.query("day") ?? "1") ?? 1;
  const db = c.env.DB;
  const [eventRes, earlierRes, baselineRes] = await db.batch([
    db.prepare("SELECT id, vehicle_id, start_date FROM events WHERE id = ? AND user_id = ?").bind(id, userId),
    db.prepare("SELECT day, data FROM setups WHERE event_id = ? AND day < ? ORDER BY day").bind(id, day),
    eventBaselineStmt(db, userId, id),
  ]);
  const event = eventRes.results[0] as
    | { id: number; vehicle_id: number | null; start_date: string }
    | undefined;
  if (!event) return c.json({ error: "not found" }, 404);

  const baseline = parseBaseline(baselineRes.results[0] as BaselineRow | undefined);
  const carried = carriedInto(baseline?.data, parseSetupRows(earlierRes.results), day);
  if (carried) return c.json({ data: carried });

  if (event.vehicle_id != null) {
    const prior = await lastEventSetup(db, userId, event.vehicle_id, { before: event.start_date, except: event.id });
    if (prior) return c.json({ data: prior });
  }
  return c.json({ data: null });
});
