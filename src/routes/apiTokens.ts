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

// Settings' personal API tokens (migration 0044): list, create, revoke, and
// choose a paired device's car (NS-62). An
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

// The car a paired device rides in (NS-62): { vehicle_id } — one of this
// user's garage cars, or null for none. Only a paired device has one; a token
// made in Settings is a script, which names its cars itself. Another user's
// token or car is a 404, like everywhere else.
apiTokens.put("/me/tokens/:id", async (c) => {
  const userId = c.get("userId");
  const body = await c.req.json<{ vehicle_id?: unknown }>().catch(() => null);
  if (!body || typeof body !== "object" || !("vehicle_id" in body)) return c.json({ error: "vehicle_id required" }, 400);
  const v = body.vehicle_id;
  if (v !== null && !(typeof v === "number" && Number.isSafeInteger(v) && v > 0))
    return c.json({ error: "vehicle_id must be a garage car's id or null" }, 400);
  // The car's ownership rides in the write: for a car that isn't this user's
  // the EXISTS fails, nothing changes, and the read beside it tells the two
  // 404s from the 400.
  const [tokenRes, updateRes] = await c.env.DB.batch([
    c.env.DB.prepare("SELECT client_id FROM api_tokens WHERE id = ? AND user_id = ?").bind(c.req.param("id"), userId),
    c.env.DB.prepare(
      `UPDATE api_tokens SET vehicle_id = ?3
        WHERE id = ?1 AND user_id = ?2 AND client_id IS NOT NULL
          AND (?3 IS NULL OR EXISTS (SELECT 1 FROM vehicles WHERE id = ?3 AND user_id = ?2))
        RETURNING ${API_TOKEN_COLUMNS}`
    ).bind(c.req.param("id"), userId, v),
  ]);
  const token = tokenRes.results[0] as { client_id: string | null } | undefined;
  if (!token) return c.json({ error: "not found" }, 404);
  if (token.client_id == null) return c.json({ error: "only a paired device has a car" }, 400);
  const row = updateRes.results[0] as ApiTokenRow | undefined;
  if (!row) return c.json({ error: "not found" }, 404);
  return c.json(apiTokenView(row));
});

apiTokens.delete("/me/tokens/:id", async (c) => {
  const res = await c.env.DB.prepare("DELETE FROM api_tokens WHERE id = ? AND user_id = ?")
    .bind(c.req.param("id"), c.get("userId"))
    .run();
  if (!res.meta.changes) return c.json({ error: "not found" }, 404);
  return c.json({ ok: true });
});
