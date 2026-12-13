import { describe, expect, it } from "vitest";
import {
  ALIGN_MIN_CORR,
  DRY,
  MAX_TREND_EVENTS,
  MIN_TREND_EVENTS,
  SHIFT_MAX_POINTS,
  alignTrendLap,
  buildCornerTrends,
  cornerTrends,
  cornerVisit,
  lapShiftPoints,
  pickTrendLaps,
  trackCorners,
  trendHeadline,
  trendLine,
} from "../../public/js/corner-trends.js";
import { lapTimeSeries } from "../../public/js/channel-graphs.js";

const STEP = 20;

// A 100-point lap (1,980 m) with three corners: a right at k 10–19, a left at
// k 40–51 and a right at k 80–89, straights between. `mins` is the minimum
// speed through each. Each corner is a ramp in and out, so |latG| has a shape
// a shift can be found from, and the lap time is the speed trace's own
// integral — so a corner nobody touched takes the same time on every lap.
const WINDOWS = [
  { k0: 10, k1: 19, dir: 1 },
  { k0: 40, k1: 51, dir: -1 },
  { k0: 80, k1: 89, dir: 1 },
];
function lap(mins = [90, 70, 110], { n = 100, yaw = true, windows = WINDOWS } = {}) {
  const speed = new Array(n).fill(200);
  const latG = new Array(n).fill(0);
  const yawArr = new Array(n).fill(0);
  windows.forEach((w, i) => {
    const mid = (w.k0 + w.k1) / 2, half = (w.k1 - w.k0) / 2;
    for (let k = w.k0; k <= w.k1 && k < n; k++) {
      const f = 1 - (Math.abs(k - mid) - 0.5) / (half + 0.5); // 1 at the two apex points, falling to the edges
      speed[k] = 200 - (200 - mins[i]) * f;
      latG[k] = 0.5 + 0.8 * f;
      yawArr[k] = w.dir * 20 * f;
    }
  });
  const t = lapTimeSeries(speed, STEP, null);
  const entry = { n: 1, timeMs: t[t.length - 1] * 1000, speed, latG };
  if (yaw) entry.yaw = yawArr;
  return entry;
}
let nextId = 1;
const row = (start_date, entry, extra = {}) => {
  const id = nextId++;
  return { event_id: id, start_date, conditions: "dry", temp_f: 70, session_id: id * 10, lap_id: id * 100, time_ms: Math.round(entry.timeMs), entry, stepM: STEP, ...extra };
};
// The same lap as a recorder with another line and another odometer would have
// stored it: every point `shift` grid points later, over `n` points.
const moved = (entry, shift, n = entry.speed.length) => {
  const src = (arr) => {
    const f = (arr.length - 1) / (n - 1);
    const long = Array.from({ length: n }, (_, k) => {
      const i = Math.min(arr.length - 2, Math.floor(k * f));
      return arr[i] + (arr[i + 1] - arr[i]) * (k * f - i);
    });
    return long.map((_, k) => long[(((k - shift) % n) + n) % n]);
  };
  const out = { n: 1, timeMs: entry.timeMs, speed: src(entry.speed), latG: src(entry.latG) };
  if (entry.yaw) out.yaw = src(entry.yaw);
  return out;
};

describe("constants", () => {
  it("are the spec's", () => {
    expect(MIN_TREND_EVENTS).toBe(2);
    expect(MAX_TREND_EVENTS).toBe(30);
    expect(DRY).toEqual([null, "dry"]);
    expect(SHIFT_MAX_POINTS).toBe(10);
    expect(ALIGN_MIN_CORR).toBe(0.6);
  });
});

