// The page that brings in past track days from a spreadsheet (NS-64,
// `#/import/history`): a box to paste into, then one review of every line.
//
// history.js does the reading and decides everything; this draws what
// `planImport` answers and hands the driver's choices back to it. Each choice
// makes the plan again from the pasted text, so the page never holds a second
// idea of what a line says. Nothing leaves the browser before *Add*, and then
// only `importBody`: the events that were kept.
//
// The builders below `// --- drawing` are strings in, string out, so
// test/unit/history-ui.test.js can hold their words without a DOM.

import { api } from "../api.js";
import { esc, fmtDate, fmtMs } from "../format.js";
import {
  FIELDS,
  FIELD_LABELS,
  MAX_BEST_MS,
  MAX_DAYS,
  MAX_IMPORT_EVENTS,
  MIN_BEST_MS,
  MIN_DAYS,
  importBody,
  parseBest,
  parseWhen,
  planImport,
  readTable,
} from "./history.js";

export const HISTORY_TITLE = "Bring in past track days";
export const OTHER_SPREADSHEET = "This page can't open that kind of file. Open it, select the cells, copy, and paste them here.";
export const NOT_RANKED = "Best laps you typed never rank on leaderboards.";
export const SHARED_TOO = "Your share page will show these events too.";
export const CONNECTION_LOST =
  "The connection dropped before an answer came back. Your list is still here. Press Add again: nothing is added twice.";
export const MAX_FILE_BYTES = 2 * 1024 * 1024;

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ---------------------------------------------------------------------------
// The file

/**
 * A chosen file's text, or `{ error }`. A workbook is told by its name or by
 * the zip it is (which also catches one renamed .csv); a text file is UTF-8, or
 * the UTF-16 and Windows-1252 that Excel writes.
 */
export function fileText(name, bytes) {
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const oldExcel = bytes[0] === 0xd0 && bytes[1] === 0xcf;
  if (zip || oldExcel || /\.(xlsx?|xlsm|xlsb|numbers|ods|gsheet)$/i.test(name)) return { error: OTHER_SPREADSHEET };
  if (bytes.length > MAX_FILE_BYTES) return { error: "That file is too big to be a list of track days." };
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return { text: new TextDecoder("utf-16le").decode(bytes) };
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return { text: new TextDecoder("utf-16be").decode(bytes) };
  if (bytes.subarray(0, 4096).includes(0)) return { error: "That file isn't a list this page can read. Paste the cells instead." };
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
  } catch {
    return { text: new TextDecoder("windows-1252").decode(bytes) };
  }
}

// ---------------------------------------------------------------------------
// The draft: this tab's, this driver's, gone on import and on sign-out.

const DRAFT_KEY = "te-import-history";

export function readHistoryDraft(user, store = globalThis.sessionStorage) {
  try {
    const d = JSON.parse(store.getItem(DRAFT_KEY) || "null");
    return d && d.user === user && typeof d.text === "string" && d.text ? d : null;
  } catch {
    return null;
  }
}
function writeDraft(draft, store = globalThis.sessionStorage) {
  try {
    store.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Full or blocked: the page still works, a reload just starts over.
  }
}
export function clearHistoryDraft(store = globalThis.sessionStorage) {
  try {
    store.removeItem(DRAFT_KEY);
  } catch {
    // Nothing was kept, then.
  }
}

// ---------------------------------------------------------------------------
// Choices

// Whether the browser's language writes the day before the month.
export function localeDayFirst(locale) {
  try {
    const parts = new Intl.DateTimeFormat(locale, { day: "numeric", month: "numeric", year: "numeric" }).formatToParts(new Date());
    return parts.findIndex((p) => p.type === "day") < parts.findIndex((p) => p.type === "month");
  } catch {
    return false;
  }
}

// Notes and money may come from several columns; anything else has one, so
// giving a field to a column takes it from the one that had it.
const SHARED_FIELDS = new Set(["note", "skip", "notes", "cost_entry", "cost_fuel", "cost_travel", "cost_misc"]);
export function pickColumn(plan, columns, index, field) {
  const next = { ...columns, [index]: field };
  if (!SHARED_FIELDS.has(field)) {
    for (const c of plan.columns) if (c.index !== index && c.field === field) next[c.index] = "skip";
  }
  return next;
}

