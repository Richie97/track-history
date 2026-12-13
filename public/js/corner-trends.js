// Corner trends across events (NS-59): the pure half. One lap per event at a
// track, put on one distance grid, cut into one corner list, and each corner
// read on every lap — its minimum speed and the time it took — so the track
// page can say *where* the lap time came from.
//
// The route (GET /api/tracks/:id/corners) and the get_corner_trends tool call
// this through src/; the clients only draw what it returns, so there is no
// Swift or Kotlin port and no contracts/logic fixture. It must not touch the
// DOM at load.
//
// Alignment is the part that is not obvious, and it was measured before it was
// written (see "The measurement" in docs/specs/native/NS-59-corner-trends.md).
// Laps are stored against driven distance from the start/finish line, and two
// things move that axis between events without tripping the 5% length rule:
//
//  1. *Scale.* The same lap of the same circuit came out 5,320 m on one day
//     and 5,400 m on another — distance integrated from a different speed
//     source. Left alone that is a drift of nothing at the line and four grid
//     points by the last corner. A lap of a circuit has one length, so every
//     lap is stretched onto the reference lap's (`alignTrendLap`).
//  2. *Offset.* A start/finish line picked 100 m further on shifts every
//     corner by five grid points. `lapShiftPoints` finds the shift that best
//     lines the lap's |latG| up with the reference's.
//
// With both, every corner of every measured lap sat within one grid point of
// the reference; with neither, the worst lap was nine points out.

import { lapTimeSeries } from "./channel-graphs.js";
import { LENGTH_MISMATCH_WARN, drivenLengthM, lengthMismatchRatio } from "./compare-laps.js";
import { lateralSigns, sessionCorners } from "./corners.js";

// Fewer usable events than this for one car is not a trend.
export const MIN_TREND_EVENTS = 2;

// The most recent events per car that take part.
export const MAX_TREND_EVENTS = 30;

// `events.conditions` values that count as dry. The headline and each corner's
// best are computed over these only, so a wet latest visit is not a regression.
export const DRY = Object.freeze([null, "dry"]);

// How far a lap may be slid against the reference, in grid points either way:
// 200 m at the 20 m grid. The measured case was 5.
export const SHIFT_MAX_POINTS = 10;

// The least correlation between a lap's |latG| and the reference's, at its best
// shift, for the two to be the same circuit from the same place. Measured: the
// same track lined up reads 0.93–0.97, the one lap with a moved line read 0.37
// before its shift and 0.95 after, and a lap laid against the wrong part of
// the track never passed 0.21.
export const ALIGN_MIN_CORR = 0.6;

const isDry = (conditions) => DRY.includes(conditions ?? null);
const round = (v, dp = 0) => {
  const f = 10 ** dp;
  return Math.round(v * f) / f;
};
const usable = (entry) =>
  Array.isArray(entry?.speed) && entry.speed.length >= 2 && Array.isArray(entry?.latG) && entry.latG.length >= 2;

// Pearson correlation of a[k + shift] against b[k] over the points both cover;
// -1 when they share too few, or either is flat there.
function shiftedCorr(a, b, shift) {
  let n = 0, sa = 0, sb = 0;
  for (let k = 0; k < b.length; k++) {
    const j = k + shift;
    if (j < 0 || j >= a.length) continue;
    n++;
    sa += Math.abs(a[j]);
    sb += Math.abs(b[k]);
  }
  if (n < 3) return -1;
  const ma = sa / n, mb = sb / n;
  let sab = 0, saa = 0, sbb = 0;
  for (let k = 0; k < b.length; k++) {
    const j = k + shift;
    if (j < 0 || j >= a.length) continue;
    const da = Math.abs(a[j]) - ma, db = Math.abs(b[k]) - mb;
    sab += da * db;
    saa += da * da;
    sbb += db * db;
  }
  return saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : -1;
}

// The shift, within ±SHIFT_MAX_POINTS, that best lines a lap's |latG| up with
// the reference's, both on one grid: `{ shift, corr }`, where the lap's point
// k + shift is the reference's point k. A positive shift is a start/finish
// line picked earlier on the road than the reference's. Ties go to the smaller
// shift, so a lap that already lines up stays where it is.
export function lapShiftPoints(entry, ref) {
  let shift = 0, corr = shiftedCorr(entry.latG, ref.latG, 0);
  for (let d = 1; d <= SHIFT_MAX_POINTS; d++) {
    for (const s of [d, -d]) {
      const c = shiftedCorr(entry.latG, ref.latG, s);
      if (c > corr + 1e-9) {
        corr = c;
        shift = s;
      }
    }
  }
  return { shift, corr };
}

// The channels a trend reads. speed and latG are the measurement; yaw and
// steering are only ever read for their sign (lateralSigns).
const TREND_KEYS = ["speed", "latG", "yaw", "steering"];

