// Telemetry import UI: file picker + drag & drop -> parse in the browser ->
// review panel -> POST the accepted files as sessions. Sources with lap
// markers (PDR beacons, VBO [laptiming]) show their laps
// directly; GPS-only sources (GoPro, PDR without beacons, plain VBO) get
// a track map where the user clicks the start/finish line and laps are
// derived from crossings. Beacon-less PDR recordings whose GPS doesn't decode
// have no trace to click — their laps come from lat+odometer recovery
// (pdr-laps.js), phase-anchored across the batch.
// Expects the event-detail markup: #pdr-files, #pdr-dropzone, #pdr-import, #pdr-review.
//
// Two callers, one difference. The event page posts the accepted files as
// sessions on `event` and calls `onDone`. The New Event form (`viewEventForm`)
// has no event yet, so it passes `options.onSessions`: the review then hands
// the session bodies back — the same bodies `POST /events/:id/sessions` would
// get — and the form posts them itself once the event exists. Everything
// between the file and the body (parsing, the line picker, labels, include
// boxes, the notes line) is shared, which is the point.
//
// Best-lap videos (NS-47): with `options.clips` the review draws the *Save
// best-lap video* row (clip.js's `clipOffer`), and saving hands each included
// video session's best lap to `options.clips.enqueue` once the session has an
// id. Since NS-50 a PDR review also offers *Every lap*, and then each of the
// session's laps is its own enqueue. On the New Event form there is no id yet,
// so the body carries its laps as a non-enumerable `clips` array — never
// serialized, never queued offline — and the form enqueues them after posting
// the body.

import { api } from "../api.js";
import { esc, fmtMs } from "../format.js";
import { KIND_LABELS, SUPPORTED_EXT, parseTelemetryFile } from "./parse.js";
import { bestLapTrace, buildGate, deriveLaps, projectTrace, traceOrigin } from "./geo.js";
import { anchorPdrBatch } from "./pdr-laps.js";
import { gateFromSf, lineFits, locateTrack, otherTrackHere, recordingPlace } from "./locate.js";
import { attachLapChannels } from "./channels.js";
import { lapStarts } from "../heart-rate.js";
import { currentUnits, fmtSpeedKph } from "../units.js";
import {
  clipCandidates,
  clipFullText,
  clipOffer,
  clipOfferNote,
  clipOfferTextWeb,
  clipRowTitle,
  clipWindow,
  estimateClipBytes,
  everyLapFullText,
  everyLapOfferTextWeb,
  offersEveryLap,
  reviewClipBytes,
  reviewClipCount,
} from "./clip.js";

export function bindTelemetryImport(view, event, onDone, options = {}) {
  const fileInput = view.querySelector("#pdr-files");
  const dropzone = view.querySelector("#pdr-dropzone");
  view.querySelector("#pdr-import").onclick = () => fileInput.click();

  async function importFiles(fileList) {
    const files = [...fileList].filter((f) => SUPPORTED_EXT.test(f.name) || f.type === "video/mp4" || f.type === "video/quicktime");
    if (!files.length) return;
    const box = view.querySelector("#pdr-review");
    box.innerHTML = `<div class="panel">Reading telemetry from ${files.length} file${files.length === 1 ? "" : "s"}…</div>`;
    const results = [];
    for (const f of files) {
      try {
        // `source` stays beside the name: a best-lap clip is cut from it at save.
        results.push({ file: f.name, source: f, parsed: await parseTelemetryFile(f) });
      } catch (err) {
        results.push({ file: f.name, error: err.message });
      }
    }
    results.sort((a, b) => ((a.parsed?.time ?? "") < (b.parsed?.time ?? "") ? -1 : 1));

    // Beacon-less PDR laps start as rolling laps; a beacon-timed PDR session
    // of the same track in this batch re-anchors them to the start/finish.
    // Anchoring re-cuts lap boundaries, so per-lap channels follow.
    anchorPdrBatch(results);
    for (const r of results) {
      if (r.parsed?.kind === "pdr" && r.parsed.lapRecovery) attachLapChannels(r.parsed);
    }

    // With no event picked (NS-57) the review is the caller's: it finds each
    // file's track and event from where it was driven (auto.js).
    if (options.auto) options.auto(box, results);
    else reviewResults(box, event, results, onDone, options);
  }

  fileInput.onchange = () => importFiles(fileInput.files);

  // Drag & drop onto the dropzone. dragenter/leave can fire on child
  // elements, so count depth to avoid flicker.
  let dragDepth = 0;
  dropzone.addEventListener("dragenter", (ev) => {
    ev.preventDefault();
    if (dragDepth++ === 0) dropzone.classList.add("dragover");
  });
  dropzone.addEventListener("dragover", (ev) => {
    ev.preventDefault();
    ev.dataTransfer.dropEffect = "copy";
  });
  dropzone.addEventListener("dragleave", (ev) => {
    ev.preventDefault();
    if (--dragDepth <= 0) {
      dragDepth = 0;
      dropzone.classList.remove("dragover");
    }
  });
  dropzone.addEventListener("drop", (ev) => {
    ev.preventDefault();
    dragDepth = 0;
    dropzone.classList.remove("dragover");
    if (ev.dataTransfer.files.length) importFiles(ev.dataTransfer.files);
  });
}