describe("three events improving in one corner", () => {
  const rows = [row("2025-03-08", lap([90, 60, 110])), row("2025-05-10", lap([90, 66, 110])), row("2025-09-20", lap([90, 72, 110]))];
  const out = buildCornerTrends(rows);

  it("returns one corner list and a visit per corner per event, oldest first", () => {
    expect(out.events.map((e) => e.start_date)).toEqual(["2025-03-08", "2025-05-10", "2025-09-20"]);
    expect(out.events[0]).toEqual({
      event_id: rows[0].event_id, start_date: "2025-03-08", conditions: "dry", temp_f: 70,
      session_id: rows[0].session_id, lap_id: rows[0].lap_id, time_ms: rows[0].time_ms,
    });
    expect(out.excluded).toEqual([]);
    expect(out.step_m).toBe(20);
    expect(out.length_m).toBe(1980);
    expect(out.corners.map((c) => [c.n, c.start_m, c.end_m])).toEqual([[1, 200, 380], [2, 800, 1020], [3, 1600, 1780]]);
    for (const c of out.corners) expect(c.visits).toHaveLength(3);
    expect(out.corners[0].peak_g).toBe(1.3);
  });

  it("puts the gain in the corner that changed and nowhere else", () => {
    const [t1, t2, t3] = out.corners;
    expect(t2.visits.map((v) => v.min_speed_kph)).toEqual([60, 66, 72]);
    expect(t2.visits[0].time_ms).toBeGreaterThan(t2.visits[1].time_ms);
    expect(t2.visits[1].time_ms).toBeGreaterThan(t2.visits[2].time_ms);
    expect(t2.gained_ms).toBe(t2.visits[0].time_ms - t2.visits[2].time_ms);
    expect(t2.best_time_ms).toBe(t2.visits[2].time_ms);
    expect(t2.best_event_id).toBe(rows[2].event_id);
    expect(t2.left_ms).toBe(0);
    for (const c of [t1, t3]) {
      expect(c.gained_ms).toBe(0);
      expect(c.left_ms).toBe(0);
      expect(new Set(c.visits.map((v) => v.time_ms)).size).toBe(1);
    }
    expect(out.headline).toEqual({ most_gained: 2, most_left: null });
  });

  it("names the corner the latest visit gave time back in", () => {
    const back = buildCornerTrends([...rows, row("2025-11-01", lap([84, 72, 110]))]);
    expect(back.corners[0].left_ms).toBeGreaterThan(0);
    expect(back.corners[0].gained_ms).toBeLessThan(0);
    expect(back.headline).toEqual({ most_gained: 2, most_left: 1 });
  });
});

