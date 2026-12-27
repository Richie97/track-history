import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { axisFrame } from "../../public/js/lap-axis.js";
import { canViewHeartRate } from "../../public/js/entitlement.js";
import {
  heartSeries, heartSummary, heartText, importedFile, lapReadings, lapStarts, lapWindows, recordingClock, pendingState, pickSource, readingCount, sessionHeartAvg, sessionHeartRate,
} from "../../public/js/heart-rate.js";
import {
  HEART_KEY, heartAt, heartByLap, heartChartSvg, heartPanelChart, heartSettingsHtml, heartStatItem, heartTraces, lapHeartHtml,
} from "../../public/js/heart-rate-view.js";
import { importSessionBody } from "../../public/js/import/ui.js";
import { cachePut, cachedGet, forgetHeartRate, isQueueable, resetOfflineForTests } from "../../public/js/offline.js";

// Heart rate on laps (NS-63). Every reading here is made up.

const T0 = 1750000000000;
const LAPS = [
  { timeMs: 120000, startT: 100, endT: 220 },
  { timeMs: 121000, startT: 220, endT: 341 },
  // An in-lap the list left out sits between these two.
  { timeMs: 122000, startT: 500, endT: 622 },
];
const windows = lapWindows(T0, LAPS);
const at = (s, bpm, source = "Apple Watch", lengthS = 0) => ({ startMs: T0 + s * 1000, endMs: T0 + (s + lengthS) * 1000, bpm, source });
const every = (stepS, from, to, source, bpm = 150) => {
  const out = [];
  for (let s = from; s <= to; s += stepS) out.push(at(s, bpm, source));
  return out;
};

describe("lapWindows", () => {
  it("takes each lap's clock from its crossings, not by adding lap times", () => {
    expect(windows.map((w) => [w.lapNum, w.startMs - T0, w.endMs - T0])).toEqual([[1, 100000, 220000], [2, 220000, 341000], [3, 500000, 622000]]);
  });

  it("gives a lap with no crossings no window, and keeps the others' numbers", () => {
    expect(lapWindows(T0, [{ timeMs: 99000 }, LAPS[0]]).map((w) => w.lapNum)).toEqual([2]);
    expect(lapWindows(undefined, LAPS)).toEqual([]);
  });
});

describe("matching readings to laps", () => {
  it("puts a reading on the line in the lap it starts", () => {
    expect(lapReadings([at(220, 160)], windows[0])).toEqual([]);
    expect(lapReadings([at(220, 160)], windows[1])).toEqual([[0, 160]]);
  });

  it("gives an in-lap's readings to neither lap beside it", () => {
    const body = sessionHeartRate([at(330, 150), at(400, 190), at(510, 155)], windows);
    expect(body.laps.map((l) => [l.lap_num, l.readings])).toEqual([[2, [[110, 150]]], [3, [[10, 155]]]]);
  });

  it("counts an interval at its middle", () => {
    expect(lapReadings([at(200, 149, "Oura", 60)], windows[1])).toEqual([[10, 149]]);
  });

  it("never rounds a reading past the end of its lap", () => {
    expect(lapReadings([at(219.999, 149)], windows[0])).toEqual([[119.9, 149]]);
  });

  it("drops what no heart does, and a second reading in one tenth", () => {
    expect(lapReadings([at(110, 12), at(111, 250), at(112, 150.4), at(112.04, 152)], windows[0])).toEqual([[12, 150]]);
  });

  it("never mixes two sources: the one with more readings in the laps wins", () => {
    const watch = every(5, 100, 340, "Apple Watch");
    const ring = [...every(60, 100, 340, "Oura"), ...every(1, 350, 490, "Oura")]; // most of it in the paddock
    expect(pickSource([...ring, ...watch], windows)).toBe("Apple Watch");
    const body = sessionHeartRate([...ring, ...watch], windows);
    expect(body.source).toBe("Apple Watch");
    expect(readingCount(body)).toBe(watch.length);
    expect(pickSource([at(110, 150, "Polar"), at(120, 150, "Garmin")], windows)).toBe("Garmin");
  });

  it("is null when nothing landed in a lap", () => {
    expect(sessionHeartRate([], windows)).toBeNull();
    expect(sessionHeartRate([at(10, 90), at(400, 120)], windows)).toBeNull();
    expect(readingCount(null)).toBe(0);
  });
});