// Entry into the review panel for already-parsed results — the file-import
// path above lands here. results: [{file, parsed}|{file, error}]. The
// kind:"live" branches below cover the same shape the native apps' lap
// recorder produces (public/js/record/core.js toParsed); on the web nothing
// feeds a live parse in, but the copy stays with the shape it describes.
export function reviewResults(box, event, results, onDone, options = {}) {
  // Shared coordinate frame for all line-picking traces (same track), so one
  // picked line applies to every trace in the batch.
  const first = results.find((r) => r.parsed?.needsLine && r.parsed.gps?.length);
  const state = {
    results,
    origin: first ? first.parsed.gps[0] : null,
    gate: null,
  };
  // On an event whose track the driver has timed before, the line is known:
  // the one their last session there used (NS-57 phase 3). Kept only when the
  // laps it cuts are that track's; a click on the map replaces it as always.
  const loc = first ? options.locate?.() : null;
  const sf = loc?.track?.geo?.sf;
  if (sf) {
    state.gate = gateFromSf(sf, state.origin);
    applyGate(state);
    const places = results.map((r) => (r.parsed?.needsLine && r.parsed.laps.length ? recordingPlace(r.parsed) : null));
    if (lineFits(loc.track.id, places, loc.tracks, loc.catalog)) state.lineFrom = loc.track.name;
    else {
      state.gate = null;
      applyGate(state);
    }
  }
  renderReview(box, event, state, onDone, options);
}

// --- line picker ---------------------------------------------------------------

export const MAP_W = 380;
export const MAP_H = 260;

// Fit the pick trace into the map viewport; returns the transform used for
// click mapping.
export function mapTransform(trace) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of trace) {
    if (p.x < x0) x0 = p.x;
    if (p.x > x1) x1 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.y > y1) y1 = p.y;
  }
  const scale = 0.9 * Math.min(MAP_W / Math.max(1, x1 - x0), MAP_H / Math.max(1, y1 - y0));
  const ox = (MAP_W - (x1 - x0) * scale) / 2 - x0 * scale;
  const oy = (MAP_H + (y1 - y0) * scale) / 2 + y0 * scale;
  return {
    sx: (p) => ox + p.x * scale,
    sy: (p) => oy - p.y * scale, // north up
    toWorld: (px, py) => ({ x: (px - ox) / scale, y: (oy - py) / scale }),
  };
}

export function lineMapHtml(trace, gate, id = "line-map") {
  const tr = mapTransform(trace);
  const pts = trace.map((p) => `${tr.sx(p).toFixed(1)},${tr.sy(p).toFixed(1)}`).join(" ");
  const gateLine = gate
    ? `<line x1="${tr.sx({ x: gate.x1 }).toFixed(1)}" y1="${tr.sy({ y: gate.y1 }).toFixed(1)}"
             x2="${tr.sx({ x: gate.x2 }).toFixed(1)}" y2="${tr.sy({ y: gate.y2 }).toFixed(1)}"
             stroke="var(--danger)" stroke-width="3" stroke-linecap="round"/>`
    : "";
  return `<svg id="${id}" viewBox="0 0 ${MAP_W} ${MAP_H}" style="max-width:${MAP_W}px;width:100%;cursor:crosshair;display:block">
    <polyline points="${pts}" fill="none" stroke="var(--chart-line)" stroke-width="2" stroke-linejoin="round" opacity="0.9"/>
    ${gateLine}
  </svg>`;
}

