import { Hono } from "hono";
import type { AppContext } from "../types";
import {
  API_TOKEN_COLUMNS,
  MAX_API_TOKENS,
  MAX_TOKEN_NAME,
  type ApiTokenRow,
  apiTokenView,
  mintApiToken,
  sanitizeTokenName,
} from "../lib/apiTokens";

// Settings' personal API tokens (migration 0044): list, create, revoke. An
// ordinary /api router behind requireSession — never on the token mount, so a
// token can't mint or list tokens. Free on every plan: what a token reaches is
// the logbook's write routes, which are open to every account.
export const apiTokens = new Hono<AppContext>();

apiTokens.get("/me/tokens", async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT ${API_TOKEN_COLUMNS} FROM api_tokens WHERE user_id = ? ORDER BY created_at DESC, id DESC`
  )
    .bind(c.get("userId"))
    .all<ApiTokenRow>();
  return c.json(rows.results.map(apiTokenView));
});

// The plaintext is in this answer and nowhere else: only its hash is stored.
// The cap lives in mintApiToken's insert.
apiTokens.post("/me/tokens", async (c) => {
  const body = await c.req.json<{ name?: unknown }>().catch(() => null);
  const name = sanitizeTokenName(body?.name);
  if (!name) return c.json({ error: `name must be 1–${MAX_TOKEN_NAME} characters` }, 400);
  const minted = await mintApiToken(c.env.DB, c.get("userId"), name);
  if (!minted) return c.json({ error: `you can have at most ${MAX_API_TOKENS} API tokens` }, 409);
  return c.json({ ...apiTokenView(minted.row), token: minted.token }, 201);
});

apiTokens.delete("/me/tokens/:id", async (c) => {
  const res = await c.env.DB.prepare("DELETE FROM api_tokens WHERE id = ? AND user_id = ?")
    .bind(c.req.param("id"), c.get("userId"))
    .run();
  if (!res.meta.changes) return c.json({ error: "not found" }, 404);
  return c.json({ ok: true });
});
