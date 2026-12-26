// The sample logbook (NS-64): a made-up driver's two seasons, served from
// files rather than from an account (routes/sample.ts). This module is the one
// piece of logic in it — moving the dates, so the sample is always recent.

// The start date of the newest *past* event in public/sample/, a Saturday.
// Written by hand here and in tools/sample/logbook.mjs; test/unit/sample.test.js
// holds both to the files.
export const SAMPLE_BASE_DATE = "2026-06-06";

export const SAMPLE_DAY_MS = 86_400_000;

// The newest past event always started this many days ago or up to six more:
// long enough that a two-day event is over, recent enough to read as "lately".
export const SAMPLE_MIN_AGE_DAYS = 8;

// How far to move every date in the files on `today` (YYYY-MM-DD): a multiple
// of seven, so a Saturday stays a Saturday, chosen so the newest past event
// started 8 to 14 days ago. The upcoming event sits three weeks after it in
// the files, so it is always 7 to 13 days ahead.
export function sampleShiftDays(baseDate: string, today: string): number {
  const age = Math.round((Date.parse(today) - Date.parse(baseDate)) / SAMPLE_DAY_MS);
  return Math.floor((age - SAMPLE_MIN_AGE_DAYS) / 7) * 7;
}

const shiftDate = (iso: string, days: number) =>
  new Date(Date.parse(iso) + days * SAMPLE_DAY_MS).toISOString().slice(0, 10);

// `date` is a track's per-event series; the other two are the events' and the
// tracks' own.
const DATE_KEYS = new Set(["start_date", "last_date", "date"]);
// The bulk of an event's file, and nothing in it is a date.
const SKIP_KEYS = new Set(["channels", "trace"]);

// A copy of a response with its dates moved by `days`. `updated_at` moves by
// the same amount, so a copy a client kept for offline reads as stale once the
// dates have moved on.
export function shiftSample<T>(body: T, days: number): T {
  const walk = (value: unknown, key: string | null): unknown => {
    if (Array.isArray(value)) return value.map((v) => walk(v, null));
    if (value && typeof value === "object")
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [k, SKIP_KEYS.has(k) ? v : walk(v, k)])
      );
    if (key != null && DATE_KEYS.has(key) && typeof value === "string") return shiftDate(value, days);
    if (key === "updated_at" && typeof value === "number") return value + days * SAMPLE_DAY_MS;
    return value;
  };
  return walk(body, null) as T;
}