// ---------------------------------------------------------------------------
// --- drawing

const inputKey = (k) => ` data-k="${esc(k)}"`;
const btn = (label, data, k, cls = "btn small") => `<button type="button" class="${cls}" ${data}${inputKey(k)}>${label}</button>`;

export function countsText(counts) {
  const parts = [`${counts.ready} ready`];
  if (counts.check) parts.push(`${counts.check} to check`);
  if (counts.duplicate) parts.push(`${counts.duplicate} already in your logbook`);
  return parts.join(" · ");
}

export function addButtonText(counts) {
  return counts.ticked ? `Add ${plural(counts.ticked, "event")}` : "Add events";
}

// What pressing the button leaves behind, said beside it.
export function leftBehindText(counts) {
  if (counts.ticked > MAX_IMPORT_EVENTS) return `At most ${MAX_IMPORT_EVENTS} events go in at once. Untick some, then bring in the rest.`;
  if (!counts.check) return "";
  return `${plural(counts.check, "line")} still to check ${counts.check === 1 ? "stays" : "stay"} behind.`;
}

const lineDates = (l) => {
  const days = Number(l.days);
  return `${fmtDate(l.start)}${days === 1 ? "" : ` · ${days} days`}`;
};

export const importedText = (n) => `${plural(n, "event")} added.`;
export const undoneText = ({ deleted, kept }) =>
  `${plural(deleted, "event")} removed.${kept ? ` ${kept} stayed, because ${kept === 1 ? "it has" : "they have"} sessions or a setup sheet.` : ""}`;
export function undoQuestion({ remaining, kept }) {
  const going = remaining - kept;
  const stay = kept ? ` ${kept} ${kept === 1 ? "stays, because it has" : "stay, because they have"} sessions or a setup sheet.` : "";
  if (!going) return `Nothing here can be removed.${stay} Forget this import anyway?`;
  return `Remove ${plural(going, "event")} from this import? Anything you changed on ${going === 1 ? "it" : "them"} goes too.${stay}`;
}

// A venue's layouts, or whole names where the places differ.
export function candidateLabels(candidates) {
  const split = candidates.map((c) => /^(.*?)\s*\(([^)]+)\)$/.exec(c.name));
  const oneVenue = candidates.length > 1 && split.every((m) => m && m[1] === split[0][1]);
  return candidates.map((c, i) => (oneVenue ? split[i][2] : c.name));
}

const MAX_CANDIDATES = 8;
export function trackRowHtml(t, open) {
  const k = `track-${t.key}`;
  const attr = `data-track="${esc(t.key)}"`;
  const lines = `<span class="hint-inline">${plural(t.lines, "line")}</span>`;
  const picker = `<div class="combo hist-track-pick">
      <input ${attr} data-track-name autocomplete="off" role="combobox" aria-expanded="false" aria-autocomplete="list"
        aria-controls="hist-list-${esc(t.key.replace(/ /g, "-"))}" aria-label="Track for ${esc(t.text)}"
        value="${esc(t.name ?? "")}" placeholder="Search tracks, or type a name"${inputKey(`${k}-name`)}>
      <div class="combo-list" id="hist-list-${esc(t.key.replace(/ /g, "-"))}" role="listbox" hidden></div>
    </div>`;
  if (t.name == null) {
    const labels = candidateLabels(t.candidates);
    return `<li class="hist-track ask">
      <span class="hist-from">${esc(t.text)} ${lines}</span>
      <div class="hist-answers"><span class="hist-why">Which one?</span>
        ${t.candidates.slice(0, MAX_CANDIDATES).map((c, i) => btn(esc(labels[i]), `${attr} data-pick="${esc(c.name)}"`, `${k}-${i}`)).join("")}
        ${btn("Keep as typed", `${attr} data-pick="${esc(t.text)}"`, `${k}-keep`, "btn small ghost")}
        ${open ? "" : btn("Another track", `${attr} data-track-open`, `${k}-open`, "btn small ghost")}
      </div>
      ${open ? picker : ""}
    </li>`;
  }
  const state = t.known === "new" ? `<span class="hist-tag">new track</span>` : `<span class="hist-ok" aria-label="matched">✓</span>`;
  const same = t.name === t.text;
  return `<li class="hist-track">
    <span class="hist-from">${esc(t.text)} ${lines}</span>
    <span class="hist-to">${same ? "kept as typed" : `→ ${esc(t.name)}`} ${state}</span>
    ${open ? picker : btn("Change", `${attr} data-track-open aria-label="Change the track for ${esc(t.text)}"`, `${k}-open`, "btn small ghost")}
  </li>`;
}

