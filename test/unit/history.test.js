// Reading past track days out of a spreadsheet (NS-64, public/js/import/history.js).
// Every list here is invented. A real driver's list is never committed: it
// carries names, membership numbers and where someone was on which day.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  MAX_BEST_MS, MAX_DAYS, MAX_IMPORT_EVENTS, MIN_BEST_MS, MIN_DAYS, dateOrder, findHeadings, importBody, mapColumns, matchTrack, parseBest, parseConditions, parseMoney, parseTemp,
  parseWhen, planImport, readTable, trackKey,
} from "../../public/js/import/history.js";
import { eventsCsv } from "../../src/lib/export.ts";
import * as server from "../../src/lib/imports.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
// The seeded catalog, as GET /api/catalog answers it; the golden's ids are
// placeholders, so each row gets one of its own.
const catalog = JSON.parse(readFileSync(path.join(ROOT, "contracts/golden/catalog.json"), "utf8")).body.map((r, i) => ({ ...r, id: i + 1 }));
const byName = (name) => catalog.find((r) => r.name === name);
const VIR = "Virginia International Raceway (Full)";
const TODAY = "2026-12-01";
const book = (over = {}) => ({ tracks: [], events: [], catalog, today: TODAY, units: "imperial", ...over });
const plan = (text, choices, over) => planImport(readTable(text), choices, book(over));
const live = (p) => p.lines.filter((l) => l.state !== "skipped");

describe("readTable", () => {
  it("reads tabs, commas and semicolons, whichever splits the lines most evenly", () => {
    expect(readTable("Date\tTrack\nJune 8, 2024\tVIR, Full")).toEqual([["Date", "Track"], ["June 8, 2024", "VIR, Full"]]);
    expect(readTable('Date,Track\n"June 8, 2024",COTA')).toEqual([["Date", "Track"], ["June 8, 2024", "COTA"]]);
    expect(readTable("Date;Best\n2024-06-08;2:01,24")).toEqual([["Date", "Best"], ["2024-06-08", "2:01,24"]]);
  });

  it("keeps line breaks and doubled quotes inside a quoted cell", () => {
    expect(readTable('a,b\n"one\ntwo","5"" pads"\n')).toEqual([["a", "b"], ["one\ntwo", '5" pads']]);
  });

  it("takes a stray quote mark as itself", () => {
    expect(readTable('a\tb\n17" wheels\tx\n"oops\ty')[1]).toEqual(['17" wheels', "x"]);
  });

  it("drops a byte-order mark, Windows line ends, padding and the export's guard", () => {
    expect(readTable("\ufeffa,b\r\n '=1+1 , x \r\n")).toEqual([["a", "b"], ["=1+1", "x"]]);
    expect(readTable("a,b\n'tis nice,x")[1][0]).toBe("'tis nice");
  });

  it("keeps blank lines in their place, so a row's number is the spreadsheet's", () => {
    expect(readTable("a\tb\n\n1\t2\n\n")).toEqual([["a", "b"], [""], ["1", "2"]]);
  });

  it("reads a single column", () => {
    expect(readTable("2024-06-08\n2024-07-01")).toEqual([["2024-06-08"], ["2024-07-01"]]);
    expect(readTable("")).toEqual([]);
  });
});

