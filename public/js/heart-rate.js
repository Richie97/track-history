// Heart rate on laps (NS-63). The readings come from the driver's own watch,
// ring or strap, through Apple Health or Health Connect, and only a phone can
// read those stores. The phone that recorded a session matches the readings to
// its laps by clock time and sends the server seconds into each lap and a
// bpm, never the time of day.
//
// This module is the matching (`lapWindows` … `sessionHeartRate`, run on the
// phones) and what every client shows for a lap (`heartSummary`, `heartText`,
// `heartSeries`). Pure, and ported under the same names as `HeartRate` in the
// iOS Kit and Android's :core, pinned by contracts/logic/heart-rate.json. The
// server imports it too (src/lib/heartRate.ts), so it must not touch the DOM
// at load time.
//
// A reading once a minute and one every five seconds are different things, and
// the rules below keep them apart: sparse data is shown as sparse.

import { lapTimeSeries } from "./channel-graphs.js";
import { gridAtElapsed } from "./video-sync.js";

// A bpm outside this is a sensor's mistake, not a heart.
export const BPM_MIN = 30;
export const BPM_MAX = 240;
// Two readings make an average. A peak and a trace need more, close together:
// at a reading a minute the highest value seen is not the lap's peak.
export const MIN_READINGS = 2;
export const TRACE_MIN_READINGS = 5;
export const TRACE_MAX_GAP_S = 15;

const finite = (v) => typeof v === "number" && Number.isFinite(v);

// Each lap's clock window from its gate crossings (`startT` / `endT`, seconds
// on the recording's own clock), never by adding up lap times: an in-lap
// between two timed laps would shift every lap after it. `lapNum` is the lap's
// place in the list that is saved, which is how the server numbers it. A lap
// with no crossings (typed in) has no window.
export function lapWindows(startedAtMs, laps) {
  const out = [];
  if (!finite(startedAtMs)) return out;
  (laps ?? []).forEach((lap, i) => {
    if (!finite(lap?.startT) || !finite(lap?.endT) || lap.endT <= lap.startT) return;
    out.push({
      lapNum: i + 1,
      timeMs: lap.timeMs,
      startMs: Math.round(startedAtMs + lap.startT * 1000),
      endMs: Math.round(startedAtMs + lap.endT * 1000),
    });
  });
  return out;
}

// A sample's place on the clock: its middle, for one that covers an interval.
const middle = (s) => (s.startMs + s.endMs) / 2;
const usable = (s) => finite(s?.bpm) && s.bpm >= BPM_MIN && s.bpm <= BPM_MAX && finite(s.startMs) && finite(s.endMs);
const inside = (s, w) => middle(s) >= w.startMs && middle(s) < w.endMs;

// The source with the most readings inside the laps; a tie goes to the name
// that sorts first. Null when no source has one. Readings from two devices are
// never mixed. `samples`: [{ startMs, endMs, bpm, source }].
export function pickSource(samples, windows) {
  const counts = new Map();
  for (const s of samples ?? []) {
    if (!usable(s) || !windows.some((w) => inside(s, w))) continue;
    counts.set(s.source, (counts.get(s.source) ?? 0) + 1);
  }
  let best = null;
  for (const [source, n] of counts) {
    if (!best || n > best.n || (n === best.n && source < best.source)) best = { source, n };
  }
  return best?.source ?? null;
}

// One lap's readings, [[seconds into the lap, bpm], …] in order. The start is
// inclusive and the end exclusive, so a reading on the line belongs to the
// lap it starts. Seconds are cut to a tenth, never rounded up past the lap's
// end; a second reading in the same tenth is dropped.
export function lapReadings(samples, window) {
  const rows = (samples ?? [])
    .filter((s) => usable(s) && inside(s, window))
    .map((s) => [Math.floor((middle(s) - window.startMs) / 100) / 10, Math.round(s.bpm)])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return rows.filter((r, i) => i === 0 || r[0] !== rows[i - 1][0]);
}

// What a phone sends for a session: PUT /sessions/:id/heart-rate's body, from
// one source, with only the laps that got a reading. Null when none did.
export function sessionHeartRate(samples, windows) {
  const source = pickSource(samples, windows);
  if (source == null) return null;
  const own = samples.filter((s) => s.source === source);
  const laps = windows
    .map((w) => ({ lap_num: w.lapNum, time_ms: w.timeMs, readings: lapReadings(own, w) }))
    .filter((l) => l.readings.length);
  return { source, laps };
}

// The mean and the highest of a lap's readings, and how much of them may be
// shown: `none` under MIN_READINGS, `trace` for readings close enough together
// to have a peak and a line, `sparse` for the average alone. The gaps counted
// include the lap's own two ends. Null for no readings at all.
export function heartSummary(readings, timeMs) {
  const n = readings?.length ?? 0;
  if (!n) return null;
  // Gaps in tenths of a second, the readings' own step, so 15 s is 15 s.
  const tenths = (s) => Math.round(s * 10);
  let sum = 0;
  let max = 0;
  let gap = tenths(readings[0][0]);
  for (let i = 0; i < n; i++) {
    sum += readings[i][1];
    if (readings[i][1] > max) max = readings[i][1];
    if (i) gap = Math.max(gap, tenths(readings[i][0]) - tenths(readings[i - 1][0]));
  }
  gap = Math.max(gap, timeMs / 100 - tenths(readings[n - 1][0]));
  const detail = n < MIN_READINGS ? "none" : n >= TRACE_MIN_READINGS && gap <= TRACE_MAX_GAP_S * 10 ? "trace" : "sparse";
  return { avg: Math.round(sum / n), max, detail };
}

