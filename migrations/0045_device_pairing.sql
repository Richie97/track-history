-- Pairing a device (RFC 8628, the OAuth device authorization grant): a lap
-- timer or in-car screen that can't take a sign-in shows a short code and a
-- QR, the driver approves it on their phone at /device, and the device's
-- polling ends with a personal API token (migration 0044) for it.
--
-- One row per pairing attempt, alive for ten minutes. Both codes are stored
-- as SHA-256 hashes like every other credential here: `device_code` is the
-- secret the device polls with, `user_code` the one the driver types (hashed
-- in its normalized eight-letter form, so the lookup is by hash). A row is
-- deleted when its token is handed out, when it is refused or expires and is
-- next polled, and by the daily sweep (sweepOAuth).
CREATE TABLE device_codes (
  device_code    TEXT PRIMARY KEY,
  user_code      TEXT NOT NULL UNIQUE,
  client_id      TEXT NOT NULL,          -- the device's own name for itself
  status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'denied')),
  user_id        INTEGER REFERENCES users(id) ON DELETE CASCADE,  -- set on approval
  interval_s     INTEGER NOT NULL,       -- the polling interval; slow_down raises it
  expires_at     INTEGER NOT NULL,       -- ms
  last_polled_at INTEGER,                -- ms
  created_at     INTEGER NOT NULL        -- ms
);
CREATE INDEX idx_device_codes_expiry ON device_codes(expires_at);

-- A token minted by pairing names the device that asked for it, so Settings
-- can tell a paired device from a token the driver made. NULL for those.
ALTER TABLE api_tokens ADD COLUMN client_id TEXT;