describe("findHeadings and mapColumns", () => {
  it("finds the headings under a few lines of something else", () => {
    const rows = readTable("Pat Example\t\t\nMember 00000\t\t\n\t\t\nDate\tTrack\tBest\n2024-06-08\tCOTA\t2:30.1");
    expect(findHeadings(rows)).toEqual({ index: 3 });
    expect(findHeadings(readTable("a\tb\n1\t2"))).toBeNull();
    // Two names we know, but neither a date nor a track.
    expect(findHeadings(readTable("Car\tNotes\nMiata\thi"))).toBeNull();
  });

  const fields = (head, ...rows) => mapColumns(head, rows).map((c) => c.field);
  it("knows the headings drivers use", () => {
    expect(fields(["Dates", "Venue", "Config", "Org", "Run Group", "Vehicle", "PB", "Weather", "Temp (F)", "Entry Fee", "Gas", "Hotel", "Misc", "Remarks", "# Days", "End Date"]))
      .toEqual(["start", "track", "layout", "club", "run_group", "car", "best", "conditions", "temp", "cost_entry", "cost_fuel", "cost_travel", "cost_misc", "notes", "days", "end"]);
  });

  it("keeps an unknown column for the notes and leaves out what it can't use, saying why", () => {
    const cols = mapColumns(["Date", "Track", "Instructor", "Consistency", "", "Q1", "Empty"], [
      ["2024-06-08", "COTA", "Sam", "1.2%", "2:31.0", "2:30.1", ""],
      ["2024-07-08", "COTA", "", "1.1%", "", "2:29.8", ""],
    ]);
    expect(cols.slice(2).map((c) => [c.field, c.reason])).toEqual([
      ["note", null], ["skip", "computed"], ["skip", "no-heading"], ["skip", "laps"], ["skip", "empty"],
    ]);
  });

  it("gives a field to one column, except money and notes, which add up", () => {
    expect(fields(["Date", "Start", "Notes", "Comments", "Travel", "Hotel"], ["1", "2", "a", "b", "3", "4"]))
      .toEqual(["start", "note", "notes", "notes", "cost_travel", "cost_travel"]);
  });

  it("guesses from the cells when there are no headings, and says so", () => {
    const cols = mapColumns(null, [["6/18/2024", "COTA", "2:31.2"], ["7/20/2024", "Road Atlanta", "1:44.0"]]);
    expect(cols.map((c) => [c.field, c.guessed])).toEqual([["start", true], ["track", true], ["best", true]]);
  });
});

