// Raw telemetry samples for a car lapping a circle, for the samples API tests
// (test/unit/samples.test.ts, test/api/telemetry-samples.test.ts). A circle
// makes every lap the same, so lap times are known exactly: 2πr / speed.

export const KY = 110540;
export const KX = (lat: number) => 111320 * Math.cos((lat * Math.PI) / 180);

export const CIRCLE = { lat: 37.5, lon: -79.2, r: 300, speedMs: 30 };
export const LAP_S = (2 * Math.PI * CIRCLE.r) / CIRCLE.speedMs; // 62.83 s
export const LAP_MS = Math.round(LAP_S * 1000);
// The top of the circle, which the car (going anticlockwise) crosses heading west.
export const TOP = { lat: CIRCLE.lat + CIRCLE.r / KY, lon: CIRCLE.lon };

export type Columns = Record<string, (number | null)[]>;

// `laps` laps at `hz`, starting at the circle's east point, with an rpm and a
// throttle channel beside position and speed.
export function circleSamples({ laps = 4, hz = 10, t0 = 1000 } = {}): Columns {
  const n = Math.floor(laps * LAP_S * hz);
  const out: Columns = { t: [], lat: [], lon: [], speed: [], rpm: [], throttle: [] };
  for (let i = 0; i < n; i++) {
    const t = i / hz;
    const th = (CIRCLE.speedMs * t) / CIRCLE.r;
    out.t.push(Math.round((t0 + t) * 1000) / 1000);
    out.lat.push(CIRCLE.lat + (CIRCLE.r * Math.sin(th)) / KY);
    out.lon.push(CIRCLE.lon + (CIRCLE.r * Math.cos(th)) / KX(CIRCLE.lat));
    out.speed.push(CIRCLE.speedMs * 3.6);
    out.rpm.push(4000 + Math.round(1000 * Math.sin(th)));
    out.throttle.push(50 + 40 * Math.cos(th));
  }
  return out;
}

// The device's own lap windows: lap k runs from k·LAP_S to (k+1)·LAP_S.
export function deviceLaps(count = 3, t0 = 1000) {
  return Array.from({ length: count }, (_, k) => ({
    start: t0 + k * LAP_S,
    end: t0 + (k + 1) * LAP_S,
    time_ms: LAP_MS,
  }));
}
