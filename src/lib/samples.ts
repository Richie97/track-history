// Raw telemetry samples → a session (POST /api/events/:id/sessions/telemetry).
//
// A device or script sends what it logged: columns of time, latitude and
// longitude, plus whatever car channels it has. This turns them into exactly
// what the web importer stores for a file (public/js/import/ui.js
// importSessionBody): lap times, the best lap's racing line and its anchor,
// and the per-lap channel grid. It does so by running the importer's own
// pure modules, so the API and an imported file can't disagree on a lap.
//
// Laps come from, in order: the `laps` windows the device timed itself; a
// `start_finish` point (or line, with a heading) the caller sends; or the
// start/finish line the driver's own earlier sessions at this track already
// give it (the NS-57 known line, lib/geo.ts trackPlace).
//
// The samples are processed and dropped. Only the derived session is stored.

import { buildGate, deriveLaps, lapTrace, projectTrace, traceOrigin } from "../../public/js/import/geo.js";
import { attachLapChannels } from "../../public/js/import/channels.js";
import { gateFromSf } from "../../public/js/import/locate.js";
import {
  CHANNEL_RANGES,
  META_RANGES,
  SCALAR_RANGES,
  sanitizeChannels,
  sanitizeTrace,
  type ChannelMeta,
  type ChannelName,
  type LapChannels,
  type MetaName,
  type ScalarName,
} from "./validate";
import { sanitizeTraceGeo, type StartFinish, type TraceGeo } from "./geo";

// 100,000 samples is 2.8 hours at 10 Hz or 67 minutes at 25 Hz. The grid is
// one point every 20 m, so 10 Hz is already more than the stored data keeps.
export const MAX_SAMPLES = 100_000;
// The token mount's cap for this one route (1 MiB elsewhere). A sample of
// time, position, speed and two channels is about 72 bytes of JSON, so
// 100,000 of them are 7 MB; this leaves room for a dozen columns. Parsing and
// building that many takes about 0.1 s of CPU.
export const MAX_SAMPLES_BODY_BYTES = 16 * 1024 * 1024;
export const MIN_FIXES = 10;
export const MAX_SAMPLE_LAPS = 1000;
// How far a start_finish point without a heading may be from the driven line.
export const SF_MAX_OFF_M = 50;

const BASE_COLUMNS = ["t", "lat", "lon"] as const;
const CHANNEL_COLUMNS = Object.keys(CHANNEL_RANGES) as ChannelName[];
const SCALAR_COLUMNS = Object.keys(SCALAR_RANGES) as ScalarName[];
export const SAMPLE_COLUMNS: readonly string[] = [...BASE_COLUMNS, ...CHANNEL_COLUMNS, ...SCALAR_COLUMNS];

type Pt = { t: number; v: number };
type Fix = { t: number; lat: number; lon: number; v?: number };
type LapWindow = { start: number; end: number; timeMs: number };
type SfInput = { lat: number; lon: number; heading: number | null };

export type SamplesRequest = {
  label: string | null;
  notes: string | null;
  gps: Fix[];
  car: Partial<Record<ChannelName, Pt[]>>;
  scalars: Partial<Record<ScalarName, Pt[]>>;
  meta: ChannelMeta | null;
  laps: LapWindow[] | null;
  startFinish: SfInput | null;
};

export type Timing = "laps" | "start_finish" | "track";

export type SamplesSession = {
  laps: number[];
  timing: Timing;
  trace: [number, number, number][] | null;
  traceGeo: TraceGeo | null;
  channels: LapChannels | null;
};

type Result<T> = { ok: true; value: T } | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function optText(v: unknown, key: string): Result<string | null> {
  if (v == null) return { ok: true, value: null };
  if (typeof v !== "string") return fail(`${key} must be a string`);
  return { ok: true, value: v.trim() || null };
}

// A value column: one number (or null, for "no reading") per sample, inside
// [min, max]. Returns the readings as [{t, v}], nulls left out.
function column(raw: unknown, name: string, t: number[], [min, max]: [number, number]): Result<Pt[]> {
  if (!Array.isArray(raw)) return fail(`samples.${name} must be an array`);
  if (raw.length !== t.length) return fail(`samples.${name} has ${raw.length} values; samples.t has ${t.length}`);
  const out: Pt[] = [];
  for (let i = 0; i < raw.length; i++) {
    const v = raw[i];
    if (v == null) continue;
    if (!isNum(v)) return fail(`samples.${name}[${i}] must be a number or null`);
    if (v < min || v > max) return fail(`samples.${name}[${i}] is ${v}; it must be between ${min} and ${max}`);
    out.push({ t: t[i], v });
  }
  return { ok: true, value: out };
}