// --- review panel ---------------------------------------------------------------

function traceDistanceTo(trace, gate) {
  let best = Infinity;
  for (const p of trace) {
    const d = (p.x - gate.x) ** 2 + (p.y - gate.y) ** 2;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

export function applyGate(state) {
  for (const r of state.results) {
    const p = r.parsed;
    if (!p?.needsLine || !p.gps) continue;
    if (!state.gate) {
      p.laps = [];
      p.bestLapTrace = null;
      p.traceGeo = null;
      p.lapChannels = null;
      continue;
    }
    let trace = projectTrace(p.gps, state.origin);
    let gate = state.gate;
    let mirrored = false;
    if (traceDistanceTo(trace, gate) > 1000) {
      // This file's longitude sign convention differs from the displayed
      // trace (Racelogic VBO is west-positive, GPS sources east-positive).
      // Mirror the longitude; handedness flips with it, so drop the gate's
      // direction filter.
      trace = projectTrace(p.gps.map((q) => ({ ...q, lon: -q.lon })), state.origin);
      if (traceDistanceTo(trace, gate) > 1000) {
        p.laps = [];
        p.bestLapTrace = null;
        p.traceGeo = null;
        p.lapChannels = null;
        continue;
      }
      gate = { ...state.gate, hx: null, hy: null };
      mirrored = true;
    }
    p.laps = deriveLaps(trace, gate);
    p.bestLapTrace = p.laps.length ? bestLapTrace(trace, gate) : null;
    // Where the trace lies (NS-53): the batch's shared origin. A file that only
    // fitted the line mirrored was projected from negated longitudes, and no
    // origin describes that truthfully — it saves without one.
    p.traceGeo = p.bestLapTrace && !mirrored ? traceOrigin(p.gps, state.origin) : null;
    attachLapChannels(p);
  }
}

export function defaultLabel(r) {
  const p = r.parsed;
  const prefix = KIND_LABELS[p.kind] ?? "Import";
  return `${prefix} ${p.time ?? r.file.replace(SUPPORTED_EXT, "")}`;
}

// "top speed 121 mph · max 6,703 rpm · 1.43 G lateral" from a PDR file's car
// channels; "" when the source has none. It is the import review's preview
// line only: the session's notes no longer carry it, since the stats strip
// shows top speed and max G from the stored channels. Exported for unit tests.
export function metricsSummary(p, units = currentUnits()) {
  const m = p.metrics;
  if (!m) return "";
  const parts = [];
  if (m.topSpeedKph != null) parts.push(`top speed ${fmtSpeedKph(m.topSpeedKph, units)}`);
  if (m.maxRpm != null) parts.push(`max ${Math.round(m.maxRpm).toLocaleString()} rpm`);
  if (m.maxLatG != null) parts.push(`${m.maxLatG.toFixed(2)} G lateral`);
  return parts.join(" · ");
}

export function estimatedNote(p, estCount) {
  if (!estCount) return "";
  if (p.kind === "pdr" && p.lapRecovery) {
    // No beacons in this recording: laps recovered from latitude + odometer.
    return p.lapRecovery.anchored
      ? `laps recovered from latitude + odometer, aligned to the beacon session's start/finish (~±0.2s)`
      : `laps recovered from latitude + odometer (~±0.2s); boundaries are a fixed track point, not the official start/finish`;
  }
  if (p.kind === "pdr" && !p.needsLine) {
    return `${estCount} of ${p.laps.length} laps distance-estimated (~), rest beacon-exact`;
  }
  // Phone GPS (the live recorder) fixes at ~1Hz vs a logger's 10–18Hz.
  if (p.kind === "live") return `lap times derived from GPS start/finish crossings (~±0.2–0.5s)`;
  return `lap times derived from GPS start/finish crossings (~±0.1–0.3s)`;
}

function lapStartsField(laps) {
  const starts = lapStarts(laps);
  return starts ? { lap_starts: starts } : {};
}

// One accepted file as the body of `POST /events/:id/sessions` — the
// event page posts it, the New Event form stages it until the event exists.
// `label` is what the review's field holds; blank falls back to the file
// name. Exported for unit tests.
export function importSessionBody(r, label, units = currentUnits()) {
  const p = r.parsed;
  const estCount = p.laps.filter((l) => l.estimated).length;
  const note = estimatedNote(p, estCount);
  const source = p.kind === "live" ? "Recorded with the in-app lap timer" : `Imported from ${r.file}`;
  return {
    label: (label ?? "").trim() || r.file,
    notes: source + (note ? ` — ${note}` : ""),
    laps: p.laps.map((l) => l.timeMs),
    // How far into the file each lap began, so a phone can look for heart rate
    // later (NS-63). A phone recording's own clock never leaves it.
    ...(p.kind === "live" ? {} : lapStartsField(p.laps)),
    trace: p.bestLapTrace ?? null,
    trace_geo: p.bestLapTrace ? (p.traceGeo ?? null) : null,
    channels: p.lapChannels ?? null,
  };
}

// The clips to save for one review item under `scope` ("best" or "every"), as
// the handles the uploader takes: none without a kept source file, a video or a
// lap with a usable window. Each names its lap (`lapNum`) for the create.
export function clipHandles(r, scope = "best") {
  if (!r.source) return [];
  return clipCandidates(r.parsed, scope).map((c) => ({
    file: r.source,
    window: clipWindow(c.lap, r.parsed.durationS),
    timeMs: c.lap.timeMs,
    lapNum: c.lapNum,
    lapStartS: c.lap.startT,
  }));
}

// The clip row under the items, or "". `offer` is clipOffer's state for the
// best lap, `everyOffer` for every lap (null when the review offers no choice),
// `scope` the choice and `wasChecked` the box's state before a re-render.
export function clipRowHtml(offer, everyOffer, scope, items, ctx, wasChecked) {
  if (offer === "none") return "";
  const estimate = Math.max(
    0,
    ...items
      .filter((it) => it.include)
      .flatMap((it) => clipCandidates(it.parsed, "best").map((c) => estimateClipBytes(c.lap, it.fileBytes, it.parsed.durationS) ?? 0))
  );
  const bestText = clipOfferTextWeb(estimate);
  if (offer === "locked") return `<div class="clip-offer-locked">${ctx.lockedHtml(bestText)}</div>`;
  const full = offer === "full";
  const choice = !full && everyOffer != null;
  const everyFull = everyOffer === "full";
  const picked = choice && scope === "every" && !everyFull ? "every" : "best";
  const text = full
    ? clipFullText(ctx.storage)
    : picked === "every"
      ? everyLapOfferTextWeb(reviewClipCount(items, "every"), reviewClipBytes(items, "every"))
      : bestText;
  const note = full ? "" : clipOfferNote(ctx.storage);
  const seg = (value, label, disabled) =>
    `<label class="${picked === value ? "active" : ""}${disabled ? " disabled" : ""}"><input type="radio" name="import-clip-scope" value="${value}" ${picked === value ? "checked" : ""} ${disabled ? "disabled" : ""}>${label}</label>`;
  return `<div class="clip-offer${full ? " disabled" : ""}">
    <input type="checkbox" id="import-clip" ${full ? "disabled" : wasChecked === false ? "" : "checked"}>
    <span class="clip-offer-body"><label for="import-clip"><strong>${esc(clipRowTitle(choice))}</strong></label>
      ${
        choice
          ? `<span class="clip-scope" role="radiogroup" aria-label="Which laps">${seg("best", "Best lap", false)}${seg("every", "Every lap", everyFull)}</span>`
          : ""
      }
      <span class="clip-offer-text">${esc(text)}${note ? ` ${esc(note)}` : ""}</span>
      ${choice && everyFull ? `<span class="clip-offer-text">${esc(everyLapFullText(ctx.storage))}</span>` : ""}</span>
    <span class="pro-badge">Pro</span>
  </div>`;
}

function renderReview(box, event, state, onDone, options) {
  const { results } = state;

  // Preserve label edits and checkbox choices across re-renders (line picks).
  const prevLabels = new Map();
  const prevChecks = new Map();
  box.querySelectorAll("[data-import-label]").forEach((el) => prevLabels.set(el.dataset.importLabel, el.value));
  // Only remember deliberate checkbox choices — a disabled box (no laps yet)
  // should default to checked once a line pick produces laps for it.
  box.querySelectorAll("[data-import-include]").forEach((el) => {
    if (!el.disabled) prevChecks.set(el.dataset.importInclude, el.checked);
  });
  // The clip box starts checked every time a review opens; across re-renders
  // (a line pick, an include box) it keeps what the driver chose.
  const clipBox = box.querySelector("#import-clip");
  const prevClip = clipBox && !clipBox.disabled ? clipBox.checked : undefined;
  // So does the Best lap / Every lap choice, which starts on Best lap (NS-50).
  const prevScope = box.querySelector('input[name="import-clip-scope"]:checked')?.value ?? "best";
  const includes = [];

  const needLine = results.filter((r) => r.parsed?.needsLine && r.parsed.gps?.length);

  const blocks = results
    .map((r, i) => {
      if (r.error) {
        return `<div style="margin-bottom:12px"><strong>${esc(r.file)}</strong><div class="error-banner">${esc(r.error)}</div></div>`;
      }
      const p = r.parsed;
      const dateWarn =
        p.date && p.date !== event.start_date &&
        Math.abs(new Date(p.date) - new Date(event.start_date)) > (event.days || 1) * 86400000
          ? `<div class="error-banner">File is dated ${esc(p.date)} but this event is ${esc(event.start_date)}</div>`
          : "";
      // The event is the driver's answer; a file that was certainly driven at
      // another known track gets one line saying so (NS-57).
      const loc = options.locate?.();
      const elsewhere = loc ? otherTrackHere(locateTrack(recordingPlace(p), loc.tracks, loc.catalog), loc.track) : null;
      const trackWarn = elsewhere
        ? `<div class="error-banner">This looks like it was driven at ${esc(elsewhere)}, not this event's track.</div>`
        : "";
      const lapChips = p.laps
        .map((l) => `<span class="lap">${l.estimated ? "~" : ""}${fmtMs(l.timeMs)}</span>`)
        .join("");
      const estCount = p.laps.filter((l) => l.estimated).length;
      const noLapsHint = p.needsLine
        ? state.gate
          ? `<span class="hint" style="color:var(--text-muted);font-size:13px">No laps cross the picked line — try clicking a different spot</span>`
          : `<span class="hint" style="color:var(--text-muted);font-size:13px">${p.gps.length} GPS points — set the start/finish line below to time laps</span>`
        : p.kind === "pdr" && !p.beaconCount
          ? `<span class="hint" style="color:var(--text-muted);font-size:13px">No laps found — no beacons, and the telemetry shows no repeating lap pattern (pit/paddock footage?)</span>`
          : `<span class="hint" style="color:var(--text-muted);font-size:13px">No complete laps found (no start/finish crossings in telemetry)</span>`;
      const checked = prevChecks.has(String(i)) ? prevChecks.get(String(i)) : !!p.laps.length;
      includes[i] = !!p.laps.length && checked;
      const label = prevLabels.get(String(i)) ?? defaultLabel(r);
      const note = estimatedNote(p, estCount);
      const metrics = metricsSummary(p);
      return `<div style="margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--border-hairline)">
        <label style="display:flex;gap:8px;align-items:center;cursor:pointer">
          <input type="checkbox" data-import-include="${i}" ${p.laps.length ? (checked ? "checked" : "") : "disabled"}>
          <strong>${esc(r.file)}</strong>
          <span style="color:var(--text-muted);font-size:13px">${esc(p.date ?? "")} ${esc(p.time ?? "")} · ${(p.durationS / 60).toFixed(0)} min · ${p.laps.length} lap${p.laps.length === 1 ? "" : "s"}</span>
        </label>
        ${dateWarn}${trackWarn}
        <div class="laps" style="margin-top:8px">${lapChips || noLapsHint}</div>
        ${metrics ? `<div style="font-size:12px;color:var(--text-muted);margin-top:4px">${esc(metrics)}</div>` : ""}
        ${note ? `<div style="font-size:12px;color:var(--text-muted);margin-top:4px">~ = ${esc(note)}</div>` : ""}
        <div class="field" style="margin:8px 0 0"><input data-import-label="${i}" value="${esc(label)}" placeholder="Session label"></div>
      </div>`;
    })
    .join("");

  let pickerHtml = "";
  if (needLine.length) {
    const pickTrace = projectTrace(
      needLine.reduce((best, r) => (r.parsed.gps.length > best.parsed.gps.length ? r : best), needLine[0]).parsed.gps,
      state.origin
    );
    state.pickTrace = pickTrace;
    pickerHtml = `<div style="margin:4px 0 14px">
      <strong>Start/finish line</strong>
      <div class="hint" style="margin:4px 0 8px">${
        state.lineFrom
          ? `Start/finish from your last session at ${esc(state.lineFrom)}. Click the map to use a different line.`
          : state.gate
          ? "Line set — click the map again to adjust it."
          : `${
              needLine.every((r) => r.parsed.kind === "live")
                ? "Your recording has a GPS trace"
                : `${needLine.length} file${needLine.length === 1 ? " has" : "s have"} GPS data but no lap markers`
            }. Click the map where the start/finish line is; laps are timed each pass across it.`
      }</div>
      ${lineMapHtml(pickTrace, state.gate)}
    </div>`;
  }

  const clipItems = results.map((r, i) => ({ parsed: r.parsed, include: !r.error && !!includes[i], fileBytes: r.source?.size }));
  const offer = options.clips ? clipOffer(clipItems, options.clips.entitlement, options.clips.storage) : "none";
  const everyOffer =
    options.clips && offer === "on" && offersEveryLap(clipItems)
      ? clipOffer(clipItems, options.clips.entitlement, options.clips.storage, "every")
      : null;
  const scope = everyOffer === "on" && prevScope === "every" ? "every" : "best";

  box.innerHTML = `<div class="panel">
    <strong>${results.every((r) => r.parsed?.kind === "live") ? "Recording preview" : "Import preview"}</strong>
    <div style="margin-top:10px">${pickerHtml}${blocks}</div>
    ${options.clips ? clipRowHtml(offer, everyOffer, scope, clipItems, options.clips, prevClip) : ""}
    <div class="btn-row">
      <button class="btn primary" id="import-confirm" type="button">${esc(options.confirmLabel ?? "Add as sessions")}</button>
      <button class="btn" id="import-cancel" type="button">Cancel</button>
    </div>
  </div>`;

  const map = box.querySelector("#line-map");
  if (map) {
    map.addEventListener("click", (ev) => {
      const rect = map.getBoundingClientRect();
      const px = ((ev.clientX - rect.left) / rect.width) * MAP_W;
      const py = ((ev.clientY - rect.top) / rect.height) * MAP_H;
      const w = mapTransform(state.pickTrace).toWorld(px, py);
      let best = 0;
      let bestD = Infinity;
      state.pickTrace.forEach((p, i) => {
        const d = (p.x - w.x) ** 2 + (p.y - w.y) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      });
      const gate = buildGate(state.pickTrace, best);
      if (!gate) return;
      state.gate = gate;
      state.lineFrom = null;
      applyGate(state);
      renderReview(box, event, state, onDone, options);
    });
  }

  // Including or leaving out a file changes what the clip row offers, and the
  // scope changes what it says.
  box.querySelectorAll("[data-import-include], input[name='import-clip-scope']").forEach((el) => {
    el.onchange = () => renderReview(box, event, state, onDone, options);
  });

  box.querySelector("#import-cancel").onclick = () => (box.innerHTML = "");
  box.querySelector("#import-confirm").onclick = async () => {
    const saveClips = offer === "on" && !!box.querySelector("#import-clip")?.checked;
    const bodies = [];
    for (let i = 0; i < results.length; i++) {
      const inc = box.querySelector(`[data-import-include="${i}"]`);
      if (!inc || !inc.checked) continue;
      const body = importSessionBody(results[i], box.querySelector(`[data-import-label="${i}"]`).value);
      const clips = saveClips ? clipHandles(results[i], scope) : [];
      if (clips.length) Object.defineProperty(body, "clips", { value: clips, enumerable: false });
      bodies.push(body);
    }
    if (options.onSessions) {
      // No event to post onto yet: hand the bodies to the form, which is
      // holding them until "Create event".
      box.innerHTML = "";
      if (bodies.length) options.onSessions(bodies);
      return;
    }
    for (const body of bodies) {
      const saved = await api(`/events/${event.id}/sessions`, { method: "POST", body });
      // The session is saved; its clip goes up in the background and never
      // holds the review open.
      if (saved?.id != null) for (const clip of body.clips ?? []) options.clips.enqueue({ sessionId: saved.id, ...clip });
    }
    if (bodies.length) onDone();
    else box.innerHTML = "";
  };
}