const REASONS = {
  computed: "worked out for you",
  laps: "lap times aren't brought in",
  "no-heading": "no heading",
  empty: "empty",
};
const columnName = (c) => c.heading || `Column ${c.index + 1}`;
const columnUse = (c) =>
  c.field === "skip" ? `left out${c.reason && c.reason !== "no-heading" ? ` (${REASONS[c.reason]})` : ""}` : c.field === "note" ? "notes" : FIELD_LABELS[c.field];

export function columnsHtml(plan, rows, open) {
  const body = rows.slice(plan.headings ?? 0);
  const sample = (i) => body.map((r) => r[i] ?? "").find((c) => c !== "") ?? "";
  const shown = plan.columns.filter((c) => c.reason !== "empty" || c.heading);
  // What a driver has to know without opening it: where anything went that
  // isn't its own heading's field.
  const moved = shown.filter((c) => c.field === "note" || c.field === "skip").map((c) => `${esc(columnName(c))} → ${columnUse(c)}`);
  const missing = ["start", "track"].filter((f) => !plan.columns.some((c) => c.field === f));
  const guessed = plan.columns.some((c) => c.guessed);
  const options = (c) =>
    [...FIELDS, ["note", "Keep in the notes"], ["skip", "Leave out"]]
      .map(([v, label]) => `<option value="${v}"${c.field === v ? " selected" : ""}>${esc(label)}</option>`)
      .join("");
  return `<details class="hist-columns"${open || missing.length || guessed ? " open" : ""}>
    <summary>Columns <span class="hint-inline">${moved.length ? moved.join(" · ") : "all used"}</span></summary>
    ${missing.length ? `<div class="error-banner">Choose the column that holds the ${missing.map((f) => (f === "start" ? "date" : "track")).join(" and the one that holds the ")}.</div>` : ""}
    ${plan.headings == null ? `<div class="hint">There were no headings we know, so ${guessed ? "these are guesses" : "say what each column is"}.</div>` : ""}
    <div class="hist-cols">
      ${shown
        .map(
          (c) => `<label class="hist-col"><span>${esc(columnName(c))}<span class="hint-inline">${esc(sample(c.index).slice(0, 40))}</span></span>
          <select data-column="${c.index}"${inputKey(`col-${c.index}`)}>${options(c)}</select></label>`
        )
        .join("")}
    </div>
  </details>`;
}

export function dateOrderHtml(plan, preferDayFirst) {
  if (!plan.dateOrder.ask) return "";
  const example = plan.lines.map((l) => l.whenText).find((t) => t && parseWhen(t, {}).ask === "order") ?? "3/4";
  const picked = plan.dateOrder.dayFirst;
  const option = (dayFirst) => {
    const w = parseWhen(example, { dayFirst });
    const iso = w.start ?? (w.month ? `2024-${String(w.month).padStart(2, "0")}-${String(w.day).padStart(2, "0")}` : null);
    const [, m, d] = iso ? iso.split("-").map(Number) : [];
    const label = iso
      ? new Date(2024, m - 1, d).toLocaleDateString(undefined, { month: "long", day: "numeric" })
      : dayFirst ? "Day first" : "Month first";
    return btn(esc(label), `data-day-first="${dayFirst}" aria-pressed="${picked === dayFirst}"`, `order-${dayFirst}`, `btn small${picked === dayFirst ? " primary" : ""}`);
  };
  const order = preferDayFirst ? [true, false] : [false, true];
  return `<div class="hist-question"><span>What day is <strong>${esc(example)}</strong>? The answer goes for every line.</span>
    <div class="btn-row">${order.map(option).join("")}</div></div>`;
}

