// The Corners panel on the track page (NS-59 ticket 2): the route's response
// (`GET /api/tracks/:id/corners`) drawn as HTML. Nothing here recomputes a
// trend — corner-trends.js does that on the server — so this module only
// picks which of the response's figures a row shows and formats them: speeds
// through units.js, times through fmtMs. The pure half is unit-tested; the one
// DOM function is bindCornersPanel.

import { esc, fmtDate, fmtDelta, fmtMs } from "./format.js";
import { emptyHtml } from "./empty.js";
import { convSpeedKph, speedUnit } from "./units.js";

// A corner takes seconds, not minutes, so its time reads "6.21 s" — the
// spec's own figure — where fmtMs would say "0:06.21". Two decimals always,
// so a column of them lines up. A minute or longer keeps fmtMs's shape.
// `unit: false` is for the first half of "6.21 → 5.98 s".
export function fmtCornerTime(ms, { unit = true } = {}) {
  if (ms == null) return "—";
  if (Math.round(ms) >= 60_000) return fmtMs(ms);
  return `${(ms / 1000).toFixed(2)}${unit ? " s" : ""}`;
}

const DRY = [null, "dry"];
const isDry = (e) => DRY.includes(e?.conditions ?? null);

export const EXCLUDED_REASONS = {
  length: "lap length didn't match",
  alignment: "start/finish line couldn't be matched",
  no_direction: "no steering or yaw data",
  no_data: "no speed or cornering data",
};
const OTHER_REASON = "couldn't be lined up";

// "5 events · 1 left out (start/finish line couldn't be matched)". Reasons
// are grouped, in the order they first appear; one the client doesn't know
// reads generically.
export function trendFooterText(data) {
  const n = data.events?.length ?? 0;
  const parts = [`${n} event${n === 1 ? "" : "s"}`];
  const excluded = data.excluded ?? [];
  if (excluded.length) {
    const reasons = [];
    for (const x of excluded) {
      const text = EXCLUDED_REASONS[x.reason] ?? OTHER_REASON;
      if (!reasons.includes(text)) reasons.push(text);
    }
    parts.push(`${excluded.length} left out (${reasons.join("; ")})`);
  }
  return parts.join(" · ");
}

// One corner's row: the first and latest **dry** visit that covered it, every
// dry time in between for the trend line, and where the latest stands against
// the corner's best — "best" or the gap. Dry only, so the row's arrows are the
// same pair `gained_ms` and `left_ms` are computed over and a wet latest visit
// never reads as a regression; the wet visits are in the opened row, marked.
// A corner with no dry visit at all falls back to every visit, with no status.
export function cornerRow(corner, events) {
  const all = [];
  corner.visits.forEach((v, i) => {
    if (v) all.push({ ...v, event: events[i] });
  });
  const dry = all.filter((v) => isDry(v.event));
  const seen = dry.length ? dry : all;
  const first = seen[0] ?? null;
  const latest = seen[seen.length - 1] ?? null;
  const status = corner.left_ms == null ? "" : corner.left_ms <= 0 ? "best" : fmtDelta(corner.left_ms);
  return { n: corner.n, first, latest, times: seen.map((v) => v.time_ms), status };
}

// The two laps *Compare these laps* opens: the latest dry visit's against the
// corner's best — the pair `left_ms` is the difference of — or, when the
// latest *is* the best, against the first dry visit, which is the pair
// `gained_ms` is the difference of. `against` says which. Null with fewer than
// two dry visits.
export function cornerComparePair(corner, events) {
  const dry = [];
  corner.visits.forEach((v, i) => {
    if (v && isDry(events[i])) dry.push({ v, e: events[i] });
  });
  if (dry.length < 2) return null;
  const latest = dry[dry.length - 1].e;
  const best = dry.find((d) => d.e.event_id === corner.best_event_id && d.v.time_ms === corner.best_time_ms)?.e;
  if (best && best.lap_id !== latest.lap_id) return { latest, other: best, against: "best" };
  const first = dry[0].e;
  if (first.lap_id === latest.lap_id) return null;
  return { latest, other: first, against: "first" };
}

// The compare page's params for a pair: laps by id (`lap:<id>`), which the
// response carries, rather than the picker's own session:lap-number keys.
export const comparePairQuery = (pair) => `a=lap:${pair.latest.lap_id}&b=lap:${pair.other.lap_id}`;

