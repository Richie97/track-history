// Past track days from a spreadsheet (NS-64, ticket 2;
// docs/specs/native/NS-64-first-ten-minutes.md, Part 2 → Server): many typed
// events added together or not at all, and taken back in one press.
//
// Free, and not in TOKEN_ROUTERS or COACH_ROUTES: it is the driver's own act,
// in the web app. The best laps are typed times (events.best_time_ms), so no
// lap row is made and nothing here can rank on a leaderboard (NS-33).

import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { AppContext } from "../types";
import { COST_FIELDS } from "../lib/costs";
import { MAX_IMPORT_BODY_BYTES, parseImport } from "../lib/imports";

export const imports = new Hono<AppContext>();

const findImport = (db: D1Database, userId: number, key: string) =>
  db
    .prepare("SELECT id, event_count FROM event_imports WHERE user_id = ? AND key = ?")
    .bind(userId, key)
    .first<{ id: number; event_count: number }>();

const limit = bodyLimit({
  maxSize: MAX_IMPORT_BODY_BYTES,
  onError: (c) => c.json({ error: "request body over 1 MiB" }, 413),
});

imports.post("/imports", limit, async (c) => {
  const db = c.env.DB;
  const userId = c.get("userId");
  const parsed = parseImport(await c.req.json().catch(() => null));
  if ("error" in parsed) return c.json({ error: parsed.error }, 400);
  const { key, rows } = parsed;

  // The same key again is the same import: the answer the client never got.
  const done = await findImport(db, userId, key);
  if (done) return c.json(done, 200);

  // One batch, which D1 runs as a transaction. The rows travel as one JSON
  // parameter opened with json_each, because D1 allows 100 bound parameters a
  // query. `importId` is read back by key inside each statement, since a
  // batch can't hand one statement's result to the next.
  const json = JSON.stringify(rows);
  const importId = "(SELECT id FROM event_imports WHERE user_id = ?1 AND key = ?3)";
  try {
    const [, , , row] = await db.batch([
      db
        .prepare("INSERT INTO event_imports (user_id, key, event_count, created_at) VALUES (?, ?, ?, ?)")
        .bind(userId, key, rows.length, Date.now()),
      // The tracks the driver lacks, each once however many lines spell it and
      // however they case it, as resolveTrack finds or makes one: MIN(key)
      // makes the first line's spelling the one that is kept.
      db
        .prepare(
          `INSERT INTO tracks (user_id, name, catalog_id, import_id)
           SELECT ?1, j.name, (SELECT c.id FROM track_catalog c WHERE c.name = j.name COLLATE NOCASE), ${importId}
             FROM (SELECT value ->> '$.track_name' AS name, MIN(key) AS first
                     FROM json_each(?2) GROUP BY (value ->> '$.track_name') COLLATE NOCASE) j
            WHERE NOT EXISTS (SELECT 1 FROM tracks t WHERE t.user_id = ?1 AND t.name = j.name COLLATE NOCASE)
            ORDER BY j.first`
        )
        .bind(userId, json, key),
      // …and the events, on the driver's own track of that name and the garage
      // car the text names, as vehicleIdForCar matches it.
      db
        .prepare(
          `INSERT INTO events (user_id, track_id, start_date, days, club, run_group, car, vehicle_id, notes,
                               conditions, temp_f, best_time_ms, ${COST_FIELDS.join(", ")}, import_id)
           SELECT ?1,
                  (SELECT t.id FROM tracks t WHERE t.user_id = ?1 AND t.name = (j.value ->> '$.track_name') COLLATE NOCASE ORDER BY t.id LIMIT 1),
                  j.value ->> '$.start_date', j.value ->> '$.days', j.value ->> '$.club', j.value ->> '$.run_group', j.value ->> '$.car',
                  (SELECT v.id FROM vehicles v WHERE v.user_id = ?1 AND v.name = (j.value ->> '$.car') COLLATE NOCASE ORDER BY v.id LIMIT 1),
                  j.value ->> '$.notes', j.value ->> '$.conditions', j.value ->> '$.temp_f', j.value ->> '$.best_time_ms',
                  ${COST_FIELDS.map((f) => `j.value ->> '$.${f}'`).join(", ")}, ${importId}
             FROM json_each(?2) j ORDER BY j.key`
        )
        .bind(userId, json, key),
      db.prepare("SELECT id, event_count FROM event_imports WHERE user_id = ? AND key = ?").bind(userId, key),
    ]);
    return c.json(row.results[0], 201);
  } catch (err) {
    // Two sends of one key at once: the second fails on UNIQUE (user_id, key)
    // with nothing written, and the first one's import is its answer.
    const raced = await findImport(db, userId, key);
    if (raced) return c.json(raced, 200);
    throw err;
  }
});

// What an undo leaves alone: an event that has since gained a session or a
// setup sheet holds something the list never had.
const KEPT = `(EXISTS (SELECT 1 FROM sessions s WHERE s.event_id = e.id) OR EXISTS (SELECT 1 FROM setups u WHERE u.event_id = e.id))`;

// The driver's imports, newest first: how many of each one's events are still
// there, and how many of those an undo would keep.
imports.get("/imports", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT i.id, i.event_count, i.created_at, COUNT(e.id) AS remaining,
            COALESCE(SUM(CASE WHEN e.id IS NOT NULL AND ${KEPT} THEN 1 ELSE 0 END), 0) AS kept
       FROM event_imports i LEFT JOIN events e ON e.import_id = i.id
      WHERE i.user_id = ? GROUP BY i.id ORDER BY i.created_at DESC, i.id DESC`
  )
    .bind(c.get("userId"))
    .all();
  return c.json(results);
});

// Undo. The import's events go, changes typed on them included, except those
// above; then the tracks it made that nothing uses any more. An event that
// stays stops belonging to an import (import_id ON DELETE SET NULL).
imports.delete("/imports/:id", async (c) => {
  const db = c.env.DB;
  const mine = [c.req.param("id"), c.get("userId")];
  const [found, gone, left] = await db.batch([
    db.prepare("SELECT id FROM event_imports WHERE id = ? AND user_id = ?").bind(...mine),
    db.prepare(`DELETE FROM events AS e WHERE e.import_id = ? AND e.user_id = ? AND NOT ${KEPT} RETURNING id`).bind(...mine),
    db.prepare("SELECT COUNT(*) AS n FROM events WHERE import_id = ? AND user_id = ?").bind(...mine),
    db
      .prepare(
        "DELETE FROM tracks WHERE import_id = ? AND user_id = ? AND NOT EXISTS (SELECT 1 FROM events e WHERE e.track_id = tracks.id)"
      )
      .bind(...mine),
    db.prepare("DELETE FROM event_imports WHERE id = ? AND user_id = ?").bind(...mine),
  ]);
  if (!found.results.length) return c.json({ error: "not found" }, 404);
  return c.json({ deleted: gone.results.length, kept: (left.results[0] as { n: number }).n });
});
