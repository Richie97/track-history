import { Hono } from "hono";
import type { AppContext } from "../types";
import {
  type TrackRow,
  eventSelect,
  summarizeTracks,
  trackRowsStmt,
  tracksSummary,
  userTotalsStmt,
} from "../db";
import { type EventRow, withComputed } from "../lib/stats";
import { isValidSlug, isValidUnits } from "../lib/validate";
import { seasonWrapped, wrappedSummary } from "../lib/wrapped";
import { wrappedInputs } from "./wrapped";

// Authed share-link management (mounted behind the session middleware).
export const share = new Hono<AppContext>();

share.put("/share", async (c) => {
  const body = await c.req.json<{ slug?: string }>();
  const slug = (body.slug ?? "").trim().toLowerCase();
  if (!isValidSlug(slug)) {
    return c.json(
      { error: "path must be 3-32 letters, numbers or hyphens (can't start or end with a hyphen)" },
      400
    );
  }
  try {
    await c.env.DB.prepare("UPDATE users SET share_slug = ? WHERE id = ?")
      .bind(slug, c.get("userId"))
      .run();
  } catch {
    return c.json({ error: "that path is already taken" }, 409);
  }
  return c.json({ slug });
});

share.delete("/share", async (c) => {
  await c.env.DB.prepare("UPDATE users SET share_slug = NULL WHERE id = ?")
    .bind(c.get("userId"))
    .run();
  return c.json({ ok: true });
});

// --- the share *page* -------------------------------------------------------
// GET /share/:slug is in wrangler.jsonc's run_worker_first so it reaches the
// Worker instead of the SPA asset fallback: link scrapers (iMessage, Slack,
// social cards) never run JS, so the OG meta has to be in the HTML itself.
// The route serves the real index.html (via the ASSETS binding) with the
// generic tags swapped for per-slug ones — same shell, so the app boots for
// human visitors exactly as before. Only already-public share data is used:
// the owner's name and the same aggregates GET /api/share/:slug returns.

export const escHtml = (s: string) =>
  s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

// Mirrors fmtMs in public/js/format.js — "2:01.24", trailing zeros trimmed.
export function fmtMsShare(ms: number): string {
  const total = Math.round(ms);
  const m = Math.floor(total / 60000);
  const s = Math.floor((total % 60000) / 1000);
  let frac = String(total % 1000).padStart(3, "0").replace(/0+$/, "");
  if (!frac) frac = "0";
  return `${m}:${String(s).padStart(2, "0")}.${frac}`;
}

// Swap one meta tag's content attribute. The shell is our own file, so a
// miss means index.html changed shape — the tag is left as-is rather than
// breaking the page.
export function setMeta(html: string, attr: "name" | "property", key: string, value: string): string {
  const re = new RegExp(`(<meta ${attr}="${key}" content=")[^"]*(")`);
  return html.replace(re, `$1${escHtml(value)}$2`);
}

// The shell carries <meta name="robots" content="noindex"> so client-side
// routes and unknown paths stay out of search. A live public page lifts it.
function allowIndexing(html: string): string {
  return html.replace(/\s*<meta name="robots" content="noindex" \/>/, "");
}