// Answers that can settle several lines at once.
export function bulkHtml(plan, all = {}) {
  const asks = plan.lines.filter((l) => l.state === "check").flatMap((l) => l.asks);
  const n = {
    month: asks.filter((a) => a.kind === "date" && a.why === "month").length,
    year: asks.filter((a) => a.kind === "date" && a.why === "year" && a.suggest).length,
    format: asks.filter((a) => a.kind === "best" && a.why === "format").length,
  };
  const label = {
    month: `Use the 1st for all ${n.month}`,
    year: `Use the suggested year for all ${n.year}`,
    format: `Use the suggested time for all ${n.format}`,
  };
  const taken = { month: "Dates with no day use the 1st.", year: "Missing years are filled in from the lines around them.", format: "Times like 2:01:24 are read as 2:01.24." };
  const offers = Object.keys(n).filter((k) => !all[k] && n[k] > 1);
  const done = Object.keys(n).filter((k) => all[k]);
  if (!offers.length && !done.length) return "";
  return `<div class="btn-row hist-bulk">
    ${offers.map((k) => btn(label[k], `data-all="${k}"`, `all-${k}`)).join("")}
    ${done.map((k) => `<span class="hint">${taken[k]} ${btn("Change", `data-all="${k}" data-off aria-label="Change: ${esc(taken[k])}"`, `all-${k}`, "btn small ghost")}</span>`).join("")}
  </div>`;
}

const DATE_WHY = {
  month: "no day",
  year: "no year",
  order: "day or month first?",
  unclear: "can't read the date",
  empty: "no date",
};

const dateInput = (l, value = "") =>
  `<label class="hist-input">Date <input type="date" data-line="${l.line}" data-set="start" value="${esc(value)}"${inputKey(`l${l.line}-start`)}></label>`;
const daysInput = (l, value = "") =>
  `<label class="hist-input">Days <input type="number" min="${MIN_DAYS}" max="${MAX_DAYS}" step="0.5" inputmode="decimal" data-line="${l.line}" data-set="days" value="${esc(value)}"${inputKey(`l${l.line}-days`)}></label>`;
const bestInput = (l, value = "") =>
  `<label class="hist-input">Best lap <input data-line="${l.line}" data-set="best" placeholder="2:01.24" autocomplete="off" inputmode="decimal" value="${esc(value)}"${inputKey(`l${l.line}-best`)}></label>`;

function askHtml(l, a) {
  const line = `data-line="${l.line}"`;
  const k = `l${l.line}`;
  const why = (s) => `<span class="hist-why">${esc(s)}</span>`;
  if (a.kind === "date") {
    if (a.why === "order") return `${why(DATE_WHY.order)}${dateInput(l)}`;
    const take = !a.suggest
      ? ""
      : a.why === "month"
      ? btn("Use the 1st", `${line} data-start="${a.suggest.start}"`, `${k}-take`)
      : btn(`Yes, ${a.suggest.start.slice(0, 4)}`, `${line} data-start="${a.suggest.start}"`, `${k}-take`);
    return `${why(a.suggest && a.why === "year" ? `${a.suggest.start.slice(0, 4)}?` : DATE_WHY[a.why])}${take}${dateInput(l)}`;
  }
  if (a.kind === "days") {
    const text = a.why === "range" ? `${a.text} days is more than those dates hold` : `can't read ${a.text} as days`;
    return `${why(text)}${btn(`Use ${plural(a.suggest, "day")}`, `${line} data-days="${a.suggest}"`, `${k}-days-take`)}${daysInput(l)}`;
  }
  if (a.kind === "track") {
    if (a.why === "choose") return why("choose its track above");
    return `${why("no track")}<label class="hist-input">Track <input ${line} data-set="track" autocomplete="off"${inputKey(`${k}-track`)}></label>`;
  }
  const text = a.why === "format" ? `${a.text} is ${fmtMs(a.suggest)}?` : a.why === "range" ? `${a.text} isn't a lap time` : `can't read ${a.text}`;
  return `${why(text)}${a.why === "format" ? btn(`Yes, ${fmtMs(a.suggest)}`, `${line} data-best="${a.suggest}"`, `${k}-best-take`) : ""}${btn("No time", `${line} data-best=""`, `${k}-best-none`)}${bestInput(l)}`;
}