// The headline pair. `gained_ms` is first dry visit − latest, so a gain is
// shown as time coming off: "−0.42s since Mar 8, 2025".
export function trendHeadlineItems(data) {
  const byN = new Map((data.corners ?? []).map((c) => [c.n, c]));
  const items = [];
  const gained = byN.get(data.headline?.most_gained);
  if (gained && gained.gained_ms != null) {
    const i = gained.visits.findIndex((v, k) => v && isDry(data.events[k]));
    const since = i >= 0 ? ` since ${fmtDate(data.events[i].start_date)}` : "";
    items.push({ key: "gained", label: "Most gained", n: gained.n, value: `${fmtDelta(-gained.gained_ms)}${since}` });
  }
  const left = byN.get(data.headline?.most_left);
  if (left && left.left_ms != null) {
    items.push({ key: "left", label: "Most left", n: left.n, value: `${fmtDelta(left.left_ms)} off your own best` });
  }
  return items;
}

// The trend line of a corner's times: slower plotted higher (down is faster,
// the progress chart's rule), the best visit dotted. Two visits are enough —
// first against latest is the whole point of the row.
const SPARK_W = 72;
const SPARK_H = 20;
const SPARK_PAD = 3;
export function trendSparkSvg(times, label) {
  if (!Array.isArray(times) || times.length < 2) return "";
  const lo = Math.min(...times);
  const span = Math.max(...times) - lo || 1;
  const stepX = (SPARK_W - SPARK_PAD * 2) / (times.length - 1);
  const pts = times.map((ms, i) => [
    SPARK_PAD + i * stepX,
    SPARK_PAD + (1 - (ms - lo) / span) * (SPARK_H - SPARK_PAD * 2),
  ]);
  const b = pts[times.indexOf(lo)];
  return `<svg class="ct-spark" viewBox="0 0 ${SPARK_W} ${SPARK_H}" width="${SPARK_W}" height="${SPARK_H}" role="img" aria-label="${esc(label)}">
    <polyline points="${pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ")}" fill="none" stroke="var(--chart-dim)" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${b[0].toFixed(1)}" cy="${b[1].toFixed(1)}" r="2.5" fill="var(--chart-line)"/>
  </svg>`;
}

// ---------- the track map ------------------------------------------------------

const MAP_W = 320;
const MAP_PAD = 12;

// The reference lap's line fitted to an SVG box, north up as the canvas map
// draws it. Null when the response carried no usable line.
export function trendMapGeometry(line) {
  const pts = line?.points;
  const dist = line?.distance_m;
  if (!Array.isArray(pts) || !Array.isArray(dist) || pts.length < 2 || dist.length !== pts.length) return null;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of pts) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  const spanX = Math.max(1, x1 - x0);
  const spanY = Math.max(1, y1 - y0);
  const inner = MAP_W - MAP_PAD * 2;
  const height = Math.round(Math.min(MAP_W, Math.max(120, (inner * spanY) / spanX + MAP_PAD * 2)));
  const scale = Math.min(inner / spanX, (height - MAP_PAD * 2) / spanY);
  const ox = (MAP_W - spanX * scale) / 2 - x0 * scale;
  const oy = (height + spanY * scale) / 2 + y0 * scale;
  const xy = pts.map(([x, y]) => [ox + x * scale, oy - y * scale]);
  return { width: MAP_W, height, xy, dist };
}

const pointsAttr = (xy) => xy.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");

// The stretch of the line inside a corner's start_m–end_m, as an SVG points
// string: the trace points in the window, with each end interpolated so a
// short corner on a sparse trace still draws. "" when the window misses the line.
export function cornerSegmentPoints(geo, corner) {
  if (!geo) return "";
  const { xy, dist } = geo;
  const at = (m) => {
    if (m <= dist[0]) return xy[0];
    for (let i = 1; i < dist.length; i++) {
      if (m <= dist[i]) {
        const f = dist[i] > dist[i - 1] ? (m - dist[i - 1]) / (dist[i] - dist[i - 1]) : 0;
        return [xy[i - 1][0] + (xy[i][0] - xy[i - 1][0]) * f, xy[i - 1][1] + (xy[i][1] - xy[i - 1][1]) * f];
      }
    }
    return xy[xy.length - 1];
  };
  const last = dist[dist.length - 1];
  const a = Math.max(dist[0], corner.start_m);
  const b = Math.min(last, corner.end_m);
  if (!(b > a)) return "";
  const seg = [at(a)];
  for (let i = 0; i < dist.length; i++) if (dist[i] > a && dist[i] < b) seg.push(xy[i]);
  seg.push(at(b));
  return pointsAttr(seg);
}

