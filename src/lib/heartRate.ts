// Heart rate on laps (NS-63): what PUT /sessions/:id/heart-rate accepts. The
// matching and the summary are public/js/heart-rate.js, the module both phones
// port, so the average stored here is the one every client works out.
import { MAX_LAP_START_MS } from "./validate";
import { BPM_MAX, BPM_MIN, heartSummary } from "../../public/js/heart-rate.js";

export type HeartReading = [seconds: number, bpm: number];
export type LapHeartRate = { lap_num: number; time_ms: number; avg: number; max: number; readings: HeartReading[] };
export type SessionHeartRate = { source: string; laps: LapHeartRate[]; again: boolean; clockShiftMin: number | null };

// The writing app's name, or a chosen one for a device named after its owner.
export const HEART_SOURCE_MAX = 40;
// A reading a second for the longest lap a recording can hold is far past
// anything a watch writes; the caps only keep a body from being unbounded.
export const MAX_LAP_READINGS = 3600;
export const MAX_HEART_LAPS = 500;
// The phones let a recording's clock be moved half a day either way.
export const MAX_CLOCK_SHIFT_MIN = 12 * 60;

const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);

export function parseHeartRate(body: unknown): { ok: true; value: SessionHeartRate } | { ok: false; error: string } {
  const bad = (error: string) => ({ ok: false as const, error });
  if (!body || typeof body !== "object" || Array.isArray(body)) return bad("invalid body");
  const o = body as Record<string, unknown>;
  const source = typeof o.source === "string" ? o.source.trim().slice(0, HEART_SOURCE_MAX).trim() : "";
  if (!source) return bad("source required");
  if (o.again !== undefined && typeof o.again !== "boolean") return bad("again must be true or false");
  const shift = o.clock_shift_min ?? null;
  if (shift !== null && !(isInt(shift) && Math.abs(shift) <= MAX_CLOCK_SHIFT_MIN))
    return bad(`clock_shift_min must be a whole number of minutes, at most ${MAX_CLOCK_SHIFT_MIN} either way`);
  if (!Array.isArray(o.laps) || !o.laps.length) return bad("laps required");
  if (o.laps.length > MAX_HEART_LAPS) return bad(`at most ${MAX_HEART_LAPS} laps`);
  const laps: LapHeartRate[] = [];
  const seen = new Set<number>();
  for (const raw of o.laps) {
    const l = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    if (!isInt(l.lap_num) || l.lap_num < 1 || !isInt(l.time_ms) || l.time_ms <= 0) return bad("each lap needs lap_num and time_ms");
    if (seen.has(l.lap_num)) return bad(`lap ${l.lap_num} is listed twice`);
    seen.add(l.lap_num);
    if (!Array.isArray(l.readings) || !l.readings.length) return bad(`lap ${l.lap_num} has no readings`);
    if (l.readings.length > MAX_LAP_READINGS) return bad(`at most ${MAX_LAP_READINGS} readings a lap`);
    const readings: HeartReading[] = [];
    for (const r of l.readings) {
      const [s, bpm] = Array.isArray(r) ? r : [];
      if (typeof s !== "number" || !Number.isFinite(s) || s < 0 || s > l.time_ms / 1000)
        return bad(`lap ${l.lap_num} has a reading outside the lap`);
      if (typeof bpm !== "number" || !(bpm >= BPM_MIN && bpm <= BPM_MAX))
        return bad(`lap ${l.lap_num} has a reading outside ${BPM_MIN} to ${BPM_MAX} bpm`);
      readings.push([Math.floor(s * 10) / 10, Math.round(bpm)]);
    }
    readings.sort((a, b) => a[0] - b[0]);
    const summary = heartSummary(readings, l.time_ms)!;
    laps.push({ lap_num: l.lap_num, time_ms: l.time_ms, avg: summary.avg, max: summary.max, readings });
  }
  return { ok: true, value: { source, laps, again: o.again === true, clockShiftMin: shift } };
}

export type LapStart = { lap_num: number; time_ms: number; start_ms: number };

// PUT /sessions/:id/lap-starts: `{ laps: [{ lap_num, time_ms, start_ms }] }`,
// in lap order, each starting after the one before it.
export function parseLapStarts(body: unknown): { ok: true; value: LapStart[] } | { ok: false; error: string } {
  const bad = (error: string) => ({ ok: false as const, error });
  const list = body && typeof body === "object" ? (body as Record<string, unknown>).laps : null;
  if (!Array.isArray(list) || !list.length) return bad("laps required");
  if (list.length > MAX_HEART_LAPS) return bad(`at most ${MAX_HEART_LAPS} laps`);
  const out: LapStart[] = [];
  for (const raw of list) {
    const { lap_num, time_ms, start_ms } = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    if (!isInt(lap_num) || lap_num < 1 || !isInt(time_ms) || time_ms <= 0 || !isInt(start_ms) || start_ms < 0 || start_ms > MAX_LAP_START_MS)
      return bad("each lap needs lap_num, time_ms and start_ms");
    const before = out[out.length - 1];
    if (before && (lap_num <= before.lap_num || start_ms <= before.start_ms)) return bad("laps must be in order");
    out.push({ lap_num, time_ms, start_ms });
  }
  return { ok: true, value: out };
}
