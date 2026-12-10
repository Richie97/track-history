-- Personal API tokens: a long-lived credential a driver mints in Settings so
-- their own scripts (a lap timer's export, a spreadsheet, a cron job) can add
-- events, sessions and laps without a browser sign-in.
--
-- Deliberately separate from auth_sessions, for the reason migration 0028
-- keeps MCP tokens apart: an auth_sessions row opens every /api route, and a
-- token pasted into a script is a credential that leaks more easily than a
-- cookie. A token reaches only the logbook routers (tracks, events, sessions
-- and laps) through its own mount in index.ts; requireSession never reads this
-- table, so a token can't open billing, coaching, exports or mint more tokens.
--
-- `token` is the SHA-256 of the secret, like every other credential here
-- (migration 0014); the plaintext is shown once, when it is created. `hint` is
-- its last four characters, so Settings can tell two tokens apart.

CREATE TABLE api_tokens (
  id           INTEGER PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token        TEXT    NOT NULL UNIQUE,
  name         TEXT    NOT NULL,
  hint         TEXT    NOT NULL,
  created_at   INTEGER NOT NULL,  -- ms since the epoch
  last_used_at INTEGER            -- ms; refreshed at most hourly
);
CREATE INDEX idx_api_tokens_user ON api_tokens(user_id);