// Validates a request body. Every refusal names the field, so a script's
// author can fix it from the message alone.
export function parseSamplesRequest(body: unknown): Result<SamplesRequest> {
  if (!isObj(body)) return fail("body must be a JSON object");
  const label = optText(body.label, "label");
  if (!label.ok) return label;
  const notes = optText(body.notes, "notes");
  if (!notes.ok) return notes;

  const s = body.samples;
  if (!isObj(s)) return fail("samples must be an object of columns");
  for (const key of Object.keys(s)) {
    if (!SAMPLE_COLUMNS.includes(key)) return fail(`unknown column samples.${key}; the columns are ${SAMPLE_COLUMNS.join(", ")}`);
  }

  // Time: seconds on any clock, strictly increasing.
  const t = s.t;
  if (!Array.isArray(t)) return fail("samples.t must be an array of seconds");
  if (t.length < MIN_FIXES) return fail(`samples.t needs at least ${MIN_FIXES} samples`);
  if (t.length > MAX_SAMPLES) return fail(`at most ${MAX_SAMPLES} samples per request`);
  for (let i = 0; i < t.length; i++) {
    if (!isNum(t[i])) return fail(`samples.t[${i}] must be a number`);
    if (i && t[i] <= t[i - 1]) return fail(`samples.t must increase: samples.t[${i}] is not after samples.t[${i - 1}]`);
  }
  const times = t as number[];

  // Position: a sample with either half missing has no fix.
  const lat = column(s.lat, "lat", times, [-90, 90]);
  if (!lat.ok) return lat;
  const lon = column(s.lon, "lon", times, [-180, 180]);
  if (!lon.ok) return lon;
  const lonAt = new Map(lon.value.map((p) => [p.t, p.v]));
  const speedAt = new Map<number, number>();

  const car: SamplesRequest["car"] = {};
  for (const name of CHANNEL_COLUMNS) {
    if (s[name] == null) continue;
    const col = column(s[name], name, times, CHANNEL_RANGES[name]);
    if (!col.ok) return col;
    if (col.value.length) car[name] = col.value;
    if (name === "speed") for (const p of col.value) speedAt.set(p.t, p.v / 3.6);
  }
  const scalars: SamplesRequest["scalars"] = {};
  for (const name of SCALAR_COLUMNS) {
    if (s[name] == null) continue;
    const col = column(s[name], name, times, SCALAR_RANGES[name]);
    if (!col.ok) return col;
    if (col.value.length) scalars[name] = col.value;
  }

  const gps: Fix[] = [];
  for (const p of lat.value) {
    const lo = lonAt.get(p.t);
    if (lo == null) continue;
    // (0, 0) is a receiver with no fix, not a place.
    if (Math.abs(p.v) < 0.01 && Math.abs(lo) < 0.01) continue;
    const v = speedAt.get(p.t);
    gps.push(v == null ? { t: p.t, lat: p.v, lon: lo } : { t: p.t, lat: p.v, lon: lo, v });
  }
  if (gps.length < MIN_FIXES) return fail(`samples need at least ${MIN_FIXES} rows with both lat and lon`);

  let meta: ChannelMeta | null = null;
  if (body.meta != null) {
    if (!isObj(body.meta)) return fail("meta must be an object");
    const names = Object.keys(META_RANGES) as MetaName[];
    meta = {};
    for (const [key, v] of Object.entries(body.meta)) {
      if (!names.includes(key as MetaName)) return fail(`unknown meta.${key}; meta takes ${names.join(", ")}`);
      if (v == null) continue;
      const [min, max] = META_RANGES[key as MetaName];
      if (!isNum(v) || v < min || v > max) return fail(`meta.${key} must be a number between ${min} and ${max}`);
      meta[key as MetaName] = v;
    }
  }

  if (body.laps != null && body.start_finish != null) return fail("send laps or start_finish, not both");

  let laps: LapWindow[] | null = null;
  if (body.laps != null) {
    if (!Array.isArray(body.laps) || !body.laps.length) return fail("laps must be a non-empty array");
    if (body.laps.length > MAX_SAMPLE_LAPS) return fail(`at most ${MAX_SAMPLE_LAPS} laps per request`);
    const first = times[0];
    const last = times[times.length - 1];
    laps = [];
    for (let i = 0; i < body.laps.length; i++) {
      const l = body.laps[i];
      if (!isObj(l) || !isNum(l.start) || !isNum(l.end)) return fail(`laps[${i}] needs start and end, in samples.t seconds`);
      if (l.end <= l.start) return fail(`laps[${i}] ends before it starts`);
      if (l.start < first || l.end > last) return fail(`laps[${i}] runs outside the samples (${first} to ${last})`);
      let timeMs = Math.round((l.end - l.start) * 1000);
      if (l.time_ms != null) {
        if (!isNum(l.time_ms) || l.time_ms <= 0) return fail(`laps[${i}].time_ms must be a positive number`);
        timeMs = Math.round(l.time_ms);
      }
      laps.push({ start: l.start, end: l.end, timeMs });
    }
  }

  let startFinish: SfInput | null = null;
  if (body.start_finish != null) {
    const sf = body.start_finish;
    if (!isObj(sf) || !isNum(sf.lat) || !isNum(sf.lon) || Math.abs(sf.lat) > 90 || Math.abs(sf.lon) > 180)
      return fail("start_finish needs lat and lon in degrees");
    if (sf.heading != null && (!isNum(sf.heading) || sf.heading < 0 || sf.heading > 360))
      return fail("start_finish.heading must be degrees clockwise from north, 0–360");
    startFinish = { lat: sf.lat, lon: sf.lon, heading: sf.heading == null ? null : (sf.heading as number) };
  }

  return {
    ok: true,
    value: { label: label.value, notes: notes.value, gps, car, scalars, meta, laps, startFinish },
  };
}