const NOTED = { month: "date approximate" };
export function lineHtml(l, { editing = false } = {}) {
  const where = l.track?.name ?? l.trackText;
  if (l.state === "check") {
    return `<li class="hist-line check">
      <span class="hist-n">line ${l.line}</span>
      <span class="hist-when">${esc(l.whenText || "no date")}</span>
      <span class="hist-where">${esc(where || "no track")}</span>
      <span class="hist-best">${l.asks.some((a) => a.kind === "best") ? esc(l.asks.find((a) => a.kind === "best").text) : l.best_ms == null ? "" : fmtMs(l.best_ms)}</span>
      <div class="hist-asks">${l.asks.map((a) => `<div class="hist-answers">${askHtml(l, a)}</div>`).join("")}</div>
    </li>`;
  }
  const tags = [
    l.when.ask === "month" ? NOTED.month : "",
    l.when.ask === "year" ? `was “${l.whenText}”` : "",
    l.upcoming ? "coming up" : "",
    l.bestDropped ? "best lap left out: it hasn't happened yet" : "",
    l.twin ? `same dates as line ${l.twin}` : "",
    l.existing ? `you have ${fmtDate(l.existing.start_date)}` : "",
  ].filter(Boolean);
  return `<li class="hist-line${l.ticked ? "" : " off"}">
    <label class="hist-tick"><input type="checkbox" data-tick="${l.line}"${l.ticked ? " checked" : ""}
      aria-label="Add line ${l.line}: ${esc(where)}, ${esc(lineDates(l))}"${inputKey(`tick-${l.line}`)}></label>
    <span class="hist-when">${esc(lineDates(l))}</span>
    <span class="hist-where">${esc(where)}</span>
    <span class="hist-best">${l.best_ms == null ? "" : fmtMs(l.best_ms)}</span>
    ${editing ? "" : btn("Edit", `data-edit="${l.line}" aria-label="Edit line ${l.line}"`, `edit-${l.line}`, "btn small ghost hist-edit")}
    ${tags.length ? `<span class="hist-tags">${tags.map((t) => `<span class="hist-tag">${esc(t)}</span>`).join(" ")}</span>` : ""}
    ${editing ? `<div class="hist-asks"><div class="hist-answers">${dateInput(l, l.start)}${daysInput(l, l.days)}${bestInput(l, l.best_ms == null ? "" : fmtMs(l.best_ms))}${btn("Done", `data-edit="${l.line}"`, `edit-${l.line}`)}</div></div>` : ""}
  </li>`;
}

// Every line that isn't an event, by number and in its own words.
export function leftOutHtml(plan) {
  const skipped = plan.lines.filter((l) => l.state === "skipped");
  if (!skipped.length && !plan.above) return "";
  const why = { year: "a year for the lines under it", nothing: "no date and no track" };
  return `<details class="hist-left"><summary>Left out <span class="hint-inline">${plural(skipped.length + plan.above, "line")}</span></summary>
    <ul class="hist-lines">
      ${plan.above ? `<li class="hist-skip">${plural(plan.above, "line")} above the headings. Never sent.</li>` : ""}
      ${skipped.map((l) => `<li class="hist-skip"><span class="hist-n">line ${l.line}</span> ${esc(l.row.filter(Boolean).join(" · ").slice(0, 120))} <span class="hint-inline">${why[l.reason]}</span></li>`).join("")}
    </ul></details>`;
}

const section = (title, lines, open, note = "") =>
  lines.length
    ? `<section><h2>${title} <span class="hint-inline">${lines.length}</span></h2>${note}
      <ul class="hist-lines">${lines.map((l) => lineHtml(l, { editing: open.has(l.line) })).join("")}</ul></section>`
    : "";