describe("what a lap may show", () => {
  const spaced = (step, n, from = 0) => Array.from({ length: n }, (_, i) => [from + i * step, 150 + i]);

  it("gives a reading every five seconds a peak and a trace", () => {
    expect(heartSummary(spaced(5, 24), 120000)).toEqual({ avg: 162, max: 173, detail: "trace" });
    expect(heartText(spaced(5, 24), 120000)).toBe("162 avg · 173 peak");
  });

  it("gives a reading a minute an average with its count, and no peak", () => {
    expect(heartSummary([[20, 152], [80, 158]], 120000).detail).toBe("sparse");
    expect(heartText([[20, 152], [80, 158]], 120000)).toBe("~155 avg (2 readings)");
  });

  it("shows nothing for one reading", () => {
    expect(heartText([[20, 152]], 120000)).toBeNull();
    expect(heartText([], 120000)).toBeNull();
  });

  it("drops a trace with a 20 s hole to sparse, wherever the hole is", () => {
    const full = spaced(5, 24);
    expect(heartSummary(full.filter(([s]) => s <= 40 || s >= 60), 120000).detail).toBe("sparse");
    expect(heartSummary(full.filter(([s]) => s >= 20), 120000).detail).toBe("sparse");
    expect(heartSummary(full.filter(([s]) => s <= 100), 120000).detail).toBe("sparse");
  });

  it("averages a session over every reading in it", () => {
    expect(sessionHeartAvg([[[10, 150]], [[10, 160]], undefined])).toBe(155);
    expect(sessionHeartAvg([[[10, 150]]])).toBeNull();
  });
});

describe("looking again", () => {
  const HOUR = 3600000;
  it("looks at most hourly, for fourteen days", () => {
    const entry = { savedAtMs: T0, lookedAtMs: null };
    expect(pendingState(entry, T0)).toBe("due");
    expect(pendingState({ ...entry, lookedAtMs: T0 }, T0 + HOUR - 1)).toBe("wait");
    expect(pendingState({ ...entry, lookedAtMs: T0 }, T0 + HOUR)).toBe("due");
    expect(pendingState(entry, T0 + 14 * 24 * HOUR - 1)).toBe("due");
    expect(pendingState(entry, T0 + 14 * 24 * HOUR)).toBe("expired");
    // A clock set back doesn't stop it looking.
    expect(pendingState({ ...entry, lookedAtMs: T0 + 9 * HOUR }, T0 + HOUR)).toBe("due");
  });
});

// ---- the web's drawing ------------------------------------------------------

const N = 101; // 2 km at a steady 60 km/h: 120 s
const channels = { v: 1, dStepM: 20, laps: [{ n: 1, timeMs: 120000, speed: Array(N).fill(60) }, { n: 2, timeMs: 121000, speed: Array(N).fill(60) }] };
const steady = Array.from({ length: 24 }, (_, i) => [i * 5, 150 + (i % 10)]);
const LAP_ROWS = [{ id: 11, lap_num: 1, time_ms: 120000 }, { id: 12, lap_num: 2, time_ms: 121000 }];
const matched = [{ lap: LAP_ROWS[0], chIdx: 0 }, { lap: LAP_ROWS[1], chIdx: 1 }];
const byLap = heartByLap([
  { lap_id: 11, source: "Apple Watch", readings: steady },
  { lap_id: 12, source: "Apple Watch", readings: [[30, 150], [90, 160]] },
]);

