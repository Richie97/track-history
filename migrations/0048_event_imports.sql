-- NS-64 ticket 2: past track days added from a spreadsheet, as one import.
--
-- `event_imports` is one press of *Add 42 events*. `key` is the client's own
-- UUID, unique per driver, so a retry after a dropped connection is the same
-- import rather than a second copy of it. `events.import_id` and
-- `tracks.import_id` say what the import made, which is what *Undo* removes;
-- no API response carries either. Deleting the import row (an undo that kept
-- something, or the account going) clears them.
CREATE TABLE event_imports (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key         TEXT NOT NULL,
  event_count INTEGER NOT NULL,
  created_at  INTEGER NOT NULL,
  UNIQUE (user_id, key)
);
ALTER TABLE events ADD COLUMN import_id INTEGER REFERENCES event_imports(id) ON DELETE SET NULL;
ALTER TABLE tracks ADD COLUMN import_id INTEGER REFERENCES event_imports(id) ON DELETE SET NULL;
CREATE INDEX events_import ON events(import_id) WHERE import_id IS NOT NULL;
CREATE INDEX tracks_import ON tracks(import_id) WHERE import_id IS NOT NULL;
