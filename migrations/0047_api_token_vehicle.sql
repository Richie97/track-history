-- NS-62 ticket 1: the garage car a paired device rides in.
--
-- A device spells the car its own way ("2018 Chevrolet Corvette Z06" for the
-- garage's "2018 Corvette Z06"), so vehicleIdForCar's exact-name match misses
-- and its events land unlinked. The driver picks the car once, on the /device
-- approval page or later in Settings, and an event a paired device makes or
-- edits falls back to it when the car text names no garage car (routes/events.ts).
--
-- `device_codes.vehicle_id` carries the choice from approval to the poll that
-- mints the token; `api_tokens.vehicle_id` keeps it. Both are nullable (no car,
-- or a token made in Settings) and are cleared when the car is deleted.
ALTER TABLE device_codes ADD COLUMN vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE SET NULL;
ALTER TABLE api_tokens ADD COLUMN vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE SET NULL;