describe("the lap's figure and the chart", () => {
  it("places a reading by the distance driven when it was taken", () => {
    const series = heartSeries([[0, 140], [60, 150], [120, 160]], channels.laps[0].speed, 20, 120000);
    expect(series.map((p) => Math.round(p.d))).toEqual([0, 1000, 2000]);
    expect(heartSeries([[0, 140]], undefined, 20, 120000)).toEqual([]);
  });

  it("words a lap's chip, and says nothing for a lap with none", () => {
    expect(lapHeartHtml(LAP_ROWS[0], byLap)).toContain("154 avg · 159 peak");
    expect(lapHeartHtml(LAP_ROWS[1], byLap)).toContain("~155 avg (2 readings)");
    expect(lapHeartHtml({ id: 99, time_ms: 120000 }, byLap)).toBe("");
    expect(lapHeartHtml(LAP_ROWS[0], null)).toBe("");
  });

  it("escapes a source's name", () => {
    const evil = heartByLap([{ lap_id: 11, source: `"><img src=x>`, readings: steady }]);
    expect(lapHeartHtml(LAP_ROWS[0], evil)).not.toContain("<img");
    expect(heartSettingsHtml({ last: { event_id: 1, track_name: "<b>x", start_date: "2026-05-01", source: "<i>y" } }, { pro: true, dayText: (d) => d })).not.toMatch(/<b>x|<i>y/);
  });

  it("averages the session for its stats strip", () => {
    expect(heartStatItem(LAP_ROWS, byLap)).toMatchObject({ label: "Heart rate", value: "154 avg", note: "Apple Watch" });
    expect(heartStatItem([{ id: 99 }], byLap)).toBeNull();
  });

  it("draws only laps whose readings are close enough together", () => {
    const traces = heartTraces(matched, channels, byLap);
    expect([...traces.keys()]).toEqual([0]);
    for (const mode of ["distance", "time"]) {
      const frame = axisFrame(channels.laps, 20, mode, "metric");
      const svg = heartChartSvg(traces, new Map([[0, "var(--chart-line)"]]), frame);
      expect(svg).toContain(`data-channel="${HEART_KEY}"`);
      expect(svg).toContain(`data-axis="${mode}"`);
      expect(svg).toContain(`data-x1="${frame.x1}"`); // the other charts' own extent
      expect(svg).not.toContain("NaN");
      // Only the sparse lap lit: no chart for it.
      expect(heartChartSvg(traces, new Map([[1, "var(--chart-line)"]]), frame)).toBe("");
    }
    expect(heartPanelChart([matched[1]], channels, byLap)).toBeNull();
  });

  it("reads the drawn line at a place, and nothing past its ends", () => {
    const chart = heartPanelChart(matched, channels, byLap);
    expect(chart.valueAt(0, 0)).toBe(150);
    expect(chart.valueAt(0, 100)).toBeNull(); // the last reading is 5 s before the line
    expect(chart.valueAt(1, 10)).toBeNull();
    expect(heartAt([{ d: 0, bpm: 150 }, { d: 100, bpm: 160 }], 50)).toBe(155);
    expect(heartAt([], 0)).toBeNull();
  });
});

describe("where heart rate is never kept", () => {
  it("is out of the offline cache and the write queue", async () => {
    await resetOfflineForTests();
    for (const path of ["/me/heart-rate", "/events/3/heart-rate"]) {
      await cachePut(path, { laps: [] });
      expect(await cachedGet(path)).toBeUndefined();
    }
    expect(isQueueable("DELETE", "/sessions/3/heart-rate")).toBe(false);
    expect(isQueueable("PUT", "/sessions/3/heart-rate")).toBe(false);
    expect(isQueueable("DELETE", "/sessions/3")).toBe(true);
  });

  // Cache Storage as far as the worker and the page use it, by address.
  const cacheStorage = (stored) => {
    const all = new Map(Object.entries(stored).map(([name, paths]) => [name, new Set(paths)]));
    const origin = "https://trackevolution.app";
    return {
      left: () => Object.fromEntries([...all].map(([name, paths]) => [name, [...paths]])),
      keys: async () => [...all.keys()],
      delete: async (name) => all.delete(name),
      open: async (name) => {
        if (!all.has(name)) all.set(name, new Set());
        const paths = all.get(name);
        return {
          keys: async () => [...paths].map((path) => ({ url: origin + path })),
          delete: async (req) => paths.delete(req.url.slice(origin.length)),
        };
      },
    };
  };
  // What the worker before heart rate leaves: every GET under /api it saw.
  const OLD_COPIES = {
    "th-shell-v1": ["/login", "/js/heart-rate.js"],
    "th-data-v1": ["/api/me", "/api/events/1", "/api/events/1/heart-rate", "/api/me/heart-rate"],
  };
  const CLEARED = { ...OLD_COPIES, "th-data-v1": ["/api/me", "/api/events/1"] };

  const worker = (caches) => {
    const on = {};
    const self = {
      location: { origin: "https://trackevolution.app" },
      addEventListener: (type, fn) => (on[type] = fn),
      clients: { claim: async () => {} },
    };
    const source = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
    new Function("self", "caches", "fetch", source)(self, caches, () => new Promise(() => {}));
    return on;
  };

  it("is cleared out of the old service worker's cache when the new one takes over, and nothing else is", async () => {
    const caches = cacheStorage(OLD_COPIES);
    let done;
    worker(caches).activate({ waitUntil: (p) => (done = p) });
    await done;
    expect(caches.left()).toEqual(CLEARED);
  });

  it("is left to the network by the service worker, which answers the event itself", () => {
    const on = worker(cacheStorage({}));
    const answers = (path) => {
      let answered = false;
      on.fetch({
        request: { method: "GET", url: `https://trackevolution.app${path}`, mode: "cors" },
        respondWith: () => (answered = true),
      });
      return answered;
    };
    expect(answers("/api/events/1")).toBe(true);
    expect(answers("/api/events/1/heart-rate")).toBe(false);
    expect(answers("/api/me/heart-rate")).toBe(false);
  });

  it("is cleared by the page when the driver deletes it, and nothing else is", async () => {
    const caches = cacheStorage(OLD_COPIES);
    await forgetHeartRate(caches);
    expect(caches.left()).toEqual(CLEARED);
    await forgetHeartRate(undefined); // no Cache Storage
    await forgetHeartRate({ keys: () => Promise.reject(new Error("private mode")) });
    // Every delete in the page does it: a session's, all of it, and turning off.
    const app = readFileSync(new URL("../../public/app.js", import.meta.url), "utf8");
    expect(app.match(/await forgetHeartRate\(\);/g)).toHaveLength(2);
  });

  it("is not a channel, so nothing that copies channels by name can copy it", () => {
    const specs = readFileSync(new URL("../../src/lib/validate.ts", import.meta.url), "utf8");
    expect(specs).not.toMatch(/heart/i);
  });

  it("is Pro to see", () => {
    expect(canViewHeartRate({ tier: "pro" })).toBe(true);
    expect(canViewHeartRate({ tier: "free" })).toBe(false);
    expect(canViewHeartRate(null)).toBe(false);
  });
});

