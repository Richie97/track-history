// The sample logbook's front page (NS-64): which of its pages to open first.

/**
 * Where to start looking: the track the driver keeps going back to, and their
 * latest past event there with laps on it — the one whose sessions carry
 * telemetry. Read from the lists rather than written down as ids, so a
 * regenerated sample can't leave a link pointing nowhere.
 *
 * @param {{ id: number, event_count: number }[]} tracks
 * @param {{ id: number, track_id: number, start_date: string, lap_count: number }[]} past  events that have started
 */
export function sampleStarts(tracks, past) {
  const track = tracks.reduce((a, t) => (t.event_count > (a?.event_count ?? 0) ? t : a), null);
  const event = past
    .filter((e) => e.track_id === track?.id && e.lap_count > 0)
    .reduce((a, e) => (!a || e.start_date > a.start_date ? e : a), null);
  return { track, event };
}