export function reviewHtml(plan, rows, { choices, open, openTracks, columnsOpen, preferDayFirst }) {
  const by = (state) => plan.lines.filter((l) => l.state === state);
  const live = plan.lines.some((l) => l.state !== "skipped");
  return `
    <div class="hist-counts" id="hist-counts" role="status" tabindex="-1">${countsText(plan.counts)}</div>
    ${live ? "" : `<div class="error-banner">No track days found in that. Each line needs a date and a track.</div>`}
    <div class="panel hist-setup">
      ${plan.tracks.length ? `<h3>Tracks</h3><ul class="hist-tracks">${[...plan.tracks].sort((a, b) => (a.name == null ? 0 : 1) - (b.name == null ? 0 : 1)).map((t) => trackRowHtml(t, openTracks.has(t.key))).join("")}</ul>` : ""}
      ${plan.carColumn ? "" : `<div class="field hist-car"><label for="hist-car">Car for all of these (optional)</label>
        <div class="combo"><input id="hist-car" autocomplete="off" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="hist-car-list"
          value="${esc(choices.car ?? "")}"${inputKey("car")}><div class="combo-list" id="hist-car-list" role="listbox" hidden></div></div></div>`}
      ${dateOrderHtml(plan, preferDayFirst)}
      ${columnsHtml(plan, rows, columnsOpen)}
    </div>
    ${bulkHtml(plan, choices.all)}
    ${section("To check", by("check"), open)}
    ${section("Ready", by("ready"), open)}
    ${section("Already in your logbook", by("duplicate"), open, `<div class="hint">Their dates overlap an event you have at the same track. Tick one to add it anyway.</div>`)}
    ${leftOutHtml(plan)}`;
}

// ---------------------------------------------------------------------------
// The page

export const pasteHtml = () => `
  <div class="hint" style="margin:-4px 0 12px">One line for each event, with at least a date and a track. Headings help, and best laps, clubs, cars and notes come along. Nothing is saved until you've checked it.</div>
  <div class="field">
    <label for="hist-paste">Select the cells in Google Sheets, Excel or Numbers, copy, and paste them here</label>
    <textarea id="hist-paste" class="hist-paste" rows="10" spellcheck="false" placeholder="Date	Track	Best"></textarea>
  </div>
  <div class="btn-row">
    <button type="button" class="btn primary" id="hist-read">Check the list</button>
    <button type="button" class="btn" id="hist-file-btn">Choose a .csv file</button>
    <input type="file" id="hist-file" accept=".csv,.tsv,.txt,.xlsx,.xls,.numbers,.ods,text/csv,text/tab-separated-values,text/plain" hidden>
  </div>
  <div id="hist-error" role="alert"></div>`;

/**
 * Draws the page into `box`. ctx:
 *   user       the driver's id: a draft is only ever its own driver's
 *   logbook    planImport's
 *   cars       the garage's names, for *Car for all of these*
 *   shared     whether the driver has a share page
 *   bindCombo  app.js's combobox
 *   onDone     ({ id, event_count }) once they are added
 */