// Every file name here is made up.
describe("past sessions", () => {
  it("read the date and time in a recording's file name", () => {
    expect(recordingClock("260502_091500_00001_.mp4")).toEqual({ date: "2026-05-02", time: "09:15:00" });
    for (const name of ["recording-2026-06-06-09-53-45.vbo", "20260606_095345.mp4", "Lap 2026-06-06 09.53.45.mov", "2026.06.06T09:53:45.csv"])
      expect(recordingClock(name), name).toEqual({ date: "2026-06-06", time: "09:53:45" });
  });

  it("don't invent one", () => {
    for (const name of [
      "GX010042.MP4", "SCHD0001.MOV", "session.vbo", "", null,
      "260231_091500_00001_.mp4", "261302_091500_00001_.mp4", "260502_251500_00001_.mp4", "260502_096000_00001_.mp4",
      "1260502_091500.mp4", "260502_0915001.mp4", "copy 260502_091500.mp4", "2026-06-06.vbo", "20260606_0953.mp4",
    ])
      expect(recordingClock(name), String(name)).toBeNull();
  });

  it("take the file from the notes the importer wrote", () => {
    expect(importedFile("Imported from 260502_091500_00001_.mp4")).toBe("260502_091500_00001_.mp4");
    expect(importedFile("Imported from a b.vbo \u2014 lap times derived from GPS start/finish crossings (~\u00b10.1\u20130.3s)")).toBe("a b.vbo");
    expect(importedFile("Imported from a.mp4\nLost the rear in T3")).toBe("a.mp4");
    for (const notes of [null, "", "Recorded with the in-app lap timer", "Fun day. Imported from a.mp4"]) expect(importedFile(notes)).toBeNull();
  });

  it("send where each lap began, and never for a phone recording", () => {
    const laps = [{ timeMs: 90000, startT: 61.2344, endT: 151.2344 }, { timeMs: 91000 }];
    expect(lapStarts(laps)).toEqual([61234, null]);
    expect(lapStarts([{ timeMs: 91000 }])).toBeNull();
    expect(lapStarts(undefined)).toBeNull();
    const body = (kind, l = laps) => importSessionBody({ file: "a.mp4", parsed: { kind, laps: l } }, "x");
    expect(body("pdr").lap_starts).toEqual([61234, null]);
    expect(body("live")).not.toHaveProperty("lap_starts");
    expect(body("pdr", [{ timeMs: 91000 }])).not.toHaveProperty("lap_starts");
  });
});
