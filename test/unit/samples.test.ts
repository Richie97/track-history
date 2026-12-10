import { describe, expect, it } from "vitest";
import { MAX_SAMPLES, buildSamplesSession, channelNames, parseSamplesRequest } from "../../src/lib/samples";
import { CIRCLE, LAP_MS, TOP, circleSamples, deviceLaps } from "../samples-fixture";

const ok = (body: unknown) => {
  const r = parseSamplesRequest(body);
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const err = (body: unknown) => {
  const r = parseSamplesRequest(body);
  if (r.ok) throw new Error("expected a refusal");
  return r.error;
};

describe("parseSamplesRequest", () => {
  it("names the field it refuses", () => {
    const s = circleSamples({ laps: 1 });
    expect(err(null)).toMatch(/JSON object/);
    expect(err({})).toMatch(/samples must be an object/);
    expect(err({ samples: { ...s, rmp: s.rpm } })).toMatch(/unknown column samples\.rmp; the columns are t, lat, lon, speed/);
    expect(err({ samples: { ...s, rpm: s.rpm.slice(1) } })).toMatch(/samples\.rpm has \d+ values; samples\.t has \d+/);
    expect(err({ samples: { ...s, throttle: s.throttle.map(() => 150) } })).toMatch(
      /samples\.throttle\[0\] is 150; it must be between 0 and 100/
    );
    const back = [...s.t];
    back[5] = back[4];
    expect(err({ samples: { ...s, t: back } })).toMatch(/samples\.t must increase: samples\.t\[5\]/);
    expect(err({ samples: { ...s, t: s.t.slice(0, 5) } })).toMatch(/at least 10 samples/);
    expect(err({ samples: s, laps: deviceLaps(1), start_finish: TOP })).toMatch(/laps or start_finish, not both/);
    expect(err({ samples: s, laps: [{ start: 5, end: 9 }] })).toMatch(/laps\[0\] runs outside the samples/);
    expect(err({ samples: s, laps: [{ start: 1010, end: 1005 }] })).toMatch(/laps\[0\] ends before it starts/);
    expect(err({ samples: s, start_finish: { ...TOP, heading: 400 } })).toMatch(/heading/);
    expect(err({ samples: s, meta: { ambientF: 70 } })).toMatch(/unknown meta\.ambientF/);
    expect(err({ samples: s, label: 7 })).toMatch(/label must be a string/);
  });

  it(`takes at most ${MAX_SAMPLES} samples`, () => {
    const t = Array.from({ length: MAX_SAMPLES + 1 }, (_, i) => i);
    expect(err({ samples: { t } })).toMatch(/at most 100000 samples/);
  });

  it("treats null as no reading, and a missing half of a position as no fix", () => {
    const s = circleSamples({ laps: 1 });
    s.lat[3] = null;
    s.lon[4] = null;
    s.lat[5] = 0;
    s.lon[5] = 0; // a receiver with no fix
    s.rpm[6] = null;
    const req = ok({ samples: s });
    expect(req.gps).toHaveLength(s.t.length - 3);
    expect(req.car.rpm).toHaveLength(s.t.length - 1);
    // speed arrives in km/h and rides on the fixes in m/s, as the importer's GPS does
    expect(req.gps[0].v).toBeCloseTo(CIRCLE.speedMs, 6);
  });

  it("keeps a device lap's own time over its window's length", () => {
    const req = ok({ samples: circleSamples({ laps: 2 }), laps: [{ start: 1000, end: 1062.5, time_ms: 62_432.6 }, { start: 1001, end: 1061 }] });
    expect(req.laps!.map((l) => l.timeMs)).toEqual([62_433, 60_000]);
  });
});

describe("buildSamplesSession", () => {
  it("times laps from the device's windows and grids every channel", () => {
    const req = ok({ samples: { ...circleSamples(), oilC: circleSamples().t.map(() => 110) }, laps: deviceLaps(3), meta: { ambientC: 21 } });
    const r = buildSamplesSession(req, null);
    if (!r.ok) throw new Error(r.error);
    expect(r.value.timing).toBe("laps");
    expect(r.value.laps).toEqual([LAP_MS, LAP_MS, LAP_MS]);
    expect(channelNames(r.value.channels)).toEqual(["speed", "rpm", "throttle"]);
    const lap = r.value.channels!.laps[0];
    expect(lap.timeMs).toBe(LAP_MS);
    expect(lap.oilC).toBe(110);
    expect(r.value.channels!.meta).toEqual({ ambientC: 21 });
    // 1,885 m of lap on a 20 m grid
    expect(lap.speed!.length).toBe(95);
    expect(lap.speed!.every((v) => Math.abs(v - 108) < 0.5)).toBe(true);
    expect(r.value.trace!.length).toBeGreaterThan(100);
    expect(r.value.traceGeo!.lat).toBeCloseTo(CIRCLE.lat, 6);
  });

  it("times laps across a start/finish point, square to the car's direction", () => {
    const r = buildSamplesSession(ok({ samples: circleSamples(), start_finish: TOP }), null);
    if (!r.ok) throw new Error(r.error);
    expect(r.value.timing).toBe("start_finish");
    expect(r.value.laps).toHaveLength(3);
    for (const ms of r.value.laps) expect(Math.abs(ms - LAP_MS)).toBeLessThan(20);
  });

  it("uses a heading as the direction to count, so the wrong way finds nothing", () => {
    const west = buildSamplesSession(ok({ samples: circleSamples(), start_finish: { ...TOP, heading: 270 } }), null);
    expect(west.ok && west.value.laps.length).toBe(3);
    const east = buildSamplesSession(ok({ samples: circleSamples(), start_finish: { ...TOP, heading: 90 } }), null);
    expect(east.ok).toBe(false);
    expect(!east.ok && east.error).toMatch(/no laps crossed start_finish/);
  });

  it("falls back to the track's own line, and says when there is none", () => {
    const r = buildSamplesSession(ok({ samples: circleSamples() }), { ...TOP, heading: 270 });
    expect(r.ok && r.value.timing).toBe("track");
    expect(r.ok && r.value.laps).toHaveLength(3);
    const none = buildSamplesSession(ok({ samples: circleSamples() }), null);
    expect(!none.ok && none.error).toMatch(/no way to time laps/);
  });

  it("refuses a start/finish point away from the driven line", () => {
    const far = { lat: TOP.lat + 0.01, lon: TOP.lon };
    const r = buildSamplesSession(ok({ samples: circleSamples(), start_finish: far }), null);
    expect(!r.ok && r.error).toMatch(/m from the driven line; it must be within 50 m/);
  });
});