describe("pickTrendLaps", () => {
  it("leaves out a lap more than 5% off the reference length, and keeps one inside it", () => {
    const base = lap();
    const long6 = moved(base, 0, 106); // 2,100 m against 1,980 m: 5.7% of the longer
    const long3 = moved(base, 0, 103);
    const rows = [row("2025-01-01", base), row("2025-02-01", lap([92, 70, 110])), row("2025-03-01", long3, { time_ms: 99_000 }), row("2025-04-01", long6, { time_ms: 99_500 })];
    const { laps, excluded, ref } = pickTrendLaps(rows);
    expect(excluded).toEqual([{ event_id: rows[3].event_id, start_date: "2025-04-01", reason: "length" }]);
    expect(laps.map((l) => l.event_id)).toEqual(rows.slice(0, 3).map((r) => r.event_id));
    expect(ref.event_id).toBe(rows[1].event_id); // the fastest
    // the excluded lap takes no part in the vote: the corners are the reference's
    expect(trackCorners(laps, ref).map((c) => [c.k0, c.k1])).toEqual([[10, 19], [40, 51], [80, 89]]);
  });

  it("leaves a directionless lap out when enough laps have a direction", () => {
    const rows = [row("2025-01-01", lap()), row("2025-02-01", lap([90, 70, 110], { yaw: false })), row("2025-03-01", lap()), row("2025-04-01", lap())];
    const { laps, excluded } = pickTrendLaps(rows);
    expect(excluded).toEqual([{ event_id: rows[1].event_id, start_date: "2025-02-01", reason: "no_direction" }]);
    expect(laps).toHaveLength(3);
  });

  it("keeps directionless laps when they are all there is, and cuts by magnitude", () => {
    // Linked corners: a right at k 10–19 running straight into a left at k 21–30.
    const linked = [{ k0: 10, k1: 19, dir: 1 }, { k0: 21, k1: 30, dir: -1 }, { k0: 80, k1: 89, dir: 1 }];
    const a = lap([90, 70, 110], { yaw: false, windows: linked });
    const b = lap([92, 70, 110], { yaw: false, windows: linked });
    const kept = pickTrendLaps([row("2025-01-01", a), row("2025-02-01", b)]);
    expect(kept.excluded).toEqual([]);
    // by magnitude the linked pair is one corner…
    expect(trackCorners(kept.laps, kept.ref).map((c) => [c.k0, c.k1])).toEqual([[10, 30], [80, 89]]);
    // …and with a direction it is two
    const directed = pickTrendLaps([row("2025-01-01", lap([90, 70, 110], { windows: linked })), row("2025-02-01", lap([92, 70, 110], { windows: linked }))]);
    expect(trackCorners(directed.laps, directed.ref).map((c) => [c.k0, c.k1])).toEqual([[10, 19], [21, 30], [80, 89]]);
    // one directed lap among directionless ones is not enough to drop them
    const mixed = pickTrendLaps([row("2025-01-01", a), row("2025-02-01", b), row("2025-03-01", lap([91, 70, 110], { windows: linked }))]);
    expect(mixed.excluded).toEqual([]);
  });

  it("leaves out a lap with nothing to read, and one from somewhere else", () => {
    const elsewhere = lap([90, 70, 110], { windows: [{ k0: 25, k1: 34, dir: 1 }, { k0: 60, k1: 71, dir: 1 }] });
    const rows = [row("2025-01-01", lap()), row("2025-02-01", { n: 1, timeMs: 90_000, speed: [100, 100, 100] }), row("2025-03-01", lap()), row("2025-04-01", elsewhere, { time_ms: 99_000 })];
    expect(pickTrendLaps(rows).excluded).toEqual([
      { event_id: rows[1].event_id, start_date: "2025-02-01", reason: "no_data" },
      { event_id: rows[3].event_id, start_date: "2025-04-01", reason: "alignment" },
    ]);
  });

  it("keeps the most recent MAX_TREND_EVENTS and sorts by date", () => {
    const rows = Array.from({ length: MAX_TREND_EVENTS + 3 }, (_, i) => row(`20${String(40 - i).padStart(2, "0")}-06-01`, lap()));
    const { laps, excluded } = pickTrendLaps(rows);
    expect(laps).toHaveLength(MAX_TREND_EVENTS);
    expect(excluded).toEqual([]);
    expect(laps[0].start_date).toBe("2011-06-01");
    expect(laps[laps.length - 1].start_date).toBe("2040-06-01");
  });

  it("has no reference when nothing is usable", () => {
    expect(pickTrendLaps([])).toEqual({ ref: null, laps: [], excluded: [] });
  });
});