// One array stretched from its own length onto `n` points, linearly.
function stretch(arr, n) {
  if (arr.length === n) return arr;
  const f = (arr.length - 1) / (n - 1);
  const out = new Array(n);
  for (let k = 0; k < n; k++) {
    const p = k * f;
    const i = Math.min(arr.length - 2, Math.floor(p));
    out[k] = arr[i] + (arr[i + 1] - arr[i]) * (p - i);
  }
  return out;
}

// One lap put on the reference lap's grid: stretched to the reference's driven
// length, then slid by lapShiftPoints. Returns `{ entry, shift, corr }`; the
// entry has the reference's point count, with `t` — the lap's own elapsed
// seconds at each point (lapTimeSeries, taken before any of this so the lap's
// time is still its own). Points the slid lap does not cover are null in
// `speed` and `t`, and 0 in the rest, which is "not cornering" to the vote.
// The reference itself comes back unmoved.
export function alignTrendLap(entry, stepM, ref, refStepM) {
  const n = ref.speed.length;
  const t = lapTimeSeries(entry.speed, stepM, entry.timeMs);
  const on = { n: entry.n, timeMs: entry.timeMs, t: stretch(t, n) };
  for (const key of TREND_KEYS) {
    if (Array.isArray(entry[key]) && entry[key].length >= 2) on[key] = stretch(entry[key], n);
  }
  if (entry === ref) return { entry: on, shift: 0, corr: 1 };
  const { shift, corr } = lapShiftPoints(on, ref);
  if (!shift) return { entry: on, shift, corr };
  const slid = { n: on.n, timeMs: on.timeMs };
  for (const key of ["t", ...TREND_KEYS]) {
    if (!on[key]) continue;
    const hole = key === "speed" || key === "t" ? null : 0;
    slid[key] = Array.from({ length: n }, (_, k) => on[key][k + shift] ?? hole);
  }
  return { entry: slid, shift, corr };
}

// Which laps make the trend. `rows` is one candidate lap per event:
// `{ event_id, start_date, conditions, entry, stepM, time_ms, … }`, the entry a
// stored channel-lap. Returns `{ ref, laps, excluded }`: `laps` oldest first,
// each row with its entry replaced by the aligned one (alignTrendLap) and
// `stepM` by the reference's; `ref` the fastest of them, as it sits in `laps`
// (null when none is usable); `excluded` as `{ event_id, start_date, reason }`,
// oldest first.
//
// The rules, in order:
//   - the most recent MAX_TREND_EVENTS only (older ones are simply absent);
//   - `no_data`: the entry has no speed or no latG to read;
//   - `no_direction`: sessionDirs drops direction for every lap when any lap
//     lacks it, which fuses linked corners — so when at least
//     MIN_TREND_EVENTS laps can tell left from right, the ones that cannot
//     are left out. Otherwise all are kept and cut by magnitude;
//   - `length`: more than LENGTH_MISMATCH_WARN off the reference's driven
//     length — a different layout, or a lap that left the track;
//   - `alignment`: no shift lines the lap up with the reference.
export function pickTrendLaps(rows) {
  const excluded = [];
  const drop = (row, reason) => excluded.push({ event_id: row.event_id, start_date: row.start_date, reason });
  const byDate = (a, b) => (a.start_date < b.start_date ? -1 : a.start_date > b.start_date ? 1 : a.event_id - b.event_id);
  let kept = [...rows].sort(byDate).slice(-MAX_TREND_EVENTS);

  const pass = (ok, reason) => {
    kept = kept.filter((r) => {
      if (ok(r)) return true;
      drop(r, reason);
      return false;
    });
  };
  pass((r) => usable(r.entry), "no_data");
  const directed = kept.filter((r) => lateralSigns(r.entry));
  if (directed.length >= MIN_TREND_EVENTS) pass((r) => directed.includes(r), "no_direction");
  if (!kept.length) return { ref: null, laps: [], excluded };

  const refRow = kept.reduce((m, r) => (r.time_ms < m.time_ms ? r : m));
  pass((r) => lengthMismatchRatio(r.entry, r.stepM, refRow.entry, refRow.stepM) <= LENGTH_MISMATCH_WARN, "length");

  const laps = [];
  for (const r of kept) {
    const a = alignTrendLap(r.entry, r.stepM, refRow.entry, refRow.stepM);
    if (a.corr < ALIGN_MIN_CORR) drop(r, "alignment");
    else laps.push({ ...r, entry: a.entry, stepM: refRow.stepM, shift: a.shift });
  }
  excluded.sort(byDate);
  return { ref: laps.find((l) => l.event_id === refRow.event_id), laps, excluded };
}

// The track's corners for these laps: sessionCorners' vote over the aligned
// entries, so the list is one list — the same T4 on every visit. `ref` is
// unused by the vote (pickTrendLaps already put every lap on its grid) and
// kept so the call reads as what it is: corners on the reference's grid.
// Numbered T1…Tn for this view only; see the spec's "Numbering".
export function trackCorners(laps, ref) {
  if (!ref) return [];
  return sessionCorners({ laps: laps.map((l) => l.entry) });
}