// A lap's figures as every client words them: "158 avg · 171 peak", or
// "~155 avg (2 readings)" where the readings are sparse. Null for nothing to
// show. The heart in front is each client's own.
export function heartText(readings, timeMs) {
  const s = heartSummary(readings, timeMs);
  if (!s || s.detail === "none") return null;
  return s.detail === "trace" ? `${s.avg} avg · ${s.max} peak` : `~${s.avg} avg (${readings.length} readings)`;
}

// The session's average: the mean of every reading in its timed laps, which is
// what a once-a-minute source is good for. `laps`: each lap's readings. Null
// under MIN_READINGS.
export function sessionHeartAvg(laps) {
  let sum = 0;
  let n = 0;
  for (const readings of laps ?? [])
    for (const r of readings ?? []) {
      sum += r[1];
      n++;
    }
  return n < MIN_READINGS ? null : Math.round(sum / n);
}

// Where each reading was on the lap: `d` metres driven when it was taken, by
// inverting the lap's elapsed-time series, so the trace shares the charts'
// axis in distance or in time (`s`). Empty without a speed trace.
export function heartSeries(readings, speed, dStepM, timeMs) {
  if (!Array.isArray(speed) || speed.length < 2) return [];
  const t = lapTimeSeries(speed, dStepM, timeMs);
  return (readings ?? []).map(([s, bpm]) => ({ s, bpm, d: gridAtElapsed(t, s) * dStepM }));
}

// --- looking again (the phones) ---------------------------------------------
// A watch or a ring can sync hours after the session, so a phone keeps an
// entry per saved session, { savedAtMs, lookedAtMs, sent }, and reads the
// health store again when the app is opened: at most hourly, for LOOK_DAYS.

export const LOOK_DAYS = 14;
export const LOOK_EVERY_MS = 60 * 60 * 1000;

// What to do with an entry now: `expired` (delete it, and the laps' clock with
// it), `wait` (looked within the hour) or `due`. A `lookedAtMs` in the future
// is a clock that was changed, not a reason to wait.
export function pendingState(entry, nowMs) {
  if (nowMs - entry.savedAtMs >= LOOK_DAYS * 24 * 60 * 60 * 1000) return "expired";
  const since = entry.lookedAtMs == null ? null : nowMs - entry.lookedAtMs;
  return since != null && since >= 0 && since < LOOK_EVERY_MS ? "wait" : "due";
}

// How many readings a sessionHeartRate body holds: a phone sends again only
// when it has more than last time (`sent`).
export function readingCount(body) {
  return (body?.laps ?? []).reduce((n, l) => n + l.readings.length, 0);
}

// --- past sessions (Sync rates) ----------------------------------------------
// An imported session can be matched later, from the time in its recording's
// file name and from how far into the file each lap began (`laps.start_ms`).
// The server reads the names (GET /me/heart-rate/past); a phone does the rest.

// Where in its file each lap began, in whole ms, one per lap in the order they
// are saved: `lap_starts` in POST /events/:id/sessions. Null for a lap with no
// place in the file, and null altogether when no lap has one.
export function lapStarts(laps) {
  const starts = (laps ?? []).map((l) => (finite(l?.startT) && l.startT >= 0 ? Math.round(l.startT * 1000) : null));
  return starts.some((s) => s != null) ? starts : null;
}

// The file a session's notes say it came from ("Imported from X — lap times
// derived …", js/import/ui.js), or null. Only the first line: a driver may
// have typed below it.
export function importedFile(notes) {
  const m = /^Imported from (.+)$/m.exec(String(notes ?? "").split("\n")[0].trim());
  return m ? m[1].split(" \u2014 ")[0].trim() || null : null;
}

// The date and time in a recording's file name, as the recorder's own clock
// had them, with no time zone: { date: "yyyy-mm-dd", time: "hh:mm:ss" }, or
// null for a name with no such thing. Two shapes: a Corvette's
// "260502_091500_…" (yymmdd_hhmmss, at the front), and a full year with any
// or no separators ("recording-2026-06-06-09-53-45", "20260606_095345").
export function recordingClock(name) {
  const s = String(name ?? "");
  const m = /(?:^|\D)(20\d\d)([-_.]?)(\d\d)\2(\d\d)[-_. T]+(\d\d)([-_.:]?)(\d\d)\6(\d\d)(?!\d)/.exec(s);
  let parts = m ? [m[1], m[3], m[4], m[5], m[7], m[8]] : null;
  if (!parts) {
    const c = /^(\d\d)(\d\d)(\d\d)_(\d\d)(\d\d)(\d\d)(?!\d)/.exec(s);
    if (!c) return null;
    parts = [`20${c[1]}`, ...c.slice(2)];
  }
  const [y, mo, d, h, mi, se] = parts.map(Number);
  if (h > 23 || mi > 59 || se > 59) return null;
  // A real day of the calendar: Date rolls the 31st of February into March.
  const day = new Date(Date.UTC(y, mo - 1, d));
  if (day.getUTCMonth() !== mo - 1 || day.getUTCDate() !== d) return null;
  return { date: `${parts[0]}-${parts[1]}-${parts[2]}`, time: `${parts[3]}:${parts[4]}:${parts[5]}` };
}
