-- The car's own setup (NS-61): a dated baseline on the vehicle. An alignment
-- or a damper change is entered once, on the day it was made, and every event
-- on that car from that date on starts from it — the event's own setups rows
-- (0012) become the trackside difference from it rather than a full sheet.
--
-- data is JSON, sanitizeSetup narrowed to BASELINE_KEYS (src/lib/setups.ts):
-- cold pressures, alignment, dampers, sway bars. Hot pressures, fuel, notes
-- and part refs are a day's readings and never live on the car. Each row is a
-- full snapshot of the baseline (the form copies the previous one forward), so
-- the baseline active on a date is one row — the latest effective_on at or
-- before it — and never a chain.
CREATE TABLE vehicle_setups (
  id INTEGER PRIMARY KEY,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  effective_on TEXT NOT NULL,      -- ISO yyyy-mm-dd; applies to events starting on or after it
  note TEXT,                       -- what changed: "alignment at the shop"
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL DEFAULT 0,
  UNIQUE(vehicle_id, effective_on)
);

-- updated_at upkeep, the 0012 scheme: stamp the row, bump the vehicle — and
-- bump every event the entry can reach (the car's events from its date on),
-- since their detail responses resolve against it and the offline cache's
-- staleness checks read events.updated_at. Guarded like every other AFTER
-- UPDATE trigger so the touch-update can't loop.
CREATE TRIGGER trg_vehicle_setups_ins AFTER INSERT ON vehicle_setups BEGIN
  UPDATE vehicle_setups SET updated_at = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) WHERE id = NEW.id;
  UPDATE vehicles SET updated_at = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) WHERE id = NEW.vehicle_id;
  UPDATE events SET updated_at = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
    WHERE vehicle_id = NEW.vehicle_id AND start_date >= NEW.effective_on;
END;
CREATE TRIGGER trg_vehicle_setups_upd AFTER UPDATE ON vehicle_setups WHEN NEW.updated_at = OLD.updated_at BEGIN
  UPDATE vehicle_setups SET updated_at = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) WHERE id = NEW.id;
  UPDATE vehicles SET updated_at = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) WHERE id = NEW.vehicle_id;
  UPDATE events SET updated_at = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
    WHERE vehicle_id = NEW.vehicle_id AND start_date >= NEW.effective_on;
END;
CREATE TRIGGER trg_vehicle_setups_del AFTER DELETE ON vehicle_setups BEGIN
  UPDATE vehicles SET updated_at = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER) WHERE id = OLD.vehicle_id;
  UPDATE events SET updated_at = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
    WHERE vehicle_id = OLD.vehicle_id AND start_date >= OLD.effective_on;
END;