// Point the page at its own address: og:url for link scrapers and the
// canonical link for search engines, which would otherwise read the shell's
// (the app's home) and fold every share page into it.
export function setPageUrl(html: string, url: string): string {
  return html
    .replace(/(<meta property="og:url" content=")[^"]*(")/, `$1${escHtml(url)}$2`)
    .replace(/(<link rel="canonical" href=")[^"]*(")/, `$1${escHtml(url)}$2`);
}

export const sharePage = new Hono<AppContext>();

sharePage.get("/:slug", async (c) => {
  const shellRes = await c.env.ASSETS.fetch(new URL("/index.html", c.req.url));
  let html = await shellRes.text();

  const slug = c.req.param("slug").toLowerCase();
  const owner = await c.env.DB.prepare("SELECT id, name FROM users WHERE share_slug = ?")
    .bind(slug)
    .first<{ id: number; name: string | null }>();

  if (owner) {
    const [totalsRow, tracks] = await Promise.all([
      userTotalsStmt(c.env.DB, owner.id).first<{ events: number; track_days: number }>(),
      tracksSummary(c.env.DB, owner.id),
    ]);
    const totals = totalsRow ?? { events: 0, track_days: 0 };
    const title = `${owner.name ?? "A driver"}'s track logbook`;
    const bestBits = tracks
      .filter((t) => t.best_ms != null)
      .sort((a, b) => (b.event_count ?? 0) - (a.event_count ?? 0))
      .slice(0, 2)
      .map((t) => `${t.name} ${fmtMsShare(t.best_ms as number)}`);
    const description = [
      `${totals.events} event${totals.events === 1 ? "" : "s"}`,
      `${totals.track_days} track day${totals.track_days === 1 ? "" : "s"}`,
      ...bestBits,
    ].join(" · ") + " — lap times and progress on Track Evolution.";

    html = setPageUrl(
      html.replace(/<title>[^<]*<\/title>/, `<title>${escHtml(title)}</title>`),
      new URL(`/share/${slug}`, c.req.url).toString(),
    );
    html = setMeta(html, "name", "description", description);
    html = setMeta(html, "property", "og:title", title);
    html = setMeta(html, "property", "og:description", description);
    html = setMeta(html, "property", "og:image:alt", `${title} on Track Evolution`);
    return c.html(allowIndexing(html), 200, { "Cache-Control": "public, max-age=300" });
  }

  // Unknown or withdrawn slugs: the SPA still renders its own not-found from
  // the shell, but the status says so too, so Google files the URL as a 404
  // rather than a soft 404.
  return c.html(html, 404, { "Cache-Control": "public, max-age=300", "X-Robots-Tag": "noindex" });
});

// A shared Season Wrapped (NS-36): the same shell with the season's own title
// and description, so the link previews as "Eric's 2026 on Track Evolution" —
// "14 track days · 6 tracks · …". Built only from the free card set the public
// API below serves. The OG *image* is the owner's own poster once their browser
// has uploaded one (PUT /api/wrapped/:year/image), and the brand card until
// then; ?v= is the upload time, since scrapers cache an image by its URL.
sharePage.get("/:slug/wrapped/:year", async (c) => {
  const shellRes = await c.env.ASSETS.fetch(new URL("/index.html", c.req.url));
  let html = await shellRes.text();

  const slug = c.req.param("slug").toLowerCase();
  const raw = c.req.param("year");
  const owner = /^\d{4}$/.test(raw)
    ? await c.env.DB.prepare(
        `SELECT id, name, units,
                (SELECT updated_at FROM wrapped_images WHERE user_id = users.id AND year = ?2) AS image_at
         FROM users WHERE share_slug = ?1`
      )
        .bind(slug, Number(raw))
        .first<{ id: number; name: string | null; units: string | null; image_at: number | null }>()
    : null;
  const today = new Date().toISOString().slice(0, 10);
  const season = owner
    ? seasonWrapped((await wrappedInputs(c.env.DB, owner.id, Number(raw), today)).inputs, Number(raw), today)
    : null;

  if (owner && season) {
    const title = `${owner.name ?? "A driver"}'s ${season.year} on Track Evolution`;
    const description = wrappedSummary(season, isValidUnits(owner.units) ? owner.units : "imperial");
    const url = new URL(`/share/${slug}/wrapped/${season.year}`, c.req.url).toString();
    html = setPageUrl(html.replace(/<title>[^<]*<\/title>/, `<title>${escHtml(title)}</title>`), url);
    html = setMeta(html, "name", "description", description);
    html = setMeta(html, "property", "og:title", title);
    html = setMeta(html, "property", "og:description", description);
    html = setMeta(html, "property", "og:image:alt", title);
    if (owner.image_at != null) html = setMeta(html, "property", "og:image", `${url}/og.jpg?v=${owner.image_at}`);
    return c.html(allowIndexing(html), 200, { "Cache-Control": "public, max-age=300" });
  }
  // No such slug, or nothing in that year: a real 404 (see /:slug above).
  return c.html(html, 404, { "Cache-Control": "public, max-age=300", "X-Robots-Tag": "noindex" });
});

// The picture that page names (#155). Reached only through a live share slug
// and only while the year still has a past event, so removing the link — or
// the season — takes the image down with the page. Anything else is a bare 404.
sharePage.get("/:slug/wrapped/:year/og.jpg", async (c) => {
  const raw = c.req.param("year");
  if (!/^\d{4}$/.test(raw)) return c.notFound();
  const today = new Date().toISOString().slice(0, 10);
  const row = await c.env.DB.prepare(
    `SELECT i.image FROM users u JOIN wrapped_images i ON i.user_id = u.id AND i.year = ?2
     WHERE u.share_slug = ?1
       AND EXISTS (SELECT 1 FROM events WHERE user_id = u.id AND start_date BETWEEN ?3 AND ?4 AND start_date <= ?5)`
  )
    .bind(c.req.param("slug").toLowerCase(), Number(raw), `${raw}-01-01`, `${raw}-12-31`, today)
    .first<{ image: ArrayBuffer | number[] }>();
  if (!row) return c.notFound();
  // D1 hands a BLOB back as an array of byte values.
  const image = row.image instanceof ArrayBuffer ? new Uint8Array(row.image) : Uint8Array.from(row.image);
  return c.body(image, 200, { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=300" });
});

// Deeper paths under /share/ aren't real routes; hand back the stock shell so
// the SPA can deal with them, but as a 404 so search engines don't count it
// as a page.
sharePage.get("/*", async (c) => {
  const shellRes = await c.env.ASSETS.fetch(new URL("/index.html", c.req.url));
  return c.html(await shellRes.text(), 404, { "X-Robots-Tag": "noindex" });
});

// Public read-only share endpoint. Mounted at /api/share WITHOUT the auth
// middleware (see index.ts). Backs the /share/<slug> pages: stats, times and
// event metadata only — notes, email and per-lap data stay private.
export const publicShare = new Hono<AppContext>();

// A shared Season Wrapped (NS-36): the owner's season, **free card set only** —
// the same shape as GET /api/wrapped/:year without the `pro` key, so no garage
// part and nothing derived from channels leaves the account. Every figure in
// it is derivable from what GET /api/share/:slug already publishes (the track
// miles aside, which are a lap count times a track length). 404 for an unknown
// slug or a year with no past events.
publicShare.get("/:slug/wrapped/:year", async (c) => {
  const slug = c.req.param("slug").toLowerCase();
  const raw = c.req.param("year");
  if (!/^\d{4}$/.test(raw)) return c.json({ error: "year must be four digits" }, 400);
  const owner = await c.env.DB.prepare("SELECT id FROM users WHERE share_slug = ?")
    .bind(slug)
    .first<{ id: number }>();
  if (!owner) return c.json({ error: "not found" }, 404);
  const year = Number(raw);
  const today = new Date().toISOString().slice(0, 10);
  const season = seasonWrapped((await wrappedInputs(c.env.DB, owner.id, year, today)).inputs, year, today);
  if (!season) return c.json({ error: `no events in ${year}` }, 404);
  return c.json(season);
});

publicShare.get("/:slug", async (c) => {
  const slug = c.req.param("slug").toLowerCase();
  const owner = await c.env.DB.prepare("SELECT id, name FROM users WHERE share_slug = ?")
    .bind(slug)
    .first<{ id: number; name: string | null }>();
  if (!owner) return c.json({ error: "not found" }, 404);

  // One batched round trip, and the event aggregation runs once: the track
  // summaries are computed from the same event rows the page lists, instead
  // of a second aggregate query inside tracksSummary.
  const [totalsRes, tracksRes, eventsRes] = await c.env.DB.batch([
    userTotalsStmt(c.env.DB, owner.id),
    trackRowsStmt(c.env.DB, owner.id),
    c.env.DB.prepare(eventSelect("WHERE e.user_id = ?", "ORDER BY e.start_date DESC")).bind(owner.id),
  ]);
  const allEvents = (eventsRes.results as EventRow[]).map(withComputed);
  // summarizeTracks wants past events in ascending date order — same UTC-today
  // cutoff as the SQL date('now') the totals query uses.
  const today = new Date().toISOString().slice(0, 10);
  const pastAsc = allEvents
    .filter((e) => e.start_date <= today)
    .sort((a, b) => (a.start_date < b.start_date ? -1 : a.start_date > b.start_date ? 1 : a.id - b.id));
  const tracks = summarizeTracks(tracksRes.results as TrackRow[], pastAsc);
  // Strip private fields: event notes and prep checklists, per-track course
  // notes, the garage linkage (setup sheets and parts are exactly the data
  // racers don't share — they live behind auth only) and what the day cost
  // (#147): the line items and the total both.
  const events = allEvents.map(
    ({
      notes,
      checklist,
      vehicle_id,
      track_hours,
      cost_entry_cents,
      cost_fuel_cents,
      cost_travel_cents,
      cost_misc_cents,
      cost_cents,
      ...pub
    }) => pub
  );
  const publicTracks = tracks.map(({ notes, ...pub }) => pub);
  return c.json({ name: owner.name, totals: totalsRes.results[0], tracks: publicTracks, events });
});
