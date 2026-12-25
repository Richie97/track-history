import { describe, expect, it } from "vitest";
import { planImport, readTable } from "../../public/js/import/history.js";
import {
  OTHER_SPREADSHEET,
  addButtonText,
  bulkHtml,
  candidateLabels,
  clearHistoryDraft,
  columnsHtml,
  countsText,
  dateOrderHtml,
  fileText,
  importedText,
  leftBehindText,
  localeDayFirst,
  pickColumn,
  readHistoryDraft,
  reviewHtml,
  undoQuestion,
  undoneText,
} from "../../public/js/import/history-ui.js";

// Every list here is invented. Never commit a real driver's.
const catalog = [
  { id: 1, name: "Summit Point Motorsports Park (Main)" },
  { id: 2, name: "Summit Point Motorsports Park (Shenandoah)" },
  { id: 3, name: "Barber Motorsports Park" },
];
const logbook = { tracks: [], events: [], catalog, today: "2026-06-01", units: "imperial" };
const plan = (text, choices = {}, book = logbook) => {
  const rows = readTable(text);
  return { rows, plan: planImport(rows, choices, book) };
};
const draw = (text, choices = {}, book = logbook) => {
  const p = plan(text, choices, book);
  return reviewHtml(p.plan, p.rows, { choices, open: new Set(), openTracks: new Set(), columnsOpen: false, preferDayFirst: false });
};
const bytes = (s) => new TextEncoder().encode(s);

describe("fileText", () => {
  it("meets a workbook with what to do instead, even one renamed .csv", () => {
    for (const name of ["days.xlsx", "Days.NUMBERS", "days.ods", "days.xls"]) expect(fileText(name, bytes("x")).error).toBe(OTHER_SPREADSHEET);
    expect(fileText("days.csv", new Uint8Array([0x50, 0x4b, 3, 4])).error).toBe(OTHER_SPREADSHEET);
  });
  it("reads UTF-8, and what Excel saves instead", () => {
    expect(fileText("a.csv", bytes("Nürburgring")).text).toBe("Nürburgring");
    expect(fileText("a.csv", new Uint8Array([0x4e, 0xfc, 0x72])).text).toBe("Nür");
    expect(fileText("a.txt", new Uint8Array([0xff, 0xfe, 0x44, 0, 0x61, 0])).text).toBe("Da");
  });
  it("refuses what isn't text", () => {
    expect(fileText("a.csv", new Uint8Array([1, 0, 2, 0, 3])).error).toContain("Paste the cells");
  });
});

describe("the draft", () => {
  const store = (initial) => {
    const m = new Map(Object.entries(initial));
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
  };
  it("is only ever its own driver's, and goes when cleared", () => {
    const s = store({ "te-import-history": JSON.stringify({ user: 7, text: "Date,Track", choices: {}, key: "k" }) });
    expect(readHistoryDraft(7, s).key).toBe("k");
    expect(readHistoryDraft(8, s)).toBeNull();
    clearHistoryDraft(s);
    expect(readHistoryDraft(7, s)).toBeNull();
  });
  it("is nothing where storage is blocked", () => {
    expect(readHistoryDraft(7, { getItem: () => { throw new Error("no"); } })).toBeNull();
  });
});

describe("words", () => {
  it("counts only what is ticked on the button, and says what stays behind", () => {
    const counts = { ready: 42, check: 5, duplicate: 3, skipped: 0, ticked: 42 };
    expect(countsText(counts)).toBe("42 ready · 5 to check · 3 already in your logbook");
    expect(addButtonText(counts)).toBe("Add 42 events");
    expect(addButtonText({ ...counts, ticked: 1 })).toBe("Add 1 event");
    expect(leftBehindText(counts)).toBe("5 lines still to check stay behind.");
    expect(leftBehindText({ ...counts, ticked: 501 })).toContain("At most 500");
  });
  it("says what an undo takes and what stays", () => {
    expect(importedText(42)).toBe("42 events added.");
    expect(undoQuestion({ remaining: 42, kept: 0 })).toBe("Remove 42 events from this import? Anything you changed on them goes too.");
    expect(undoQuestion({ remaining: 3, kept: 2 })).toContain("Remove 1 event from this import? Anything you changed on it goes too. 2 stay");
    expect(undoQuestion({ remaining: 1, kept: 1 })).toContain("Nothing here can be removed.");
    expect(undoneText({ deleted: 40, kept: 2 })).toBe("40 events removed. 2 stayed, because they have sessions or a setup sheet.");
  });
  it("names a venue's layouts alone, and places that differ in full", () => {
    expect(candidateLabels(catalog.slice(0, 2))).toEqual(["Main", "Shenandoah"]);
    expect(candidateLabels(catalog.slice(1))).toEqual(catalog.slice(1).map((c) => c.name));
  });
  it("knows which way round a language writes a date", () => {
    expect(localeDayFirst("en-US")).toBe(false);
    expect(localeDayFirst("en-GB")).toBe(true);
    expect(localeDayFirst("not a locale")).toBe(false);
  });
});

