import { getCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import type { AppContext } from "./types";
import { SESSION_COOKIE, bearerToken, sessionUser } from "./lib/session";
import { isEntitled } from "./lib/entitlement";
import { TOKEN_TOUCH_MS, apiTokenUser } from "./lib/apiTokens";
import { RATE_LIMIT_RETRY_AFTER_S, withinLimit } from "./lib/ratelimit";

// Resolves the session to a userId or rejects with 401. The session token
// arrives either as the same-origin cookie (web) or as an Authorization:
// Bearer header (the native apps, which call cross-origin) — both point at
// the same auth_sessions rows. The user's entitlement rides along in the
// same statement (see sessionUser), and so does which of the two it was,
// which GET /me needs to keep a web subscription's source off the phones.
export const requireSession = createMiddleware<AppContext>(async (c, next) => {
  const bearer = bearerToken(c.req.header("Authorization"));
  const token = bearer || getCookie(c, SESSION_COOKIE);
  if (token) {
    const user = await sessionUser(c.env.DB, token);
    if (user) {
      c.set("userId", user.userId);
      c.set("entitledUntil", user.entitledUntil);
      c.set("authTransport", bearer ? "bearer" : "cookie");
      c.set("authSession", user.tokenHash);
      return next();
    }
  }
  return c.json({ error: "unauthorized" }, 401);
});

// A personal API token (migration 0044), on the token mount only — index.ts
// sends a `te_pat_` bearer here and never to requireSession, and requireSession
// never reads api_tokens. Sets the same userId and entitlement, so a route
// answers a script exactly as it answers the web.
export const requireApiToken = createMiddleware<AppContext>(async (c, next) => {
  const token = bearerToken(c.req.header("Authorization"));
  const user = token ? await apiTokenUser(c.env.DB, token) : null;
  if (!user) return c.json({ error: "unauthorized" }, 401);
  // Per account, not per token, so ten tokens aren't ten times the budget.
  if (!(await withinLimit(c.env.API_TOKEN, `user:${user.userId}`))) {
    c.header("Retry-After", String(RATE_LIMIT_RETRY_AFTER_S));
    return c.json({ error: "too many requests — try again in a minute" }, 429);
  }
  c.set("userId", user.userId);
  c.set("entitledUntil", user.entitledUntil);
  c.set("authTransport", "token");
  // Which token, and whether a pairing minted it (NS-62): the event and
  // session routes apply the paired-device rules only when apiClientId is set,
  // so a script's Settings token writes exactly as before.
  c.set("apiTokenId", user.tokenId);
  c.set("apiClientId", user.clientId);
  const now = Date.now();
  if (user.lastUsedAt == null || user.lastUsedAt < now - TOKEN_TOUCH_MS) {
    const touch = c.env.DB.prepare("UPDATE api_tokens SET last_used_at = ? WHERE id = ?")
      .bind(now, user.tokenId)
      .run()
      .catch(() => {});
    try {
      c.executionCtx.waitUntil(touch);
    } catch {
      await touch;
    }
  }
  return next();
});

// The Pro gate: a pure comparison against what requireSession already loaded,
// so it issues no D1 statement. 402 with the one error string every client
// maps to its paywall (NS-32 rule 5).
//
// It guards GET /garage, the parts/measurements routes, the setups routes,
// inviting a coach, saving / playing a best-lap video, drafting / starting
// a YouTube upload of one, and the AI Coach's two POSTs (routes/aiCoach.ts —
// analysis requests that write nothing), and nothing else —
// `test/api/entitlement-gates.test.ts` enumerates them, so an accidental
// addition fails there. It must never sit in front of a POST/PUT/DELETE on
// events, sessions, laps or tracks: the offline layer drops rejected writes,
// and a recording made under Pro and replayed after a lapse would be deleted.
// The stated exceptions are the setups writes (rule 5) — a dropped setup sheet
// is a form, not a session — the coach invite (NS-38), creating a clip
// (POST /sessions/:id/clip, NS-45), whose session has already saved without it,
// and starting a YouTube upload of one (POST /clips/:id/youtube, NS-46), which
// writes nothing to the logbook at all.
export const requireEntitlement = createMiddleware<AppContext>(async (c, next) => {
  if (!isEntitled(c.get("entitledUntil"), Date.now())) return c.json({ error: "pro required" }, 402);
  return next();
});
