// How the web draws heart rate (NS-63): the figure after a lap's time, the
// chart under the panel's other traces, and Settings' block. What may be shown
// of a lap's readings is js/heart-rate.js's to say; this is markup.
//
// The numbers only. No zones, and nothing about fitness, stress or health.

import { esc } from "./format.js";
import { niceNumTicks } from "./chart.js";
import { axisWord } from "./lap-axis.js";
import { heartSeries, heartSummary, heartText, sessionHeartAvg } from "./heart-rate.js";

export const HEART_KEY = "heartRate";
export const HEART_LAG_NOTE = "Heart rate lags effort by several seconds or more, so a rise may belong to the corners before it.";

// GET /events/:id/heart-rate's laps by lap id, as strings: the page's own ids
// are compared as text everywhere else.
export const heartByLap = (laps) => new Map((laps ?? []).map((l) => [String(l.lap_id), l]));

// The figure joined to the end of a lap's chip, or "" for a lap with none.
export function lapHeartHtml(lap, byLap) {
  const row = byLap?.get(String(lap?.id));
  const text = row ? heartText(row.readings, lap.time_ms) : null;
  return text ? `<span class="lap-play lap-heart" title="Heart rate, ${esc(row.source)}"><span aria-hidden="true">♥\uFE0E</span><span class="visually-hidden">Heart rate</span> ${esc(text)}</span>` : "";
}

// The session's average as an item for its stats strip, or null.
export function heartStatItem(laps, byLap) {
  const rows = (laps ?? []).map((l) => byLap?.get(String(l.id))).filter(Boolean);
  const avg = sessionHeartAvg(rows.map((r) => r.readings));
  return avg == null ? null : { key: "heart", label: "Heart rate", value: `${avg} avg`, note: rows[0].source };
}

// Each channel lap's drawable trace: Map(channel lap index → series), only for
// laps whose readings are close enough together to draw. `matched` is
// matchLapsToChannels' rows.
export function heartTraces(matched, channels, byLap) {
  const out = new Map();
  for (const { lap, chIdx } of matched) {
    const row = chIdx >= 0 ? byLap?.get(String(lap.id)) : null;
    if (!row || heartSummary(row.readings, lap.time_ms)?.detail !== "trace") continue;
    const series = heartSeries(row.readings, channels.laps[chIdx].speed, channels.dStepM, lap.time_ms);
    if (series.length) out.set(chIdx, series);
  }
  return out;
}

// The bpm the drawn line has at a place on the lap, or null off its ends: what
// the cursor's dot and read-out show.
export function heartAt(series, d) {
  if (!series?.length || d < series[0].d || d > series[series.length - 1].d) return null;
  for (let i = 1; i < series.length; i++) {
    const a = series[i - 1], b = series[i];
    if (d <= b.d) return b.d > a.d ? a.bpm + ((b.bpm - a.bpm) * (d - a.d)) / (b.d - a.d) : b.bpm;
  }
  return series[0].bpm;
}