function trendMapSvg(geo) {
  return `<svg class="ct-map" viewBox="0 0 ${geo.width} ${geo.height}" role="img" aria-label="Track map" data-ct-map>
    <polyline class="ct-map-line" points="${pointsAttr(geo.xy)}" fill="none"/>
    <polyline class="ct-map-corner" points="" fill="none" data-ct-map-corner/>
    <circle class="ct-map-sf" cx="${geo.xy[0][0].toFixed(1)}" cy="${geo.xy[0][1].toFixed(1)}" r="3"/>
  </svg>`;
}

// ---------- the panel ----------------------------------------------------------

const vehicleValue = (id) => (id == null ? "none" : String(id));
const vehicleName = (v) => v.name ?? "No car linked";

// The car picker, with more than one car to pick from. It sits in the open
// panel's body, not its <summary>: a control inside the summary would fight
// the toggle for the click.
function carPickerHtml(data) {
  const vehicles = data.vehicles ?? [];
  if (vehicles.length < 2) return "";
  const options = vehicles
    .map(
      (v) =>
        `<option value="${esc(vehicleValue(v.vehicle_id))}"${v.vehicle_id === data.vehicle_id ? " selected" : ""}>${esc(vehicleName(v))} (${v.events})</option>`
    )
    .join("");
  return `<div class="ct-carline"><label class="ct-car">Car <select data-ct-car>${options}</select></label></div>`;
}

// What the closed panel says is inside — "Corvette C7 · 12 corners · 5
// events", or that there is no trend yet. The native cards say the same.
export const NO_TREND = "no trend yet";
const count = (n, noun) => `${n} ${noun}${n === 1 ? "" : "s"}`;
export function trendSummaryText(data) {
  const car = (data.vehicles ?? []).find((v) => v.vehicle_id === data.vehicle_id);
  const inside = data.corners?.length
    ? `${count(data.corners.length, "corner")} · ${count(data.events?.length ?? 0, "event")}`
    : NO_TREND;
  return [car ? vehicleName(car) : null, inside].filter(Boolean).join(" · ");
}

// The panel is a <details>, collapsed by default as the event page's setup
// notebook is: a dozen rows would otherwise sit between the chart and the
// events on every visit.
function panelHtml(data, open, body) {
  return `<details class="chart-card corner-trends" id="corner-trends"${open ? " open" : ""}>
    <summary>
      <span class="chart-title">Corners</span>
      <span class="ga-count">${esc(trendSummaryText(data))}</span>
      <span class="ga-caret" aria-hidden="true">▸</span>
    </summary>
    ${carPickerHtml(data)}
    ${body}
  </details>`;
}

// What the panel says under two usable events, naming what is missing.
export function trendEmptyText(data) {
  const n = data.events?.length ?? 0;
  const out = data.excluded?.length ?? 0;
  const several = (data.vehicles?.length ?? 0) > 1;
  if (!(data.vehicles?.length > 0)) {
    return "Corner trends compare your events here with each other. No event at this track has telemetry yet — import or record a session at two of them.";
  }
  if (n >= 2) return "No corner was found in these laps, so there is no trend to show yet.";
  const have =
    n === 1
      ? `Only one event here${several ? " in this car" : ""} has telemetry that can be used`
      : `No event here${several ? " in this car" : ""} has telemetry that can be used`;
  const need = n === 1 ? "one more" : "two";
  const left = out ? ` ${out} ${out === 1 ? "was" : "were"} left out (${trendFooterText({ events: [], excluded: data.excluded }).replace(/^.*\(|\)$/g, "")}).` : "";
  return `${have}. A trend needs ${need}: import or record a session at another event${several ? " in the same car" : ""}.${left}`;
}

/**
 * @param {object} data   the route's response
 * @param {object} opts
 * @param {string} opts.units          the account's unit system
 * @param {(e: object) => string} [opts.conditionsText]  an event's conditions, already display text
 * @param {(query: string) => string} [opts.compareHref] the compare page's href for a pair's query
 * @param {boolean} [opts.open]        drawn open; closed is the default
 */
