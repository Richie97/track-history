-- NS-63 ticket 4: where in its recording each lap began.
--
-- `laps.start_ms` is milliseconds from the start of the imported file to the
-- lap's start, as the file's own telemetry clock has it. NULL for a typed-in
-- lap, for one timed by the phone's recorder or by a device, and for every lap
-- saved before this migration: an import kept lap times and threw the rest
-- away. PUT /sessions/:id/lap-starts fills those in when the driver picks the
-- recording again (the file itself is still never uploaded).
--
-- With the time in the file's name it says when a lap was driven, which is
-- what a phone needs to look for heart rate in a past session. It is read by
-- GET /me/heart-rate/past and the driver's own export, and by nothing else.
ALTER TABLE laps ADD COLUMN start_ms INTEGER;

-- How far the driver moved the car's clock, in minutes, when they lined an
-- imported session up with their heart rate. NULL until they have. It is what
-- keeps a second look at the session from starting again at the wrong time.
ALTER TABLE sessions ADD COLUMN clock_shift_min INTEGER;
