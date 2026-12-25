// The sample logbook (NS-64), /api/sample/*: what a new driver can look around
// before typing anything. Public and read-only — it holds nobody's data. There
// is no account behind it: the answers are files (public/sample/, written by
// tools/sample/generate.mjs), in the shapes a coach reads a student's logbook
// in, so the clients draw it with the pages they already have and no total,
// leaderboard, export or job has a row of it to leave out.
//
// Mounted outside apiApp (index.ts), so it exists neither under the coach
// mount nor in the MCP tools' copy.

import { type Context, Hono } from "hono";
import type { AppContext } from "../types";
import { SAMPLE_BASE_DATE, sampleShiftDays, shiftSample } from "../lib/sample";

// Every file there is. A route picks from this map and never builds a path
// from what it was sent.
export const SAMPLE_FILES = {
  profile: "/sample/profile.json",
  tracks: "/sample/tracks.json",
  events: "/sample/events.json",
  vehicles: "/sample/vehicles.json",
} as const;
export const SAMPLE_EVENT_FILES: ReadonlyMap<string, string> = new Map(
  Array.from({ length: 11 }, (_, i) => [String(i + 1), `/sample/event-${i + 1}.json`])
);

export const sample = new Hono<AppContext>();

// The dates move at most once a week, so an hour's cache costs nothing.
const CACHE = "public, max-age=3600";

async function read(c: Context<AppContext>, file: string): Promise<unknown> {
  const res = await c.env.ASSETS.fetch(new URL(file, c.req.url));
  const today = new Date().toISOString().slice(0, 10);
  return shiftSample(await res.json(), sampleShiftDays(SAMPLE_BASE_DATE, today));
}

sample.get("/me/profile", async (c) => c.json(await read(c, SAMPLE_FILES.profile), 200, { "Cache-Control": CACHE }));
sample.get("/tracks", async (c) => c.json(await read(c, SAMPLE_FILES.tracks), 200, { "Cache-Control": CACHE }));
sample.get("/vehicles", async (c) => c.json(await read(c, SAMPLE_FILES.vehicles), 200, { "Cache-Control": CACHE }));

sample.get("/events", async (c) => {
  const events = (await read(c, SAMPLE_FILES.events)) as { track_id: number }[];
  const trackId = c.req.query("track_id");
  return c.json(trackId ? events.filter((e) => String(e.track_id) === trackId) : events, 200, { "Cache-Control": CACHE });
});

sample.get("/events/:id", async (c) => {
  const file = SAMPLE_EVENT_FILES.get(c.req.param("id"));
  if (!file) return c.json({ error: "not found" }, 404);
  return c.json(await read(c, file), 200, { "Cache-Control": CACHE });
});

// Everything else, writes included, stops here rather than falling through to
// the signed-in /api router behind this mount.
sample.all("*", (c) => c.json({ error: "not found" }, 404));
