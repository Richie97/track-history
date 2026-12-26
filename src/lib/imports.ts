// Past track days from a spreadsheet (NS-64), the server's half: what a line
// has to be before any of them is written. Stricter than POST /events, which
// takes a form a person is looking at: forty rows arrive here at once, and a
// bad one that slipped in would sit in the middle of somebody's history.
//
// Pure. The reading of the spreadsheet itself is the browser's
// (public/js/import/history.js); nothing of it but these rows is ever sent.

import { COST_FIELDS, type CostField, isValidCostCents } from "./costs";
import { isValidConditions, isValidTemp } from "./validate";

export const MAX_IMPORT_EVENTS = 500;
export const MAX_IMPORT_BODY_BYTES = 1024 * 1024;
export const MIN_IMPORT_DAYS = 0.5;
export const MAX_IMPORT_DAYS = 14;
// The same limits as public/js/import/history.js's MIN_BEST_MS / MAX_BEST_MS.
export const MIN_IMPORT_BEST_MS = 20_000;
export const MAX_IMPORT_BEST_MS = 20 * 60_000;
export const MAX_IMPORT_TEXT = 200;
export const MAX_IMPORT_NOTES = 10_000;

export type ImportRow = {
  start_date: string;
  days: number;
  track_name: string;
  club: string | null;
  run_group: string | null;
  car: string | null;
  best_time_ms: number | null;
  conditions: string | null;
  temp_f: number | null;
  notes: string | null;
} & Record<CostField, number | null>;

const IMPORT_KEY = /^[A-Za-z0-9-]{8,64}$/;

// A calendar day that exists, in a year a track day could have been driven in
// or planned for.
export function isRealDate(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return y >= 1950 && y <= 2100 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

// Trimmed text, null when empty; undefined when it isn't text or is too long.
function text(v: unknown, max: number): string | null | undefined {
  if (v == null) return null;
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t.length > max ? undefined : t || null;
}

function parseRow(raw: unknown): { row: ImportRow } | { error: string } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { error: "not an event" };
  const r = raw as Record<string, unknown>;
  if (!isRealDate(r.start_date)) return { error: "invalid date" };
  const days = r.days ?? 1;
  if (typeof days !== "number" || !(days >= MIN_IMPORT_DAYS && days <= MAX_IMPORT_DAYS)) return { error: "days must be 0.5 to 14" };
  const track = text(r.track_name, MAX_IMPORT_TEXT);
  if (track === null) return { error: "track required" };
  if (track === undefined) return { error: "invalid track" };
  const club = text(r.club, MAX_IMPORT_TEXT);
  if (club === undefined) return { error: "invalid organizer" };
  const group = text(r.run_group, MAX_IMPORT_TEXT);
  if (group === undefined) return { error: "invalid run group" };
  const car = text(r.car, MAX_IMPORT_TEXT);
  if (car === undefined) return { error: "invalid car" };
  const notes = text(r.notes, MAX_IMPORT_NOTES);
  if (notes === undefined) return { error: "notes too long" };
  const best = r.best_time_ms ?? null;
  if (best !== null && !(typeof best === "number" && Number.isInteger(best) && best >= MIN_IMPORT_BEST_MS && best <= MAX_IMPORT_BEST_MS))
    return { error: "invalid best lap" };
  if (!isValidConditions(r.conditions)) return { error: "invalid conditions" };
  if (!isValidTemp(r.temp_f)) return { error: "invalid temperature" };
  const costs = {} as Record<CostField, number | null>;
  for (const field of COST_FIELDS) {
    const v = r[field];
    if (!isValidCostCents(v)) return { error: "invalid cost" };
    costs[field] = v ?? null;
  }
  return {
    row: {
      start_date: r.start_date, days, track_name: track, club, run_group: group, car, best_time_ms: best,
      conditions: r.conditions ?? null, temp_f: r.temp_f ?? null, notes, ...costs,
    },
  };
}

// The whole body, or the first thing wrong with it. A row is named by the
// `line` it came from in the driver's list when the client says, else by its
// place in the array.
export function parseImport(body: unknown): { key: string; rows: ImportRow[] } | { error: string } {
  const b = (typeof body === "object" && body !== null ? body : {}) as { key?: unknown; events?: unknown };
  if (typeof b.key !== "string" || !IMPORT_KEY.test(b.key)) return { error: "key required" };
  if (!Array.isArray(b.events) || !b.events.length) return { error: "events required" };
  if (b.events.length > MAX_IMPORT_EVENTS) return { error: `at most ${MAX_IMPORT_EVENTS} events at a time` };
  const rows: ImportRow[] = [];
  for (const [i, raw] of b.events.entries()) {
    const parsed = parseRow(raw);
    if ("error" in parsed) {
      const line = (raw as { line?: unknown } | null)?.line;
      return { error: `line ${Number.isInteger(line) ? line : i + 1}: ${parsed.error}` };
    }
    rows.push(parsed.row);
  }
  return { key: b.key, rows };
}