// The case ticket 1 measured on a real logbook (seven events at one 5.3 km
// track): one event's start/finish line sat five grid points further on, and
// its lap came out three points longer. Uncorrected, its corners were five to
// nine points out; stretched and shifted, within one.
describe("lapShiftPoints / alignTrendLap", () => {
  const ref = lap();

  it("finds a moved start/finish line", () => {
    expect(lapShiftPoints(moved(ref, 5), ref).shift).toBe(5);
    expect(lapShiftPoints(moved(ref, -4), ref).shift).toBe(-4);
    expect(lapShiftPoints(ref, ref)).toEqual({ shift: 0, corr: 1 });
    expect(lapShiftPoints(moved(ref, 5), ref).corr).toBeGreaterThan(0.95);
  });

  it("does not move a lap that only drove the corners differently", () => {
    expect(lapShiftPoints(lap([70, 90, 130]), ref).shift).toBe(0);
  });

  it("stretches a longer lap onto the reference's length before shifting", () => {
    const other = moved(lap([84, 70, 110]), 5, 103);
    const rows = [row("2021-10-12", other, { time_ms: 99_000 }), row("2025-10-27", ref), row("2026-05-07", lap([91, 70, 110]), { time_ms: 98_000 })];
    const { laps, excluded, ref: refRow } = pickTrendLaps(rows);
    expect(excluded).toEqual([]);
    expect(laps[0].shift).toBe(5);
    expect(laps[0].entry.speed).toHaveLength(100);
    const corners = trackCorners(laps, refRow);
    // one list, within a grid point of the reference's own windows
    expect(corners).toHaveLength(3);
    corners.forEach((c, i) => {
      expect(Math.abs(c.k0 - WINDOWS[i].k0)).toBeLessThanOrEqual(1);
      expect(Math.abs(c.k1 - WINDOWS[i].k1)).toBeLessThanOrEqual(1);
    });
    // and the moved lap's T1 is read where its T1 is
    const visit = cornerVisit(laps[0].entry, STEP, corners[0]);
    expect(visit.min_speed_kph).toBeGreaterThan(83);
    expect(visit.min_speed_kph).toBeLessThan(90); // 84, softened by two resamplings of a sharp synthetic apex
  });

  it("keeps the lap's own clock", () => {
    const a = alignTrendLap(moved(ref, 5), STEP, ref, STEP).entry;
    expect(a.t[20] - a.t[9]).toBeCloseTo(lapTimeSeries(ref.speed, STEP, null)[20] - lapTimeSeries(ref.speed, STEP, null)[9], 6);
    expect(a.speed.slice(-5)).toEqual([null, null, null, null, null]);
    expect(a.latG.slice(-5)).toEqual([0, 0, 0, 0, 0]);
  });
});

describe("cornerVisit", () => {
  it("reads minimum speed and time through the window", () => {
    const e = lap();
    const t = lapTimeSeries(e.speed, STEP, e.timeMs);
    expect(cornerVisit(e, STEP, { k0: 40, k1: 51 })).toEqual({ min_speed_kph: 70, time_ms: Math.round((t[51] - t[40]) * 1000) });
  });

  it("is null when the lap does not cover the corner's window", () => {
    expect(cornerVisit(lap([90, 70, 110], { n: 86 }), STEP, { k0: 80, k1: 89 })).toBeNull();
    expect(cornerVisit({ timeMs: 1000 }, STEP, { k0: 0, k1: 3 })).toBeNull();
    // a line moved so far that the last corner runs off the end of the grid
    const far = [{ k0: 10, k1: 19, dir: 1 }, { k0: 40, k1: 51, dir: -1 }, { k0: 88, k1: 97, dir: 1 }];
    const ref = lap([90, 70, 110], { windows: far });
    const out = buildCornerTrends([row("2025-01-01", moved(ref, 6), { time_ms: 99_000 }), row("2025-02-01", ref), row("2025-03-01", lap([91, 70, 110], { windows: far }), { time_ms: 99_100 })]);
    expect(out.corners[2].visits[0]).toBeNull();
    expect(out.corners[2].visits[1]).not.toBeNull();
    expect(out.corners[0].visits[0]).not.toBeNull();
    // the two visits that exist still make a trend
    expect(out.corners[2].gained_ms).toBe(out.corners[2].visits[1].time_ms - out.corners[2].visits[2].time_ms);
  });
});