describe("the review", () => {
  it("puts each line under what it needs", () => {
    const html = draw("Date\tTrack\tBest\n2024-06-08\tBarber\t1:45.2\nJun 2023\tBarber\t\n2024-08-01\tSummit Point\t");
    expect(html).toContain("1 ready · 2 to check");
    expect(html).toContain("Use the 1st");
    expect(html).toMatch(/data-pick="Summit Point Motorsports Park \(Main\)"[^>]*>Main</);
    expect(html).toContain("→ Barber Motorsports Park");
    expect(html.indexOf("To check")).toBeLessThan(html.indexOf(">Ready"));
  });
  it("names every line it leaves out, and counts the ones above the headings", () => {
    const html = draw("Member 0000\n\nDate,Track\n2023,\nJun 8,Barber\n,\"\",\n");
    expect(html).toContain("1 line above the headings. Never sent.");
    expect(html).toContain("a year for the lines under it");
    expect(html).not.toContain("Member 0000");
  });
  it("starts a duplicate unticked and shows the event it overlaps", () => {
    const events = [{ id: 9, track_name: "Barber Motorsports Park", start_date: "2024-06-07", days: 2 }];
    const html = draw("Date,Track\n2024-06-08,Barber", {}, { ...logbook, events });
    expect(html).toContain("Already in your logbook");
    expect(html).not.toMatch(/data-tick="2" checked/);
  });
  it("asks once which way round the dates are, the browser's order first", () => {
    const { plan: p } = plan("Date,Track\n3/4/2024,Barber\n5/6/2024,Barber");
    const html = dateOrderHtml(p, true);
    expect(html.indexOf('data-day-first="true"')).toBeLessThan(html.indexOf('data-day-first="false"'));
    expect(html).toContain("3/4/2024");
    expect(dateOrderHtml(plan("Date,Track\n3/14/2024,Barber").plan, true)).toBe("");
  });
  it("offers one press for several lines, and a way back", () => {
    const text = "Date,Track\nJun 2023,Barber\nJul 2023,Barber\n2024-01-05,Barber";
    expect(bulkHtml(plan(text).plan)).toContain("Use the 1st for all 2");
    const taken = plan(text, { all: { month: true } }).plan;
    expect(taken.counts.ready).toBe(3);
    expect(bulkHtml(taken, { month: true })).toContain("data-off");
  });
  it("says where every unread column goes", () => {
    const { plan: p, rows } = plan("Date,Track,Instructor,Consistency\n2024-06-08,Barber,Sam,1.2%");
    const html = columnsHtml(p, rows, false);
    expect(html).toContain("Instructor → notes");
    expect(html).toContain("Consistency → left out (worked out for you)");
  });
  it("opens the columns and says which is missing when there is no track", () => {
    const { plan: p, rows } = plan("Date,Best\n2024-06-08,1:45.2");
    const html = columnsHtml(p, rows, false);
    expect(html).toContain("<details class=\"hist-columns\" open>");
    expect(html).toContain("Choose the column that holds the track.");
  });
  it("takes a field from the column that had it", () => {
    const { plan: p } = plan("Date,Track,Where to\n2024-06-08,Barber,Alabama");
    expect(pickColumn(p, {}, 2, "track")).toEqual({ 2: "track", 1: "skip" });
    expect(pickColumn(p, {}, 2, "notes")).toEqual({ 2: "notes" });
  });
  it("takes a track named for a line that had none", () => {
    const text = "Date,Track\n2024-06-08,\n2024-07-08,Barber";
    expect(plan(text).plan.counts).toMatchObject({ ready: 1, check: 1 });
    const { plan: p } = plan(text, { lines: { 2: { track: "Barber" } } });
    expect(p.lines[0].event.track_name).toBe("Barber Motorsports Park");
  });
  it("escapes what was pasted", () => {
    const html = draw('Date,Track,Notes\n2024-06-08,"<img src=x>",hi\nnonsense,"<b>x</b>",hi');
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<b>x");
  });
});
