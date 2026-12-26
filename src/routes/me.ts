import { Hono } from "hono";
import type { AppContext } from "../types";
import { userTotalsStmt } from "../db";
import { DEFAULT_UNITS, isValidUnits, sanitizeChecklistTemplate } from "../lib/validate";
import { entitlementResponse, isEntitled, maskEntitlementSource, type SubscriptionRow } from "../lib/entitlement";
import { parseProfile, sanitizeProfile } from "../lib/profile";
import { subscriptionsForUserStmt } from "../lib/billing/store";
import { CLIP_QUOTA_BYTES } from "../lib/clips";
import { youtubeAvailable } from "../lib/youtube";
import { mapsAvailable } from "../lib/maps";
import { unreadCommentsStmt } from "./comments";

export const me = new Hono<AppContext>();

// The stored prep-checklist template, or null when the user hasn't customized
// one. Malformed JSON degrades to null rather than throwing, the same way a
// malformed event checklist does (`parseChecklist` in lib/stats.ts) — a bad row
// must not make the whole app unloadable.
function parseTemplate(raw: unknown): string[] | null {
  if (typeof raw !== "string") return null;
  try {
    return sanitizeChecklistTemplate(JSON.parse(raw)) ?? null;
  } catch {
    return null;
  }
}

me.get("/me", async (c) => {
  const userId = c.get("userId");
  // The user row, the totals and the subscription rows are independent — one
  // batched round trip.
  const [userRes, totalsRes, subsRes, clipsRes, youtubeRes, unreadRes] = await c.env.DB.batch([
    c.env.DB.prepare(
      "SELECT id, email, name, picture, share_slug, checklist_template, leaderboard_opt_in, leaderboard_share_laps, units, heart_rate_on_at FROM users WHERE id = ?"
    ).bind(userId),
    userTotalsStmt(c.env.DB, userId),
    subscriptionsForUserStmt(c.env.DB, userId),
    // Best-lap video storage (NS-45): what counts against the quota — every
    // ready clip and the declared size of every uploading one — and how many
    // coaches would see a new clip, so the import review can say so without
    // reading /coaching.
    c.env.DB.prepare(
      `SELECT (SELECT COALESCE(SUM(size_bytes), 0) FROM lap_clips WHERE user_id = ?1) AS used_bytes,
              (SELECT COUNT(*) FROM coach_grants WHERE student_id = ?1) AS coach_count`
    ).bind(userId),
    // YouTube (NS-46): the connection, if any, for Settings and the lap page.
    c.env.DB.prepare("SELECT status, email, channel_title FROM youtube_connections WHERE user_id = ?").bind(userId),
    // Coach comments (NS-52) waiting to be read, as a student and as a coach
    // together — the badge every client draws.
    unreadCommentsStmt(c.env.DB, userId),
  ]);
  const clips = clipsRes.results[0] as { used_bytes: number; coach_count: number };
  const yt = (youtubeRes.results[0] ?? null) as { status: string; email: string | null; channel_title: string | null } | null;
  const row = (userRes.results[0] ?? null) as Record<string, unknown> | null;
  // Heart rate (NS-63): only whether the switch is on. When it was turned on is
  // the server's own record, so it leaves the row before the row is spread.
  const { heart_rate_on_at: heartRateOnAt, ...rest } = row ?? {};
  const user = row && {
    ...rest,
    heart_rate: heartRateOnAt != null,
    checklist_template: parseTemplate(row.checklist_template),
    leaderboard_opt_in: Boolean(row.leaderboard_opt_in),
    leaderboard_share_laps: Boolean(row.leaderboard_share_laps),
    // `units` is always a concrete system, never null: the default lives here,
    // in one place, rather than in three clients that would each have to agree
    // on what "unset" means.
    units: isValidUnits(row.units) ? row.units : DEFAULT_UNITS,
    clips: { used_bytes: clips.used_bytes, quota_bytes: CLIP_QUOTA_BYTES, coach_count: clips.coach_count },
    // `available` is the one switch every client reads: false draws nothing at
    // all. `connected` is false for a revoked grant, which Settings words as
    // "Reconnect YouTube"; `account` stays so it can say which one.
    youtube: {
      available: youtubeAvailable(c.env, typeof row.email === "string" ? row.email : null),
      connected: yt?.status === "ok",
      account: yt?.email ?? null,
      channel_title: yt?.channel_title ?? null,
    },
    comments_unread: (unreadRes.results[0] as { unread: number }).unread,
    // Whether the web's map viewer has imagery to draw the racing line over
    // (NS-53): the MapKit JS secrets are set. Read by the web only — the
    // phones draw their own platform's maps and need no token.
    maps: { web: mapsAvailable(c.env) },
  };
  // Tier comes from entitled_until as loaded with the session; the rows only
  // say where it came from (NS-32 requirement 1) — and a web subscription's
  // "where" is said only to the web (NS-49 rule 4).
  const entitlement = maskEntitlementSource(
    entitlementResponse(c.get("entitledUntil"), subsRes.results as SubscriptionRow[], Date.now()),
    c.get("authTransport")
  );
  return c.json({ user, totals: totalsRes.results[0], entitlement });
});