describe("parseWhen", () => {
  const one = (start, days = 1) => expect.objectContaining({ start, days });
  it("reads one date however it is written", () => {
    for (const t of ["2024-06-08", "2024/06/08", "Jun 8, 2024", "June 8 2024", "8 June 2024", "8 Jun 24", "Jun 8 '24", "45451", "45451.5",
      "2024-06-08 00:00:00", "2024-06-08T09:30:00Z", "Sat Jun 8th, 2024", "Saturday, 8 June 2024", "8-Jun-24"])
      expect(parseWhen(t), t).toEqual(one("2024-06-08"));
    expect(parseWhen("6/8/2024", { dayFirst: false })).toEqual(one("2024-06-08"));
    expect(parseWhen("8.6.2024", { dayFirst: true })).toEqual(one("2024-06-08"));
    expect(parseWhen("6/18/2024")).toEqual(one("2024-06-18"));
    expect(parseWhen("18/6/2024")).toEqual(one("2024-06-18"));
    expect(parseWhen("6/6/2024")).toEqual(one("2024-06-06"));
  });

  it("reads a range as a start and a length", () => {
    for (const t of ["June 8-9, 2024", "Jun 8 - 9 2024", "Jun 8 \u2013 9, 2024", "Jun 8 & 9 2024", "Jun 8 to 9 2024", "8-9 June 2024",
      "2024-06-08 to 2024-06-09", "2024-06-08 - 2024-06-09", "Sat-Sun, June 8-9 2024", "June 8-June 9 2024"])
      expect(parseWhen(t), t).toEqual({ start: "2024-06-08", days: 2, range: true });
    const mf = { dayFirst: false };
    for (const t of ["6/8-6/9/24", "6/8-9/24", "6/8-9/2024", "6/8/24-6/9/24", "6/8/2024 - 6/9/2024"])
      expect(parseWhen(t, mf), t).toEqual({ start: "2024-06-08", days: 2, range: true });
    expect(parseWhen("8-9/6/2024", { dayFirst: true })).toEqual({ start: "2024-06-08", days: 2, range: true });
    expect(parseWhen("Jun 30-Jul 1 2024")).toEqual({ start: "2024-06-30", days: 2, range: true });
    expect(parseWhen("30 June - 1 July 2024")).toEqual({ start: "2024-06-30", days: 2, range: true });
  });

  it("gives a year at the end to the last day", () => {
    expect(parseWhen("Dec 31-Jan 1 2025")).toEqual({ start: "2024-12-31", days: 2, range: true });
    expect(parseWhen("Dec 31, 2024 - Jan 1, 2025")).toEqual({ start: "2024-12-31", days: 2, range: true });
  });

  it("asks which way round 3/4 is, with both readings", () => {
    expect(parseWhen("3/4/2024")).toEqual({ ask: "order", monthFirst: one("2024-03-04"), dayFirst: one("2024-04-03") });
    expect(parseWhen("3/4/2024", { dayFirst: true })).toEqual(one("2024-04-03"));
  });

  it("asks for a missing year, or takes the one in force", () => {
    expect(parseWhen("Nov 16-17")).toMatchObject({ ask: "year", month: 11, day: 16, days: 2 });
    expect(parseWhen("Nov 16-17", { year: 2024 })).toEqual({ start: "2024-11-16", days: 2, range: true });
    expect(parseWhen("2/29", { year: 2023 })).toEqual({ ask: "unclear" });
  });

  it("asks for a missing day, with the 1st to hand", () => {
    for (const t of ["Jun 2023", "June 2023", "2023-06", "6/2023"]) expect(parseWhen(t), t).toEqual({ ask: "month", start: "2023-06-01", days: 1 });
  });

  it("never repairs a typo", () => {
    for (const t of ["Sep 3-4 20244", "Ju 6 2024", "Feb 30 2024", "13/13/2024", "Jun 9-8 2024", "Jun 1-Aug 1 2024", "Jun 8-9-10 2024", "soon", "12", "999999"])
      expect(parseWhen(t), t).toEqual({ ask: "unclear" });
    expect(parseWhen("  ")).toEqual({ ask: "empty" });
    expect(parseWhen("2023")).toEqual({ year: 2023 });
  });
});

describe("dateOrder", () => {
  it("is settled by any value over 12", () => {
    expect(dateOrder(["3/4/2024", "6/15/2024"])).toBe(false);
    expect(dateOrder(["3/4/2024", "15/6/2024"])).toBe(true);
    expect(dateOrder(["6/8-6/19/24"])).toBe(false);
    expect(dateOrder(["6/8/24-6/9/24", "7/14/24"])).toBe(false);
  });
  it("is nobody's to say when nothing does, or the column says both", () => {
    expect(dateOrder(["3/4/2024", "Jun 8 2024", "2024-06-18", ""])).toBeNull();
    expect(dateOrder(["15/6/2024", "6/15/2024"])).toBeNull();
  });
});

describe("parseBest", () => {
  it("reads a lap time, and what a spreadsheet does to one", () => {
    for (const t of ["2:01.24", "02:01.24", "0:02:01.24", "00:02:01.240", "121.24", "0.00140324", "2:01,24", "2:01.24000"]) expect(parseBest(t), t).toEqual({ ms: 121240 });
    expect(parseBest("1:59")).toEqual({ ms: 119000 });
  });
  it("reads no time as no time", () => {
    for (const t of ["", "N/A", "n/a", "NA", "No data", "none", "DNF", "-", "\u2014", "0", "0:00.0"]) expect(parseBest(t), t).toEqual({ ms: null });
  });
  it("offers a reading of 2:01:24 rather than taking it", () => {
    expect(parseBest("2:01:24")).toEqual({ ask: "format", ms: 121240 });
    expect(parseBest("2.01.24")).toEqual({ ask: "format", ms: 121240 });
  });
  it("asks about a time no lap takes, and about anything else", () => {
    expect(parseBest("0:15.0")).toEqual({ ask: "range", ms: 15000 });
    expect(parseBest("25:00")).toEqual({ ask: "range", ms: 1500000 });
    expect(parseBest("1:75.2")).toEqual({ ask: "unclear" });
    expect(parseBest("about two minutes")).toEqual({ ask: "unclear" });
  });
});

