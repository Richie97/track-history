// Past track days from a spreadsheet (NS-64,
// docs/specs/native/NS-64-first-ten-minutes.md, Part 2): reading a pasted list
// — or a .csv — into events, one line an event.
//
// Pure: no DOM, no network, no clock but the `today` it is handed. The page
// (viewImportHistory in app.js) draws what `planImport` answers and hands the
// driver's choices back in; the Worker can import this too.
//
// The rule everything here follows is that **it never guesses quietly**. A
// date, a time or a track that can be read one way is read; one that can't be
// becomes a question with whatever suggestion there is, and the line waits.
// Nothing is dropped without a reason that the page can say.

import { parseTime } from "../format.js";
import { tempToStored } from "../units.js";
import { addDays } from "./locate.js";

// ---------------------------------------------------------------------------
// The table

const DELIMITERS = ["\t", ",", ";"];
// Text our own CSV export guards from being read as a formula (csvCell in
// src/lib/export.ts) carries an apostrophe the driver never typed.
const unguard = (s) => (/^'[=+\-@\t\r]/.test(s) ? s.slice(1) : s);
const cleanCell = (s) => unguard(s.replace(/\u00a0/g, " ").trim());

// `literal` holds the places of quote marks that turned out to open nothing.
function splitTable(text, delim, literal = new Set()) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  let openedAt = -1;
  const endCell = () => {
    row.push(cleanCell(cell));
    cell = "";
  };
  const endRow = () => {
    endCell();
    rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"' && cell.trim() === "" && !literal.has(i)) {
      // A quote opens a cell only at its start, so 5" in a note is an inch.
      quoted = true;
      openedAt = i;
      cell = "";
    } else if (ch === delim) endCell();
    else if (ch === "\n") endRow();
    else if (ch !== "\r") cell += ch;
  }
  // A quote that never closed was a quote mark, not a quoted cell: read the
  // text again knowing that.
  if (quoted) return splitTable(text, delim, new Set([...literal, openedAt]));
  if (cell !== "" || row.length) endRow();
  return rows;
}

// How evenly a delimiter splits the lines: the share of non-blank lines that
// come out at the commonest width, for widths of two or more.
function evenness(rows) {
  const widths = new Map();
  let lines = 0;
  for (const r of rows) {
    if (!r.some((c) => c !== "")) continue;
    lines++;
    widths.set(r.length, (widths.get(r.length) ?? 0) + 1);
  }
  let best = { share: 0, width: 1 };
  for (const [width, n] of widths) {
    if (width < 2) continue;
    const share = n / lines;
    if (share > best.share || (share === best.share && width > best.width)) best = { share, width };
  }
  return best;
}

/**
 * The text's cells, as trimmed strings: tabs, commas or semicolons, whichever
 * splits the lines most evenly. Rows keep their place — a blank line is a row
 * with nothing in it — so a row's index + 1 is the line number to say.
 */
export function readTable(text) {
  const src = String(text ?? "").replace(/^\ufeff/, "").replace(/\r\n?/g, "\n");
  let best = null;
  for (const delim of DELIMITERS) {
    if (!src.includes(delim)) continue;
    const rows = splitTable(src, delim);
    const { share, width } = evenness(rows);
    // Tabs win a tie: cells pasted from a spreadsheet have commas inside them.
    if (share > 0 && (!best || share > best.share + 1e-9)) best = { share, width, rows };
  }
  const rows = best?.rows ?? splitTable(src, null);
  while (rows.length && !rows[rows.length - 1].some((c) => c !== "")) rows.pop();
  return rows;
}

// ---------------------------------------------------------------------------
// Columns

// What a column can hold. "note" adds it to the event's notes under its
// heading; "skip" leaves it out.
export const FIELDS = [
  ["start", "Date"],
  ["end", "End date"],
  ["days", "Days"],
  ["track", "Track"],
  ["layout", "Layout"],
  ["club", "Organizer"],
  ["run_group", "Run group"],
  ["car", "Car"],
  ["best", "Best lap"],
  ["conditions", "Conditions"],
  ["temp", "Temperature"],
  ["cost_entry", "Entry fee"],
  ["cost_fuel", "Fuel"],
  ["cost_travel", "Travel & lodging"],
  ["cost_misc", "Other cost"],
  ["notes", "Notes"],
];
export const FIELD_LABELS = Object.fromEntries(FIELDS);
// More than one column may feed these: notes join, money adds up.
const REPEATABLE = new Set(["notes", "cost_entry", "cost_fuel", "cost_travel", "cost_misc"]);

const HEADINGS = {
  start: ["date", "dates", "when", "start", "start date", "from", "day", "event date", "date s"],
  end: ["end", "end date", "to", "until", "finish"],
  days: ["days", "# days", "no of days", "number of days", "num days", "days on track", "day count"],
  track: ["track", "tracks", "circuit", "venue", "track name", "location", "where", "course"],
  layout: ["layout", "configuration", "config", "track layout", "track configuration", "track config"],
  club: ["club", "organizer", "organiser", "org", "host", "group club", "organization", "organisation", "event organizer", "run by", "hosted by", "with"],
  run_group: ["group", "run group", "class", "level", "rungroup", "run class"],
  car: ["car", "vehicle", "cars", "car driven"],
  best: ["best", "best time", "best lap", "best lap time", "fastest", "fastest lap", "fastest time", "pb", "personal best", "lap time", "top time", "best laptime"],
  conditions: ["conditions", "condition", "weather", "track conditions", "surface"],
  temp: ["temp", "temperature", "temp f", "temp c", "temperature f", "temperature c", "air temp", "ambient", "ambient temp"],
  cost_entry: ["entry", "entry fee", "fee", "entry cost", "registration", "cost entry", "event cost", "event fee"],
  cost_fuel: ["fuel", "gas", "petrol", "cost fuel", "fuel cost"],
  cost_travel: ["travel", "hotel", "lodging", "travel lodging", "accommodation", "cost travel", "travel cost", "hotel cost"],
  cost_misc: ["cost", "misc", "misc cost", "other cost", "other costs", "cost misc", "costs"],
  notes: ["notes", "note", "comments", "comment", "remarks", "remark"],
};
// Figures the app works out for itself, our own export's among them.
const COMPUTED = new Set([
  "consistency", "consistency pct", "total days", "total", "totals", "event id", "ambient lo c", "ambient hi c",
  "sessions", "laps", "lap count", "best lap ms", "hours", "track hours", "cost total", "total cost", "id", "#", "no", "running total",
  "average", "avg", "average lap", "best 3 avg", "days to date", "cumulative days",
]);
const FIELD_OF = new Map(Object.entries(HEADINGS).flatMap(([f, names]) => names.map((n) => [n, f])));

