import { Hono } from "hono";
import type { AppContext } from "../types";
import { sha256Hex } from "../lib/session";
import {
  MAX_API_TOKENS,
  MAX_TOKEN_NAME,
  type ApiTokenRow,
  apiTokenView,
  newApiToken,
  sanitizeTokenName,
} from "../lib/apiTokens";

// Settings' personal API tokens (migration 0044): list, create, revoke. An
// ordinary /api router behind requireSession — never on the token mount, so a
// token can't mint or list tokens. Free on every plan: what a token reaches is
// the logbook's write routes, which are open to every account.
export const apiTokens = new Hono<AppContext>();

apiTokens.get("/me/tokens", async (c) => {
  const rows = await c.env.DB.prepare(
    "SELECT id, name, hint, created_at, last_used_at FROM api_tokens WHERE user_id = ? ORDER BY created_at DESC, id DESC"
  )
    .bind(c.get("userId"))
    .all<ApiTokenRow>();
  return c.json(rows.results.map(apiTokenView));
});

// The plaintext is in this answer and nowhere else: only its hash is stored.
apiTokens.post("/me/tokens", async (c) => {
  const body = await c.req.json<{ name?: unknown }>().catch(() => null);
  const name = sanitizeTokenName(body?.name);
  if (!name) return c.json({ error: `name must be 1–${MAX_TOKEN_NAME} characters` }, 400);
  const token = newApiToken();
  const now = Date.now();
  // The cap is folded into the insert: no row comes back once the user holds
  // MAX_API_TOKENS.
  const row = await c.env.DB.prepare(
    `INSERT INTO api_tokens (user_id, token, name, hint, created_at)
     SELECT ?1, ?2, ?3, ?4, ?5
      WHERE (SELECT COUNT(*) FROM api_tokens WHERE user_id = ?1) < ?6
     RETURNING id, name, hint, created_at, last_used_at`
  )
    .bind(c.get("userId"), await sha256Hex(token), name, token.slice(-4), now, MAX_API_TOKENS)
    .first<ApiTokenRow>();
  if (!row) return c.json({ error: `you can have at most ${MAX_API_TOKENS} API tokens` }, 409);
  return c.json({ ...apiTokenView(row), token }, 201);
});

apiTokens.delete("/me/tokens/:id", async (c) => {
  const res = await c.env.DB.prepare("DELETE FROM api_tokens WHERE id = ? AND user_id = ?")
    .bind(c.req.param("id"), c.get("userId"))
    .run();
  if (!res.meta.changes) return c.json({ error: "not found" }, 404);
  return c.json({ ok: true });
});