describe("matchTrack", () => {
  const names = (m) => m.candidates.map((c) => c.name);
  const match = (t, own = []) => matchTrack(t, own, catalog);

  it("matches every catalog name to itself", () => {
    for (const r of catalog) expect(match(r.name), r.name).toEqual({ confidence: "exact", candidates: [{ source: "catalog", id: r.id, name: r.name }] });
  });

  it("asks for the layout of every venue that has several, given bare", () => {
    const venues = Map.groupBy(catalog, (r) => r.name.replace(/ \(.*\)$/, ""));
    const several = [...venues].filter(([, rows]) => rows.length > 1);
    expect(several.length).toBeGreaterThanOrEqual(4);
    for (const [venue, rows] of several) {
      const m = match(venue);
      expect(m.confidence, venue).toBe("choose");
      expect(names(m).sort(), venue).toEqual(rows.map((r) => r.name).sort());
    }
  });

  it("reads a venue with one layout, a venue and its layout, and the short names", () => {
    for (const [t, name] of [
      ["Watkins Glen", "Watkins Glen International"], ["The Glen", "Watkins Glen International"], ["mid ohio", "Mid-Ohio Sports Car Course"],
      ["MidOhio", "Mid-Ohio Sports Car Course"], ["Laguna Seca", "Laguna Seca (WeatherTech Raceway)"], ["VIR Full", VIR], ["VIR - Full Course", VIR],
      ["Summit Point Main", "Summit Point (Main Circuit)"], ["Summit Pt. Shenandoah", "Summit Point (Shenandoah Circuit)"],
      ["Thunderhill 3 mile", "Thunderhill Raceway (3-Mile)"], ["NJMP Thunderbolt", "New Jersey Motorsports Park (Thunderbolt)"],
      ["COTA", "Circuit of the Americas"], ["CMP", "Carolina Motorsports Park"], ["NCM", "NCM Motorsports Park"], ["Road Atlanta", "Road Atlanta"],
      ["Pitt Race", "Pittsburgh International Race Complex"],
    ]) expect([match(t).confidence, names(match(t))], t).toEqual(["exact", [name]]);
  });

  it("asks when a word fits two places, or a layout or a letter doesn't", () => {
    expect(match("Atlanta").confidence).toBe("choose");
    expect(names(match("Atlanta"))).toEqual(["Atlanta Motorsports Park", "Road Atlanta"]);
    expect(names(match("Willow Springs"))).toEqual(["Streets of Willow", "Willow Springs (Big Willow)"]);
    expect(names(match("MSR"))).toEqual(["MotorSport Ranch (Cresson)", "MSR Houston"]);
    expect(match("VIR Patriot")).toMatchObject({ confidence: "choose" });
    expect(match("Barbar")).toMatchObject({ confidence: "choose", candidates: [{ name: "Barber Motorsports Park" }] });
  });

  it("keeps anything else as typed", () => {
    for (const t of ["Club test", "Raceway", "Park", "Karting place", ""]) expect(match(t), t).toEqual({ confidence: "none", candidates: [] });
  });

  it("prefers the driver's own tracks, by name and by catalog identity", () => {
    const own = [{ id: 7, name: "Club Test", catalog_id: null }, { id: 8, name: "Home track", catalog_id: byName(VIR).id }];
    expect(match("club test", own)).toEqual({ confidence: "exact", candidates: [{ source: "own", id: 7, name: "Club Test" }] });
    expect(match("VIR Full", own)).toEqual({ confidence: "exact", candidates: [{ source: "own", id: 8, name: "Home track" }] });
    expect(match("VIR", own).candidates[0]).toEqual({ source: "own", id: 8, name: "Home track" });
  });
});