export const normHeading = (s) =>
  String(s ?? "").toLowerCase().replace(/[^a-z0-9#]+/g, " ").trim();

/**
 * The row that names the columns: the first of the top 20 with two names we
 * know, one of them a date or a track. `{ index }`, or null — then the columns
 * are guessed from what is in them.
 */
export function findHeadings(rows) {
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const known = new Set(rows[i].map((c) => FIELD_OF.get(normHeading(c))).filter(Boolean));
    if (known.size >= 2 && (known.has("start") || known.has("track"))) return { index: i };
  }
  return null;
}

const looksLikeLap = (s) => /^\d{1,2}:\d{2}([:.,]\d{1,3})?$/.test(s) || /^0:\d{1,2}:\d{2}([.,]\d+)?$/.test(s);
const share = (cells, test) => (cells.length ? cells.filter(test).length / cells.length : 0);

/**
 * Which column is which, one entry a column:
 * `{ index, heading, field, reason, guessed }` — `field` a FIELDS key, "note"
 * (kept in the notes under its heading) or "skip", with `reason` saying why a
 * column starts left out: "computed", "laps", "no-heading" or "empty".
 */
export function mapColumns(headings, rows) {
  const width = Math.max(0, headings?.length ?? 0, ...rows.map((r) => r.length));
  const columns = [];
  const taken = new Set();
  const cellsOf = (i) => rows.map((r) => r[i] ?? "").filter((c) => c !== "");
  for (let index = 0; index < width; index++) {
    const heading = headings?.[index] ?? "";
    const cells = cellsOf(index);
    const name = normHeading(heading);
    let field = "skip";
    let reason = null;
    if (headings) {
      const known = FIELD_OF.get(name);
      if (known && (!taken.has(known) || REPEATABLE.has(known))) field = known;
      else if (!name) reason = cells.length ? "no-heading" : "empty";
      else if (COMPUTED.has(name)) reason = "computed";
      else if (cells.length === 0) reason = "empty";
      else if (share(cells, looksLikeLap) >= 0.6) reason = "laps";
      else field = "note";
      if (field !== "skip" && field !== "note") taken.add(field);
    } else {
      reason = cells.length ? "no-heading" : "empty";
    }
    columns.push({ index, heading, field, reason, guessed: false });
  }
  if (!headings) guessColumns(columns, cellsOf);
  return columns;
}

// No headings: a column is what most of its cells are. Dates first, then
// times, then the wordiest of what is left is the track.
function guessColumns(columns, cellsOf) {
  const free = () => columns.filter((c) => c.field === "skip");
  const claim = (col, field) => {
    if (col) Object.assign(col, { field, reason: null, guessed: true });
  };
  const isWhen = (s) => {
    const w = parseWhen(s, {});
    return !!w.start || ["year", "month", "order"].includes(w.ask);
  };
  claim(free().find((c) => share(cellsOf(c.index), (s) => isWhen(s) && !looksLikeLap(s)) >= 0.6), "start");
  claim(free().find((c) => share(cellsOf(c.index), looksLikeLap) >= 0.6), "best");
  claim(free().find((c) => share(cellsOf(c.index), (s) => SHORT_NAMES[normName(s)] != null || /[a-z]{3}/i.test(s)) >= 0.6), "track");
}

// ---------------------------------------------------------------------------
// Dates

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
// At least three letters, and the start of a month's name: "Ju" is a typo,
// not a month.
function monthOf(word) {
  const w = word.toLowerCase().replace(/\.$/, "");
  if (w === "sept") return 9;
  if (w.length < 3) return null;
  const i = MONTHS.findIndex((m) => m.startsWith(w));
  return i < 0 ? null : i + 1;
}
const MIN_YEAR = 1950;
const MAX_YEAR = 2100;
const fullYear = (s) => {
  if (s == null) return null;
  const n = Number(s);
  if (s.length === 2) return n < 70 ? 2000 + n : 1900 + n;
  return s.length === 4 && n >= MIN_YEAR && n <= MAX_YEAR ? n : NaN;
};
const pad = (n) => String(n).padStart(2, "0");
// YYYY-MM-DD, or null when there is no such day.
function isoOf(y, m, d) {
  if (!Number.isInteger(y) || !(m >= 1 && m <= 12) || !(d >= 1 && d <= 31)) return null;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
}
export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

export const MAX_DAYS = 14;
export const MIN_DAYS = 0.5;

// One written form for every way of saying the same thing: a range is "-", an
// ISO date uses slashes so its dashes aren't ranges, and weekdays, ordinals,
// commas and times of day are gone.
function normWhen(text) {
  return String(text ?? "")
    .toLowerCase()
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/(\d{4})-(\d{1,2})-(\d{1,2})/g, "$1/$2/$3")
    .replace(/(\d)t(?=\d{2}:)/g, "$1 ")
    .replace(/\b\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?\s*(z|[ap]m)?(?=\s|$|-)/g, " ")
    .replace(/\b(mon|tues?|wed(nes)?|thu(rs?)?|fri|sat(ur)?|sun)(day)?\b\.?/g, " ")
    .replace(/(\d)(st|nd|rd|th)\b/g, "$1")
    .replace(/\s+(to|thru|through|until|and|&|\+)\s+/g, "-")
    .replace(/&|\+/g, "-")
    .replace(/['\u2019]/g, "")
    .replace(/,/g, " ")
    .replace(/([a-z])\./g, "$1 ")
    .replace(/\s*-\s*/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const M = "([a-z]+)";
const D = "(\\d{1,2})";
const Y = "(\\d{4}|\\d{2})";
const S = "[/.]";
const rx = (s) => new RegExp(`^${s}$`);
const NUMERIC = rx(`${D}[/.-]${D}[/.-]${Y}`);

/**
 * Which way round a column writes 3/4: true for day first, false for month
 * first, null when nothing in it says. Any value over 12 settles it; a column
 * that says both settles nothing.
 */
export function dateOrder(values) {
  let first = false;
  let second = false;
  for (const v of values) {
    for (const m of normWhen(v).matchAll(/(?<![\d/.])(\d{1,2})[/.](\d{1,2})(?=[/.-]|$)/g)) {
      if (Number(m[1]) > 12) first = true;
      if (Number(m[2]) > 12) second = true;
    }
  }
  return first === second ? null : first;
}

// A start and maybe an end, each `{ y, m, d }` with `y` null when unwritten →
// what the line says. The year on one end belongs to that end: "Dec 31-Jan 1
// 2025" started in 2024.
function rangeResult(a, b) {
  if ([a.y, b?.y].some((y) => Number.isNaN(y))) return { ask: "unclear" };
  if (!b) {
    if (a.y == null) {
      // 29 February without a year is still a day; any year will do to check.
      return isoOf(2024, a.m, a.d) ? { ask: "year", month: a.m, day: a.d, days: 1 } : { ask: "unclear" };
    }
    const start = isoOf(a.y, a.m, a.d);
    return start ? { start, days: 1 } : { ask: "unclear" };
  }
  const wraps = b.m < a.m || (b.m === a.m && b.d < a.d);
  const endYear = b.y ?? (a.y != null ? a.y + (wraps ? 1 : 0) : null);
  const startYear = a.y ?? (endYear != null ? endYear - (wraps ? 1 : 0) : null);
  const probe = startYear ?? 2024;
  const start = isoOf(probe, a.m, a.d);
  const end = isoOf(endYear ?? probe + (wraps ? 1 : 0), b.m, b.d);
  if (!start || !end) return { ask: "unclear" };
  const days = daysBetween(start, end) + 1;
  if (days < 1 || days > MAX_DAYS) return { ask: "unclear" };
  return startYear == null ? { ask: "year", month: a.m, day: a.d, days, range: true } : { start, days, range: true };
}

/**
 * One date cell. `{ start, days, range? }` when it can be read one way, else
 * `{ ask }` with what is known:
 *   "year"    no year: `month`, `day`, `days`
 *   "month"   a month and no day: `start`, its 1st
 *   "order"   3/4 could be either: `monthFirst` and `dayFirst` readings
 *   "unclear" a typo, or something that isn't a date
 *   "empty"   nothing there
 * or `{ year }` for a cell that is only a year, which dates the lines under it.
 * `context.dayFirst` is the column's order (`dateOrder`, or the driver's own
 * answer), null while nobody has said; `context.year` a year already in force.
 */
export function parseWhen(text, context = {}) {
  const raw = String(text ?? "").trim();
  if (!raw) return { ask: "empty" };
  // A spreadsheet's own date number: days since 30 December 1899.
  if (/^\d{5}([.,]\d+)?$/.test(raw)) {
    const n = Math.floor(Number(raw.replace(",", ".")));
    if (n >= 18264 && n <= 73050) return { start: addDays("1899-12-30", n), days: 1 };
    return { ask: "unclear" };
  }
  const t = normWhen(raw);
  if (/^\d{4}$/.test(t) && !Number.isNaN(fullYear(t))) return { year: fullYear(t) };
  const result = readWhen(t, context.dayFirst ?? null);
  if (result.ask === "year" && context.year != null) return withYear(result, context.year);
  return result;
}

// A line that had no year, in one.
export function withYear(when, year) {
  const start = isoOf(year, when.month, when.day);
  return start ? { start, days: when.days, ...(when.range ? { range: true } : {}) } : { ask: "unclear" };
}

function readWhen(t, dayFirst) {
  let m;
  const month = (w) => monthOf(w);
  // 2024/06/08, on its own or as a range, and 2024/06/08-09
  if ((m = rx(`(\\d{4})${S}${D}${S}${D}(?:-(?:(\\d{4})${S}${D}${S}${D}|${D}))?`).exec(t))) {
    const a = { y: fullYear(m[1]), m: +m[2], d: +m[3] };
    if (m[4]) return rangeResult(a, { y: fullYear(m[4]), m: +m[5], d: +m[6] });
    return rangeResult(a, m[7] ? { y: a.y, m: a.m, d: +m[7] } : null);
  }
  // jun 8-9 2024, jun 8 2024, jun 8
  if ((m = rx(`${M} ?${D}(?:-${D})?(?: ${Y})?`).exec(t)) && month(m[1])) {
    const mo = month(m[1]);
    const y = fullYear(m[4]);
    return rangeResult({ y, m: mo, d: +m[2] }, m[3] ? { y, m: mo, d: +m[3] } : null);
  }
  // jun 30-jul 1 2024, dec 31 2024-jan 1 2025
  if ((m = rx(`${M} ?${D}(?: ${Y})?-${M} ?${D}(?: ${Y})?`).exec(t)) && month(m[1]) && month(m[4])) {
    return rangeResult({ y: fullYear(m[3]), m: month(m[1]), d: +m[2] }, { y: fullYear(m[6]), m: month(m[4]), d: +m[5] });
  }
  // 8-9 june 2024, 8 june 2024, 8 june
  if ((m = rx(`${D}(?:-${D})? ?${M}(?: ${Y})?`).exec(t)) && month(m[3])) {
    const mo = month(m[3]);
    const y = fullYear(m[4]);
    return rangeResult({ y, m: mo, d: +m[1] }, m[2] ? { y, m: mo, d: +m[2] } : null);
  }
  // 30 june-1 july 2024
  if ((m = rx(`${D} ?${M}(?: ${Y})?-${D} ?${M}(?: ${Y})?`).exec(t)) && month(m[2]) && month(m[5])) {
    return rangeResult({ y: fullYear(m[3]), m: month(m[2]), d: +m[1] }, { y: fullYear(m[6]), m: month(m[5]), d: +m[4] });
  }
  // 8-jun-2024, as spreadsheets write it
  if ((m = rx(`${D}-${M}-${Y}`).exec(t)) && month(m[2])) {
    return rangeResult({ y: fullYear(m[3]), m: month(m[2]), d: +m[1] }, null);
  }
  // jun 2023, 2023/06, 6/2023: a month and no day
  if ((m = rx(`${M}[ -](\\d{4})`).exec(t)) && month(m[1])) return monthOnly(fullYear(m[2]), month(m[1]));
  if ((m = rx(`(\\d{4})[/.-](\\d{1,2})`).exec(t))) return monthOnly(fullYear(m[1]), +m[2]);
  if ((m = rx(`(\\d{1,2})[/.-](\\d{4})`).exec(t))) return monthOnly(fullYear(m[2]), +m[1]);
  return readNumeric(t, dayFirst);
}

function monthOnly(y, mo) {
  const start = Number.isNaN(y) ? null : isoOf(y, mo, 1);
  return start ? { ask: "month", start, days: 1 } : { ask: "unclear" };
}

// 6/8/2024 and its ranges. Every reading is tried both ways round; when both
// are days and nothing has said which, that is the question.
function readNumeric(t, dayFirst) {
  const read = (first) => {
    const md = (a, b) => (first ? { m: +b, d: +a } : { m: +a, d: +b });
    let m;
    if ((m = NUMERIC.exec(t))) return rangeResult({ y: fullYear(m[3]), ...md(m[1], m[2]) }, null);
    // 6/8-6/9/24, 6/8/24-6/9/24, 6/8-6/9
    if ((m = rx(`${D}${S}${D}(?:${S}${Y})?-${D}${S}${D}(?:${S}${Y})?`).exec(t))) {
      const both = rangeResult({ y: fullYear(m[3]), ...md(m[1], m[2]) }, { y: fullYear(m[6]), ...md(m[4], m[5]) });
      if (both.start || both.ask === "year" || m[3] || m[6]) return both;
      // …unless that is months long: 6/8-9/24 is the 8th and 9th of June 2024.
      // Only month first writes a range that way; day first is 8-9/6/2024.
      if (first) return { ask: "unclear" };
      const a = md(m[1], m[2]);
      return rangeResult({ y: fullYear(m[5]), ...a }, { y: fullYear(m[5]), m: a.m, d: +m[4] });
    }
    // 6/8-9/2024, 6/8-9
    if ((m = rx(`${D}${S}${D}-${D}(?:${S}${Y})?`).exec(t))) {
      if (first) return { ask: "unclear" };
      const y = fullYear(m[4]);
      const a = md(m[1], m[2]);
      return rangeResult({ y, ...a }, { y, m: a.m, d: +m[3] });
    }
    // 8-9/6/2024
    if ((m = rx(`${D}-${D}${S}${D}(?:${S}${Y})?`).exec(t))) {
      const y = fullYear(m[4]);
      return rangeResult({ y, m: +m[3], d: +m[1] }, { y, m: +m[3], d: +m[2] });
    }
    if ((m = rx(`${D}${S}${D}`).exec(t))) return rangeResult({ y: null, ...md(m[1], m[2]) }, null);
    return { ask: "unclear" };
  };
  if (dayFirst != null) return read(dayFirst);
  const [monthFirst, day] = [read(false), read(true)];
  if (monthFirst.ask === "unclear") return day;
  if (day.ask === "unclear" || JSON.stringify(monthFirst) === JSON.stringify(day)) return monthFirst;
  return { ask: "order", monthFirst, dayFirst: day };
}

// ---------------------------------------------------------------------------
// Lap times

export const MIN_BEST_MS = 20_000;
export const MAX_BEST_MS = 20 * 60_000;
const NO_TIME = /^(n\/?a|n\.a\.?|no data|no times?|none|nil|dnf|dns|dnq|tbd|unknown|not timed|untimed|[-\u2013\u2014.?x]+|0|0?0:00([.,]0+)?)$/i;

/**
 * One lap time cell: `{ ms }`, `{ ms: null }` for a cell that says there is no
 * time, or `{ ask }` — "format" with a suggested `ms` (2:01:24, which is
 * probably 2:01.24), "range" for one no lap takes, "unclear" for the rest.
 */
export function parseBest(text) {
  const t = String(text ?? "").trim().replace(/^'/, "").replace(/\s*(min|mins|m:ss)$/i, "");
  if (!t || NO_TIME.test(t)) return { ms: null };
  const inRange = (ms, extra = {}) => (ms >= MIN_BEST_MS && ms <= MAX_BEST_MS ? { ms, ...extra } : { ask: "range", ms });
  let m;
  // A fraction of a day, which is what a time cell holds underneath.
  if (/^0?[.,]\d{3,}$/.test(t)) return inRange(Math.round(Number(t.replace(",", ".")) * 86_400_000));
  // 0:02:01.24
  if ((m = /^0{1,2}:(\d{1,2}:\d{2}(?:[.,]\d+)?)$/.exec(t))) return time(m[1]);
  // 2:01:24 — hundredths after a colon, or an hour and a minute's worth of
  // seconds. Only one of those is a lap, but it is still a guess.
  if ((m = /^(\d{1,2}):(\d{2}):(\d{2,3})$/.exec(t))) {
    const { ms } = time(`${m[1]}:${m[2]}.${m[3]}`);
    return ms != null && ms >= MIN_BEST_MS && ms <= MAX_BEST_MS ? { ask: "format", ms } : { ask: "unclear" };
  }
  // 2.01.24
  if ((m = /^(\d{1,2})\.(\d{2})\.(\d{1,3})$/.exec(t))) {
    const { ms } = time(`${m[1]}:${m[2]}.${m[3]}`);
    return ms != null ? { ask: "format", ms } : { ask: "unclear" };
  }
  return time(t);

  function time(s) {
    // More decimals than a lap timer has are a spreadsheet's rounding.
    const ms = parseTime(s.replace(/([.,]\d{3})\d+$/, "$1"));
    if (ms == null || (/:(\d{2})/.test(s) && Number(/:(\d{2})/.exec(s)[1]) > 59)) return { ask: "unclear" };
    return inRange(ms);
  }
}

// ---------------------------------------------------------------------------
// Tracks

// What drivers call a place, where it isn't the start of its name. A value is
// the words it stands for; several mean it could be any of them.
export const SHORT_NAMES = {
  vir: ["virginia international raceway"],
  cota: ["circuit of the americas"],
  cmp: ["carolina motorsports park"],
  kershaw: ["carolina motorsports park"],
  ncm: ["ncm motorsports park"],
  amp: ["atlanta motorsports park"],
  njmp: ["new jersey motorsports park"],
  ims: ["indianapolis motor speedway"],
  indy: ["indianapolis motor speedway"],
  pirc: ["pittsburgh international race complex"],
  "pitt race": ["pittsburgh international race complex"],
  pittrace: ["pittsburgh international race complex"],
  beaverun: ["pittsburgh international race complex"],
  "the glen": ["watkins glen international"],
  glen: ["watkins glen international"],
  wgi: ["watkins glen international"],
  lrp: ["lime rock park"],
  "mid o": ["mid ohio sports car course"],
  utah: ["utah motorsports campus"],
  umc: ["utah motorsports campus"],
  miller: ["utah motorsports campus"],
  "miller motorsports park": ["utah motorsports campus"],
  "sears point": ["sonoma raceway"],
  infineon: ["sonoma raceway"],
  laguna: ["laguna seca"],
  "mazda raceway laguna seca": ["laguna seca"],
  "big willow": ["willow springs big willow"],
  "willow springs": ["willow springs big willow", "streets of willow"],
  willow: ["willow springs big willow", "streets of willow"],
  sow: ["streets of willow"],
  tmp: ["thompson speedway motorsports park"],
  thill: ["thunderhill raceway"],
  orp: ["oregon raceway park"],
  hpr: ["high plains raceway"],
  hhr: ["harris hill raceway"],
  ecr: ["eagles canyon raceway"],
  bir: ["brainerd international raceway"],
  bmp: ["barber motorsports park"],
  roebling: ["roebling road raceway"],
  nola: ["nola motorsports park"],
  oir: ["ozarks international raceway"],
  msr: ["msr houston", "motorsport ranch cresson"],
  "msr cresson": ["motorsport ranch cresson"],
  cresson: ["motorsport ranch cresson"],
  roval: ["charlotte motor speedway roval"],
};
const SHORT_WORDS = { pt: "point", intl: "international", int: "international", rd: "road", mt: "mount" };
// Words that name no place in particular, so a name made only of them, or one
// that differs only by them, says nothing about which track it is.
const GENERIC = new Set([
  "raceway", "race", "way", "track", "motorsports", "motorsport", "motor", "sports", "sport", "speedway", "park", "international",
  "circuit", "course", "club", "country", "complex", "campus", "racing", "the", "of", "at", "car", "layout", "config", "configuration",
]);

export const normName = (s) =>
  String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['\u2019]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const wordsOf = (s) => normName(s).split(" ").filter(Boolean).map((w) => SHORT_WORDS[w] ?? w);
const squash = (s) => normName(s).replace(/ /g, "");
const venueOf = (name) => normName(String(name).replace(/\([^)]*\)/g, " "));

// Every way of reading a name with its short words written out: the longest
// short name at its start (or all of it) is replaced by what it stands for.
function expand(text) {
  const words = normName(text).split(" ").filter(Boolean);
  for (let n = words.length; n > 0; n--) {
    const full = SHORT_NAMES[words.slice(0, n).join(" ")];
    if (full) return full.map((f) => [f, ...words.slice(n)].join(" "));
  }
  return [words.join(" ")];
}

// Does every word that means something appear in the row's name? A word may be
// the start of one there ("Pitt", "Jeff") from four letters up.
function wordsFit(query, row) {
  const q = wordsOf(query);
  const meaning = q.filter((w) => !GENERIC.has(w));
  if (!meaning.length) return false;
  const r = wordsOf(row);
  return meaning.every((w) => r.some((x) => x === w || (w.length >= 4 && x.startsWith(w))));
}

// One slip of the finger apart, for words long enough that it can't be another
// word: Barbar, Virgina.
function near(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < Math.min(a.length, b.length) - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  const [ra, rb] = [a.slice(i, a.length - j), b.slice(i, b.length - j)];
  return ra.length <= 1 && rb.length <= 1 ? true : ra.length === 2 && rb.length === 2 && ra[0] === rb[1] && ra[1] === rb[0];
}

/**
 * Which track a name means, in `locateTrack`'s words (locate.js):
 *   exact  — one track it can be: the driver's own, a catalog name, a venue
 *            with one layout, a venue and its layout, or a known short name
 *   choose — a venue with several layouts and none named, a word two places
 *            share, or a near miss: the candidates to pick from
 *   none   — a track of the driver's own, kept as typed
 * `ownTracks` are GET /api/tracks rows and `catalog` GET /api/catalog rows; a
 * catalog track the driver already has comes back as their own row.
 */
export function matchTrack(text, ownTracks, catalog) {
  const name = normName(text);
  const NONE = { confidence: "none", candidates: [] };
  if (!name) return NONE;
  const own = ownTracks ?? [];
  const ownByCatalog = new Map(own.filter((t) => t.catalog_id != null).map((t) => [t.catalog_id, t]));
  const asOwn = (t) => ({ source: "own", id: t.id, name: t.name });
  const asRow = (r) => (ownByCatalog.has(r.id) ? asOwn(ownByCatalog.get(r.id)) : { source: "catalog", id: r.id, name: r.name });
  const same = own.find((t) => normName(t.name) === name);
  if (same) return { confidence: "exact", candidates: [asOwn(same)] };
  const listed = (catalog ?? []).find((r) => normName(r.name) === name);
  if (listed) return { confidence: "exact", candidates: [asRow(listed)] };

  const rows = [
    ...own.filter((t) => t.catalog_id == null).map((t) => ({ name: t.name, as: asOwn(t) })),
    ...(catalog ?? []).map((r) => ({ name: r.name, as: asRow(r) })),
  ];
  const answer = (found, sure) => {
    const seen = new Set();
    const candidates = found
      .map((r) => r.as)
      .filter((c) => !seen.has(`${c.source}:${c.id}`) && seen.add(`${c.source}:${c.id}`))
      .sort((a, b) => (a.source === "own" ? 0 : 1) - (b.source === "own" ? 0 : 1) || a.name.localeCompare(b.name));
    return { confidence: sure && candidates.length === 1 ? "exact" : "choose", candidates };
  };
  const readings = expand(text);
  // A name that is one venue's own, give or take its layout.
  let found = rows.filter((r) => readings.some((q) => wordsFit(q, r.name)));
  if (!found.length) {
    const run = readings.map((q) => q.replace(/ /g, ""));
    found = rows.filter((r) => run.some((q) => q.length >= 5 && squash(r.name).startsWith(q)));
  }
  if (found.length) return answer(found, true);

  // Nothing holds all of it. A venue we know with a layout we don't, or a
  // slip of the finger, is offered and never taken as read.
  const venues = rows.filter((r) => {
    const v = venueOf(r.name).split(" ").filter((w) => !GENERIC.has(w));
    return v.length > 0 && readings.some((q) => {
      const words = wordsOf(q);
      return v.every((w) => words.some((x) => near(x, w)));
    });
  });
  return venues.length ? answer(venues, false) : NONE;
}

// ---------------------------------------------------------------------------
// The rest of a line

// The event's own four words for the conditions, or null when the cell says
// something else — which then goes in the notes.
export function parseConditions(text) {
  const t = normName(text);
  if (!t) return null;
  const wet = /\b(wet|rain|rainy|raining|soaked)\b/.test(t);
  const dry = /\bdry\b/.test(t);
  if (/\bmixed\b/.test(t) || (wet && dry)) return "mixed";
  if (/\bdamp\b/.test(t)) return "damp";
  if (wet) return "wet";
  return dry || /^(sunny|clear|sun|cloudy|overcast)$/.test(t) ? "dry" : null;
}

// Whole °F, from a cell that may say its unit; else the heading's, else the
// driver's own.
export function parseTemp(text, heading, units) {
  const m = /^(-?\d+(?:[.,]\d+)?)\s*\u00b0?\s*([cf])?$/i.exec(String(text ?? "").trim());
  if (!m) return null;
  const unit = (m[2] ?? /\b([cf])$/.exec(normHeading(heading))?.[1] ?? (units === "metric" ? "c" : "f")).toLowerCase();
  const f = tempToStored(Number(m[1].replace(",", ".")), unit === "c" ? "metric" : "imperial");
  return f >= -40 && f <= 150 ? f : null;
}

// Cents from "$1,234.50", or null.
export function parseMoney(text) {
  const t = String(text ?? "").trim().replace(/^[^\d.,-]+|[^\d.,]+$/g, "").replace(/,(?=\d{3}(\D|$))/g, "").replace(",", ".");
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(t)) return null;
  const cents = Math.round(Number(t) * 100);
  return cents <= 100_000_00 ? cents : null;
}

const parseDays = (text) => {
  const m = /^(\d+(?:[.,]\d+)?|[.,]\d+)\s*(d|days?)?$/i.exec(String(text ?? "").trim());
  return m ? Number(m[1].replace(",", ".")) : NaN;
};

const monthYear = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1].replace(/^./, (c) => c.toUpperCase()).slice(0, 3)} ${iso.slice(0, 4)}`;

// ---------------------------------------------------------------------------
// The plan

// Years for the lines that have none. The list's own direction (most lists run
// one way) and the dated lines above and below bound it; a year is offered
// only when exactly one fits, and it is still the driver's to confirm.
function inferYears(lines) {
  const known = (l) => l.when.start && !l.when.ask;
  const dated = lines.filter(known);
  let up = 0;
  for (let i = 1; i < dated.length; i++) up += Math.sign(daysBetween(dated[i - 1].when.start, dated[i].when.start));
  if (up === 0) return;
  lines.forEach((line, i) => {
    if (line.when.ask !== "year") return;
    const above = lines.slice(0, i).reverse().find(known)?.when.start;
    const below = lines.slice(i + 1).find(known)?.when.start;
    if (!above || !below) return;
    const [from, to] = up > 0 ? [above, below] : [below, above];
    const fits = [];
    for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) {
      const w = withYear(line.when, y);
      if (w.start && w.start >= from && w.start <= to) fits.push(w);
    }
    if (fits.length === 1) line.when.suggest = fits[0];
  });
}

export const trackKey = (text) => normName(text) || String(text ?? "").trim().toLowerCase();

/**
 * Every line with its state, from the rows `readTable` gave, the driver's
 * `choices` and their `logbook`.
 *
 * choices (all optional):
 *   columns  { [index]: field | "note" | "skip" }
 *   dayFirst which way round 3/4 is, once asked
 *   tracks   { [trackKey]: { name } }  a pick, or the name kept as typed
 *   car      the car for every line, when the list has no car column
 *   all      { month, year, format }   true: take every suggestion of that kind
 *   lines    { [line]: { start?, days?, best?, track?, ticked? } }  best null: no
 *            time; track only names one for a line that has none
 * logbook: { tracks, events, catalog, today, units }
 *
 * Answers `{ headings, above, columns, dateOrder, tracks, carColumn, lines,
 * counts }`. A line is `{ line, state, when, track, start, days, best_ms, asks,
 * ticked, event, … }`:
 *   ready      it can be added; `event` is its body for POST /imports
 *   check      `asks` names what the driver has to answer
 *   duplicate  its days overlap an event of theirs at the same track; unticked
 *   skipped    not an event, with `reason`: "year" or "nothing"
 */
export function planImport(rows, choices, logbook) {
  const { tracks: ownTracks = [], events = [], catalog = [], today, units } = logbook ?? {};
  const headings = findHeadings(rows);
  const body = rows.slice(headings ? headings.index + 1 : 0);
  const firstLine = headings ? headings.index + 2 : 1;
  const columns = mapColumns(headings ? rows[headings.index] : null, body).map((c) => {
    const picked = choices?.columns?.[c.index];
    return picked && picked !== c.field ? { ...c, field: picked, reason: null, guessed: false } : c;
  });
  const of = (field) => columns.filter((c) => c.field === field);
  const cell = (row, field) => {
    const c = of(field)[0];
    return c ? row[c.index] ?? "" : "";
  };

  // The column decides which way round its dates are; then the driver does.
  const dates = [...of("start"), ...of("end")].flatMap((c) => body.map((r) => r[c.index] ?? ""));
  const settled = dateOrder(dates);
  const dayFirst = settled ?? choices?.dayFirst ?? null;

  let year = null; // from a line that is only a year
  const lines = [];
  body.forEach((row, i) => {
    if (!row.some((c) => c !== "")) return;
    const line = { line: firstLine + i, row, asks: [], ticked: true };
    const when = parseWhen(cell(row, "start"), { dayFirst, year });
    const trackText = [cell(row, "track"), cell(row, "layout")].filter(Boolean).join(" ");
    // A year heads the lines under it wherever it was typed: on its own in the
    // date column, or alone on the line.
    const alone = row.filter((c) => c !== "");
    const loneYear = alone.length === 1 ? parseWhen(alone[0], {}).year : null;
    if ((when.year != null && !trackText) || loneYear != null) {
      year = when.year ?? loneYear;
      lines.push({ ...line, state: "skipped", reason: "year", when: {} });
      return;
    }
    if (when.ask === "empty" && !trackText) {
      lines.push({ ...line, state: "skipped", reason: "nothing", when: {} });
      return;
    }
    line.when = when.year != null ? { ask: "unclear" } : withEnd(when, cell(row, "end"), { dayFirst, year });
    line.whenText = [cell(row, "start"), cell(row, "end")].filter(Boolean).join(" – ");
    line.trackText = trackText || (choices?.lines?.[line.line]?.track ?? "").trim();
    lines.push(line);
  });
  const live = lines.filter((l) => l.state !== "skipped");
  inferYears(live);

  // Each different name is matched once, and answered once.
  const tracks = new Map();
  for (const l of live) {
    if (!l.trackText) continue;
    const key = trackKey(l.trackText);
    if (!tracks.has(key)) {
      const match = matchTrack(l.trackText, ownTracks, catalog);
      const choice = choices?.tracks?.[key]?.name?.trim();
      let name = choice || (match.confidence === "exact" ? match.candidates[0].name : match.confidence === "none" ? l.trackText : null);
      // The name that is sent is the track's own spelling, because the server
      // matches it letter for letter and a near one would make a second track.
      const same = (t) => normName(t.name) === normName(name);
      const mine = name == null ? null : ownTracks.find(same);
      const listed = name == null || mine ? null : catalog.find(same);
      name = mine?.name ?? listed?.name ?? name;
      const known = name == null ? null : mine ? "own" : listed ? "catalog" : "new";
      tracks.set(key, { key, text: l.trackText, ...match, name, known, chosen: !!choice, lines: 0 });
    }
    const t = tracks.get(key);
    t.lines++;
    l.track = t;
  }

  const carColumn = of("car").length > 0;
  for (const l of live) finishLine(l, { cell, of, choices, carColumn, units, today });
  markDuplicates(live, events);

  const counts = { ready: 0, check: 0, duplicate: 0, skipped: lines.length - live.length, ticked: 0 };
  for (const l of live) {
    counts[l.state]++;
    if (l.ticked) counts.ticked++;
  }
  return {
    headings: headings ? firstLine - 1 : null,
    above: headings ? rows.slice(0, headings.index).filter((r) => r.some((c) => c !== "")).length : 0,
    columns,
    dateOrder: { dayFirst, settled: settled != null, ask: live.some((l) => l.when.ask === "order") || (settled == null && choices?.dayFirst != null) },
    tracks: [...tracks.values()],
    carColumn,
    lines,
    counts,
  };
}

// The end date's column, over what the start's cell said.
function withEnd(when, text, context) {
  if (!text || !when.start) return when;
  const end = parseWhen(text, context);
  if (!end.start) return end.ask === "empty" ? when : { ask: end.ask === "order" ? "order" : "unclear" };
  const days = daysBetween(when.start, end.start) + end.days;
  return days >= 1 && days <= MAX_DAYS ? { start: when.start, days, range: true } : { ask: "unclear" };
}

function finishLine(l, { cell, of, choices, carColumn, units, today }) {
  const own = choices?.lines?.[l.line] ?? {};
  const all = choices?.all ?? {};
  const notes = [];
  let approximate = null; // the month, when the day in it is the driver's stand-in
  let { start, days } = l.when;

  // The date: the driver's own answer, a suggestion they took for all, or a question.
  if (own.start) {
    start = own.start;
    if (!l.when.start) days = l.when.days ?? l.when.suggest?.days ?? l.when.monthFirst?.days ?? 1;
  } else if (l.when.ask) {
    const suggest = l.when.ask === "month" ? { start: l.when.start, days: 1 } : l.when.suggest ?? null;
    start = null;
    if (suggest && all[l.when.ask]) ({ start, days } = suggest);
    else l.asks.push({ kind: "date", why: l.when.ask, ...(suggest ? { suggest } : {}) });
    if (start && l.when.ask === "month") approximate = start;
  }
  if (own.start && l.when.ask === "month" && own.start === l.when.start) approximate = own.start;

  // How long: the days column wins when it fits, because a driver can enter a
  // three-day event and run two.
  const daysText = cell(l.row, "days");
  if (own.days != null) days = own.days;
  else if (daysText !== "") {
    const n = parseDays(daysText);
    const whole = Math.ceil(n);
    if (!(n >= MIN_DAYS && n <= MAX_DAYS)) l.asks.push({ kind: "days", why: "unclear", text: daysText, suggest: days ?? 1 });
    else if (l.when.range && whole > (l.when.days ?? l.when.suggest?.days ?? MAX_DAYS)) l.asks.push({ kind: "days", why: "range", text: daysText, suggest: l.when.days ?? 1 });
    else days = n;
  }

  // The track.
  if (!l.track) l.asks.push({ kind: "track", why: "empty" });
  else if (l.track.name == null) l.asks.push({ kind: "track", why: "choose" });

  // The best lap.
  const bestText = cell(l.row, "best");
  const best = parseBest(bestText);
  let ms = best.ms ?? null;
  if (Object.hasOwn(own, "best")) ms = own.best;
  else if (best.ask) {
    if (!(best.ask === "format" && all.format)) {
      ms = null;
      l.asks.push({ kind: "best", why: best.ask, text: bestText, ...(best.ask === "format" ? { suggest: best.ms } : {}) });
    }
  }
  const upcoming = start != null && today != null && start > today;
  if (upcoming && ms != null) {
    ms = null;
    l.bestDropped = true;
  }

  // Everything else is either a field of its own or a line in the notes: a
  // value that doesn't fit its field is kept in words, never lost.
  const conditionsText = cell(l.row, "conditions");
  const conditions = parseConditions(conditionsText);
  if (conditionsText && (conditions == null || normName(conditionsText) !== conditions)) notes.push(`Conditions: ${conditionsText}`);
  const tempCol = of("temp")[0];
  const tempText = cell(l.row, "temp");
  const temp = tempText ? parseTemp(tempText, tempCol?.heading, units) : null;
  if (tempText && temp == null) notes.push(`Temperature: ${tempText}`);
  const costs = {};
  for (const field of ["cost_entry", "cost_fuel", "cost_travel", "cost_misc"]) {
    for (const c of of(field)) {
      const text = l.row[c.index] ?? "";
      if (!text || /^[-\u2013\u2014]+$/.test(text)) continue;
      const cents = parseMoney(text);
      if (cents == null) notes.push(`${c.heading || FIELD_LABELS[field]}: ${text}`);
      else costs[`${field}_cents`] = (costs[`${field}_cents`] ?? 0) + cents;
    }
  }
  for (const c of of("note")) if (l.row[c.index]) notes.push(`${c.heading || `Column ${c.index + 1}`}: ${l.row[c.index]}`);
  if (approximate) notes.push(`Date approximate: ${monthYear(approximate)}`);
  const typed = of("notes").map((c) => l.row[c.index] ?? "").filter(Boolean);
  const car = (carColumn ? cell(l.row, "car") : choices?.car ?? "").trim();

  Object.assign(l, { start: start ?? null, days: days ?? 1, best_ms: ms, upcoming, state: l.asks.length ? "check" : "ready" });
  if (l.state === "check") {
    l.ticked = false;
    return;
  }
  const event = { line: l.line, start_date: l.start, days: l.days, track_name: l.track.name };
  const club = cell(l.row, "club");
  const group = cell(l.row, "run_group");
  if (club) event.club = club;
  if (group) event.run_group = group;
  if (car) event.car = car;
  if (ms != null) event.best_time_ms = ms;
  if (conditions) event.conditions = conditions;
  if (temp != null) event.temp_f = temp;
  const text = [...typed, ...notes].join("\n");
  if (text) event.notes = text;
  Object.assign(event, costs);
  l.event = event;
  if (own.ticked === false) l.ticked = false;
  if (own.ticked === true) l.tickedByHand = true;
}

const lastDay = (start, days) => addDays(start, Math.max(1, Math.ceil(days)) - 1);
const overlap = (aStart, aDays, bStart, bDays) => aStart <= lastDay(bStart, bDays) && bStart <= lastDay(aStart, aDays);

// A line whose days overlap an event the driver has at that track starts
// unticked; ticking it makes it an event like any other. Two lines of the list
// with the same track and dates are both kept, and say so.
function markDuplicates(lines, events) {
  const seen = new Map();
  for (const l of lines) {
    if (l.state !== "ready") continue;
    const name = normName(l.track.name);
    const mine = events.find((e) => normName(e.track_name) === name && overlap(l.start, l.days, e.start_date, Number(e.days) || 1));
    if (mine) {
      l.state = "duplicate";
      l.existing = { id: mine.id, start_date: mine.start_date, days: mine.days };
      l.ticked = !!l.tickedByHand;
    }
    const key = `${name}|${l.start}|${l.days}`;
    if (seen.has(key)) l.twin = seen.get(key);
    else seen.set(key, l.line);
  }
}

export const MAX_IMPORT_EVENTS = 500;

// POST /imports' body: what was ticked and nothing else.
export function importBody(plan, key) {
  return { key, events: plan.lines.filter((l) => l.event && l.ticked).map((l) => l.event) };
}