// Toggle the per-track leaderboard opt-in, and the second, narrower consent
// stacked on top of it (NS-35). Off (the default) means nothing about the user
// appears on any leaderboard; `opt_in` publishes their display name and best
// device-timed lap per catalog track to other signed-in users, and
// `share_laps` additionally publishes *that lap* — its GPS trace and per-lap
// channel data — so a driver ranked at the same track can open it and compare
// (see GET /tracks/:id/leaderboard and its /laps/:lapId sibling in
// routes/tracks.ts).
//
// `share_laps` is optional, so a shipped older client's `{ opt_in }` body keeps
// working and never silently clears a flag it doesn't know about. Opting *out*
// clears both in the same statement: laps cannot be shared by someone who is
// not on the board, and a second flag left set would re-publish telemetry the
// moment they rejoined.
me.put("/me/leaderboard", async (c) => {
  const userId = c.get("userId");
  const body = await c.req.json().catch(() => null);
  const o = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const optIn = o.opt_in;
  if (typeof optIn !== "boolean") return c.json({ error: "opt_in must be true or false" }, 400);
  const shareLaps = o.share_laps;
  if (shareLaps !== undefined && typeof shareLaps !== "boolean")
    return c.json({ error: "share_laps must be true or false" }, 400);
  // null = leave the stored value alone; opting out overrides it to 0.
  const share = !optIn ? 0 : shareLaps === undefined ? null : shareLaps ? 1 : 0;
  await c.env.DB.prepare(
    "UPDATE users SET leaderboard_opt_in = ?, leaderboard_share_laps = COALESCE(?, leaderboard_share_laps) WHERE id = ?"
  )
    .bind(optIn ? 1 : 0, share, userId)
    .run();
  return c.json({ ok: true });
});

// Replace the prep-checklist template. Null — or an empty list — clears it,
// which puts the user back on the app's built-in default rather than leaving
// them with nothing to start a checklist from.
me.put("/me/checklist-template", async (c) => {
  const userId = c.get("userId");
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object") return c.json({ error: "invalid body" }, 400);
  const template = sanitizeChecklistTemplate((body as Record<string, unknown>).checklist_template);
  if (template === undefined) return c.json({ error: "invalid checklist template" }, 400);
  await c.env.DB.prepare("UPDATE users SET checklist_template = ? WHERE id = ?")
    .bind(template ? JSON.stringify(template) : null, userId)
    .run();
  return c.json({ ok: true });
});

// Choose the unit system the logbook is shown in ("metric" or "imperial").
// Display-only — nothing stored changes — so there is no "clear" here: a user
// always sees one system or the other, and the default is what GET /me answers
// for an account that never chose.
me.put("/me/units", async (c) => {
  const userId = c.get("userId");
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object") return c.json({ error: "invalid body" }, 400);
  const units = (body as Record<string, unknown>).units;
  if (!isValidUnits(units)) return c.json({ error: "units must be \"metric\" or \"imperial\"" }, 400);
  await c.env.DB.prepare("UPDATE users SET units = ? WHERE id = ?").bind(units, userId).run();
  return c.json({ ok: true });
});

// The driver profile (NS-38): what a driver tells their instructor about
// themselves. The owner reads and writes it here; a coach reads the same route
// through /api/students/:id/me/profile, where userId is the student — which is
// why it carries the name and picture a coach's screen heads the profile with,
// and `pro`, the tier the coach's client opens the channel panel by. Never on
// the public share page, the leaderboards or the MCP tools.
me.get("/me/profile", async (c) => {
  const row = await c.env.DB.prepare("SELECT id, name, picture, profile FROM users WHERE id = ?")
    .bind(c.get("userId"))
    .first<{ id: number; name: string | null; picture: string | null; profile: string | null }>();
  if (!row) return c.json({ error: "not found" }, 404);
  const today = new Date().toISOString().slice(0, 10);
  return c.json({
    id: row.id,
    name: row.name,
    picture: row.picture,
    pro: isEntitled(c.get("entitledUntil"), Date.now()),
    profile: parseProfile(row.profile, today),
  });
});

// Replace the profile. `{ profile: null }` — or one with every field empty —
// clears it. Free: it is a driver's own details, not analysis.
me.put("/me/profile", async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object" || !("profile" in body)) return c.json({ error: "profile required" }, 400);
  const result = sanitizeProfile((body as Record<string, unknown>).profile, new Date().toISOString().slice(0, 10));
  if ("error" in result) return c.json({ error: result.error }, 400);
  await c.env.DB.prepare("UPDATE users SET profile = ? WHERE id = ?")
    .bind(result.profile ? JSON.stringify(result.profile) : null, c.get("userId"))
    .run();
  return c.json({ ok: true, profile: result.profile });
});

// Connected apps (#316): the AI tools this user approved on the MCP consent
// page (routes/oauth.ts), one row per client. Disconnecting deletes the grant,
// and its codes and tokens cascade with it, so the next call from that client
// is a 401 and it has to ask again.
//
// Only grants still holding a live token are listed. Clients re-register on
// reconnect (a fresh client id each time), and an approval whose code was never
// exchanged, or whose refresh token was revoked or ran out, is not a
// connection any more — listing those would fill Settings with rows that
// disconnect nothing.
me.get("/me/connections", async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT g.id, c.name, g.created_at, g.last_used_at
       FROM oauth_grants g JOIN oauth_clients c ON c.id = g.client_id
      WHERE g.user_id = ?
        AND EXISTS (SELECT 1 FROM oauth_tokens t WHERE t.grant_id = g.id AND t.expires_at > ?)
      ORDER BY g.created_at DESC`
  )
    .bind(c.get("userId"), Date.now())
    .all<{ id: number; name: string | null; created_at: number; last_used_at: number | null }>();
  return c.json(
    rows.results.map((r) => ({ id: r.id, name: r.name, connected_at: r.created_at, last_used_at: r.last_used_at }))
  );
});

me.delete("/me/connections/:id", async (c) => {
  const res = await c.env.DB.prepare("DELETE FROM oauth_grants WHERE id = ? AND user_id = ?")
    .bind(c.req.param("id"), c.get("userId"))
    .run();
  if (!res.meta.changes) return c.json({ error: "not found" }, 404);
  return c.json({ ok: true });
});