describe("the rest of a line", () => {
  it("reads conditions into the event's four words, or not at all", () => {
    expect(["Dry", "wet", "Rain am, dry pm", "Damp", "mixed", "Sunny", "Snow", ""].map(parseConditions)).toEqual(["dry", "wet", "mixed", "damp", "mixed", "dry", null, null]);
  });
  it("reads a temperature by its own unit, the heading's, then the driver's", () => {
    expect(parseTemp("78", "Temp", "imperial")).toBe(78);
    expect(parseTemp("25", "Temp", "metric")).toBe(77);
    expect(parseTemp("25\u00b0C", "Temp", "imperial")).toBe(77);
    expect(parseTemp("78", "temp_f", "metric")).toBe(78);
    expect(parseTemp("hot", "Temp", "imperial")).toBeNull();
    expect(parseTemp("400", "Temp", "imperial")).toBeNull();
  });
  it("reads money", () => {
    expect(["$1,234.50", "625", "$ 80", "12.345", "free", "-5", "1.234,5"].map(parseMoney)).toEqual([123450, 62500, 8000, 1235, null, null, null]);
  });
});

describe("planImport", () => {
  // The shapes hand-kept lists share, in one invented list: a name and a
  // number above the headings, a blank line under them, totals to the right,
  // ranges beside a days column, no-data cells, a missing year, a month with
  // no day, a typo, short names, a bare venue, laps with no heading, no car.
  const LIST = [
    "Pat Example\tCar: a blue one\t\t\t\t\t\t\t",
    "Member 00000\t\t\t\t\t\t\t\t",
    "Dates\tDays\tTrack\tClub\tBest Time\tInstructor\t\t\tTotal days",
    "\t\t\t\t\t\t\t\t",
    "Jun 2023\t2\tVIR Full\tSome Club\t2:20.5\tSam\t\t\t2",
    "Sep 9-10 2023\t2\tSummit Point\tSome Club\tN/A\t\t\t\t4",
    "Mar 16-17 2024\t1\tVIR Full\tSome Club\t2:15.1\t\t2:16.0\t2:15.1\t5",
    "May 4-5\t2\tCOTA\tOther Club\t2:41:20\t\t\t\t7",
    "Jun 8-9 2024\t3\tCMP\tOther Club\tNo data\t\t\t\t10",
    "Sep 3-4 20244\t2\tClub test\tOther Club\t1:10.0\t\t\t\t12",
    "Oct 5 2024\t1\tVIR Full\tSome Club\t2:12.9\t\t2:14.2\t2:12.9\t13",
  ].join("\n");

  it("reads a list kept by hand, and asks about what it isn't sure of", () => {
    const p = plan(LIST);
    expect(p.headings).toBe(3);
    expect(p.above).toBe(2);
    expect(p.columns.map((c) => c.field)).toEqual(["start", "days", "track", "club", "best", "note", "skip", "skip", "skip"]);
    expect(p.carColumn).toBe(false);
    const says = p.lines.map((l) => [l.line, l.state, l.asks.map((a) => `${a.kind}:${a.why}`).join(" ")]);
    expect(says).toEqual([
      [5, "check", "date:month"],
      [6, "check", "track:choose"],
      [7, "ready", ""],
      [8, "check", "date:year best:format"],
      [9, "check", "days:range"],
      [10, "check", "date:unclear"],
      [11, "ready", ""],
    ]);
    // The lines above and below leave one year for May 4-5.
    expect(p.lines[3].asks[0].suggest).toEqual({ start: "2024-05-04", days: 2, range: true });
    // One day driven of a weekend is the driver's own count.
    expect(p.lines[2]).toMatchObject({ start: "2024-03-16", days: 1, best_ms: 135100 });
    expect(p.counts).toEqual({ ready: 2, check: 5, duplicate: 0, skipped: 0, ticked: 2 });
    // Each name once, however many lines have it.
    expect(p.tracks.map((t) => [t.text, t.confidence, t.name, t.known, t.lines])).toEqual([
      ["VIR Full", "exact", VIR, "catalog", 3],
      ["Summit Point", "choose", null, null, 1],
      ["COTA", "exact", "Circuit of the Americas", "catalog", 1],
      ["CMP", "exact", "Carolina Motorsports Park", "catalog", 1],
      ["Club test", "none", "Club test", "new", 1],
    ]);
  });

  it("takes the driver's answers, and every line can go", () => {
    const p = plan(LIST, {
      car: "2019 Mazda MX-5 Miata",
      all: { month: true, year: true, format: true },
      tracks: { [trackKey("Summit Point")]: { name: "Summit Point (Main Circuit)" } },
      lines: { 9: { days: 2 }, 10: { start: "2024-09-03" } },
    });
    expect(p.counts).toMatchObject({ ready: 7, check: 0, ticked: 7 });
    const { key, events } = importBody(p, "k");
    expect(key).toBe("k");
    expect(events[0]).toEqual({
      line: 5, start_date: "2023-06-01", days: 2, track_name: VIR, club: "Some Club", car: "2019 Mazda MX-5 Miata",
      best_time_ms: 140500, notes: "Instructor: Sam\nDate approximate: Jun 2023",
    });
    expect(events[3]).toMatchObject({ start_date: "2024-05-04", days: 2, best_time_ms: 161200 });
    expect(events[1]).not.toHaveProperty("best_time_ms");
    // Nothing from above the headings, or from a column left out, is in the body.
    expect(JSON.stringify(events)).not.toMatch(/Pat|00000|blue|2:16/);
  });

  it("asks once which way round the dates are, and settles every line with it", () => {
    const text = "Date\tTrack\n3/4/2024\tCOTA\n5/6/2024\tCOTA";
    const p = plan(text);
    expect(p.dateOrder).toEqual({ dayFirst: null, settled: false, ask: true });
    expect(p.counts).toMatchObject({ ready: 0, check: 2 });
    expect(live(plan(text, { dayFirst: true })).map((l) => l.start)).toEqual(["2024-04-03", "2024-06-05"]);
    expect(live(plan(text, { dayFirst: false })).map((l) => l.start)).toEqual(["2024-03-04", "2024-05-06"]);
    // A column that says so itself is never asked about.
    expect(plan(`${text}\n6/15/2024\tCOTA`).dateOrder).toEqual({ dayFirst: false, settled: true, ask: false });
  });

  it("dates the lines under a line that is only a year", () => {
    const p = plan("Date\tTrack\n2023\t\nMay 6-7\tCOTA\n2024\t\nMay 4\tCOTA");
    expect(p.lines.map((l) => [l.state, l.reason ?? l.start])).toEqual([["skipped", "year"], ["ready", "2023-05-06"], ["skipped", "year"], ["ready", "2024-05-04"]]);
  });

  it("offers a year only when the list leaves exactly one", () => {
    const suggest = (text) => live(plan(`Date\tTrack\n${text}`)).find((l) => l.asks.length)?.asks[0].suggest?.start ?? null;
    expect(suggest("Mar 1 2024\tCOTA\nMay 4\tCOTA\nJun 1 2024\tCOTA")).toBe("2024-05-04");
    // Newest first is as good as oldest first.
    expect(suggest("Jun 1 2024\tCOTA\nMay 4\tCOTA\nMar 1 2024\tCOTA")).toBe("2024-05-04");
    expect(suggest("Mar 1 2022\tCOTA\nMay 4\tCOTA\nJun 1 2024\tCOTA")).toBeNull();
    expect(suggest("Mar 1 2024\tCOTA\nMay 4\tCOTA")).toBeNull();
  });

  it("reads a start and an end column, and says when they don't fit", () => {
    const p = plan("Start\tEnd\tTrack\n2024-06-08\t2024-06-09\tCOTA\n2024-06-08\t\tCOTA\n2024-06-08\t2024-06-01\tCOTA");
    expect(p.lines.map((l) => [l.state, l.days])).toEqual([["ready", 2], ["ready", 1], ["check", 1]]);
  });

  it("keeps a days column to the event form's limits", () => {
    const p = plan("Date\tDays\tTrack\n2024-06-08\t0.5\tCOTA\n2024-06-15\t3\tCOTA\n2024-07-08\t15\tCOTA\n2024-08-08\ttwo\tCOTA\n2024-09-08\t0\tCOTA");
    expect(p.lines.map((l) => [l.state, l.days])).toEqual([["ready", 0.5], ["ready", 3], ["check", 1], ["check", 1], ["check", 1]]);
  });

  it("unticks a line whose days overlap an event at the same track, and only then", () => {
    const events = [{ id: 5, track_name: VIR, start_date: "2024-06-08", days: 2 }];
    const tracks = [{ id: 1, name: VIR, catalog_id: byName(VIR).id }];
    const text = "Date\tTrack\n2024-06-09\tVIR Full\n2024-06-10\tVIR Full\n2024-06-08\tCOTA";
    const p = plan(text, {}, { events, tracks });
    expect(p.lines.map((l) => [l.state, l.ticked])).toEqual([["duplicate", false], ["ready", true], ["ready", true]]);
    expect(p.lines[0].existing).toEqual({ id: 5, start_date: "2024-06-08", days: 2 });
    expect(importBody(p, "k").events).toHaveLength(2);
    expect(importBody(plan(text, { lines: { 2: { ticked: true } } }, { events, tracks }), "k").events).toHaveLength(3);
  });

  it("marks two lines with the same track and dates, and keeps both", () => {
    const p = plan("Date\tTrack\n2024-06-08\tCOTA\n2024-06-08\tCircuit of the Americas");
    expect(p.lines.map((l) => [l.state, l.ticked, l.twin])).toEqual([["ready", true, undefined], ["ready", true, 2]]);
  });

  it("adds a future day as upcoming, without a best lap", () => {
    const [l] = plan("Date\tTrack\tBest\n2027-06-08\tCOTA\t2:30.0").lines;
    expect(l).toMatchObject({ state: "ready", upcoming: true, bestDropped: true, best_ms: null });
    expect(l.event).not.toHaveProperty("best_time_ms");
  });

  it("asks for a line's missing date or track, and names a line with neither", () => {
    const p = plan("Date\tTrack\tNotes\n\tCOTA\tx\n2024-06-08\t\tx\n\t\tTotal: 12 days");
    expect(p.lines.map((l) => [l.state, l.reason ?? l.asks[0].kind])).toEqual([["check", "date"], ["check", "track"], ["skipped", "nothing"]]);
  });

  it("puts what doesn't fit a field in the notes instead of dropping it", () => {
    const [l] = plan("Date\tTrack\tWeather\tTemp\tEntry\tNotes\n2024-06-08\tCOTA\tSnow\thot\tfree\tFun day").lines;
    expect(l.event).toEqual({ line: 2, start_date: "2024-06-08", days: 1, track_name: "Circuit of the Americas", notes: "Fun day\nConditions: Snow\nTemperature: hot\nEntry: free" });
  });

  it("adds money across columns of one kind", () => {
    const [l] = plan("Date\tTrack\tTravel\tHotel\n2024-06-08\tCOTA\t$100\t$250.50").lines;
    expect(l.event.cost_travel_cents).toBe(35050);
  });

  it("lets the driver say what a column is", () => {
    const text = "Date\tTrack\tInstructor\n2024-06-08\tCOTA\tSam";
    expect(plan(text, { columns: { 2: "skip" } }).lines[0].event).not.toHaveProperty("notes");
    expect(plan(text, { columns: { 2: "club" } }).lines[0].event.club).toBe("Sam");
  });

  it("sends a track's own spelling, however the list wrote it", () => {
    const tracks = [{ id: 1, name: "Club-Test", catalog_id: null }];
    expect(plan("Date\tTrack\n2024-06-08\tclub test", {}, { tracks }).lines[0].event.track_name).toBe("Club-Test");
  });

  it("reads our own events.csv back with nothing to change", () => {
    const base = {
      track_id: 1, vehicle_id: null, checklist: null, track_hours: null, updated_at: 0, ambient_lo_c: null, ambient_hi_c: null, elevation_m: null,
      lap_best_ms: null, lap_count: 0, session_count: 0, consistency: null, hours: 2.5,
    };
    const csv = eventsCsv([
      { ...base, id: 9, start_date: "2024-06-08", days: 2, track_name: VIR, club: "Some Club", run_group: "Blue", car: "2019 Mazda MX-5 Miata", conditions: "wet", temp_f: 61,
        best_time_ms: 140500, best_ms: 140500, notes: '=not a formula\nSecond line, with a "quote"', cost_entry_cents: 45000, cost_fuel_cents: 9050, cost_travel_cents: null, cost_misc_cents: 0, cost_cents: 54050 },
      { ...base, id: 3, start_date: "2023-03-04", days: 1, track_name: "Club test", club: null, run_group: null, car: null, conditions: null, temp_f: null,
        best_time_ms: null, best_ms: null, notes: null, cost_entry_cents: null, cost_fuel_cents: null, cost_travel_cents: null, cost_misc_cents: null, cost_cents: null },
    ], TODAY);
    const p = plan(csv, {}, { units: "metric" });
    expect(p.columns.filter((c) => c.field === "note")).toEqual([]);
    expect(importBody(p, "k").events).toEqual([
      { line: 2, start_date: "2024-06-08", days: 2, track_name: VIR, club: "Some Club", run_group: "Blue", car: "2019 Mazda MX-5 Miata", best_time_ms: 140500, conditions: "wet", temp_f: 61,
        notes: '=not a formula\nSecond line, with a "quote"', cost_entry_cents: 45000, cost_fuel_cents: 9050, cost_misc_cents: 0 },
      { line: 3, start_date: "2023-03-04", days: 1, track_name: "Club test" },
    ]);
  });

  it("names every line it was given", () => {
    const rows = readTable(LIST);
    const p = planImport(rows, {}, book());
    const filled = rows.slice(p.headings).filter((r) => r.some((c) => c !== "")).length;
    expect(p.lines).toHaveLength(filled);
  });
});

describe("the server's rules", () => {
  it("have the same limits as the reading", () => {
    expect([MAX_IMPORT_EVENTS, MIN_DAYS, MAX_DAYS, MIN_BEST_MS, MAX_BEST_MS]).toEqual([
      server.MAX_IMPORT_EVENTS, server.MIN_IMPORT_DAYS, server.MAX_IMPORT_DAYS, server.MIN_IMPORT_BEST_MS, server.MAX_IMPORT_BEST_MS,
    ]);
  });

  it("take what the reading sends", () => {
    const body = importBody(plan("Date\tTrack\tBest\tNotes\tEntry\tTemp\tWeather\n2024-06-08\tCOTA\t2:30.1\thi\t$100\t70\twet"), "0123-4567-89ab");
    expect(server.parseImport(body)).toMatchObject({ key: "0123-4567-89ab", rows: [{ start_date: "2024-06-08", best_time_ms: 150100, cost_entry_cents: 10000, temp_f: 70, conditions: "wet", club: null }] });
  });
});