export function cornersPanelHtml(data, { units, conditionsText = () => "", compareHref = null, open = false } = {}) {
  if (!data.corners?.length) {
    return panelHtml(data, open, emptyHtml({ body: esc(trendEmptyText(data)), compact: true }));
  }
  const unit = speedUnit(units);
  const spd = (kph) => convSpeedKph(kph, units).toFixed(0);
  const geo = trendMapGeometry(data.line);

  const headline = trendHeadlineItems(data)
    .map(
      (h) =>
        `<div class="ct-head ct-${h.key}"><span class="k">${esc(h.label)}</span> <strong>T${h.n}</strong> <span class="v">${esc(h.value)}</span></div>`
    )
    .join("");

  const rows = data.corners
    .map((c) => {
      const row = cornerRow(c, data.events);
      if (!row.first) return "";
      const pair = cornerComparePair(c, data.events);
      const visits = c.visits
        .map((v, i) => {
          const e = data.events[i];
          const wet = !isDry(e);
          const isBest = v && c.best_event_id === e.event_id && v.time_ms === c.best_time_ms;
          return `<tr${wet ? ` class="ct-wet"` : ""}>
            <td class="date">${esc(fmtDate(e.start_date))}</td>
            <td>${esc(conditionsText(e))}</td>
            <td class="num">${v ? `${spd(v.min_speed_kph)} ${esc(unit)}` : "—"}</td>
            <td class="num">${v ? esc(fmtCornerTime(v.time_ms)) : "—"}${isBest ? ` <span class="ct-best">best</span>` : ""}</td>
          </tr>`;
        })
        .join("");
      const compare =
        pair && compareHref
          ? `<a class="btn small" href="${esc(compareHref(comparePairQuery(pair)))}">Compare these laps</a>
             <span class="hint-inline">${esc(fmtDate(pair.latest.start_date))} against ${
               pair.against === "best" ? "your best here" : "your first visit"
             }, ${esc(fmtDate(pair.other.start_date))}${pair.against === "first" ? " — the latest is your best through here" : ""}</span>`
          : "";
      return `<details class="ct-row" name="corner-trend" data-corner="${c.n}" data-seg="${cornerSegmentPoints(geo, c)}">
        <summary>
          <span class="ct-n">T${c.n}</span>
          <span class="ct-speed" title="Minimum speed, first dry visit to latest">${spd(row.first.min_speed_kph)} → ${spd(row.latest.min_speed_kph)} ${esc(unit)}</span>
          <span class="ct-time" title="Time through the corner, first dry visit to latest">${esc(fmtCornerTime(row.first.time_ms, { unit: false }))} → ${esc(fmtCornerTime(row.latest.time_ms))}</span>
          ${trendSparkSvg(row.times, `Time through T${c.n} across ${row.times.length} dry events`)}
          <span class="ct-status${row.status === "best" ? " is-best" : ""}">${esc(row.status)}</span>
        </summary>
        <div class="ct-visits">
          <div class="table-wrap"><table><thead><tr><th>Date</th><th>Conditions</th><th class="num">Min speed</th><th class="num">Time</th></tr></thead>
          <tbody>${visits}</tbody></table></div>
          ${compare ? `<div class="btn-row">${compare}</div>` : ""}
        </div>
      </details>`;
    })
    .join("");

  const wetNote = data.events.some((e) => !isDry(e))
    ? ` Wet and damp events are in the rows but never set a best or the headline.`
    : "";

  return panelHtml(
    data,
    open,
    `${headline ? `<div class="ct-headline">${headline}</div>` : ""}
    <div class="ct-body${geo ? " has-map" : ""}">
      <div class="ct-rows">
        <div class="ct-cols" aria-hidden="true"><span></span><span>Min speed</span><span>Time</span><span></span><span>Latest v best</span></div>
        ${rows}
      </div>
      ${geo ? trendMapSvg(geo) : ""}
    </div>
    <p class="hint ct-foot">${esc(trendFooterText(data))}. Corner numbers are the app's own for this track, not the circuit's.${wetNote}</p>`
  );
}

// The DOM half: the panel's own toggle, the car picker, and the open row's
// corner marked on the map. Rows are an exclusive <details> group; the handler
// also closes the others for browsers that don't honour `name`. `toggle`
// doesn't bubble, so the panel's listener never hears a row's.
export function bindCornersPanel(root, { onCar, onToggle } = {}) {
  if (!root) return;
  if (onToggle) root.addEventListener("toggle", () => onToggle(root.open));
  const select = root.querySelector("[data-ct-car]");
  if (select && onCar) select.onchange = () => onCar(select.value);
  const mark = root.querySelector("[data-ct-map-corner]");
  const rows = [...root.querySelectorAll("details.ct-row")];
  for (const row of rows) {
    row.addEventListener("toggle", () => {
      if (row.open) for (const other of rows) if (other !== row && other.open) other.open = false;
      const open = rows.find((r) => r.open);
      if (mark) mark.setAttribute("points", open?.dataset.seg ?? "");
    });
  }
}
