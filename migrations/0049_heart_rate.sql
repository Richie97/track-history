-- NS-63: heart rate on laps, for a driver who turned it on.
--
-- `users.heart_rate_on_at` is the consent record: when the driver last turned
-- the switch on, in ms, NULL while it is off (the default). The server takes
-- no reading for an account whose switch is off, and turning it off deletes
-- every row below.
--
-- `lap_heart_rate` is one row per lap that got a reading. It is a table of its
-- own, and never part of sessions.channels, because the leaderboard, coaches
-- and share links copy the channels by name: this is the driver's alone. The
-- phone matches readings to laps itself, so `readings` holds seconds into the
-- lap and no time of day. The average and peak are the server's, from the
-- readings. Rows go with their lap through the cascades.
ALTER TABLE users ADD COLUMN heart_rate_on_at INTEGER;

CREATE TABLE lap_heart_rate (
  lap_id   INTEGER PRIMARY KEY REFERENCES laps(id) ON DELETE CASCADE,
  source   TEXT NOT NULL,      -- "Apple Watch", "Oura"
  avg_bpm  INTEGER NOT NULL,
  max_bpm  INTEGER NOT NULL,
  readings TEXT NOT NULL       -- JSON [[seconds into the lap, bpm], …]
);

-- updated_at upkeep, as `laps` has it (0011): a change bumps the session and
-- the event. A lap's own deletion bumps both itself, and by the time its row
-- here cascades the lap is gone, so these find nothing to touch.
CREATE TRIGGER trg_lap_heart_rate_ins AFTER INSERT ON lap_heart_rate BEGIN
  UPDATE sessions SET updated_at = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
    WHERE id = (SELECT session_id FROM laps WHERE id = NEW.lap_id);
  UPDATE events SET updated_at = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
    WHERE id = (SELECT s.event_id FROM laps l JOIN sessions s ON s.id = l.session_id WHERE l.id = NEW.lap_id);
END;
CREATE TRIGGER trg_lap_heart_rate_del AFTER DELETE ON lap_heart_rate BEGIN
  UPDATE sessions SET updated_at = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
    WHERE id = (SELECT session_id FROM laps WHERE id = OLD.lap_id);
  UPDATE events SET updated_at = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
    WHERE id = (SELECT s.event_id FROM laps l JOIN sessions s ON s.id = l.session_id WHERE l.id = OLD.lap_id);
END;
