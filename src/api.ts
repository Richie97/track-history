import { Hono, type MiddlewareHandler } from "hono";
import type { AppContext } from "./types";
import { me } from "./routes/me";
import { tracks } from "./routes/tracks";
import { events } from "./routes/events";
import { sessions } from "./routes/sessions";
import { vehicles } from "./routes/vehicles";
import { carCatalog } from "./routes/carCatalog";
import { share } from "./routes/share";
import { wrapped } from "./routes/wrapped";
import { billing } from "./routes/billing";
import { coaching } from "./routes/coaching";
import { exportRoutes } from "./routes/export";
import { clips } from "./routes/clips";
import { itemShare } from "./routes/itemShare";
import { youtube } from "./routes/youtube";
import { comments } from "./routes/comments";
import { maps } from "./routes/maps";
import { push } from "./routes/push";
import { apiTokens } from "./routes/apiTokens";
import { requireApiToken } from "./middleware";
import { bodyLimit } from "hono/body-limit";
import { API_TOKEN_SCOPE, MAX_TOKEN_BODY_BYTES, MAX_TOKEN_LAPS } from "./lib/apiTokens";
import { MAX_SAMPLES_BODY_BYTES } from "./lib/samples";

const SAMPLES_PATH = /^\/api\/events\/[^/]+\/sessions\/telemetry$/;

// The authed /api surface, built around whichever middleware says who the
// caller is. index.ts mounts it behind requireSession; the MCP tools
// (src/ai/tools.ts) build a second, private copy behind a middleware that
// takes the user from the request object itself, so a tool reads exactly
// what the API would answer — the same ownership scoping, the same Pro strip,
// the same leaderboard rules — rather than a second implementation of them.
export function apiApp(auth: MiddlewareHandler<AppContext>) {
  const api = new Hono<AppContext>();
  api.use("*", auth);
  for (const routes of [me, tracks, events, sessions, vehicles, carCatalog, share, wrapped, billing, coaching, exportRoutes, clips, itemShare, youtube, comments, maps, push, apiTokens]) {
    api.route("/", routes);
  }
  return api;
}

// The logbook routers a personal API token reaches (migration 0044) — the
// same handlers the web calls, so a script writes exactly what the app would.
export const TOKEN_ROUTERS = [tracks, events, sessions];

// The token mount: /api again, but behind requireApiToken and holding only
// TOKEN_ROUTERS. index.ts hands it every /api request whose bearer is a `te_pat_`
// token, so a token never meets requireSession and a session never meets this.
// Anything outside the logbook — billing, coaching, exports, the token routes
// themselves — is a 403 that says what a token is for.
export function tokenApiApp() {
  const api = new Hono<AppContext>().basePath("/api");
  api.use("*", requireApiToken);
  // 1 MiB a request, except raw telemetry samples (lib/samples.ts), which are
  // the one body that is big by nature.
  const limit = (maxSize: number) =>
    bodyLimit({ maxSize, onError: (c) => c.json({ error: `request body over ${maxSize / 1024 / 1024} MiB` }, 413) });
  const bodyCap = limit(MAX_TOKEN_BODY_BYTES);
  const samplesCap = limit(MAX_SAMPLES_BODY_BYTES);
  api.use("*", (c, next) =>
    (c.req.method === "POST" && SAMPLES_PATH.test(c.req.path) ? samplesCap : bodyCap)(c, next)
  );
  // At most MAX_TOKEN_LAPS laps a request, so one call can't add tens of
  // thousands of rows. Hono caches the parsed body, so the route reads it again
  // for free; a body that isn't JSON falls through to the route's own 400.
  const capLaps: MiddlewareHandler<AppContext> = async (c, next) => {
    const body = await c.req.json<{ laps?: unknown }>().catch(() => null);
    if (Array.isArray(body?.laps) && body.laps.length > MAX_TOKEN_LAPS)
      return c.json({ error: `at most ${MAX_TOKEN_LAPS} laps per request` }, 400);
    return next();
  };
  api.post("/events/:id/sessions", capLaps);
  api.post("/sessions/:id/laps", capLaps);
  for (const routes of TOKEN_ROUTERS) api.route("/", routes);
  api.notFound((c) => c.json({ error: `API tokens reach only ${API_TOKEN_SCOPE}` }, 403));
  // A script's malformed body is its mistake, not a server error: the routes
  // read JSON without a catch, which would otherwise surface as a bare 500.
  api.onError((err, c) => {
    if (err instanceof SyntaxError) return c.json({ error: "invalid JSON body" }, 400);
    console.error("token api:", err);
    return c.json({ error: "internal error" }, 500);
  });
  return api;
}