describe("conditions", () => {
  it("keeps a wet latest event in the rows and out of the headline and the bests", () => {
    const rows = [
      row("2025-03-08", lap([90, 60, 110])),
      row("2025-05-10", lap([90, 66, 110])),
      row("2025-09-20", lap([60, 50, 80]), { conditions: "wet" }),
    ];
    const out = buildCornerTrends(rows);
    expect(out.events.map((e) => e.conditions)).toEqual(["dry", "dry", "wet"]);
    const [t1, t2] = out.corners;
    expect(t1.visits[2].min_speed_kph).toBeLessThan(t1.visits[1].min_speed_kph - 20); // there, and slow
    expect(t1.gained_ms).toBe(0); // first dry − latest dry
    expect(t1.left_ms).toBe(0);
    expect(t2.best_event_id).toBe(rows[1].event_id);
    expect(t2.gained_ms).toBe(t2.visits[0].time_ms - t2.visits[1].time_ms);
    expect(out.headline).toEqual({ most_gained: 2, most_left: null });
  });

  it("has no headline with fewer than two dry events", () => {
    const out = buildCornerTrends([row("2025-03-08", lap(), { conditions: "damp" }), row("2025-05-10", lap([95, 75, 115]), { conditions: null })]);
    expect(out.corners).toHaveLength(3);
    expect(out.corners[0].best_event_id).toBe(out.events[1].event_id); // null conditions count as dry
    expect(out.corners.every((c) => c.gained_ms === null && c.left_ms === null)).toBe(true);
    expect(out.headline).toEqual({ most_gained: null, most_left: null });
    const wetOnly = cornerTrends(
      [{ event_id: 1, conditions: "wet", entry: lap() }, { event_id: 2, conditions: "mixed", entry: lap() }],
      [{ n: 1, k0: 10, k1: 19, peakG: 1.2 }],
      STEP
    );
    expect(wetOnly[0].best_time_ms).toBeNull();
    expect(wetOnly[0].best_event_id).toBeNull();
  });
});

describe("under the minimum", () => {
  it("a single event has no corners and is still listed", () => {
    const r = row("2025-03-08", lap());
    const out = buildCornerTrends([r]);
    expect(out.corners).toEqual([]);
    expect(out.events.map((e) => e.event_id)).toEqual([r.event_id]);
    expect(out.headline).toEqual({ most_gained: null, most_left: null });
    expect(out.length_m).toBe(1980);
  });

  it("no events is an empty response", () => {
    expect(buildCornerTrends([])).toEqual({
      step_m: null, length_m: null, events: [], excluded: [], corners: [], headline: { most_gained: null, most_left: null }, line: null,
    });
  });
});

describe("trendHeadline", () => {
  it("names the largest positive figures and nothing when none is positive", () => {
    expect(trendHeadline([{ n: 1, gained_ms: 120, left_ms: 0 }, { n: 2, gained_ms: 400, left_ms: 90 }, { n: 3, gained_ms: -50, left_ms: 310 }])).toEqual({ most_gained: 2, most_left: 3 });
    expect(trendHeadline([{ n: 1, gained_ms: -5, left_ms: 0 }, { n: 2, gained_ms: null, left_ms: null }])).toEqual({ most_gained: null, most_left: null });
  });
});

describe("trendLine", () => {
  it("gives each stored point its distance along the lap", () => {
    expect(trendLine([[0, 0, 50], [30, 40, 60], [30, 140, 70]], 300)).toEqual({ points: [[0, 0], [30, 40], [30, 140]], distance_m: [0, 100, 300] });
    expect(trendLine(null, 300)).toBeNull();
    expect(trendLine([[1, 1]], 300)).toBeNull();
    expect(trendLine([[1, 1], [1, 1]], 300)).toBeNull();
  });

  it("rides on the response when the reference's session stored one", () => {
    const out = buildCornerTrends([row("2025-01-01", lap(), { trace: [[0, 0], [0, 10]] }), row("2025-02-01", lap([85, 70, 110]), { trace: [[5, 5], [9, 9]] })]);
    expect(out.line).toEqual({ points: [[0, 0], [0, 10]], distance_m: [0, 1980] });
  });
});
