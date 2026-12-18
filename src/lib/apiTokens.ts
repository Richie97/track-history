// Personal API tokens (migration 0044): what a driver's own scripts send as
// `Authorization: Bearer te_pat_…` to add events, sessions and laps.
//
// The `te_pat_` prefix is how index.ts tells one from an app session (64 bare hex
// characters) before any lookup, and sends it to the token mount instead of
// requireSession — the two credentials never share a table or a middleware.

import { randomToken, sha256Hex } from "./session";

export const API_TOKEN_PREFIX = "te_pat_";
// A driver has a handful of scripts, not a fleet; the cap keeps a leaked
// session from minting an unbounded number of credentials.
export const MAX_API_TOKENS = 10;
export const MAX_TOKEN_NAME = 60;
// last_used_at is a hint for "is this one still in use?", not an audit log:
// refreshed at most this often, so a busy script isn't a write per request.
export const TOKEN_TOUCH_MS = 60 * 60 * 1000;

// Caps on the token mount only (the app's own writes are unchanged): a
// script's request body, and laps in one POST. A season of lap times is a few
// KB; telemetry comes from importing in the app.
export const MAX_TOKEN_BODY_BYTES = 1024 * 1024;
export const MAX_TOKEN_LAPS = 1000;

// What the token mount reaches: the logbook (TOKEN_ROUTERS in api.ts) in full,
// plus listing and adding garage cars and uploading lap videos
// (TOKEN_EXTRA_ROUTES). Everything else answers 403 to a token.
export const API_TOKEN_LOGBOOK = "tracks, events, sessions and laps";
export const API_TOKEN_SCOPE = `${API_TOKEN_LOGBOOK}, plus listing and adding garage cars and uploading lap videos`;

export function isApiToken(token: string | null | undefined): token is string {
  return typeof token === "string" && token.startsWith(API_TOKEN_PREFIX);
}

export function newApiToken(): string {
  return API_TOKEN_PREFIX + randomToken();
}

// The label a driver gives a token: trimmed, 1–60 characters. undefined means
// invalid.
export function sanitizeTokenName(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const name = v.trim();
  if (!name || name.length > MAX_TOKEN_NAME) return undefined;
  return name;
}

export type ApiTokenRow = {
  id: number;
  name: string;
  hint: string;
  created_at: number;
  last_used_at: number | null;
  client_id: string | null;
};
export const API_TOKEN_COLUMNS = "id, name, hint, created_at, last_used_at, client_id";

// The listing shape: never the secret, which exists only in the answer that
// minted it. `client_id` names the device a pairing minted it for (0045), and
// is null for a token made in Settings.
export const apiTokenView = (r: ApiTokenRow) => ({
  id: r.id,
  name: r.name,
  hint: r.hint,
  created_at: r.created_at,
  last_used_at: r.last_used_at,
  client_id: r.client_id,
});

// Mints a token for a user, or null once they hold MAX_API_TOKENS — the cap
// folded into the insert. The one place a secret is made: Settings' POST and
// a device pairing (routes/device.ts) both come here.
export async function mintApiToken(
  db: D1Database,
  userId: number,
  name: string,
  clientId: string | null = null
): Promise<{ row: ApiTokenRow; token: string } | null> {
  const token = newApiToken();
  const row = await db
    .prepare(
      `INSERT INTO api_tokens (user_id, token, name, hint, created_at, client_id)
       SELECT ?1, ?2, ?3, ?4, ?5, ?7
        WHERE (SELECT COUNT(*) FROM api_tokens WHERE user_id = ?1) < ?6
       RETURNING ${API_TOKEN_COLUMNS}`
    )
    .bind(userId, await sha256Hex(token), name.slice(0, MAX_TOKEN_NAME), token.slice(-4), Date.now(), MAX_API_TOKENS, clientId)
    .first<ApiTokenRow>();
  return row ? { row, token } : null;
}

export type ApiTokenUser = { tokenId: number; userId: number; entitledUntil: number | null; lastUsedAt: number | null };

// Resolves a token to its owner and the owner's entitlement in one statement,
// the way sessionUser does for an app session.
export async function apiTokenUser(db: D1Database, token: string): Promise<ApiTokenUser | null> {
  const row = await db
    .prepare(
      "SELECT t.id, t.user_id, t.last_used_at, u.entitled_until FROM api_tokens t JOIN users u ON u.id = t.user_id WHERE t.token = ?"
    )
    .bind(await sha256Hex(token))
    .first<{ id: number; user_id: number; last_used_at: number | null; entitled_until: number | null }>();
  return row
    ? { tokenId: row.id, userId: row.user_id, entitledUntil: row.entitled_until ?? null, lastUsedAt: row.last_used_at }
    : null;
}