// One lap through one corner: `{ min_speed_kph, time_ms }` — the lowest speed
// between the corner's first and last grid point, and the time between them,
// as compareLapPair reads them for a pair. null when the lap does not cover
// the whole window (a shorter lap, or one slid past the end of the grid).
export function cornerVisit(entry, stepM, corner) {
  const { k0, k1 } = corner;
  const speed = entry.speed;
  if (!Array.isArray(speed) || k1 >= speed.length) return null;
  const t = entry.t ?? lapTimeSeries(speed, stepM, entry.timeMs);
  let min = Infinity;
  for (let k = k0; k <= k1; k++) {
    if (speed[k] == null) return null;
    if (speed[k] < min) min = speed[k];
  }
  if (t[k0] == null || t[k1] == null) return null;
  return { min_speed_kph: round(min, 1), time_ms: Math.round((t[k1] - t[k0]) * 1000) };
}

// The response's `corners`: each corner with a visit per lap (same order as
// `laps`, null where the lap does not cover it) and, over the dry visits only,
// the best time and whose it was, `gained_ms` (first − latest: positive is
// time found) and `left_ms` (latest − best: positive is time the driver has
// already shown they have). The last two are null with fewer than two dry
// visits; the best is null with none.
export function cornerTrends(laps, corners, stepM) {
  return corners.map((c) => {
    const visits = laps.map((l) => cornerVisit(l.entry, stepM, c));
    const dry = visits.map((v, i) => ({ v, lap: laps[i] })).filter((x) => x.v && isDry(x.lap.conditions));
    const best = dry.length ? dry.reduce((m, x) => (x.v.time_ms < m.v.time_ms ? x : m)) : null;
    const first = dry[0], latest = dry[dry.length - 1];
    const trend = dry.length >= MIN_TREND_EVENTS;
    return {
      n: c.n,
      start_m: c.k0 * stepM,
      end_m: c.k1 * stepM,
      peak_g: round(c.peakG, 2),
      visits,
      best_time_ms: best ? best.v.time_ms : null,
      best_event_id: best ? best.lap.event_id : null,
      gained_ms: trend ? first.v.time_ms - latest.v.time_ms : null,
      left_ms: trend ? latest.v.time_ms - best.v.time_ms : null,
    };
  });
}

// The two corners worth naming: `most_gained`, the largest positive gained_ms,
// and `most_left`, the largest positive left_ms — corner numbers, each null
// when no corner has a positive figure (which covers "fewer than two dry
// events": every figure is null then).
export function trendHeadline(corners) {
  const top = (key) => {
    let best = null;
    for (const c of corners) if (c[key] > 0 && (!best || c[key] > best[key])) best = c;
    return best ? best.n : null;
  };
  return { most_gained: top("gained_ms"), most_left: top("left_ms") };
}

// The reference lap's stored racing line with a distance for each point, on
// the corners' axis: the chord-length fraction scaled to the lap's gridded
// length (the walk the track map's markers do). `trace` is the session's
// stored [x, y, …] points in local metres; null when it stored none.
export function trendLine(trace, lengthM) {
  if (!Array.isArray(trace) || trace.length < 2) return null;
  const cum = [0];
  for (let i = 1; i < trace.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(trace[i][0] - trace[i - 1][0], trace[i][1] - trace[i - 1][1]));
  }
  const path = cum[cum.length - 1];
  if (!(path > 0)) return null;
  return {
    points: trace.map((p) => [p[0], p[1]]),
    distance_m: cum.map((c) => round((c / path) * lengthM)),
  };
}

// Everything above in one call, for one car's candidate laps: the part of the
// response that does not depend on which cars exist. Under MIN_TREND_EVENTS
// usable laps there are no corners, and the events that are usable are still
// listed so a client can say what is missing.
export function buildCornerTrends(rows) {
  const { ref, laps, excluded } = pickTrendLaps(rows);
  const events = laps.map((l) => ({
    event_id: l.event_id,
    start_date: l.start_date,
    conditions: l.conditions ?? null,
    temp_f: l.temp_f ?? null,
    session_id: l.session_id,
    lap_id: l.lap_id,
    time_ms: l.time_ms,
  }));
  if (!ref) return { step_m: null, length_m: null, events, excluded, corners: [], headline: trendHeadline([]), line: null };
  const stepM = ref.stepM;
  const lengthM = drivenLengthM(ref.entry, stepM);
  const corners = laps.length >= MIN_TREND_EVENTS ? cornerTrends(laps, trackCorners(laps, ref), stepM) : [];
  return {
    step_m: stepM,
    length_m: lengthM,
    events,
    excluded,
    corners,
    headline: trendHeadline(corners),
    line: trendLine(ref.trace, lengthM),
  };
}