// The chart: channelChartSvg's frame and marks (js/channel-graphs.js) over
// readings that are not on the grid. `frame` is the panel's axisFrame, so it
// lines up with the charts above in distance or in time. "" when no lit lap
// has a trace; other laps' traces are dim context.
export function heartChartSvg(traces, lit, frame, { width = 900, height = 190 } = {}) {
  if (![...lit.keys()].some((i) => traces.has(i))) return "";
  const pad = { l: 56, r: 14, t: 20, b: 22 };
  let y0 = Infinity, y1 = -Infinity;
  for (const series of traces.values())
    for (const p of series) {
      if (p.bpm < y0) y0 = p.bpm;
      if (p.bpm > y1) y1 = p.bpm;
    }
  const ypad = Math.max((y1 - y0) * 0.08, 2);
  y0 -= ypad;
  y1 += ypad;
  const X = (x) => pad.l + Math.min(1, x / Math.max(1e-9, frame.x1)) * (width - pad.l - pad.r);
  const Y = (v) => pad.t + ((y1 - v) / (y1 - y0)) * (height - pad.t - pad.b);
  let grid = "", labels = "";
  for (const tv of niceNumTicks(y0, y1, 3)) {
    const y = Y(tv).toFixed(1);
    grid += `<line x1="${pad.l}" x2="${width - pad.r}" y1="${y}" y2="${y}" stroke="var(--chart-grid)" stroke-width="1"/>`;
    labels += `<text x="${pad.l - 8}" y="${y}" dy="0.35em" text-anchor="end" fill="var(--text-faint)" font-size="11" style="font-variant-numeric:tabular-nums">${tv.toFixed(0)}</text>`;
  }
  for (const { x, label } of frame.ticks)
    labels += `<text x="${X(x).toFixed(1)}" y="${height - 6}" text-anchor="middle" fill="var(--text-faint)" font-size="11">${esc(label)}</text>`;
  grid += `<line x1="${pad.l}" x2="${width - pad.r}" y1="${height - pad.b}" y2="${height - pad.b}" stroke="var(--border-strong)" stroke-width="1"/>`;
  labels += `<text class="ch-title" x="${pad.l}" y="12" fill="var(--text-muted)" font-size="11" font-weight="600">Heart rate (bpm)</text>`;
  const path = (series) => series.map((p, i) => `${i ? "L" : "M"}${X(frame.mode === "time" ? p.s : p.d).toFixed(1)},${Y(p.bpm).toFixed(1)}`).join(" ");
  let dim = "", bright = "";
  for (const [i, series] of traces) {
    const color = lit.get(i);
    if (color) bright += `<path d="${path(series)}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    else dim += `<path d="${path(series)}" fill="none" stroke="var(--chart-dim)" stroke-width="1.25" stroke-linejoin="round"/>`;
  }
  return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Heart rate by ${axisWord(frame.mode)}, per lap" data-channel="${HEART_KEY}" data-axis="${frame.mode}" data-x1="${frame.x1}" data-padl="${pad.l}" data-padr="${pad.r}" data-padt="${pad.t}" data-padb="${pad.b}" data-y0="${y0}" data-y1="${y1}" data-vscale="1" data-dp="0">
    ${grid}${labels}${dim}${bright}
  </svg>`;
}

// The panel's own chart for one session (bindChannelGraphs' `ownChart`), or
// null when none of its laps has a trace.
export function heartPanelChart(matched, channels, byLap) {
  const traces = heartTraces(matched, channels, byLap);
  if (!traces.size) return null;
  return {
    key: HEART_KEY,
    unit: "bpm",
    svg: (lit, frame) => heartChartSvg(traces, lit, frame),
    note: HEART_LAG_NOTE,
    valueAt: (chIdx, k) => heartAt(traces.get(chIdx), k * channels.dStepM),
  };
}

// Settings' block. Drawn only while the switch is on: a phone is where it is
// turned on, and the web never raises the subject. `info` is GET
// /me/heart-rate, null until it answers and { failed: true } if it couldn't; `pro` whether the account sees the
// figures, since a lapse hides them and keeps them.
export function heartSettingsHtml(info, { pro, dayText }) {
  const last = info?.last;
  const where = last
    ? `Last reading: <a href="#/event/${esc(last.event_id)}">${esc(last.track_name)}, ${esc(dayText(last.start_date))}</a>, from ${esc(last.source)}.`
    : !info
      ? "Loading…"
      : info.failed
        ? "Couldn't load the last reading."
        : "No session has a reading yet.";
  return `<div class="hint" style="margin:0 0 10px">On. Your phone adds the heart rate your watch, ring or strap recorded to laps you time with it, and an iPhone can add it to imported videos too. Only you can see it.</div>
    <div class="hint" style="margin:0 0 10px">${where}</div>
    ${pro ? "" : `<div class="hint" style="margin:0 0 10px">It shows on your laps while you have Pro.</div>`}
    <div class="btn-row">
      <button type="button" class="btn small" data-heart-off>Turn off and delete</button>
      ${last || info?.failed ? `<button type="button" class="btn small" data-heart-delete>Delete my heart rate data</button>` : ""}
    </div>
    <div class="hint" style="margin:10px 0 0">Turning it off deletes every reading stored here. The originals stay in Apple Health or Health Connect. To turn it on again, use the phone app.</div>
    <div data-heart-error></div>`;
}

export const HEART_OFF_QUESTION =
  "Turn heart rate off? This deletes every heart rate reading Track Evolution has stored. The originals stay in Apple Health or Health Connect.";
export const HEART_DELETE_QUESTION =
  "Delete every heart rate reading Track Evolution has stored? Heart rate stays on for new sessions. The originals stay in Apple Health or Health Connect.";
export const HEART_SESSION_QUESTION = "Delete this session's heart rate? Your phone won't add it again.";