type Projected = { t: number; x: number; y: number; v?: number };
type Gate = ReturnType<typeof buildGate>;

// A start/finish point without a heading becomes a gate across the driven
// line where it passes closest, square to the direction of travel there: the
// line picker's rule (ui.js), with the click replaced by a coordinate.
function gateAtPoint(projected: Projected[], sf: SfInput, origin: Fix): Result<NonNullable<Gate>> {
  if (sf.heading != null) {
    const gate = gateFromSf({ lat: sf.lat, lon: sf.lon, heading: sf.heading }, origin);
    return gate ? { ok: true, value: gate } : fail("start_finish is not a usable line");
  }
  const [p] = projectTrace([{ t: 0, lat: sf.lat, lon: sf.lon }], origin) as Projected[];
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < projected.length; i++) {
    const d = Math.hypot(projected[i].x - p.x, projected[i].y - p.y);
    if (d < bestD) [best, bestD] = [i, d];
  }
  if (bestD > SF_MAX_OFF_M)
    return fail(`start_finish is ${Math.round(bestD)} m from the driven line; it must be within ${SF_MAX_OFF_M} m`);
  const gate = buildGate(projected, best);
  return gate ? { ok: true, value: gate } : fail("the car wasn't moving at start_finish, so its direction is unknown");
}

// Times the laps, then cuts the racing line and the channel grid from the
// same samples. `trackSf` is the track's known line, used only when the
// request brought no timing of its own.
export function buildSamplesSession(req: SamplesRequest, trackSf: StartFinish | null): Result<SamplesSession> {
  const gps = req.gps;
  const origin = gps[0];
  const projected = projectTrace(gps) as Projected[];

  let laps: { timeMs: number; startT: number; endT: number; lapNumber?: number }[];
  let timing: Timing;
  if (req.laps) {
    laps = req.laps.map((l, i) => ({ timeMs: l.timeMs, startT: l.start, endT: l.end, lapNumber: i + 1 }));
    timing = "laps";
  } else {
    let gate: Gate;
    if (req.startFinish) {
      const g = gateAtPoint(projected, req.startFinish, origin);
      if (!g.ok) return g;
      gate = g.value;
      timing = "start_finish";
    } else if (trackSf) {
      gate = gateFromSf(trackSf, origin);
      timing = "track";
    } else {
      return fail("no way to time laps: send laps or start_finish (this track has no start/finish line yet)");
    }
    laps = gate ? deriveLaps(projected, gate) : [];
    if (!laps.length)
      return fail(
        timing === "track"
          ? "no laps crossed this track's start/finish line: send laps or start_finish"
          : "no laps crossed start_finish: a lap is 30 s to an hour between two crossings in the same direction"
      );
  }

  const best = laps.reduce((a, b) => (b.timeMs < a.timeMs ? b : a));
  const rawTrace = lapTrace(projected, best.startT, best.endT);
  const trace = sanitizeTrace(rawTrace) ?? null;
  const traceGeo = trace ? sanitizeTraceGeo(traceOrigin(gps), trace) : null;

  // carChannels is always an object, so channelDataFor merges the source's
  // own channels, scalars and meta over the GPS distance and speed.
  const parsed = attachLapChannels({
    kind: "api",
    gps,
    laps,
    carChannels: req.car,
    lapScalarChannels: req.scalars,
    sessionMeta: req.meta,
  }) as { lapChannels: unknown };
  const channels = sanitizeChannels(parsed.lapChannels);
  if (channels === undefined) return fail("the samples' channels could not be stored");

  return { ok: true, value: { laps: laps.map((l) => l.timeMs), timing, trace, traceGeo, channels } };
}

// The gridded channels a session ended up with, for the response.
export function channelNames(channels: LapChannels | null): string[] {
  if (!channels) return [];
  const names = new Set<string>();
  for (const lap of channels.laps) for (const name of CHANNEL_COLUMNS) if (lap[name]) names.add(name);
  return CHANNEL_COLUMNS.filter((n) => names.has(n));
}