export function bindHistoryImport(box, ctx) {
  const draft = readHistoryDraft(ctx.user);
  let s = null;
  const start = (text, choices = {}, key = crypto.randomUUID()) => {
    s = { text, rows: readTable(text), choices, key, open: new Set(), openTracks: new Set(), columnsOpen: false };
    keep();
    drawReview();
  };
  const keep = () => writeDraft({ user: ctx.user, text: s.text, choices: s.choices, key: s.key });

  function drawPaste(text = "") {
    box.innerHTML = pasteHtml();
    const area = box.querySelector("#hist-paste");
    const error = (msg) => (box.querySelector("#hist-error").innerHTML = msg ? `<div class="error-banner">${esc(msg)}</div>` : "");
    area.value = text;
    const read = () => {
      if (!area.value.trim()) return error("Paste your list first.");
      start(area.value);
    };
    box.querySelector("#hist-read").onclick = read;
    // A paste into an empty box is the whole list, so go straight to the check.
    area.addEventListener("paste", () => {
      if (!area.value.trim()) setTimeout(() => area.isConnected && area.value.includes("\n") && read());
    });
    const file = box.querySelector("#hist-file");
    box.querySelector("#hist-file-btn").onclick = () => file.click();
    const take = async (f) => {
      if (!f) return;
      const got = f.size > MAX_FILE_BYTES * 20 ? { error: OTHER_SPREADSHEET } : fileText(f.name, new Uint8Array(await f.arrayBuffer()));
      file.value = "";
      if (got.error) return error(got.error);
      if (!got.text.trim()) return error("That file is empty.");
      start(got.text);
    };
    file.onchange = () => take(file.files[0]);
    area.addEventListener("dragover", (e) => e.dataTransfer?.types?.includes("Files") && e.preventDefault());
    area.addEventListener("drop", (e) => {
      if (!e.dataTransfer?.files?.length) return;
      e.preventDefault();
      take(e.dataTransfer.files[0]);
    });
  }

  function drawReview() {
    box.innerHTML = `<div class="btn-row"><button type="button" class="btn small ghost" id="hist-back">← Change the list</button></div>
      <div id="hist-review"></div>
      <div class="hist-foot">
        <button type="button" class="btn primary" id="hist-add"></button>
        <div class="hint" id="hist-left"></div>
        <div class="hint">${NOT_RANKED}${ctx.shared ? ` ${SHARED_TOO}` : ""}</div>
        <div id="hist-add-error" role="alert"></div>
      </div>`;
    const review = box.querySelector("#hist-review");
    const add = box.querySelector("#hist-add");
    let plan;
    let busy = false;
    let drawing = false; // a box removed while it has focus fires its last change

    const draw = () => {
      drawing = true;
      try {
        drawNow();
      } finally {
        drawing = false;
      }
    };
    const drawNow = () => {
      const at = document.activeElement?.closest?.("#hist-review") ? document.activeElement.dataset.k : null;
      s.columnsOpen = review.querySelector(".hist-columns")?.open ?? s.columnsOpen;
      const leftOpen = review.querySelector(".hist-left")?.open;
      plan = planImport(s.rows, s.choices, ctx.logbook);
      review.innerHTML = reviewHtml(plan, s.rows, { ...s, preferDayFirst: localeDayFirst(navigator.language) });
      if (leftOpen) review.querySelector(".hist-left")?.setAttribute("open", "");
      add.textContent = addButtonText(plan.counts);
      add.disabled = busy || !plan.counts.ticked || plan.counts.ticked > MAX_IMPORT_EVENTS;
      box.querySelector("#hist-left").textContent = leftBehindText(plan.counts);
      wireCombos();
      if (at != null) {
        // The answered control is gone: carry on at the next question.
        const next = [...review.querySelectorAll("[data-k]")].find((el) => el.dataset.k === at)
          ?? review.querySelector(".hist-line.check [data-k], .hist-track.ask [data-k]")
          ?? review.querySelector("#hist-counts");
        next?.focus({ preventScroll: true });
      }
    };

    // A field's change lands between a press and its release. Drawing then
    // would take the pressed button away, so it waits for the release.
    let down = false;
    let waiting = false;
    const redraw = () => (down ? (waiting = true) : draw());
    box.onpointerdown = () => {
      down = true;
      const up = () => {
        window.removeEventListener("pointerup", up, true);
        window.removeEventListener("pointercancel", up, true);
        setTimeout(() => {
          down = false;
          if (waiting && review.isConnected) {
            waiting = false;
            draw();
          }
        });
      };
      window.addEventListener("pointerup", up, true);
      window.addEventListener("pointercancel", up, true);
    };

    const choose = (change) => {
      if (busy || drawing) return;
      s.choices = { ...s.choices, ...change };
      keep();
      redraw();
    };
    const setLine = (n, change) => choose({ lines: { ...s.choices.lines, [n]: { ...s.choices.lines?.[n], ...change } } });
    const setTrack = (key, name) => {
      s.openTracks.delete(key);
      choose({ tracks: { ...s.choices.tracks, [key]: { name } } });
    };

    function wireCombos() {
      const car = review.querySelector("#hist-car");
      if (car) {
        const save = () => {
          s.choices = { ...s.choices, car: car.value };
          keep();
        };
        ctx.bindCombo(car, review.querySelector("#hist-car-list"), ctx.cars, { onPick: save });
        car.addEventListener("input", save);
      }
      const names = [...new Set([...ctx.logbook.tracks.map((t) => t.name), ...ctx.logbook.catalog.map((t) => t.name)])];
      review.querySelectorAll("[data-track-name]").forEach((input) => {
        ctx.bindCombo(input, input.nextElementSibling, names, { onPick: (name) => setTrack(input.dataset.track, name) });
      });
    }

    review.addEventListener("click", (e) => {
      const el = e.target.closest("button");
      if (!el) return;
      const d = el.dataset;
      if (d.pick != null) setTrack(d.track, d.pick);
      else if (d.trackOpen != null) {
        s.openTracks.add(d.track);
        draw();
        [...review.querySelectorAll("[data-track-name]")].find((i) => i.dataset.track === d.track)?.focus();
      } else if (d.dayFirst) choose({ dayFirst: d.dayFirst === "true" });
      else if (d.all) choose({ all: { ...s.choices.all, [d.all]: d.off == null } });
      else if (d.start) setLine(d.line, { start: d.start });
      else if (d.days) setLine(d.line, { days: Number(d.days) });
      else if (d.best != null) setLine(d.line, { best: d.best === "" ? null : Number(d.best) });
      else if (d.edit) {
        const n = Number(d.edit);
        if (!s.open.delete(n)) s.open.add(n);
        draw();
      }
    });

    // A date box changes with every digit typed, so its answer waits until the
    // driver leaves it or stops.
    let dateTimer = 0;
    const setDate = (el) => {
      clearTimeout(dateTimer);
      if (!el.isConnected || el.value === el.defaultValue) return;
      // 0002, 0020: a year still being typed.
      if (!el.value || el.value < "1950-01-01" || el.value > "2100-12-31") return;
      setLine(el.dataset.line, { start: el.value });
    };
    review.addEventListener("focusout", (e) => {
      if (!drawing && e.target.dataset?.set === "start") setDate(e.target);
    });

    review.addEventListener("change", (e) => {
      if (drawing) return;
      const el = e.target;
      const d = el.dataset;
      if (d.tick) return setLine(d.tick, { ticked: el.checked });
      if (d.column) return choose({ columns: pickColumn(plan, s.choices.columns, Number(d.column), el.value) });
      if (d.trackName != null) return el.value.trim() ? setTrack(d.track, el.value.trim()) : undefined;
      if (!d.set) return;
      if (d.set === "start") {
        clearTimeout(dateTimer);
        dateTimer = setTimeout(setDate, 1200, el);
        return;
      }
      const value = el.value.trim();
      el.setCustomValidity("");
      const refuse = (msg) => {
        el.setCustomValidity(msg);
        el.reportValidity();
      };
      if (d.set === "days") {
        const n = Number(value);
        if (!(n >= MIN_DAYS && n <= MAX_DAYS)) return refuse(`From ${MIN_DAYS} to ${MAX_DAYS} days.`);
        setLine(d.line, { days: n });
      } else if (d.set === "track") {
        if (value) setLine(d.line, { track: value });
      } else {
        const best = parseBest(value);
        if (best.ms === undefined || best.ask) return refuse(`A lap time from ${fmtMs(MIN_BEST_MS)} to ${fmtMs(MAX_BEST_MS)}, like 2:01.24.`);
        setLine(d.line, { best: best.ms });
      }
    });
    // Enter means the same as leaving the box.
    review.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.defaultPrevented && e.target.matches("input[data-set], input[data-track-name]")) {
        e.preventDefault();
        e.target.blur();
      }
    });

    box.querySelector("#hist-back").onclick = () => {
      if (busy) return;
      const { text } = s;
      box.onpointerdown = null;
      clearHistoryDraft();
      drawPaste(text);
      box.querySelector("#hist-paste").focus();
    };

    add.onclick = async () => {
      if (busy) return;
      const error = box.querySelector("#hist-add-error");
      error.innerHTML = "";
      // Read again rather than trusted: the car is typed without a redraw.
      const body = importBody(planImport(s.rows, s.choices, ctx.logbook), s.key);
      busy = true;
      add.disabled = true;
      add.textContent = "Adding…";
      try {
        const done = await api("/imports", { method: "POST", body });
        clearHistoryDraft();
        ctx.onDone(done);
      } catch (err) {
        busy = false;
        if (!box.isConnected || !review.isConnected) return;
        draw();
        error.innerHTML = `<div class="error-banner">${esc(err.status ? err.message : CONNECTION_LOST)}</div>`;
      }
    };
    draw();
  }

  if (draft) start(draft.text, draft.choices ?? {}, draft.key);
  else drawPaste();
}
