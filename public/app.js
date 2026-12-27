// SPA entry: shell, hash router and views. Pure helpers live in js/*.js so
// they can be unit-tested; this module owns the DOM and app state.

import { esc, fmtMs, parseTime, parseLapList, fmtDate, fmtConsistency, fmtDelta } from "./js/format.js";
import { emptyHtml, importTargetEvent } from "./js/empty.js";
import { lineChart, multiLineChart } from "./js/chart.js";
import { bindChannelGraphs, bindChartSeek, channelDefs, deltaChartSvg, deltaSeries, channelChartSvg, lapTimeSeries, matchLapsToChannels, showDistanceMark, showPlayhead } from "./js/channel-graphs.js";
import { gridAtElapsed, referenceLap, stageSides, valueAt } from "./js/video-sync.js";
import { axisAtGrid, lapAxisSeries } from "./js/lap-axis.js";
import { VIDEO_NEEDS_CONNECTION, bindLapStage, destroyAllStages } from "./js/lap-stage.js";
import { bindVideoWait, srcAt, videoWaitHtml } from "./js/video-wait.js";
import { sessionCorners } from "./js/corners.js";
import { bindCornersPanel, cornersPanelHtml } from "./js/corner-trends-view.js";
import {
  HEART_DELETE_QUESTION, HEART_OFF_QUESTION, HEART_SESSION_QUESTION, heartByLap, heartPanelChart, heartSettingsHtml,
  heartStatItem, lapHeartHtml,
} from "./js/heart-rate-view.js";
import {
  LENGTH_MISMATCH_WARN, alignLapPair, comparableLaps, defaultComparePicks, lapMetrics,
  lengthMismatchRatio,
} from "./js/compare-laps.js";
import { bestNAvg } from "./js/lap-stats.js";
import { lapStatItems, peakStatItems, sessionStatsHtml } from "./js/session-stats.js";
import { sectorTableHtml, sessionSectors } from "./js/sectors.js";
import { gearRibbonSvg, ordinal, shiftTableHtml } from "./js/gears.js";
import { LIMIT_KINDS, activeLimitLabels, kindDef, limitGlyphSvg, limitMarkers, limitSummary } from "./js/limits.js";
import { bindGripCircle, gripCircleHtml } from "./js/grip.js";
import {
  balanceHtml, balanceTendency, bindBalance, estimateSteeringRatio, measuredRatioLine, measuredRatioValue, ratioAgrees,
} from "./js/balance.js";
import {
  healthHtml, nextDaySheet, nextTimeNote, pressureLoop, pressureLoopHtml, recordHotSheet,
} from "./js/health.js";
import {
  ambientText, bandLabel, conditionsBand, conditionsChipHtml, conditionsLegendHtml,
  elevationText, eventAmbient, tempText, trackElevationM,
} from "./js/conditions.js";
import { yearsAvailable, yearReview } from "./js/year-review.js";
import { posterLines, wrappedSeason } from "./js/wrapped.js";
import { bindWrappedStory, wrappedStoryHtml } from "./js/wrapped-story.js";
import { PREVIEW_TYPE, downloadBlob, posterBlob, posterFileName, previewBlob, previewSignature, sharePosterBlob } from "./js/wrapped-image.js";
import { COST_FIELDS, centsToDollars, dollarsToCents, fmtPerSecond, fmtSpend, spendSummary } from "./js/costs.js";
import { api as apiFetch, ApiError, OFFLINE_UNCACHED, OfflineError } from "./js/api.js";
import { clearFailed, clearOffline, forgetHeartRate, onSyncChange, pendingCount, removeCachedPrefix, resolveId, syncStatus, tempIdState } from "./js/offline.js";
import { scheduleWarm } from "./js/prefetch.js";
import { confettiBurst, detectPB } from "./js/celebrate.js";
import { DEFAULT_CHECKLIST } from "./js/checklist.js";
import { renderTrackMap, traceIndexAtFraction } from "./js/trackmap.js";
import { bindMapViewer, destroyMapViewer, mapViewerHtml } from "./js/map-viewer.js";
import { themeToggleHtml, wireThemeToggle } from "./js/theme.js";
import { bindTelemetryImport } from "./js/import/ui.js";
import { reviewAuto } from "./js/import/auto.js";
import { sessionsToCreate, stagedSummary } from "./js/event-form.js";
import {
  AXLE_KEYS, CORNER_KEYS, PART_KINDS, PART_REFS, SETUP_FIELDS,
  catalogCarLabel, catalogCarName, catalogPrefill,
  BASELINE_FIELDS, comparisonSheet, defaultMeasurementUnit, diffSetups, equipSwapsOff, flatLabel, fmtCost, fmtHours, fmtRemaining, fmtSetupValue,
  isTireKind, partTitle, previousSheet,
  matchCatalogCars, partOdometerLine, vehicleOdometerLine,
  partKindLabel, partStatus, setupFieldFor, setupStep, setupToDisplay, setupToStored, setupUnit,
  defaultSwapChoice, swapSessionChoices, swapSessionEvent, unmatchedCars, vehicleLogbook, vehicleTileLine, wearLimitHint,
} from "./js/garage.js";
import { UNIT_SYSTEMS, cacheUnits, clearUnitsCache, currentUnits, fmtDist, fmtSpeedKph, speedUnit, tempInputSpec, tempToDisplay, tempToStored, tempUnit, usUnits } from "./js/units.js";
import { initPullRefresh } from "./js/pull-refresh.js";
import { initAnalytics, openConsentBanner, trackPageView } from "./js/analytics.js";
import { PROFILE_GROUPS, profileBody, profileSections } from "./js/profile.js";
import { sampleStarts } from "./js/sample.js";
import {
  HISTORY_TITLE, bindHistoryImport, clearHistoryDraft, importedText, undoQuestion, undoneText,
} from "./js/import/history-ui.js";
import { inviteExpiryText, lastViewedText, studentLine } from "./js/coaching.js";
import {
  COMMENTS_HEADING,
  COMMENT_PLACEHOLDER,
  REPLY_PLACEHOLDER,
  REPORT_EMAIL,
  REPORT_LABEL,
  THREAD_CLOSED,
  WHOLE_SESSION,
  canReply,
  coachAudienceNote,
  commentCountText,
  commentCounts,
  commentError,
  commentPlace,
  commentMarkers,
  commentThreads,
  commentWhen,
  feedLine,
  groupComments,
  placeFromCursor,
  reportBody,
  reportSubject,
  threadTitle,
  unreadLine,
} from "./js/comments.js";
import { EXPORT_FILES, EXPORT_OFFLINE, exportErrorText, exportFilename, exportStoppedPartway, exportUrl } from "./js/export.js";
import {
  canCompareEvents, canSaveLapVideo, canUseAICoach, canUseGarage, canUseSetups, canViewChannels, canViewCornerTrends,
  canViewHeartRate, canViewSpend,
  canViewYearInReview, entitlementSummary, isPro, manageUrl,
} from "./js/entitlement.js";
import {
  COACH_DISCLAIMER, COACH_ENTRIES, COACH_GEMINI_NOTE, COACH_NAME, COACH_OFFLINE, COACH_PRO_WHAT, COACH_PROVIDERS, appendCoachNote, coachContext,
  coachErrorText, coachMarkdownHtml, coachSaveLabel, modelOptionsHtml, modelPlaceholder, providerName, resolveModelInput,
  streamCoach, verifyCoachKey,
} from "./js/ai-coach.js";
import {
  aiCredential, aiKeyState, clearAiKeys, forgetAiKey, loadAiKeys, refreshAiModels, saveAiKey, setAiActive, setAiModel,
} from "./js/ai-keys.js";
import {
  PLANS_DISABLED, billedText, checkoutIdFrom, endedText, fmtPlanPrice, plansEnabled, subscribeLabel, trialLine,
} from "./js/billing.js";
import { clipStorageLine, lapVideoList, lapVideoStep, playbackStartMs } from "./js/import/clip.js";
import { cutOrEncodeClip } from "./js/import/clipencode.js";
import {
  GOOGLE_PERMISSIONS_URL, YOUTUBE_CONNECT_TEXT, YOUTUBE_DEFAULT_PRIVACY, YOUTUBE_DELETE_NOTE, YOUTUBE_DISCONNECT_NOTE,
  YOUTUBE_KIDS_TEXT, YOUTUBE_LINKS, YOUTUBE_OFFLINE, YOUTUBE_PRIVACY, YOUTUBE_RESULT_TEXT, youtubeAccountLine,
  youtubeIsPending, youtubeOffer, youtubeRequestError, youtubeStatusLine,
} from "./js/youtube.js";
import {
  clipBannerText, clipSessionLines, createClipUploads, liveComplete, liveCreate, livePutPart,
} from "./js/import/clip-upload.js";

const $app = document.getElementById("app");

// Host shown in share URLs.
const serverHost = () => location.host;

// What a track's progress chart says in its place until there are two timed
// events to draw a line between — the same words on all three clients.
const CHART_WAITS = "The chart starts once two events here have a lap time.";

// ---------- a coach reading a student's logbook (NS-38) ----------------------
//
// Under #/student/<id>/… the event, track and lap-compare pages render a
// driver's logbook for their coach, read-only. `viewing` is that driver —
// { id, name, picture, pro, profile }, from their /me/profile under the coach
// mount — and null everywhere else; route() resets it on every navigation.
// Three things follow from it, and the reused pages go through them rather
// than knowing about coaching:
//   - api() reads through /api/students/<id>, which the server answers as the
//     student, GET only; a write is refused here before it is sent. The one
//     exception is `own: true` — a coach's comments (NS-52), which are the
//     coach's own data and go through the coach's own /api routes.
//   - L() keeps a link inside the student's logbook.
//   - ent() is the entitlement the channel panel opens by: the student's tier,
//     not the coach's, because the student is the one who paid for it.
// The sample logbook (NS-64) under #/sample is the same thing with a made-up
// driver: the server's files at /api/sample in place of a student, so
// `viewing.sample` is true and there is nobody to comment to. What differs
// between the two is carried here as the two prefixes — `api` in front of a
// read, `hash` in front of a link — and nothing builds either from the id.
let viewing = null;
// One shared event or session (NS-48), opened from /share/(e|s)/<token> by
// anyone with the link: the same event page, read-only, rendered from the
// public payload — { kind, prefix, token, name, pro, event } — rather than
// from /api, with the *owner's* tier opening the channel panel as a student's
// does for their coach. Null everywhere else.
let sharedView = null;
const readOnly = () => viewing != null || sharedView != null;
const L = (hash) => (viewing ? `${viewing.hash}${hash.slice(1)}` : hash);
const ent = () =>
  viewing
    ? { tier: viewing.pro ? "pro" : "free" }
    : sharedView
      ? { tier: sharedView.pro ? "pro" : "free" }
      : state.entitlement;

// What a coach is told where the student's channels stop at the free half —
// in place of the paywall, which is the student's to answer, not theirs.
const studentFreeNote = () =>
  `${esc(viewing?.name || "This driver")} is on the free plan, so you see lap times, racing lines and the ` +
  "speed, throttle and brake traces. The rest shows once they have Pro.";

// The same sentence for anyone opening a shared event or session (NS-48) —
// a statement about the driver's plan, never an offer to the reader.
const sharedFreeNote = () =>
  `${esc(sharedView?.name || "This driver")} is on the free plan, so this link shows the lap times, the racing ` +
  "line and the speed, throttle and brake traces.";
const readOnlyFreeNote = () => (sharedView ? sharedFreeNote() : studentFreeNote());

// The sample's driver has Pro, so every chart in it opens; a viewer who
// doesn't is told once, above the channel charts, what they would keep. A
// statement, not an offer: no price and no button.
const sampleProNoteHtml = () =>
  viewing?.sample && !isPro(state.entitlement)
    ? proNoteHtml("This sample shows Pro. On the free plan you keep the speed, throttle and brake traces.")
    : "";

// API wrapper: a 401 anywhere means the session is gone — show the login view.
async function api(path, opts) {
  if (viewing && !opts?.own) {
    if ((opts?.method || "GET").toUpperCase() !== "GET") throw new Error("This logbook is read-only.");
    path = `${viewing.api}${path}`;
  }
  try {
    return await apiFetch(path, opts);
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      renderLogin();
      throw new Error("unauthorized");
    }
    throw err;
  }
}

// ---------- shared helpers ---------------------------------------------------

const CONDITIONS = [
  ["dry", "☀️ Dry"],
  ["damp", "🌦️ Damp"],
  ["wet", "🌧️ Wet"],
  ["mixed", "⛅ Mixed"],
];
const condLabel = (c) => (CONDITIONS.find(([v]) => v === c) || [])[1] ?? "";
// Sky plus air temperature. The temperature reconciles the two sources rather
// than showing both (#191): what the sessions' telemetry recorded if any did —
// a range when the day warmed up — else the number the driver typed. Neither
// is ever written from the other; they only meet here.
const fmtConditions = (e) =>
  [condLabel(e.conditions), ambientText(eventAmbient(e), usUnits())].filter(Boolean).join(" · ");

// ---------- tier / paywall ---------------------------------------------------

// Everything the client decides about tier goes through js/entitlement.js
// (ported under the same names to both apps). `state.entitlement` is whatever
// GET /api/me last said — read, never recomputed from the clock, so the cached
// answer stands offline: a driver who was Pro at the last sync keeps their
// analysis in a paddock with no signal.
const pro = () => isPro(ent());

const PRO_PRICE = "$1.99/month or $19.99/year";

// Every paywall on the web. With Stripe selling (NS-49) its primary action is
// Subscribe, which goes to Settings — the one place that mints a checkout, so
// the plan chooser lives only there — and the phone apps are the second way
// in. Without it, the phone apps are the only way in, as before. `underHeading`
// is for the whole-page gates, where the route's own <h1> already names the
// feature and a second heading just says it twice.
function proPanelHtml(heading, what, { underHeading = false } = {}) {
  const subscribe = subscribeLabel(state.plans);
  return `<div class="panel pro-panel">
    <div class="pro-badge">Pro</div>
    ${underHeading ? "" : `<h3>${esc(heading)}</h3>`}
    <p>${what}</p>
    <p class="hint">Track Evolution Pro is ${PRO_PRICE}, and it covers all three apps and this
      site — your logbook, sharing, lap times and telemetry import stay free forever.</p>
    ${
      subscribe
        ? `<div class="btn-row"><a class="btn small primary" href="#/settings">${esc(subscribe)}</a></div>
           <p class="hint" style="margin-top:8px">Or subscribe in the
             <a href="${APP_STORE_URL}" target="_blank" rel="noopener">iPhone</a> or
             <a href="${PLAY_STORE_URL}" target="_blank" rel="noopener">Android</a> app — the
             subscription follows your account, not the device.</p>`
        : `<div class="btn-row">
             <a class="btn small primary" href="${APP_STORE_URL}" target="_blank" rel="noopener">Subscribe on iPhone ↗</a>
             <a class="btn small primary" href="${PLAY_STORE_URL}" target="_blank" rel="noopener">Subscribe on Android ↗</a>
           </div>
           <p class="hint" style="margin-top:8px">Already subscribed? Sign in to the app with this
             account — the subscription follows the account, not the device.</p>`
    }
  </div>`;
}

// A one-line Pro note, for places where the full panel would be too loud —
// import is free, so the dropzone is not a paywall, but a free account should
// learn *before* importing that the channel graphs inside the file are the Pro
// half. The client can't tell a session that never had channels from one whose
// channels were stripped, so the honest place to say it is next to the import.
function proNoteHtml(text) {
  return `<div class="pro-note"><span class="pro-badge">Pro</span> ${text}</div>`;
}

// What the Pro half of a channel blob is (#264): a free account keeps the
// speed, throttle and brake traces and the server strips the rest, so this is
// the one sentence every free channel panel ends on. "Where the recording
// carries them" because a GoPro clip has none of these for anyone.
const PRO_CHANNELS_NOTE =
  "Pro adds every other channel the recording carries, sector splits, lap deltas, grip and car health.";

// What a free account gets from an import — said the same way wherever the
// importer is offered, because the event page and the new-event form used to
// disagree about which traces were free.
const IMPORT_FREE_NOTE =
  "Importing is free: lap times, the racing line, and speed, throttle and brake traces. " + PRO_CHANNELS_NOTE;

// ---------- the AI Coach (#319) ----------------------------------------------
//
// A drawer, not a route, so the charts it talks about stay on screen: fixed to
// the right edge, and at desktop widths the page makes room for it (the
// `coach-open` body class) rather than being covered. It opens from a session
// card, the two-lap compare and the event page, each seeding its own context
// and opening question (js/ai-coach.js), and it is for your own logbook only:
// never offered when readOnly() — a coach's view of a student, a shared event
// or session, a share page.
//
// The request goes straight to fetch through streamCoach, never through api():
// it is neither cached nor queued, and its refusals — the 402 paywall, a
// provider's 424 / 429 / 502 — are drawn here in the drawer, never as the sync
// banner.

let coach = null;
// Set when a button found no key: Settings scrolls to the AI Coach block.
let focusAiCoachSettings = false;

function closeCoach() {
  if (!coach) return;
  coach.abort?.abort();
  coach.el.remove();
  coach = null;
  document.body.classList.remove("coach-open");
  // The page just got its width back: let the canvases and charts re-measure.
  window.dispatchEvent(new Event("resize"));
}

// An entry point's button — nothing at all in a read-only view. `data` is the
// extra attributes the view finds it by.
function coachButtonHtml(entry, data = "", cls = "btn small") {
  if (readOnly()) return "";
  return `<button type="button" class="${cls}" data-coach="${entry}" ${data}>${esc(COACH_ENTRIES[entry].button)}<span class="coach-offline" hidden> · ${COACH_OFFLINE}</span></button>`;
}

// Offline, the buttons are disabled and say why. Repainted with the sync
// banner, so they follow the connection while the page is open.
function paintCoachButtons() {
  document.querySelectorAll("[data-coach]").forEach((btn) => {
    btn.disabled = syncStatus.offline;
    const note = btn.querySelector(".coach-offline");
    if (note) note.hidden = !syncStatus.offline;
  });
}

// What a click does: with no key (and nothing connected) it opens the Settings
// block instead of a dead panel; otherwise the drawer. A free account gets the
// drawer too — the Pro offer is drawn in it.
async function startCoach(opts) {
  if (readOnly() || syncStatus.offline) return;
  await loadAiKeys();
  if (canUseAICoach(state.entitlement) && !aiCredential()) {
    focusAiCoachSettings = true;
    location.hash = "#/settings";
    return;
  }
  openCoach(opts);
}

// opts: { entry, context, subtitle, save(reply) → Promise }.
function openCoach(opts) {
  closeCoach();
  const el = document.createElement("aside");
  el.className = "coach-drawer";
  el.setAttribute("aria-label", COACH_NAME);
  el.innerHTML = `
    <header class="coach-head">
      <div><strong>${COACH_NAME}</strong> <span class="hint-inline">${esc(opts.subtitle || COACH_ENTRIES[opts.entry].title)}</span></div>
      <button type="button" class="btn small ghost" data-coach-close aria-label="Close the ${COACH_NAME}">✕</button>
    </header>
    <div class="coach-log" role="log" aria-live="polite"></div>
    <form class="coach-ask">
      <textarea name="q" rows="2" maxlength="4000" placeholder="Ask a follow-up…" aria-label="Ask a follow-up"></textarea>
      <button class="btn small primary">Send</button>
    </form>
    <div class="coach-foot hint"></div>`;
  document.body.append(el);
  document.body.classList.add("coach-open");
  window.dispatchEvent(new Event("resize"));
  coach = { ...opts, el, messages: [], busy: false, abort: null };
  el.querySelector("[data-coach-close]").onclick = closeCoach;
  const form = el.querySelector(".coach-ask");
  form.onsubmit = (evt) => {
    evt.preventDefault();
    const text = form.q.value.trim();
    if (!text || coach?.busy) return;
    form.q.value = "";
    coachAsk(text);
  };
  form.q.onkeydown = (evt) => {
    if (evt.key === "Enter" && !evt.shiftKey) {
      evt.preventDefault();
      form.requestSubmit();
    }
  };
  if (!canUseAICoach(state.entitlement)) return coachPaywall();
  const cred = aiCredential();
  el.querySelector(".coach-foot").textContent = `Runs on your ${providerName(cred?.provider)} account. ${COACH_DISCLAIMER}`;
  coachAsk(COACH_ENTRIES[opts.entry].question);
}

// A 402 is an offer, not an error: the paywall, in the drawer.
function coachPaywall() {
  if (!coach) return;
  coach.el.querySelector(".coach-log").innerHTML = proPanelHtml(COACH_NAME, COACH_PRO_WHAT);
  coach.el.querySelector(".coach-ask").hidden = true;
  coach.el.querySelector(".coach-foot").hidden = true;
}

async function coachAsk(text) {
  const c = coach;
  if (!c || c.busy) return;
  const cred = aiCredential();
  if (!cred) return closeCoach();
  c.busy = true;
  const log = c.el.querySelector(".coach-log");
  const send = c.el.querySelector(".coach-ask button");
  send.disabled = true;
  const turn = document.createElement("div");
  turn.className = "coach-turn";
  turn.innerHTML = `
    <div class="coach-q">${esc(text)}</div>
    <div class="coach-progress hint" role="status">Thinking…</div>
    <div class="coach-a"></div>
    <div class="coach-after"></div>`;
  log.append(turn);
  const [progress, answer, after] = [".coach-progress", ".coach-a", ".coach-after"].map((s) => turn.querySelector(s));
  const follow = () => (log.scrollTop = log.scrollHeight);
  follow();

  c.messages.push({ role: "user", content: text });
  c.abort = new AbortController();
  let reply = "";
  const result = await streamCoach(
    {
      credential: cred,
      body: { context: c.context, messages: c.messages, ...(cred.model ? { model: cred.model } : {}) },
      signal: c.abort.signal,
    },
    {
      onText(delta) {
        reply += delta;
        // Escaped text and a safe Markdown subset — never the model's HTML.
        answer.innerHTML = coachMarkdownHtml(reply);
        follow();
      },
      onTool(tool) {
        progress.textContent = typeof tool.label === "string" && tool.label ? tool.label : "Reading your logbook…";
      },
    }
  );
  // Closed (or the page changed) while it was answering.
  if (coach !== c) return;
  c.busy = false;
  c.abort = null;
  send.disabled = false;
  progress.hidden = true;

  if (result.kind === "unauthorized") {
    closeCoach();
    return renderLogin();
  }
  if (result.kind === "paywall") return coachPaywall();
  if (result.kind === "done") {
    const answered = Boolean(reply.trim());
    if (answered) c.messages.push({ role: "assistant", content: reply });
    else {
      // Nothing came back, so the question leaves the conversation too.
      c.messages.pop();
      answer.innerHTML = `<p class="hint">The ${COACH_NAME} had nothing to add.</p>`;
    }
    if (result.message) after.insertAdjacentHTML("beforeend", `<div class="hint coach-stop">${esc(result.message)}</div>`);
    if (answered) coachSaveRow(c, after, reply);
    return follow();
  }
  // Refused or failed: the question was not answered, so it leaves the
  // conversation and "Try again" asks it afresh.
  c.messages.pop();
  if (result.kind === "aborted") return;
  const message =
    result.kind === "offline" ? `The ${COACH_NAME} ${COACH_OFFLINE}.` : coachErrorText(result.status, result.error, cred.provider);
  after.insertAdjacentHTML(
    "beforeend",
    `<div class="error-banner">${esc(message)}</div>
     <div class="btn-row">
       <button type="button" class="btn small" data-coach-retry>Try again</button>
       ${result.status === 424 || result.status === 400 ? `<a class="btn small ghost" href="#/settings" data-coach-settings>Open Settings</a>` : ""}
     </div>`
  );
  after.querySelector("[data-coach-retry]").onclick = () => {
    turn.remove();
    coachAsk(text);
  };
  const toSettings = after.querySelector("[data-coach-settings]");
  if (toSettings) toSettings.onclick = () => (focusAiCoachSettings = true);
  follow();
}

// Keep a reply: appended to the session's or the event's notes through the
// ordinary (queueable, free) write the view handed in.
function coachSaveRow(c, after, reply) {
  if (!c.save) return;
  const row = document.createElement("div");
  row.className = "btn-row coach-save";
  row.innerHTML = `<button type="button" class="btn small">${esc(coachSaveLabel(c.entry))}</button><span class="goal-msg" role="status"></span>`;
  after.append(row);
  const [btn, msg] = [row.querySelector("button"), row.querySelector(".goal-msg")];
  btn.onclick = async () => {
    btn.disabled = true;
    try {
      await c.save(reply);
      msg.textContent = "Saved to notes.";
    } catch (err) {
      btn.disabled = false;
      msg.textContent = err.message;
    }
  };
}

// Settings → AI assistants → AI Coach: one key per provider, which one the
// AI Coach uses, and where the key lives (js/ai-keys.js).
async function drawAiCoachSettings(panel) {
  await loadAiKeys();
  if (!panel.isConnected) return;
  const states = aiKeyState();
  panel.innerHTML =
    COACH_PROVIDERS.map((p) => {
      const s = states.find((x) => x.id === p.id);
      return `<div class="ai-provider" data-ai-provider="${p.id}">
        <label class="dry-toggle" style="float:none;display:flex">
          <input type="radio" name="ai-active" value="${p.id}" ${s.active ? "checked" : ""} ${s.hasKey ? "" : "disabled"}>
          <strong>${esc(p.name)}</strong>
          <span class="hint-inline">${
            s.hasKey ? `key ${esc(s.masked)} · ${s.remembered ? "remembered in this browser" : "held for this tab"}` : "no key yet"
          }</span>
        </label>
        ${
          s.hasKey
            ? `<div class="btn-row">
                <label class="hint-inline" for="ai-model-${p.id}">Model</label>
                <input id="ai-model-${p.id}" data-ai-model list="ai-models-${p.id}" value="${esc(s.model ?? "")}"
                  placeholder="${esc(modelPlaceholder(s.defaultModel))}" autocomplete="off" autocapitalize="off" spellcheck="false">
                <datalist id="ai-models-${p.id}">${modelOptionsHtml(s.models)}</datalist>
                <button type="button" class="btn small" data-ai-forget>Forget key</button>
              </div>
              <div class="hint" style="margin:6px 0 0">Start typing to pick from the models your ${esc(p.name)} account offers, or leave it empty for the default.</div>`
            : `<div class="btn-row">
                <input type="password" data-ai-key placeholder="${esc(p.placeholder)}" autocomplete="off" spellcheck="false" aria-label="${esc(p.name)} API key">
                <button type="button" class="btn small" data-ai-verify>Verify</button>
                <a class="btn small ghost" href="${p.keyUrl}" target="_blank" rel="noopener">Get a key ↗</a>
              </div>
              <label class="dry-toggle" style="float:none;display:flex;margin-top:8px">
                <input type="checkbox" data-ai-remember> Remember on this device
              </label>`
        }
        <div data-ai-connect></div>
        <div data-ai-msg role="status"></div>
      </div>`;
    }).join("") +
    `<div class="hint" style="margin:12px 0 0">A key is held in this tab only and sent with each ${COACH_NAME} request — it is
      <strong>never stored on our servers</strong>. With <em>Remember on this device</em> it is stored in this browser
      until you forget it or sign out. You pay Anthropic, OpenAI or Google directly for what the ${COACH_NAME} uses. ${esc(COACH_GEMINI_NOTE)}</div>`;

  panel.querySelectorAll("[data-ai-provider]").forEach((row) => {
    const id = row.dataset.aiProvider;
    const msg = row.querySelector("[data-ai-msg]");
    const redraw = () => drawAiCoachSettings(panel);
    row.querySelector("input[type=radio]").onchange = async () => {
      await setAiActive(id);
      redraw();
    };
    // The model field completes from the provider's own list (verify reads
    // its models API). The stored list draws at once; the first focus re-reads
    // it, so a model the provider released since the key was verified is
    // there to pick. Typing an id that is not listed is allowed — the
    // provider is the judge of it — and empty means the default.
    const model = row.querySelector("[data-ai-model]");
    if (model) {
      let models = states.find((x) => x.id === id).models;
      let refreshed = false;
      model.onfocus = async () => {
        if (refreshed || syncStatus.offline) return;
        refreshed = true;
        const fresh = await refreshAiModels(id, verifyCoachKey);
        if (!fresh || !row.isConnected) return;
        models = fresh;
        row.querySelector("datalist").innerHTML = modelOptionsHtml(fresh);
      };
      model.onchange = async () => {
        const picked = resolveModelInput(model.value, models);
        model.value = picked ?? "";
        await setAiModel(id, picked);
      };
    }
    const forget = row.querySelector("[data-ai-forget]");
    if (forget)
      forget.onclick = async () => {
        await forgetAiKey(id);
        redraw();
      };
    const verify = row.querySelector("[data-ai-verify]");
    if (verify)
      verify.onclick = async () => {
        const key = row.querySelector("[data-ai-key]").value.trim();
        if (!key) return;
        const remember = row.querySelector("[data-ai-remember]").checked;
        verify.disabled = true;
        msg.innerHTML = `<div class="hint" style="margin:8px 0 0">Checking with ${esc(providerName(id))}…</div>`;
        const res = await verifyCoachKey(id, key);
        if (!panel.isConnected) return;
        if (res.status === 401) return renderLogin();
        if (!res.ok) {
          verify.disabled = false;
          msg.innerHTML = `<div class="error-banner">${esc(res.error)}</div>`;
          return;
        }
        const stored = await saveAiKey(id, { key, models: res.models, defaultModel: res.default_model, remember });
        await redraw();
        if (!stored)
          panel.querySelector(`[data-ai-provider="${id}"] [data-ai-msg]`).innerHTML =
            `<div class="hint" style="margin:8px 0 0">This browser wouldn't store the key, so it is held for this tab only.</div>`;
      };
  });
}

// ---------- garage & setup-sheet renderers -----------------------------------

// Every part in the garage payload, across vehicles — resolves the part ids
// a setup sheet references into names.
const garagePartsById = (garage) =>
  new Map((garage ?? []).flatMap((v) => v.parts.map((p) => [p.id, p])));

const wearBarHtml = (wear) => {
  if (!wear || wear.pct_used == null) return "";
  const pct = Math.round(Math.min(1, wear.pct_used) * 100);
  return `<div class="wear-bar ${partStatus(wear) ?? "ok"}" role="img" aria-label="${pct}% used">
    <span style="width:${Math.max(2, pct)}%"></span></div>`;
};

// One-line wear story for a part: accrued usage, remaining life, and how much
// to trust the projection.
function wearStatusHtml(p) {
  const w = p.wear;
  const bits = [`<span class="t">${fmtHours(w.hours)}</span> on part`];
  if (isTireKind(p.kind)) bits.push(`${w.cycles} heat cycle${w.cycles === 1 ? "" : "s"}`);
  else if (w.events) bits.push(`${w.events} event${w.events === 1 ? "" : "s"}`);
  const remaining = fmtRemaining(w);
  if (remaining) {
    const cls = { due: "unmet", low: "unmet", ok: "met" }[partStatus(w)] ?? "";
    bits.push(`<span class="goal-status ${cls}">${remaining}</span>`);
    bits.push(
      w.source === "measured"
        ? `measured ${Math.round(w.wear_per_hour * 100) / 100} ${esc(w.unit ?? "")}/h`
        : `vs. ${fmtHours(w.expected_hours)} expected`
    );
  } else if (!p.retired_on && p.equipped !== false) {
    bits.push(`<span class="hint-inline">no life estimate — set expected hours or log two measurements</span>`);
  }
  return bits.join(" · ");
}

// The parts on the car right now — a spare on the shelf isn't wearing, so it
// is neither "in service" nor worth an alert until it goes back on. A part
// with no `equipped` (a response cached before 0029) counts as on the car.
const onCarParts = (parts) => parts.filter((p) => !p.retired_on && p.equipped !== false);

// The maintenance items worth shouting about: parts on the car at or near the
// end of their life, worst first.
const garageAlerts = (garage) =>
  (garage ?? [])
    .flatMap((v) =>
      onCarParts(v.parts)
        .map((p) => ({ vehicle: v, part: p, status: partStatus(p.wear) }))
        .filter((a) => a.status === "due" || a.status === "low")
    )
    .sort((a, b) => (a.status === "due" ? 0 : 1) - (b.status === "due" ? 0 : 1));

// The garage page and a car's page both lead with it — maintenance is the
// point of both views, so the chips show outright.
const alertStripHtml = (garage) => {
  const alerts = garageAlerts(garage);
  if (!alerts.length) return "";
  const chips = `<div class="ga-chips">${alerts
    .map(
      (a) => `<a class="ga-chip ${a.status}" href="#/vehicle/${a.vehicle.id}">
        ${esc(partKindLabel(a.part.kind))}${a.part.size ? ` ${esc(a.part.size)}` : ""} — ${
          a.status === "due" ? "replace now" : fmtRemaining(a.part.wear)
        }<span class="ga-veh">${esc(a.vehicle.name)}</span></a>`
    )
    .join("")}</div>`;
  return `<div class="panel garage-alerts">
    <span class="ga-icon" aria-hidden="true">🔧</span>
    <div class="ga-body"><strong>Maintenance due</strong>${chips}</div>
  </div>`;
};

// Compact spec-sheet rendering of a setup: one box per field group, values
// that differ from `prev` highlighted. prev=null renders without highlights.
function setupSheetHtml(sheet, prev, partsById) {
  const units = currentUnits();
  const changed = new Set(diffSetups(prev, sheet).map((d) => d.key));
  // Values are stored in psi/gal and shown in the user's system; the diff
  // (and the "changed" highlight) runs on stored values, so it is unaffected.
  const sv = (f, key, value) =>
    `<span class="sv${changed.has(key) && prev ? " changed" : ""}">${esc(String(setupToDisplay(f, value, units)))}</span>`;
  const labelHtml = (f) => {
    const unit = setupUnit(f, units);
    return `${f.label}${unit ? ` <em>${unit}</em>` : ""}`;
  };
  const boxes = [];
  for (const f of SETUP_FIELDS) {
    if (f.shape === "number") {
      if (sheet[f.key] == null) continue;
      boxes.push(
        `<div class="setup-box"><span class="sb-label">${labelHtml(f)}</span>
         <span class="sb-vals">${sv(f, f.key, sheet[f.key])}</span></div>`
      );
      continue;
    }
    const group = sheet[f.key];
    if (!group) continue;
    const keys = f.shape === "corners" ? CORNER_KEYS : AXLE_KEYS;
    const vals = keys
      .filter(([k]) => group[k] != null)
      .map(([k, lbl]) => `<span class="sv-wrap" title="${f.label} ${lbl}">${sv(f, `${f.key}.${k}`, group[k])}</span>`);
    if (!vals.length) continue;
    boxes.push(
      `<div class="setup-box"><span class="sb-label">${labelHtml(f)}</span>
       <span class="sb-vals">${vals.join('<span class="sep">/</span>')}</span></div>`
    );
  }
  for (const [key, label] of PART_REFS) {
    if (sheet[key] == null) continue;
    const p = partsById?.get(sheet[key]);
    boxes.push(
      `<div class="setup-box"><span class="sb-label">${label}</span>
       <span class="sb-vals"><span class="sv${changed.has(key) && prev ? " changed" : ""}">${esc(p ? partTitle(p) : `#${sheet[key]}`)}</span></span></div>`
    );
  }
  return `${boxes.length ? `<div class="setup-grid">${boxes.join("")}</div>` : ""}
    ${sheet.notes ? `<div class="notes-block">${esc(sheet.notes)}</div>` : ""}`;
}

// The numeric inputs for a list of field specs (SETUP_FIELDS, or a car
// baseline's narrower BASELINE_FIELDS), named sf:<flat-key> and read back by
// readSetupForm. Pre-filled values are converted into the user's system here
// and back to the stored one on read — the form never holds a stored value.
function setupFieldInputsHtml(sheet, specs) {
  const units = currentUnits();
  const val = (f, sub) => {
    const v = sub ? sheet?.[f.key]?.[sub] : sheet?.[f.key];
    return setupToDisplay(f, v, units) ?? "";
  };
  const label = (f) => {
    const unit = setupUnit(f, units);
    return `${f.label}${unit ? ` (${unit})` : ""}`;
  };
  return specs.map((f) => {
    if (f.shape === "number")
      return `<div class="field"><label>${label(f)}</label>
        <input name="sf:${f.key}" type="number" step="${setupStep(f, units)}" inputmode="decimal" value="${val(f)}"></div>`;
    const keys = f.shape === "corners" ? CORNER_KEYS : AXLE_KEYS;
    return `<div class="field"><label>${label(f)}</label>
      <div class="setup-inputs ${f.shape}">${keys
        .map(
          ([k, lbl]) =>
            `<input name="sf:${f.key}.${k}" type="number" step="${setupStep(f, units)}" inputmode="decimal"
               placeholder="${lbl}" aria-label="${f.label} ${lbl}" value="${val(f, k)}">`
        )
        .join("")}</div></div>`;
  }).join("");
}

// The editable form for one day's sheet; blank inputs mean "not recorded".
// `own` is a day that already has a sheet of its own, which can be removed —
// back to what it inherits when there is something to inherit (`inherits`).
function setupFormHtml(day, sheet, partOptions, own, inherits) {
  const fields = setupFieldInputsHtml(sheet, SETUP_FIELDS);
  const refs = PART_REFS.map(([key, label, kind]) => {
    const opts = partOptions.filter((p) => p.kind === kind);
    if (!opts.length) return "";
    return `<div class="field"><label>${label}</label>
      <select name="sf:${key}"><option value="">—</option>${opts
        .map(
          (p) => `<option value="${p.id}"${sheet?.[key] === p.id ? " selected" : ""}>${esc(partTitle(p))}${
            p.retired_on ? " (retired)" : p.equipped === false ? " (spare)" : ""
          }</option>`
        )
        .join("")}</select></div>`;
  }).join("");
  return `<form class="panel setup-form" data-setup-form="${day}">
    <div class="form-grid setup-form-grid">${fields}${refs}</div>
    <div class="field"><label>Setup notes</label>
      <textarea name="sf:notes" placeholder="What changed and why — pushing in T5, went two clicks stiffer front…">${esc(sheet?.notes ?? "")}</textarea></div>
    <div class="btn-row">
      <button class="btn small primary">Save day ${day} setup</button>
      <button class="btn small" type="button" data-setup-cancel="${day}">Cancel</button>
      ${own ? `<button class="btn small danger" type="button" data-setup-del="${day}">${inherits ? "Reset to inherited" : "Delete"}</button>` : ""}
      <span class="goal-msg" data-setup-msg="${day}"></span>
    </div>
  </form>`;
}

function readSetupForm(form) {
  const units = currentUnits();
  const out = {};
  for (const el of form.elements) {
    if (!el.name?.startsWith("sf:")) continue;
    const raw = el.value.trim();
    if (raw === "") continue;
    const [root, sub] = el.name.slice(3).split(".");
    if (root === "notes") {
      out.notes = raw;
      continue;
    }
    const num = Number(raw);
    if (!Number.isFinite(num)) continue;
    const field = setupFieldFor(root);
    const v = PART_REFS.some(([k]) => k === root) ? Math.round(num) : field ? setupToStored(field, num, units) : num;
    if (sub) (out[root] ??= {})[sub] = v;
    else out[root] = v;
  }
  return out;
}

// "Camber F −3.0 → −3.2" chips for the track page's correlation table.
function diffChipsHtml(prev, cur, partsById, max = 8) {
  const fmtV = (key, v) => {
    if (v == null) return "—";
    if (PART_REFS.some(([k]) => k === key)) {
      const p = partsById?.get(v);
      return p ? partTitle(p) : `#${v}`;
    }
    return fmtSetupValue(key, v, currentUnits());
  };
  const diffs = diffSetups(prev, cur);
  if (!diffs.length) return `<span class="hint-inline">no changes</span>`;
  const chips = diffs
    .slice(0, max)
    .map(
      (d) => `<span class="diff-chip"><span class="dc-label">${esc(flatLabel(d.key))}</span>
        ${prev ? `${esc(fmtV(d.key, d.from))} → ` : ""}<b>${esc(fmtV(d.key, d.to))}</b></span>`
    )
    .join("");
  return chips + (diffs.length > max ? ` <span class="hint-inline">+${diffs.length - max} more</span>` : "");
}

// Track page: what changed setup-wise across visits, next to what it did to
// the times. One row per event-day sheet in date order; the Changes column
// diffs against the previous sheet, so the human does the causal reasoning —
// this table just does the recall a paper notebook can't.
function setupHistoryHtml(setupRows, partsById) {
  if (!setupRows?.length) return "";
  const rows = setupRows
    .map((r, i) => {
      const prev = setupRows[i - 1] ?? null;
      return `<tr class="rowlink" data-href="#/event/${r.event_id}">
        <td class="date">${fmtDate(r.start_date)}${r.day > 1 ? ` <span class="hint-inline">day ${r.day}</span>` : ""}</td>
        <td>${fmtConditions(r)}</td>
        <td class="num">${fmtMs(r.best_ms)}</td>
        <td class="num">${fmtConsistency(r.consistency)}</td>
        <td class="diff-cell">${
          prev
            ? diffChipsHtml(prev.data, r.data, partsById)
            : `<span class="diff-chip baseline">baseline — ${diffSetups(null, r.data).length} values logged</span>${
                r.data.notes ? ` <span class="hint-inline">${esc(r.data.notes)}</span>` : ""
              }`
        }</td>
      </tr>`;
    })
    .join("");
  return `<h2>Setup vs. lap times</h2>
    <div class="hint" style="margin:0 0 4px">Every setup sheet here, oldest first, with what changed. Best and consistency are the event's.</div>
    <div class="table-wrap"><table><thead><tr><th>Date</th><th>Conditions</th><th class="num">Best</th><th class="num">Consistency</th><th>Setup changes</th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;
}

// ISO date of an event's Nth day (day 1 = start_date).
function eventDayISO(startDate, day) {
  const d = new Date(startDate + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + day - 1);
  return d.toISOString().slice(0, 10);
}

// Dashboard hero for the nearest upcoming event: countdown, checklist
// progress ring, and the still-open items by name.
function heroEventHtml(e) {
  const cl = e.checklist || [];
  const done = cl.filter((i) => i.done).length;
  const open = cl.filter((i) => !i.done);
  const R = 30;
  const C = 2 * Math.PI * R;
  const ring = cl.length
    ? `<div class="hero-ring">
        <div class="ring-box">
          <svg width="76" height="76" viewBox="0 0 76 76" aria-hidden="true">
            <circle cx="38" cy="38" r="${R}" fill="none" stroke="var(--surface-raised)" stroke-width="7"/>
            <circle cx="38" cy="38" r="${R}" fill="none" stroke="var(--accent)" stroke-width="7" stroke-linecap="round"
              stroke-dasharray="${((done / cl.length) * C).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 38 38)"/>
          </svg>
          <span class="ring-label">${done}/${cl.length}</span>
        </div>
        <div class="ring-cap"><b>Prep checklist</b><br>${
          open.length
            ? `Still open: ${esc(open.slice(0, 2).map((i) => i.text).join(", "))}${open.length > 2 ? ` +${open.length - 2} more` : ""}`
            : "All done ✓"
        }</div>
      </div>`
    : "";
  return `<a class="hero-event" href="#/event/${e.id}">
    <div class="hero-main">
      <span class="hero-kicker">Next event</span>
      <div class="hero-track">${esc(e.track_name)}</div>
      <div class="hero-meta">${fmtDate(e.start_date)}${e.club ? " · " + esc(e.club) : ""}${e.run_group ? " · " + esc(e.run_group) : ""}</div>
      <div class="hero-count">${fmtCountdown(e.start_date)}</div>
    </div>
    ${ring}
    <span class="btn">${cl.length && open.length ? "Finish prep →" : "Open event →"}</span>
  </a>`;
}

// The next event's car, when something on it needs attention first (NS-37) —
// the one thing the dashboard still says about the garage now the garage has
// its own page. Its own link under the hero, since the hero is a link already.
function heroGarageHtml(e, garage) {
  const v = e.vehicle_id == null ? null : garage.find((x) => x.id === e.vehicle_id);
  const alerts = v ? garageAlerts([v]) : [];
  if (!alerts.length) return "";
  const [first] = alerts;
  const more = alerts.length - 1;
  return `<a class="hero-garage ${first.status}" href="#/vehicle/${v.id}">
    <span aria-hidden="true">🔧</span> ${esc(partKindLabel(first.part.kind))} ${
      first.status === "due" ? "due" : "due soon"
    } on the ${esc(v.name)}${more ? ` · +${more} more` : ""} →</a>`;
}

const todayISO = () => new Date().toISOString().slice(0, 10);
const isUpcoming = (e) => e.start_date > todayISO();
function daysUntil(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((new Date(y, m - 1, d) - today) / 86400000);
}
const fmtCountdown = (iso) => {
  const dd = daysUntil(iso);
  return dd <= 0 ? "Today" : dd === 1 ? "Tomorrow" : `In ${dd} days`;
};

// The list the event page's "Use my list" button actually uses: the user's own
// (Settings → Prep checklist, stored server-side), else the app's built-in one.
// `state.me` is loaded by ensureMe() before any view renders.
const checklistTemplate = () => state.me?.checklist_template ?? DEFAULT_CHECKLIST;

// ---------- branding & footer ------------------------------------------------

// Speedshift.io mark: two diagonal bars (inlined from speedshift.io/logo.svg),
// tinted via CSS variable instead of brand amber.
const ssBars = (cls, fill) => `<svg class="${cls}" viewBox="0 0 429 629" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <rect x="0.589722" y="115.848" width="163" height="442.765" transform="rotate(-44.9265 0.589722 115.848)" fill="${fill}"/>
  <rect x="311.969" y="198.246" width="163" height="442.765" transform="rotate(44.5184 311.969 198.246)" fill="${fill}"/>
</svg>`;
const SS_LOGO = ssBars("ss-logo", "var(--accent-ink)");
// App mark: the bars on a lime circle (dark text always sits on the lime fill).
const appLogoHtml = (cls = "") => `<span class="app-logo${cls ? " " + cls : ""}">${ssBars("", "var(--accent-contrast)")}</span>`;

// Small portions of track- and AI-inspired things to buy the maker.
const TIP_ITEMS = [
  "a coffee ☕",
  "a beer 🍺",
  "some tires 🛞",
  "a set of brake pads 🛑",
  "a tank of race fuel ⛽",
  "a set of spark plugs ⚡",
  "some Claude tokens 🤖",
  "some Codex time 💻",
  "some track time 🏁",
  "an oil change 🛢️",
  "some GPU hours 🔥",
];
const TIP_URL = "https://buymeacoffee.com/speedshift";
const REPO_URL = "https://github.com/Richie97/track-history";
const DOCS_URL = "https://docs.trackevolution.app";
// The newcomer's guide (what an HPDE is, what you need, where to find one) —
// linked from the first-run welcome card and from Settings on every client.
const TRACK_DAYS_URL = `${DOCS_URL}/docs/track-days.html`;
const APP_STORE_URL = "https://apps.apple.com/us/app/track-evolution/id6792941186";
const PLAY_STORE_URL = "https://play.google.com/store/apps/details?id=app.trackevolution";

let tipIdx = 0;
let tipTimer = null;
function startTipRotator() {
  if (tipTimer) return; // singleton — footer re-renders shouldn't stack intervals
  tipTimer = setInterval(() => {
    const el = document.querySelector(".tip-blank");
    if (!el) return;
    tipIdx = (tipIdx + 1) % TIP_ITEMS.length;
    el.style.opacity = "0";
    setTimeout(() => {
      el.textContent = TIP_ITEMS[tipIdx];
      el.style.opacity = "1";
    }, 220);
  }, 4000);
}

// legal:true adds the Privacy/Terms links — used on signed-out and public
// pages (login, unreachable, share), where the account menu's Settings page
// (which carries them for signed-in users) isn't reachable.
function footerHtml({ legal = false } = {}) {
  startTipRotator();
  return `<footer class="site-footer">
    <span class="footer-left">
      <span>© ${new Date().getFullYear()} Speedshift LLC</span>
      <span class="footer-vob"><svg class="footer-vob-star" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z"/></svg>Veteran-owned business</span>
      ${
        legal
          ? `<a class="footer-link" href="${DOCS_URL}/docs/privacy.html" target="_blank" rel="noopener">Privacy</a>
      <a class="footer-link" href="${DOCS_URL}/docs/terms.html" target="_blank" rel="noopener">Terms</a>
      <button type="button" class="footer-link" data-consent-open>Cookies</button>`
          : ""
      }
      <a class="contribute-link" href="${REPO_URL}" target="_blank" rel="noopener"
         data-tip="Fix my bugs — or add your own 🐛">
        Contribute ↗
      </a>
    </span>
    <a class="tip-btn" href="${TIP_URL}" target="_blank" rel="noopener">
      Buy me <span class="tip-blank">${TIP_ITEMS[tipIdx]}</span>
    </a>
    <a class="ss-credit" href="https://speedshift.io" target="_blank" rel="noopener">
      Built by <span class="ss-mark">${SS_LOGO} <span class="ss-wordmark">Speedshift</span></span>
    </a>
  </footer>`;
}

// ---------- shell & login ----------------------------------------------------

const APPLE_LOGO = `<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45z"/></svg>`;

// "Also in the app stores" under the sign-in buttons. Deliberately not
// carrying APPLE_LOGO: it would sit directly under the Apple sign-in button,
// where a second Apple mark reads as another way to sign in.
//
// The Mac is named in words, not as a third link: the iPad build installs on
// Apple silicon Macs from the same App Store listing (epic #230), so the pair
// the docs site offers everywhere stays a pair here too.
function appStoreLinkHtml() {
  return `<p class="login-store">
    <a href="${APP_STORE_URL}" target="_blank" rel="noopener">Download for iPhone, iPad and Mac ↗</a>
    <a href="${PLAY_STORE_URL}" target="_blank" rel="noopener">Download for Android ↗</a>
  </p>`;
}

// The login screen is static HTML but the Apple button depends on server
// config (a self-hosted instance may not carry Apple credentials), so it's
// injected only after the server says it offers the provider. Errors are
// swallowed: an unreachable server still gets a working Google-only screen.
async function showAppleLoginIfAvailable() {
  try {
    const res = await fetch("/auth/providers");
    if (!res.ok) return;
    const { apple } = await res.json();
    const slot = document.querySelector(".login-buttons");
    if (!apple || !slot || document.getElementById("apple-login")) return;
    slot.insertAdjacentHTML(
      "beforeend",
      `<a class="btn apple" id="apple-login" href="/auth/apple/login">${APPLE_LOGO} Sign in with Apple</a>`
    );
  } catch {}
}

function renderLogin() {
  document.querySelector(".shell")?.remove();
  $app.innerHTML = `
    <div class="login-wrap">
      <div class="login-card">
        <div class="flag">${appLogoHtml("lg")}</div>
        <h1>Track Evolution</h1>
        <p>Lap times, sessions and notes — per track, over time.</p>
        ${pendingInvite() ? `<p class="hint">Sign in — or create a free account — to accept the coaching invite you were sent.</p>` : ""}
        <div class="login-buttons">
          <a class="btn primary" href="/auth/login">Sign in with Google</a>
        </div>
        ${appStoreLinkHtml()}
        ${footerHtml({ legal: true })}
      </div>
    </div>`;
  showAppleLoginIfAvailable();
}

// Rendered when the server can't be reached at all (offline and nothing
// cached) — without this the boot fetch failing would leave a blank page.
function renderUnreachable(err) {
  document.querySelector(".shell")?.remove();
  $app.innerHTML = `
    <div class="login-wrap">
      <span class="login-toggle">${themeToggleHtml()}</span>
      <div class="login-card">
        <div class="flag">${appLogoHtml("lg")}</div>
        <h1>Can't reach the server</h1>
        <p>${esc(serverHost())} didn't answer${
          // The offline layer's own sentence is about a page, not the server;
          // inside these brackets it reads as nonsense.
          err?.message && !(err instanceof OfflineError) ? ` (${esc(err.message)})` : ""
        }. Check your connection and try again.</p>
        <button class="btn primary" id="retry-connect">Try again</button>
        ${footerHtml({ legal: true })}
      </div>
    </div>`;
  wireThemeToggle();
  document.getElementById("retry-connect").onclick = () => route();
}

// The two halves of the app (NS-37): the logbook and the garage. The phones
// draw these as tabs; here they are two links in the top bar, since a tab bar
// on a web page is an imitation of a phone. Settings belongs to neither.
function navSection() {
  const first = (location.hash || "#/").slice(2).split(/[/?]/)[0];
  if (first === "garage" || first === "vehicle") return "garage";
  if (["settings", "coaching", "profile", "coach", "student"].includes(first)) return null;
  return "events";
}

function sectionNavHtml() {
  const cur = navSection();
  const link = (id, href, label, extra = "") =>
    `<a href="${href}" class="${cur === id ? "active" : ""}"${cur === id ? ' aria-current="page"' : ""}>${label}${extra}</a>`;
  return `<nav class="section-nav" aria-label="Sections">
    ${link("events", "#/", "Events")}
    ${link("garage", "#/garage", "Garage", `<span class="nav-badge" id="garage-badge" hidden></span>`)}
  </nav>`;
}

// The Garage link's count: every maintenance reminder (due or low) across the
// cars, the number the Pro GET /api/garage decides. Pages that already read
// /garage report it through noteGarage; everywhere else the shell refreshes it
// in the background at most once a minute, so the count is on every page
// without every page waiting for the garage.
const GARAGE_BADGE_TTL_MS = 60_000;

function noteGarage(garage) {
  state.garageAlertCount = garageAlerts(garage).length;
  state.garageAlertsAt = Date.now();
  paintGarageBadge();
}

function paintGarageBadge() {
  const el = document.getElementById("garage-badge");
  if (!el) return;
  const n = canUseGarage(state.entitlement) ? (state.garageAlertCount ?? 0) : 0;
  el.hidden = !n;
  el.innerHTML = n
    ? `<span aria-hidden="true">${n}</span><span class="visually-hidden">, ${n} maintenance reminder${n === 1 ? "" : "s"}</span>`
    : "";
}

function refreshGarageBadge() {
  if (!canUseGarage(state.entitlement)) return;
  if (state.garageAlertsAt && Date.now() - state.garageAlertsAt < GARAGE_BADGE_TTL_MS) return;
  state.garageAlertsAt = Date.now();
  apiFetch("/garage").then(noteGarage, () => {});
}

function shell(content) {
  const me = state.me;
  $app.innerHTML = `
    <header class="topbar">
      <div class="topbar-inner">
        <a class="brand" href="#/">${appLogoHtml()} <span class="brand-text">Track Evolution</span></a>
        ${sectionNavHtml()}
        <span class="spacer"></span>
        <div class="user-menu add-menu">
          <button class="add-trigger" id="add-trigger" aria-haspopup="menu" aria-expanded="false" aria-label="Add" title="Add">
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 2.5v11M2.5 8h11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
          </button>
          <div class="menu" id="add-dropdown" hidden>
            <a class="menu-item" href="#/new">Add event</a>
            <a class="menu-item" href="#/import">Import laps</a>
            <a class="menu-item" href="#/import/history">Bring in past track days</a>
            <a class="menu-item" href="/get" target="_blank" rel="noopener">Record laps <span class="menu-note">in the phone app ↗</span></a>
          </div>
        </div>
        <div class="user-menu">
          <button class="user-trigger" id="user-trigger" aria-haspopup="menu" aria-expanded="false"
            aria-label="Account menu — ${esc(me?.name || me?.email || "")}">
            ${
              me?.picture
                ? `<img class="avatar" src="${esc(me.picture)}" alt="">`
                : `<span class="avatar avatar-fallback" aria-hidden="true">${esc((me?.name || me?.email || "?").trim().charAt(0).toUpperCase())}</span>`
            }
          </button>
          <div class="menu" id="user-dropdown" hidden>
            <div class="menu-who">${esc(me?.name || me?.email || "")}</div>
            <div class="menu-sep"></div>
            <div class="menu-row">
              <span class="menu-label">Theme</span>
              ${themeToggleHtml()}
            </div>
            <div class="menu-sep"></div>
            <a class="menu-item" href="#/coaching">Coaching <span class="nav-badge" data-comments-badge${me?.comments_unread ? "" : " hidden"}>${me?.comments_unread || ""}</span></a>
            <a class="menu-item" href="#/settings">Settings</a>
            <button class="menu-item" id="logout">Sign out</button>
          </div>
        </div>
      </div>
    </header>
    <div class="shell">
      <div id="sync-banner" class="sync-banner" hidden></div>
      <div id="clip-banner" class="sync-banner clip-banner" role="status" hidden></div>
      <div id="yt-result" class="sync-banner" role="status" hidden></div>
      ${
        viewing?.sample
          ? sampleBannerHtml()
          : viewing
          ? `<div class="student-banner" role="note">
              <span>You're viewing <a href="${L("#/")}"><strong>${esc(viewing.name || "a driver")}</strong>'s logbook</a> · read-only</span>
              <a href="#/coaching">All students</a>
            </div>`
          : ""
      }
      <div id="view">${content}</div>
      ${footerHtml()}
    </div>`;
  wireThemeToggle();
  updateSyncBanner();
  paintClipUploads();
  paintGarageBadge();
  refreshGarageBadge();
  // The two top-bar menus: opening one closes the other.
  for (const [triggerId, dropdownId] of TOPBAR_MENUS) {
    const trigger = document.getElementById(triggerId);
    const dropdown = document.getElementById(dropdownId);
    trigger.onclick = () => {
      const open = dropdown.hidden;
      closeTopbarMenus();
      dropdown.hidden = !open;
      trigger.setAttribute("aria-expanded", String(open));
    };
  }
  document.getElementById("logout").onclick = async () => {
    if (pendingCount() && !confirm("You have offline changes that haven't synced yet — signing out discards them. Sign out anyway?")) return;
    if (clipUploads.active() && !confirm("Lap videos are still uploading — signing out stops them. Sign out anyway?")) return;
    clipUploads.cancelAll();
    await fetch("/auth/logout", { method: "POST" });
    // Delete the service worker's cached API responses (named th-data-* in
    // sw.js) so the logbook doesn't linger in Cache Storage on a shared device.
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith("th-data")).map((k) => caches.delete(k)));
    }
    // Same reasoning for the offline layer's response cache and write queue,
    // and for an AI Coach key this browser was asked to remember (#319).
    await clearOffline();
    closeCoach();
    await clearAiKeys();
    clearUnitsCache();
    clearHistoryDraft();
    importNotice = null;
    renderLogin();
  };
  return document.getElementById("view");
}

// `plans` is GET /api/billing/stripe/plans (NS-49): `{ enabled: false }` until
// Stripe is configured — and whenever it can't be reached — which renders the
// web exactly as before it could sell anything.
const state = { me: null, totals: null, entitlement: null, plans: PLANS_DISABLED };

// ---------- offline / sync status --------------------------------------------

// The shell renders an empty #sync-banner strip; this fills it in place from
// syncStatus (shell() re-renders per route, so the banner is re-applied there
// and updated live by the onSyncChange subscription below).
function updateSyncBanner() {
  paintCoachButtons();
  const el = document.getElementById("sync-banner");
  if (!el) return;
  const n = syncStatus.pending;
  const changes = (k) => `${k} change${k === 1 ? "" : "s"}`;
  const parts = [];
  if (syncStatus.offline) {
    parts.push(n ? `📴 Offline — ${changes(n)} saved on this device, syncing when you're back online` : "📴 Offline — showing saved data");
  } else if (n) {
    parts.push(`Syncing ${changes(n)}…`);
  }
  if (syncStatus.failed) {
    parts.push(`${changes(syncStatus.failed)} couldn't be synced and ${syncStatus.failed === 1 ? "was" : "were"} discarded
      <button class="btn small ghost" id="sync-dismiss">Dismiss</button>`);
  }
  el.hidden = !parts.length;
  el.innerHTML = parts.join(" · ");
  const dismiss = document.getElementById("sync-dismiss");
  if (dismiss) dismiss.onclick = () => clearFailed();
}

onSyncChange((_st, change) => {
  updateSyncBanner();
  // A clip waiting on a session saved offline goes once the session has synced.
  if (change.flushed) clipUploads.kick();
  // After a flush, a view parked on an offline-created row's temp URL is
  // remapped to the real id (which triggers a fresh route). Other views are
  // left alone — a form could be mid-edit — and pick up synced state on the
  // next navigation or pull-refresh.
  if (change.flushed) {
    const remapped = location.hash.replace(/tmp-\d+/g, (t) => resolveId(t) ?? t);
    if (remapped !== location.hash) location.hash = remapped;
  }
});

// The top bar's dropdowns — the + menu (add event / import / record) and the
// account menu — closed on outside click, on picking an item, or on Escape
// (module-level: shell() re-renders per route, so per-render listeners would
// accumulate).
const TOPBAR_MENUS = [
  ["add-trigger", "add-dropdown"],
  ["user-trigger", "user-dropdown"],
];
function closeTopbarMenus() {
  for (const [triggerId, dropdownId] of TOPBAR_MENUS) {
    const dropdown = document.getElementById(dropdownId);
    if (dropdown && !dropdown.hidden) {
      dropdown.hidden = true;
      document.getElementById(triggerId)?.setAttribute("aria-expanded", "false");
    }
  }
}
document.addEventListener("click", (e) => {
  if (!e.target.closest(".user-menu") || e.target.closest("#add-dropdown .menu-item")) closeTopbarMenus();
  // The footer's "Cookies" link and Settings' "Cookie settings" (js/analytics.js).
  if (e.target.closest("[data-consent-open]")) openConsentBanner();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeTopbarMenus();
});

// The web's plans, read once per page load beside the first /me and again
// after anything that changes the answer (a purchase spends the trial). Never
// from the offline cache: a price or a trial shown offline is one the checkout
// can't honour, and a failure is just "not selling right now".
let plansRequest = null;
function loadPlans() {
  plansRequest ??= api("/billing/stripe/plans", { cache: false }).then(
    (plans) => (plansEnabled(plans) ? plans : PLANS_DISABLED),
    () => {
      plansRequest = null;
      return PLANS_DISABLED;
    }
  );
  return plansRequest;
}

async function ensureMe() {
  const [data, plans] = await Promise.all([api("/me"), loadPlans()]);
  state.plans = plans;
  state.me = data.user;
  state.totals = data.totals;
  // The account's unit system; cached so share pages and the import review
  // (which have no /me) read the same value.
  cacheUnits(state.me.units);
  // Free until the server says otherwise — an older server that carries no
  // entitlement field must not read as Pro.
  state.entitlement = data.entitlement ?? null;
}

// --- dashboard ---

async function viewDashboard() {
  const pro = canUseGarage(state.entitlement);
  const [tracks, events, feed, garage] = await Promise.all([
    api("/tracks"),
    api("/events"),
    // Coach comments waiting to be read (NS-52), and only when /me said there
    // are some — allowed to fail like the garage below.
    state.me?.comments_unread ? api("/coaching/comments").catch(() => null) : null,
    // Only for the hero's due-part line now that the garage has its own page
    // (NS-37) — Pro, and allowed to fail: offline or lapsed, the dashboard
    // renders without it rather than failing whole.
    pro ? api("/garage").catch(() => null) : null,
  ]);
  if (garage) noteGarage(garage);
  const withData = tracks.filter((t) => t.event_count > 0).sort((a, b) => (b.last_date || "").localeCompare(a.last_date || ""));
  const upcoming = events.filter(isUpcoming).sort((a, b) => a.start_date.localeCompare(b.start_date));

  const cards = withData
    .map(
      (t) => `<a class="card" href="#/track/${t.id}">
        <div class="name">${esc(t.name)}</div>
        <div class="best">${fmtMs(t.best_ms)}</div>
        <div class="meta">${t.event_count} event${t.event_count === 1 ? "" : "s"} · ${t.track_days} day${t.track_days === 1 ? "" : "s"} · ${fmtDate(t.last_date)}</div>
      </a>`
    )
    .join("");

  // The nearest upcoming event gets a hero slot above the tiles; any others
  // stay as cards.
  const heroEvent = upcoming[0] ?? null;
  const upcomingCards = upcoming
    .slice(1)
    .map((e) => {
      const cl = e.checklist || [];
      const done = cl.filter((i) => i.done).length;
      return `<a class="card" href="#/event/${e.id}">
        <div class="name">${esc(e.track_name)}</div>
        <div class="countdown">${fmtCountdown(e.start_date)}</div>
        <div class="meta">${fmtDate(e.start_date)}${e.club ? " · " + esc(e.club) : ""}${cl.length ? ` · checklist ${done}/${cl.length}` : ""}</div>
      </a>`;
    })
    .join("");

  // Season Wrapped's reveal (NS-36): 1 Nov – 31 Jan, for a year this driver
  // actually drove, until they dismiss it for that season.
  const wrapYear = wrappedSeason();
  const showWrapped =
    wrapYear != null &&
    !wrappedDismissed(wrapYear) &&
    events.some((e) => !isUpcoming(e) && e.start_date.startsWith(`${wrapYear}-`));

  // First run (#344): with nothing logged, the 0 / 0 / 0 tiles, an empty
  // Tracks heading, Year in review and the share panel all describe a logbook
  // that isn't there yet — one welcome card says what to do instead.
  if (events.length === 0) {
    const empty = shell(`
      ${importNoticeHtml()}
      <div class="panel welcome">
        ${emptyHtml({
          title: "Welcome to Track Evolution",
          body: "Add a track day, past or coming up. The track and the date are enough to start.",
        })}
        <div class="btn-row welcome-doors">
          <a class="btn primary" href="#/new">Add your first event</a>
          <a class="btn" href="#/import/history">Bring in past track days</a>
          <a class="btn" href="#/sample">See a sample logbook</a>
        </div>
        <div class="welcome-guide">
          Have files from a lap timer or camera? <a href="#/import">Import laps</a>
        </div>
        <div class="welcome-guide">
          <a href="${TRACK_DAYS_URL}" target="_blank" rel="noopener">New to track days? Start here ↗</a>
        </div>
      </div>
    `);
    bindImportNotice(empty);
    return;
  }

  // Year in review and the share page both count past events only, so until
  // one has started there is nothing for either to show.
  const hasHistory = events.some((e) => !isUpcoming(e));
  const slug = state.me.share_slug || "";
  const view = shell(`
    ${importNoticeHtml()}
    ${hasHistory ? `<div class="btn-row" style="margin-top:20px"><a class="btn" href="#/year">Year in review</a></div>` : ""}
    ${showWrapped ? wrappedHeroHtml(wrapYear) : ""}
    ${feed ? commentsCardHtml(feed) : ""}
    ${heroEvent ? heroEventHtml(heroEvent) : ""}
    ${heroEvent && garage ? heroGarageHtml(heroEvent, garage) : ""}
    <div class="tiles">
      <div class="tile"><div class="label">Events</div><div class="value">${state.totals.events}</div></div>
      <div class="tile"><div class="label">Track days</div><div class="value">${state.totals.track_days}</div></div>
      <div class="tile"><div class="label">Tracks</div><div class="value">${withData.length}</div></div>
    </div>
    ${upcomingCards ? `<h2>Also upcoming</h2><div class="cards">${upcomingCards}</div>` : ""}
    <h2>Tracks</h2>
    ${cards ? `<div class="cards">${cards}</div>` : emptyHtml({
          body: "Your tracks show up here once an event at one has started.",
        })}
    ${hasHistory ? `<h2>Share your history</h2>
    <div class="panel share-panel">
      <div class="hint" style="margin:0 0 10px">A read-only page of your bests and history. Notes stay private.</div>
      <div class="btn-row">
        <span class="share-url">
          <span class="share-prefix">${esc(serverHost())}/share/</span>
          <input id="share-slug" placeholder="your-name" maxlength="32" value="${esc(slug)}" spellcheck="false">
        </span>
        <button class="btn small primary" id="share-save">${slug ? "Update path" : "Create link"}</button>
        ${slug ? `<button class="btn small" id="share-copy">Copy link</button>
        <a class="btn small ghost" href="${esc(location.origin)}/share/${esc(slug)}" target="_blank" rel="noopener">Open ↗</a>
        <button class="btn small danger" id="share-disable">Disable</button>` : ""}
      </div>
      <div id="share-msg" class="hint" style="margin-top:6px"></div>
    </div>` : ""}
  `);
  bindImportNotice(view);
  // Warm the offline cache in the background while we're on the dashboard.
  scheduleWarm();

  view.querySelector("#wrapped-dismiss")?.addEventListener("click", () => {
    dismissWrapped(wrapYear);
    view.querySelector(".wrapped-hero")?.remove();
  });

  if (!hasHistory) return;
  const shareMsg = view.querySelector("#share-msg");
  const shareInput = view.querySelector("#share-slug");
  view.querySelector("#share-save").onclick = async () => {
    try {
      const saved = await api("/share", { method: "PUT", body: { slug: shareInput.value } });
      state.me.share_slug = saved.slug;
      route();
    } catch (err) {
      shareMsg.textContent = err.message;
    }
  };
  shareInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") view.querySelector("#share-save").click();
  });
  if (slug) {
    const shareUrl = `${location.origin}/share/${slug}`;
    view.querySelector("#share-copy").onclick = async () => {
      await navigator.clipboard.writeText(shareUrl);
      shareMsg.textContent = "Link copied.";
    };
    view.querySelector("#share-disable").onclick = async () => {
      if (!confirm("Disable your public share link? The URL will stop working.")) return;
      await api("/share", { method: "DELETE" });
      state.me.share_slug = null;
      route();
    };
  }
}

// --- track detail ---

// The per-track community leaderboard — the body of `viewLeaderboard`. Only
// catalog tracks have one (catalog_id gives the same physical track an
// identity across users), and it is strictly opt-in: drivers who haven't
// opted in — the viewer included — simply aren't on it. Only device-timed laps
// rank (NS-33) — the server decides that — so `viewerBestMs`, the viewer's
// logbook best at the track (manual bests included), is what explains a row
// that's slower than the track page's own headline, or a missing row.
function leaderboardHtml(lb, viewerBestMs = null, trackId = null) {
  if (lb.catalog_id == null) return emptyHtml({ body: "This track isn't in the catalog, so it has no leaderboard." });
  const you = lb.entries.find((en) => en.you);
  let yourNote = "";
  if (lb.opted_in && !you && viewerBestMs != null)
    yourNote = "Only device-timed laps rank. Record or import a lap here to appear.";
  else if (you && viewerBestMs != null && viewerBestMs < you.best_ms)
    yourNote = `Your best here (${fmtMs(viewerBestMs)}) was entered by hand and isn't ranked.`;
  // A row is openable when its owner published the lap itself (NS-35) — the
  // server decides that, and withholds `lap_id` otherwise. The time stays a
  // plain cell in that case rather than a link that would 404.
  const rows = lb.entries
    .map((en, i) => {
      const time = fmtMs(en.best_ms);
      const timeCell =
        en.lap_id != null && trackId != null
          ? `<a href="#/track/${trackId}/leaderboard/${en.lap_id}" title="Open this lap">${time}</a>`
          : time;
      return `<tr${en.you ? ` class="you-row"` : ""}>
        <td class="num">${i + 1}</td>
        <td>${esc(en.name ?? "Driver")}${en.you ? ` <span class="hint">(you)</span>` : ""}</td>
        <td class="num">${timeCell}</td>
        <td class="date">${fmtDate(en.date)}</td>
      </tr>`;
    })
    .join("");
  const anyOpenable = lb.entries.some((en) => en.lap_id != null);
  // The second consent sits with the first, because it is the one place a
  // driver is looking at exactly what it would publish.
  const shareControl = lb.opted_in
    ? lb.share_laps
      ? `<div class="hint" style="margin:4px 0 0">Other drivers here can open your ranked lap — its racing line and telemetry only. <button class="btn small" id="lb-unshare">Stop sharing my laps</button></div>`
      : `<div class="hint" style="margin:4px 0 0">Your ranked lap shows its time only. Sharing adds its racing line and telemetry — nothing else. <button class="btn small" id="lb-share">Share my ranked laps</button></div>`
    : "";
  const optControl = lb.opted_in
    ? `<div class="hint" style="margin:8px 0 0">You're on the leaderboards, with your name and best device-timed lap. <button class="btn small" id="lb-leave">Leave leaderboards</button></div>`
    : `<div class="hint" style="margin:8px 0 0">You're not on the leaderboards. Joining shares your name and best device-timed lap. <button class="btn small primary" id="lb-join">Join leaderboards</button></div>`;
  return `<div class="hint" style="margin:0 0 4px">Best device-timed laps here. Hand-entered times don't count.</div>
    ${
      rows
        ? `<div class="table-wrap"><table><thead><tr><th class="num">#</th><th>Driver</th><th class="num">Best</th><th>Date</th></tr></thead><tbody>${rows}</tbody></table></div>`
        : emptyHtml({ body: `No opted-in drivers here yet${lb.opted_in ? "" : " — be the first"}.` })
    }
    ${anyOpenable ? `<div class="hint" style="margin:6px 0 0">Times in blue open the lap — its racing line and telemetry, next to your own best here.</div>` : ""}
    ${yourNote ? `<div class="hint" style="margin:8px 0 0">${yourNote}</div>` : ""}
    ${optControl}
    ${shareControl}
    <span id="lb-msg" class="goal-msg"></span>`;
}

// Track ids whose Corners panel is open — collapsed by default, but picking a
// car re-renders the page through route() and must not snap it shut.
const cornersPanelOpen = new Set();

async function viewTrack(trackId, params) {
  // Corner trends (NS-59): Pro, the driver's own, and one car at a time — the
  // car rides the hash (`car=<id | none>`), absent for the route's default. A
  // free account never calls the route (the offer is drawn in the panel's
  // place below) and a coach's read-only view has no panel at all. A failed
  // read (offline with nothing cached) leaves the panel out rather than
  // failing the page.
  const cornersOn = !readOnly() && canViewCornerTrends(ent());
  const car = params?.get("car") ?? "";
  const [tracks, allEvents, trackSetups, garage, cornerTrends] = await Promise.all([
    api("/tracks"),
    api(`/events?track_id=${trackId}`),
    readOnly() ? [] : api(`/tracks/${trackId}/setups`).catch(() => []),
    readOnly() ? [] : api("/garage").catch(() => []),
    cornersOn
      ? api(`/tracks/${trackId}/corners${car ? `?vehicle_id=${encodeURIComponent(car)}` : ""}`).catch(() => null)
      : null,
  ]);
  const track = tracks.find((t) => String(t.id) === String(trackId));
  if (!track) return viewNotFound();

  // "Dry only" keeps a rain weekend from reading as regression. Only offered
  // once any event at this track has recorded non-dry conditions.
  const dryOnly = params?.get("dry") === "1";
  const hasWetData = allEvents.some((e) => e.conditions && e.conditions !== "dry");
  // "Dry only" hides events *known* to be damp/wet/mixed; unlabeled history stays.
  const events = dryOnly ? allEvents.filter((e) => !e.conditions || e.conditions === "dry") : allEvents;

  const chrono = [...events].reverse().filter((e) => e.best_ms != null);
  const points = chrono.map((e) => ({
    x: new Date(e.start_date).getTime(),
    y: e.best_ms,
    xlabel: fmtDate(e.start_date),
    tip: `${fmtDate(e.start_date)}${e.club ? " · " + e.club : ""}${fmtConditions(e) ? " · " + fmtConditions(e) : ""}`,
    href: L(`#/event/${e.id}`),
  }));
  // Conditions band (#191): a wash behind the line, one cell per event,
  // deepening with the air temperature — so a run of slower times in August
  // reads as August. The numbers are on the tooltip and in the key below.
  const band = conditionsBand(chrono);
  // One timed event is a dot, not a trend — the chart waits for a second.
  const chart = points.length >= 2
    ? lineChart(points, {
        goal: track.goal_ms,
        bands: band ? { cells: band.cells, label: bandLabel(band, usUnits()) } : null,
      })
    : null;
  // Elevation change is a property of the track, so it comes from every event
  // at it, dry-only filter or no filter.
  const elevM = trackElevationM(allEvents);
  // What this track has cost (#147): every past event here that was costed,
  // dry-only filter or no filter — a rain weekend still cost the entry fee.
  // Upcoming events aren't spent yet, on the same rule as the totals.
  // A roll-up across events, so Pro (NS-37); each event's own total stays free.
  const spend = canViewSpend(ent()) ? spendSummary(allEvents.filter((e) => !isUpcoming(e))) : null;
  const spentText = spend
    ? ` · ${fmtSpend(spend.total_cents)} spent${
        spend.costed_events < spend.events ? ` (${spend.costed_events} of ${spend.events} events costed)` : ""
      }`
    : "";

  // A coach's view has no notes column: notes aren't shared (NS-38). The
  // sample's are part of what it shows.
  const ro = readOnly();
  const showNotes = !ro || !!viewing?.sample;
  const rows = events
    .map(
      (e) => `<tr class="rowlink" data-href="${L(`#/event/${e.id}`)}">
        <td class="date">${fmtDate(e.start_date)}</td>
        <td>${e.days}</td>
        <td>${esc(e.club ?? "")}</td>
        <td>${esc(e.run_group ?? "")}</td>
        <td>${fmtConditions(e)}</td>
        <td class="num">${fmtMs(e.best_ms)}</td>
        <td class="num">${fmtConsistency(e.consistency)}</td>
        ${!showNotes ? "" : `<td class="notes-cell">${e.notes ? `<div class="clamp-2">${esc(e.notes)}</div>` : ""}</td>`}
      </tr>`
    )
    .join("");

  const bests = events.map((e) => e.best_ms).filter((v) => v != null);
  const pb = bests.length ? Math.min(...bests) : null;
  const goal = track.goal_ms;
  const goalMet = goal != null && pb != null && pb <= goal;
  const goalStatus =
    goal == null
      ? ""
      : goalMet
        ? `<span class="goal-status met">Goal beaten by ${fmtDelta(goal - pb).replace("+", "")} ✓</span>`
        : `<span class="goal-status unmet">${pb != null ? `${fmtDelta(pb - goal)} to goal` : "Not yet beaten"}</span>`;

  const dryToggle = hasWetData
    ? `<label class="dry-toggle"><input type="checkbox" id="dry-only" ${dryOnly ? "checked" : ""}> Dry only</label>`
    : "";

  const goalControl = ro
    ? goal != null
      ? `<div class="goal-control"><span class="goal-label">Goal lap ${esc(fmtMs(goal))}</span>${goalStatus}</div>`
      : ""
    : `<div class="goal-control">
    <span class="goal-label">Goal lap</span>
    <input id="goal-input" type="text" placeholder="e.g. 1:59.0" value="${goal != null ? esc(fmtMs(goal)) : ""}">
    <button class="btn small" id="goal-save">Save</button>
    ${goal != null ? `<button class="btn small" id="goal-clear">Clear</button>` : ""}
    ${goalStatus}
    <span id="goal-msg" class="goal-msg"></span>
  </div>`;

  // Comparing two events lap-by-lap needs recorded laps on both sides; the
  // two-lap telemetry compare needs laps at all (it explains itself when no
  // lap has channel data). Selection lives on the compare screens themselves.
  const comparable = allEvents.filter((e) => e.lap_count > 0);
  const compareBtns = [
    comparable.length >= 2 ? `<a class="btn small" href="${L(`#/track/${trackId}/compare`)}">Compare two events</a>` : "",
    comparable.length >= 1 ? `<a class="btn small" href="${L(`#/track/${trackId}/lap-compare`)}">Compare two laps</a>` : "",
  ].join("");
  const compareControl = compareBtns.trim()
    ? `<div class="btn-row" style="margin-top:10px">${compareBtns}</div>`
    : "";

  const shareBtn = state.me.share_slug
    ? `<button class="btn" id="share-track">Copy share link</button>`
    : "";
  // The leaderboard is its own page rather than a section here: this page is
  // the driver's own history, and a board they may not care about was costing
  // it a screen of space. Offered for every catalog track — before the driver
  // is on it, and before they have been here at all.
  const leaderboardBtn =
    track.catalog_id != null ? `<a class="btn" href="#/track/${trackId}/leaderboard">Leaderboard</a>` : "";

  const view = shell(`
    <h1>${esc(track.name)}</h1>
    <p class="sub">Personal best <strong>${fmtMs(pb)}</strong>${dryOnly ? " (dry)" : ""} · ${events.length} event${events.length === 1 ? "" : "s"}${elevM != null ? ` · ${esc(elevationText(elevM, usUnits()))}` : ""}${spentText}</p>
    ${chart ? `<div class="chart-card"><div class="chart-title">Best lap per event — <span class="dir">down is faster</span>${dryToggle}</div><div class="chart-wrap" id="chart">${chart.svg}</div>${conditionsLegendHtml(band)}${goalControl}${compareControl}</div>` : `<div class="chart-card">${dryToggle}${emptyHtml({ body: CHART_WAITS, compact: true })}${goalControl}${compareControl}</div>`}
    ${
      ro
        ? ""
        : cornersOn
          ? cornerTrends
            ? cornersPanelHtml(cornerTrends, {
                open: cornersPanelOpen.has(Number(trackId)),
                units: currentUnits(),
                conditionsText: fmtConditions,
                compareHref: (query) => `#/track/${trackId}/lap-compare?${query}`,
              })
            : ""
          : proPanelHtml(
              "Corners",
              "Every corner here across all your events with telemetry: the minimum speed and the time " +
                "through each one, visit by visit, so you can see which corners the lap time came from " +
                "and which one has the most left in it."
            )
    }
    ${
      ro
        ? ""
        : `<div class="btn-row">
      <a class="btn primary" href="#/new?track=${encodeURIComponent(track.name)}">+ Add event at ${esc(track.name)}</a>
      ${leaderboardBtn}
      ${shareBtn}
      <span id="track-msg" class="goal-msg"></span>
    </div>
    <h2>Course notes</h2>
    <div class="panel">
      <div class="field"><label>Notes to reread the night before</label>
        <textarea id="track-notes" rows="6" placeholder="T1: brake at the 300 board, 4th gear&#10;T5a: patience — late apex, track out over the curb…">${esc(track.notes ?? "")}</textarea>
      </div>
      <div class="btn-row">
        <button class="btn small primary" id="track-save">Save</button>
        <span id="track-notes-msg" class="goal-msg"></span>
      </div>
    </div>`
    }
    <h2>Events${dryOnly ? " (dry only)" : ""}</h2>
    ${
      events.length
        ? `<div class="table-wrap"><table><thead><tr><th>Date</th><th>Days</th><th>Club</th><th>Group</th><th>Conditions</th><th class="num">Best</th><th class="num">Consistency</th>${showNotes ? "<th>Notes</th>" : ""}</tr></thead>
    <tbody>${rows}</tbody></table></div>`
        : emptyHtml({ body: dryOnly ? "No dry events logged here." : "No events at this track yet." })
    }
    ${
      ro
        ? ""
        : canUseSetups(state.entitlement)
        ? setupHistoryHtml(trackSetups, garagePartsById(garage))
        : proPanelHtml(
            "Setup vs. lap times",
            "Every setup sheet you have logged at this track, oldest first, with what changed " +
              "between sheets beside what it did to your best and your consistency."
          )
    }
  `);
  if (chart) chart.bind(view.querySelector("#chart"));

  // Both of the page's choices ride the hash, so changing one keeps the other.
  const trackHash = ({ dry = dryOnly, carId = car } = {}) => {
    const q = [dry ? "dry=1" : "", carId ? `car=${encodeURIComponent(carId)}` : ""].filter(Boolean).join("&");
    return L(`#/track/${trackId}${q ? `?${q}` : ""}`);
  };
  const dryBox = view.querySelector("#dry-only");
  if (dryBox)
    dryBox.onchange = () => {
      location.hash = trackHash({ dry: dryBox.checked });
    };
  bindCornersPanel(view.querySelector("#corner-trends"), {
    onToggle: (open) => {
      if (open) cornersPanelOpen.add(Number(trackId));
      else cornersPanelOpen.delete(Number(trackId));
    },
    onCar: (carId) => {
      location.hash = trackHash({ carId });
    },
  });

  if (ro) {
    wireRowLinks(view);
    return;
  }

  const goalInput = view.querySelector("#goal-input");
  const goalMsg = view.querySelector("#goal-msg");
  const saveGoal = async (value) => {
    try {
      await api(`/tracks/${trackId}`, { method: "PUT", body: { goal_ms: value } });
      route();
    } catch (err) {
      goalMsg.textContent = err.message;
    }
  };
  view.querySelector("#goal-save").onclick = () => {
    const raw = goalInput.value.trim();
    if (!raw) return saveGoal(null);
    const ms = parseTime(raw);
    if (ms == null || ms <= 0) {
      goalMsg.textContent = `Couldn't parse "${raw}" — use 1:59.0`;
      return;
    }
    saveGoal(ms);
  };
  goalInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") view.querySelector("#goal-save").click();
  });
  const goalClear = view.querySelector("#goal-clear");
  if (goalClear) goalClear.onclick = () => saveGoal(null);

  view.querySelector("#track-save").onclick = async () => {
    const msg = view.querySelector("#track-notes-msg");
    try {
      await api(`/tracks/${trackId}`, {
        method: "PUT",
        body: { notes: view.querySelector("#track-notes").value },
      });
      msg.textContent = "Saved.";
    } catch (err) {
      msg.textContent = err.message;
    }
  };

  const shareTrack = view.querySelector("#share-track");
  if (shareTrack)
    shareTrack.onclick = async () => {
      const url = `${location.origin}/share/${state.me.share_slug}#/track/${track.id}`;
      await navigator.clipboard.writeText(url);
      view.querySelector("#track-msg").textContent = "Share link copied.";
    };

  wireRowLinks(view);
}

// A Pro-only page rendered as the paywall rather than as its content. The
// route still resolves — a shared or bookmarked link has to land somewhere
// that explains itself, not on "not found".
function viewProGate(trackId, heading, what) {
  shell(`
    <p style="margin:22px 0 0"><a class="backlink" href="${L(`#/track/${trackId}`)}">← Back to track</a></p>
    <h1>${esc(heading)}</h1>
    ${readOnly() ? `<div class="panel"><p class="hint" style="margin:0">${studentFreeNote()}</p></div>` : proPanelHtml(heading, what, { underHeading: true })}
  `);
}

// --- lap overlay: two events at one track, lap-by-lap ---

async function viewCompare(trackId, params) {
  if (!canCompareEvents(ent())) return viewProGate(trackId, "Lap overlay",
    "Put two events at the same circuit on one chart, lap by lap, and see where the " +
      "second one actually gained.");
  const allEvents = await api(`/events?track_id=${trackId}`);
  // Only events with recorded laps can be overlaid; list is most recent first.
  const comparable = allEvents.filter((e) => e.lap_count > 0);
  if (comparable.length < 2) {
    shell(`
      <p style="margin:22px 0 0"><a class="backlink" href="${L(`#/track/${trackId}`)}">← Back to track</a></p>
      <h1>Lap overlay</h1>
      ${emptyHtml({
        body: "Comparing needs two events with recorded laps at this track.",
        action: readOnly() ? null : noLapsAction(allEvents),
      })}
    `);
    return;
  }
  const has = (id) => id != null && comparable.some((e) => String(e.id) === String(id));
  // Default to the two most recent events with laps.
  const idA = has(params.get("a")) ? params.get("a") : String(comparable[1].id);
  const idB = has(params.get("b")) ? params.get("b") : String(comparable[0].id);
  const [ea, eb] = await Promise.all([api(`/events/${idA}`), api(`/events/${idB}`)]);

  const flatLaps = (e) => e.sessions.flatMap((s) => s.laps.map((l) => l.time_ms));
  const mkSeries = (e, color) => {
    const laps = flatLaps(e);
    return { e, laps, label: fmtDate(e.start_date), color, points: laps.map((ms, i) => ({ x: i + 1, y: ms })) };
  };
  const A = mkSeries(ea, "var(--chart-line)");
  const B = mkSeries(eb, "var(--chart-line-b)");
  const chart = multiLineChart([A, B]);

  const statRow = (label, fmt, pick, deltaFmt = fmtDelta) => {
    const [va, vb] = [pick(A), pick(B)];
    const delta = va != null && vb != null ? deltaFmt(vb - va) : "—";
    return `<tr><td>${label}</td><td class="num">${fmt(va)}</td><td class="num">${fmt(vb)}</td><td class="num">${delta}</td></tr>`;
  };
  const plainDelta = (d) => `${d > 0 ? "+" : ""}${d}`;
  const ppDelta = (d) => `${d > 0 ? "+" : ""}${(d * 100).toFixed(1)}pp`;

  const pickerOpts = (sel) =>
    comparable
      .map(
        (e) =>
          `<option value="${e.id}" ${String(e.id) === String(sel) ? "selected" : ""}>${fmtDate(e.start_date)}${e.club ? " · " + esc(e.club) : ""} — ${fmtMs(e.best_ms)}</option>`
      )
      .join("");

  const view = shell(`
    <p style="margin:22px 0 0"><a class="backlink" href="${L(`#/track/${trackId}`)}">← ${esc(ea.track_name)}</a></p>
    <h1>Lap overlay</h1>
    <p class="sub">
      <span class="swatch" style="background:var(--chart-line)"></span> <select id="cmp-a">${pickerOpts(idA)}</select>
      &nbsp;vs&nbsp;
      <span class="swatch" style="background:var(--chart-line-b)"></span> <select id="cmp-b">${pickerOpts(idB)}</select>
    </p>
    ${chart.svg ? `<div class="chart-card"><div class="chart-title">All laps in running order — <span class="dir">down is faster</span></div><div class="chart-wrap" id="chart">${chart.svg}</div></div>` : emptyHtml({ body: "One of these events has no recorded laps." })}
    <h2>Head to head</h2>
    <div class="table-wrap"><table><thead><tr><th></th><th class="num">${fmtDate(A.e.start_date)}</th><th class="num">${fmtDate(B.e.start_date)}</th><th class="num">Δ</th></tr></thead>
    <tbody>
      ${statRow("Best lap", fmtMs, (s) => (s.laps.length ? Math.min(...s.laps) : s.e.best_ms))}
      ${statRow("Best 3 avg", fmtMs, (s) => bestNAvg(s.laps, 3))}
      ${statRow("Laps", (v) => v ?? "—", (s) => s.laps.length, plainDelta)}
      ${statRow("Consistency", fmtConsistency, (s) => s.e.consistency, ppDelta)}
    </tbody></table></div>
    <div class="btn-row" style="margin-top:10px">
      <a class="btn small" href="${L(`#/track/${trackId}/lap-compare`)}">Compare two laps' telemetry</a>
    </div>
  `);
  if (chart.svg) chart.bind(view.querySelector("#chart"));

  const [selA, selB] = [view.querySelector("#cmp-a"), view.querySelector("#cmp-b")];
  const go = () => {
    location.hash = L(`#/track/${trackId}/compare?a=${selA.value}&b=${selB.value}`);
  };
  // Picking the same event on both sides swaps instead of comparing it to itself.
  selA.onchange = () => {
    if (selA.value === selB.value) selB.value = idA;
    go();
  };
  selB.onchange = () => {
    if (selA.value === selB.value) selA.value = idB;
    go();
  };
}

// --- compare two laps: full telemetry for any two laps at one track (#165) ---

// Tooltip for a hand-built set of channel charts: nearest grid point by x, one
// row per side. The multi-lap version of the readout `bindChannelGraphs` binds
// for a whole session, used wherever a small fixed set of laps is drawn
// directly — the two-lap compare (#165) and the leaderboard lap (NS-35), which
// draws either one side or two depending on whether the viewer has a lap of
// their own to put beside it. Sides come from `sideLabels`, so a one-sided
// render needs no special case; `delta` and `refIdx` are the delta chart's, and
// omitting them simply leaves it out.
function bindPairTooltip(container, aligned, { sideColors, sideLabels, delta = null, refIdx = -1 }) {
  if (!container) return;
  const $tooltip = document.getElementById("tooltip");
  const units = currentUnits();
  const defs = channelDefs(units);
  container.querySelectorAll("svg[data-channel]").forEach((svgEl) => {
    const def = defs.find((d) => d.key === svgEl.dataset.channel);
    const x1 = Number(svgEl.dataset.x1);
    const padL = Number(svgEl.dataset.padl), padR = Number(svgEl.dataset.padr);
    const vbW = svgEl.viewBox.baseVal.width;
    svgEl.addEventListener("mousemove", (evt) => {
      const rect = svgEl.getBoundingClientRect();
      const frac = (((evt.clientX - rect.left) / rect.width) * vbW - padL) / (vbW - padL - padR);
      const k = Math.round((Math.max(0, Math.min(1, frac)) * x1) / aligned.dStepM);
      const d = Math.round(k * aligned.dStepM);
      const tipRows = sideLabels
        .map((label, i) => {
          if (svgEl.dataset.channel === "delta") {
            if (i === refIdx || !delta || k >= delta.length) return "";
            const v = delta[k];
            return `<div class="t-sub"><span style="color:${sideColors[i]}">●</span> ${esc(label)} — ${v >= 0 ? "+" : ""}${v.toFixed(2)} s</div>`;
          }
          if (svgEl.dataset.channel === "gear") {
            const arr = aligned.laps[i]?.gear;
            if (!arr || k >= arr.length) return "";
            return `<div class="t-sub"><span style="color:${sideColors[i]}">●</span> ${esc(label)} — ${esc(ordinal(arr[k]))}</div>`;
          }
          const arr = aligned.laps[i]?.[def.key];
          if (!arr || k >= arr.length) return "";
          const lim = activeLimitLabels(aligned.laps[i], k);
          return `<div class="t-sub"><span style="color:${sideColors[i]}">●</span> ${esc(label)} — ${def.conv(arr[k]).toFixed(def.dp)} ${esc(def.unit)}${lim.length ? ` · ${esc(lim.join(", "))}` : ""}</div>`;
        })
        .join("");
      if (!tipRows) { $tooltip.hidden = true; return; }
      $tooltip.innerHTML = `<div class="t-val">${esc(fmtDist(d, units))}</div>${tipRows}`;
      $tooltip.hidden = false;
      const tw = $tooltip.offsetWidth;
      let left = evt.clientX + 14;
      if (left + tw > window.innerWidth - 8) left = evt.clientX - tw - 14;
      $tooltip.style.left = `${left}px`;
      $tooltip.style.top = `${evt.clientY - 12}px`;
    });
    svgEl.addEventListener("mouseleave", () => ($tooltip.hidden = true));
  });
}

// The next step when a lap view has no telemetry to show (#342): import a
// session into the event that day belongs to, or — when nothing at the track
// has happened yet — add one there.
// The lap overlay's next step: laps for the latest started event here that
// has none, else another event at the track.
function noLapsAction(events) {
  const target = importTargetEvent(events.filter((e) => !(e.lap_count > 0)), todayISO());
  if (target) return { label: "Add a session", href: `#/event/${target.id}` };
  const name = events[0]?.track_name;
  return { label: "Add an event", href: name ? `#/new?track=${encodeURIComponent(name)}` : "#/new" };
}

function noTelemetryAction(events, trackName) {
  const target = importTargetEvent(events, todayISO());
  if (target) return { label: "Import a session", href: `#/event/${target.id}` };
  return { label: "Add an event", href: trackName ? `#/new?track=${encodeURIComponent(trackName)}` : "#/new" };
}

async function viewLapCompare(trackId, params) {
  destroyAllStages();
  if (!canViewChannels(ent())) return viewProGate(trackId, "Compare two laps",
    "Any two laps here, head to head: the time delta, the traces side by side and sector splits.");
  const allEvents = await api(`/events?track_id=${trackId}`);
  // Channel data lives on event details. The prefetcher warms these after any
  // dashboard visit, so this is mostly cache reads — and works offline.
  const details = await Promise.all(
    allEvents.filter((e) => e.lap_count > 0).map((e) => api(`/events/${e.id}`))
  );
  const rows = comparableLaps(details);
  const trackName = allEvents[0]?.track_name;
  const backHtml = `<p style="margin:22px 0 0"><a class="backlink" href="${L(`#/track/${trackId}`)}">← ${esc(trackName ?? "Back to track")}</a></p>`;
  if (rows.length < 2) {
    shell(`${backHtml}
      <h1>Compare two laps</h1>
      ${emptyHtml({
        body: "Comparing needs two laps with telemetry here — import or record a session.",
        action: readOnly() ? null : noTelemetryAction(allEvents, trackName),
      })}`);
    return;
  }

  const sessionsById = new Map(details.flatMap((e) => e.sessions.map((s) => [String(s.id), s])));
  const sessionOf = (r) => sessionsById.get(String(r.sessionId));
  const lapOf = (r) => sessionOf(r).laps.find((l) => l.lap_num === r.lapNum) ?? null;
  const keyOf = (r) => `${r.sessionId}:${r.lapNum}`;
  // A side is named by the picker's own key, or by `lap:<id>` — what a link
  // from the Corners panel (NS-59) carries, since the route answers in lap ids.
  const rowFor = (p) =>
    p?.startsWith("lap:")
      ? rows.find((r) => String(lapOf(r)?.id) === p.slice(4))
      : rows.find((r) => keyOf(r) === p);
  const picks = defaultComparePicks(rows);
  const rowA = rowFor(params.get("a")) ?? rows[picks.a];
  let rowB = rowFor(params.get("b")) ?? rows[picks.b];
  if (rowB === rowA) rowB = rows[picks.a === rows.indexOf(rowA) ? picks.b : picks.a];
  if (rowB === rowA) rowB = rows.find((r) => r !== rowA);

  const sideColors = LAP_PAIR_COLORS;
  // Share the picked pair (NS-56). Not for a coach's read-only view, and not
  // for a lap the server hasn't given an id yet.
  const [lapA, lapB] = [lapOf(rowA), lapOf(rowB)];
  const canShare = !readOnly() && [lapA, lapB].every((l) => l && !String(l.id).startsWith("tmp-"));
  // The AI Coach's "Explain the difference" (#319) sends both laps — A, the
  // reference, then B. Null (no button) for a lap without a server id.
  const coachCtx = readOnly() ? null : coachContext("compare", { lapId: lapA?.id, compareLapId: lapB?.id, trackId });
  const pickerOpts = (selKey) => {
    let html = "", lastGroup = null;
    for (const r of rows) {
      const g = `${fmtDate(r.date)}${r.club ? " · " + esc(r.club) : ""}${r.sessionLabel ? " — " + esc(r.sessionLabel) : ""}`;
      if (g !== lastGroup) {
        html += `${lastGroup != null ? "</optgroup>" : ""}<optgroup label="${g}">`;
        lastGroup = g;
      }
      html += `<option value="${keyOf(r)}" ${keyOf(r) === selKey ? "selected" : ""}>Lap ${r.lapNum} — ${fmtMs(r.timeMs)}</option>`;
    }
    return `${html}</optgroup>`;
  };


  const view = renderLapPair(
    [
      { row: rowA, session: sessionOf(rowA) },
      { row: rowB, session: sessionOf(rowB) },
    ],
    `${backHtml}
    <h1>Compare two laps</h1>
    <p class="sub">
      <span class="swatch" style="background:${sideColors[0]}"></span> <select id="lap-a">${pickerOpts(keyOf(rowA))}</select>
      &nbsp;vs&nbsp;
      <span class="swatch" style="background:${sideColors[1]}"></span> <select id="lap-b">${pickerOpts(keyOf(rowB))}</select>
      ${canShare ? `&nbsp;<button class="btn small" id="share-compare" aria-expanded="false" aria-controls="share-panel-compare">Share</button>` : ""}
      ${coachCtx ? `&nbsp;${coachButtonHtml("compare", `id="coach-compare"`)}` : ""}
    </p>
    ${canShare ? `<div class="panel share-item" id="share-panel-compare" hidden></div>` : ""}
    ${sampleProNoteHtml()}`
  );
  if (canShare)
    bindSharePanel(view.querySelector("#share-compare"), view.querySelector("#share-panel-compare"), {
      kind: "compare",
      path: `/laps/${lapA.id}/compare/${lapB.id}/share`,
      title: `${trackName} — two laps compared`,
    });

  const coachCompare = view.querySelector("#coach-compare");
  if (coachCompare) {
    // A kept explanation goes to the notes of the more recent of the two
    // laps' events — the day the driver is working from. Its notes are read
    // fresh, since this page holds no event of its own to patch.
    const target = [rowA, rowB].reduce((a, b) => (b.date > a.date ? b : a));
    coachCompare.onclick = () =>
      startCoach({
        entry: "compare",
        context: coachCtx,
        subtitle: `Lap ${rowA.lapNum} (${fmtMs(rowA.timeMs)}) vs lap ${rowB.lapNum} (${fmtMs(rowB.timeMs)})`,
        save: async (reply) => {
          const event = await api(`/events/${target.eventId}`);
          await api(`/events/${target.eventId}`, { method: "PUT", body: { notes: appendCoachNote(event.notes, reply, new Date()) } });
        },
      });
  }

  const [selA, selB] = [view.querySelector("#lap-a"), view.querySelector("#lap-b")];
  const go = () => {
    location.hash = L(`#/track/${trackId}/lap-compare?a=${encodeURIComponent(selA.value)}&b=${encodeURIComponent(selB.value)}`);
  };
  // Picking the same lap on both sides swaps instead of comparing it to itself.
  selA.onchange = () => {
    if (selA.value === selB.value) selB.value = keyOf(rowA);
    go();
  };
  selB.onchange = () => {
    if (selA.value === selB.value) selA.value = keyOf(rowB);
    go();
  };
}

const LAP_PAIR_COLORS = ["var(--chart-line)", "var(--chart-line-b)"];

// The compare page below its heading: two laps head to head, the stage, the
// sector table and the charts. `sides` is [{ row, session }] — a
// `comparableLaps` row and the session it came from — so the signed-in page
// (two picks out of a track's history) and a shared comparison (NS-56: two
// one-lap sessions, which may share an id) draw through the same code.
function renderLapPair(sides, headHtml) {
  const [rowA, rowB] = sides.map((x) => x.row);
  const sessionOf = (r) => (r === rowA ? sides[0] : sides[1]).session;
  const chanFor = (r) => sessionOf(r).channels;
  const [entryA, entryB] = [chanFor(rowA).laps[rowA.chIdx], chanFor(rowB).laps[rowB.chIdx]];
  const [stepA, stepB] = [chanFor(rowA).dStepM, chanFor(rowB).dStepM];
  const aligned = alignLapPair(entryA, stepA, entryB, stepB);
  const mismatch = lengthMismatchRatio(entryA, stepA, entryB, stepB);
  const sideColors = LAP_PAIR_COLORS;
  const sideLabels = [rowA, rowB].map((r) => `Lap ${r.lapNum} (${fmtDate(r.date)})`);
  const lit = new Map(sideColors.map((c, i) => [i, c]));
  const refIdx = aligned.laps[0].timeMs <= aligned.laps[1].timeMs ? 0 : 1;
  const delta = deltaSeries(aligned.laps[1 - refIdx], aligned.laps[refIdx], aligned.dStepM);

  // Head-to-head numbers come from the *unresampled* entries.
  const [mA, mB] = [lapMetrics(entryA), lapMetrics(entryB)];
  const mphFmt = (v) => (v == null ? "—" : fmtSpeedKph(v, currentUnits()));
  const metricRow = (label, fmt, va, vb, deltaFmt) => {
    const d = va != null && vb != null ? deltaFmt(vb - va) : "—";
    return `<tr><td>${label}</td><td class="num">${fmt(va)}</td><td class="num">${fmt(vb)}</td><td class="num">${d}</td></tr>`;
  };
  const signed = (fmt) => (d) => `${d > 0 ? "+" : d < 0 ? "−" : "±"}${fmt(Math.abs(d))}`;
  const mphDelta = signed((d) => fmtSpeedKph(d, currentUnits()));
  const tableHtml = `<div class="table-wrap"><table>
    <thead><tr><th></th><th class="num">${esc(sideLabels[0])}</th><th class="num">${esc(sideLabels[1])}</th><th class="num">Δ</th></tr></thead>
    <tbody>
      ${metricRow("Lap time", fmtMs, mA.timeMs, mB.timeMs, fmtDelta)}
      ${metricRow("Top speed", mphFmt, mA.topSpeedKph, mB.topSpeedKph, mphDelta)}
      ${metricRow("Min speed", mphFmt, mA.minSpeedKph, mB.minSpeedKph, mphDelta)}
      ${metricRow("Avg speed", mphFmt, mA.avgSpeedKph, mB.avgSpeedKph, mphDelta)}
      ${metricRow("Max RPM", (v) => (v == null ? "—" : Math.round(v)), mA.maxRpm, mB.maxRpm, signed((d) => `${Math.round(d)}`))}
      ${metricRow("Max lateral G", (v) => (v == null ? "—" : v.toFixed(2)), mA.maxLatG, mB.maxLatG, signed((d) => d.toFixed(2)))}
      ${metricRow("Full throttle", (v) => (v == null ? "—" : `${v.toFixed(0)}% of lap`), mA.fullThrottlePct, mB.fullThrottlePct, signed((d) => `${d.toFixed(1)}pp`))}
      ${metricRow("On the brakes", (v) => (v == null ? "—" : `${v.toFixed(0)}% of lap`), mA.brakingPct, mB.brakingPct, signed((d) => `${d.toFixed(1)}pp`))}
    </tbody></table></div>`;

  // Distance is measured from each lap's own start line, so laps from
  // different imports can be shifted relative to each other; a big length gap
  // means the comparison probably isn't corner-for-corner.
  const warnHtml =
    mismatch > LENGTH_MISMATCH_WARN
      ? `<div class="hint" style="margin:8px 0">⚠️ These laps cover driven distances ${Math.round(mismatch * 100)}% apart — likely a different layout or start/finish line, so the distance alignment may be off.</div>`
      : "";

  // Sector splits for the pair, on the same aligned grid the charts use; the
  // "best sectors" row is the theoretical best of the two.
  const sectorsHtml = sectorTableHtml(aligned, lit, (i) => sideLabels[i]);
  const chartsHtml = [
    deltaChartSvg(aligned, lit, refIdx, `${[rowA, rowB][refIdx].lapNum} (${fmtDate([rowA, rowB][refIdx].date)})`),
    ...channelDefs(currentUnits()).flatMap((def) => [
      channelChartSvg(def, aligned, lit),
      // Gear ribbon under the RPM trace, outlined where the two laps disagree.
      def.key === "rpm" ? gearRibbonSvg(aligned, lit, (i) => sideLabels[i]) : "",
    ]),
  ]
    .filter(Boolean)
    .map((c) => `<div class="ch-chart">${c}</div>`)
    .join("");

  const view = (sharedView ? shareShell : shell)(`
    ${headHtml}
    ${warnHtml}
    <div id="cmp-stage" class="lap-stage-box"></div>
    <h2>Head to head</h2>
    ${tableHtml}
    <div id="cmp-analysis">
    ${sectorsHtml}
    <div class="chart-card">
      <div class="chart-title">Telemetry — shared driven-distance axis</div>
      <div class="hint" style="margin:2px 0 6px">Delta shows where time is gained or lost; the channels show why. Tap a chart to move the playhead.</div>
      <div class="ch-graphs" id="cmp-charts">${chartsHtml}</div>
    </div>
    </div>
  `);

  bindPairTooltip(view.querySelector("#cmp-charts"), aligned, { sideColors, sideLabels, delta, refIdx });

  // The stage (NS-51): both laps' videos from one transport, kept together by
  // place or by time, over the aligned pair the charts draw. Each pick's clip
  // is on its lap row in the event detail it came from.
  const lapRow = (r) => sessionOf(r).laps.find((l) => l.lap_num === r.lapNum) ?? null;
  const analysis = view.querySelector("#cmp-analysis");
  const stageSpec = (r, i) => ({
    entry: aligned.laps[i],
    dStepM: aligned.dStepM,
    clip: stageClip(lapRow(r)),
    label: `Lap ${r.lapNum} · ${fmtMs(r.timeMs)}`,
    best: false,
    color: cssVarName(sideColors[i]),
  });
  const deltaFor = (i, k) => (i === refIdx || !delta ? null : valueAt(delta, k));
  const cmpStage = bindLapStage(view.querySelector("#cmp-stage"), {
    a: stageSpec(rowA, 0),
    b: stageSpec(rowB, 1),
    canPlay: canSaveLapVideo(ent()),
    lockedHtml: stageLockedHtml(),
    clipUrl: stageClipUrl,
    describeError: stageErrorText,
    trace: sides[0].session.trace ?? null,
    corners: sessionCorners(aligned),
    units: currentUnits(),
    onFrame: (st, sides) => showPlayhead(analysis, stageMark(st, sides, { idxA: 0, idxB: 1, colorA: "--chart-line", colorB: "--chart-line-b", deltaFor })),
  });
  bindChartSeek(analysis, aligned.dStepM, (k, { final }) => cmpStage?.seekGrid(k, { final }));
  return view;
}

// --- track leaderboard ---

// One track's leaderboard, as its own page behind the track page's button.
// It used to be a section of the track page; it moved out because that page
// is the driver's own history and a board they may not care about was costing
// it a screen of space — and because a driver who *does* care wants to read
// it before they are on it, when the section had nothing of theirs to sit
// beside. The opt-in controls live here, where the driver is looking at
// exactly what joining publishes.
async function viewLeaderboard(trackId) {
  const [tracks, allEvents, leaderboard] = await Promise.all([
    api("/tracks"),
    // The viewer's logbook best here, manual bests included, is what explains a
    // row slower than the track page's headline — the dry-only filter has no
    // say, because the board ignores it too.
    api(`/events?track_id=${trackId}`).catch(() => []),
    // Older server or offline: say so rather than render a broken page.
    api(`/tracks/${trackId}/leaderboard`).catch(() => null),
  ]);
  const track = tracks.find((t) => String(t.id) === String(trackId));
  if (!track) return viewNotFound();
  const bests = allEvents.map((e) => e.best_ms).filter((v) => v != null);
  const viewerBest = bests.length ? Math.min(...bests) : null;

  const view = shell(`
    <p style="margin:22px 0 0"><a class="backlink" href="#/track/${trackId}">← ${esc(track.name)}</a></p>
    <h1>Leaderboard</h1>
    <p class="sub">${esc(track.name)} · opt-in only</p>
    ${
      leaderboard
        ? leaderboardHtml(leaderboard, viewerBest, track.id)
        : emptyHtml({
            body: "Couldn't load the leaderboard — it needs a connection.",
            action: { label: "Try again", id: "lb-retry" },
          })
    }
  `);
  const lbRetry = view.querySelector("#lb-retry");
  if (lbRetry) lbRetry.onclick = () => route();

  // Leaderboard opt-in/out — a live server write on purpose (not queueable):
  // publishing your name is not something to replay silently later.
  const lbToggle = (optIn, shareLaps) => async () => {
    try {
      await api("/me/leaderboard", {
        method: "PUT",
        body: { opt_in: optIn, ...(shareLaps === undefined ? {} : { share_laps: shareLaps }) },
      });
      state.me.leaderboard_opt_in = optIn;
      // Leaving clears the second consent server-side; mirror that here so the
      // re-render doesn't show a control the server has already turned off.
      if (!optIn) state.me.leaderboard_share_laps = false;
      else if (shareLaps !== undefined) state.me.leaderboard_share_laps = shareLaps;
      route();
    } catch (err) {
      view.querySelector("#lb-msg").textContent = err.message;
    }
  };
  const lbJoin = view.querySelector("#lb-join");
  if (lbJoin) lbJoin.onclick = lbToggle(true);
  const lbLeave = view.querySelector("#lb-leave");
  if (lbLeave)
    lbLeave.onclick = () => {
      if (confirm("Leave the leaderboards? Your name and times disappear from every track's leaderboard.")) lbToggle(false)();
    };
  const lbShare = view.querySelector("#lb-share");
  if (lbShare) lbShare.onclick = lbToggle(true, true);
  const lbUnshare = view.querySelector("#lb-unshare");
  if (lbUnshare) lbUnshare.onclick = lbToggle(true, false);
}

// --- leaderboard lap: another driver's ranked lap, and yours beside it (NS-35) ---

// One row of the track leaderboard, opened. What the server publishes is the
// lap and nothing else — no session, no event, no car, nothing user-entered —
// so this page is deliberately thin above the charts: a name, a time, a date,
// and what the recorder measured.
//
// The comparison is the point of the page rather than a feature on it. When the
// viewer has a lap of their own with telemetry at this track, the two go
// through `alignLapPair` and render exactly as the two-lap compare does; when
// they don't, the same charts draw one side, and the page says why there is
// only one. Their lap is always side A, so the leaderboard lap keeps the same
// colour whether or not you have something to put beside it.
async function viewLeaderboardLap(trackId, lapId, params) {
  destroyAllStages();
  const lap = await api(`/tracks/${trackId}/leaderboard/laps/${lapId}`);
  // The viewer's own name for the track — never the owner's row, which is
  // user-entered and not published.
  const tracks = await api("/tracks").catch(() => []);
  const track = tracks.find((t) => String(t.id) === String(trackId));
  const backHtml = `<p style="margin:22px 0 0"><a class="backlink" href="#/track/${trackId}/leaderboard">← ${esc(track?.name ?? "Track")} leaderboard</a></p>`;

  const who = lap.you ? "Your leaderboard lap" : `${lap.name ?? "Driver"}'s leaderboard lap`;
  const context = [
    fmtDate(lap.date),
    lap.ambient_c != null ? tempText(lap.ambient_c, usUnits()) : "",
    elevationText(lap.elevation_m, usUnits()),
  ].filter(Boolean);

  const headHtml = `${backHtml}
    <h1>${esc(fmtMs(lap.time_ms))}</h1>
    <p class="sub">${esc(who)}${context.length ? ` · ${esc(context.join(" · "))}` : ""}</p>`;

  // The racing line is free — only `channels` is the Pro field (NS-32 rule 4),
  // so a free account still gets the shape of the lap and the paywall sits
  // under it rather than over the whole page.
  const mapHtml = lap.trace
    ? `<div class="chart-card">
         <div class="chart-title">Racing line — <span class="dir">brighter is faster</span>
           <a class="btn small ghost trackmap-open" href="#/track/${trackId}/leaderboard/${lapId}/map">Open on a map</a></div>
         <canvas id="lb-trackmap" class="trackmap" aria-label="Racing line of this lap, coloured by speed"></canvas>
       </div>`
    : "";

  // A free account gets the lap's speed, throttle and brake traces — the
  // server keeps those three (#264) — with the delta chart and the sector
  // table, which derive from them, behind the Pro panel under the charts.
  const proOk = canViewChannels(state.entitlement);
  if (!lap.channels?.laps?.length) {
    const view = shell(`${headHtml}${mapHtml}
      ${emptyHtml({ body: "This lap's telemetry isn't available." })}`);
    if (lap.trace) renderTrackMap(view.querySelector("#lb-trackmap"), lap.trace);
    return;
  }

  const theirEntry = lap.channels.laps[0];
  const theirStep = lap.channels.dStepM;
  const theirLabel = lap.you ? "Your ranked lap" : `${lap.name ?? "Driver"} — ${fmtMs(lap.time_ms)}`;

  // The viewer's own comparable laps at this track. Channel data lives on event
  // details, which the prefetcher warms after any dashboard visit, so this is
  // mostly cache reads and works offline. A failure here costs the comparison,
  // never the page: their lap still renders.
  let mine = [];
  let myEvents = [];
  let mySessions = new Map();
  try {
    const allEvents = (myEvents = await api(`/events?track_id=${trackId}`));
    const details = await Promise.all(
      allEvents.filter((e) => e.lap_count > 0).map((e) => api(`/events/${e.id}`))
    );
    const sessionsById = (mySessions = new Map(details.flatMap((e) => e.sessions.map((s) => [String(s.id), s]))));
    mine = comparableLaps(details).map((r) => ({
      ...r,
      key: `${r.sessionId}:${r.lapNum}`,
      entry: sessionsById.get(String(r.sessionId)).channels.laps[r.chIdx],
      step: sessionsById.get(String(r.sessionId)).channels.dStepM,
    }));
  } catch {
    mine = [];
  }
  // Default to the viewer's own fastest — the comparison anyone opening a
  // leaderboard row actually wants is "my best against theirs".
  const fastest = mine.reduce((m, r) => (m == null || r.timeMs < m.timeMs ? r : m), null);
  const pick = mine.find((r) => r.key === params.get("mine")) ?? fastest;

  const sideColors = ["var(--chart-line)", "var(--chart-line-b)"];
  const aligned = pick
    ? alignLapPair(theirEntry, theirStep, pick.entry, pick.step)
    : { v: 1, dStepM: theirStep, laps: [theirEntry] };
  const sideLabels = pick ? [theirLabel, `You — ${fmtMs(pick.timeMs)} (${fmtDate(pick.date)})`] : [theirLabel];
  const lit = new Map(sideLabels.map((_, i) => [i, sideColors[i]]));

  let delta = null, refIdx = -1;
  if (pick && proOk) {
    refIdx = aligned.laps[0].timeMs <= aligned.laps[1].timeMs ? 0 : 1;
    delta = deltaSeries(aligned.laps[1 - refIdx], aligned.laps[refIdx], aligned.dStepM);
  }

  const mismatch = pick ? lengthMismatchRatio(theirEntry, theirStep, pick.entry, pick.step) : 0;
  const warnHtml =
    mismatch > LENGTH_MISMATCH_WARN
      ? `<div class="hint" style="margin:8px 0">⚠️ These laps cover driven distances ${Math.round(mismatch * 100)}% apart — likely a different layout or start/finish line, so the distance alignment may be off.</div>`
      : "";

  // Head to head, from the *unresampled* entries — the same rule the two-lap
  // compare follows, so a resampling artefact never reaches a number.
  const mphFmt = (v) => (v == null ? "—" : fmtSpeedKph(v, currentUnits()));
  const signed = (fmt) => (d) => `${d > 0 ? "+" : d < 0 ? "−" : "±"}${fmt(Math.abs(d))}`;
  const mphDelta = signed((d) => fmtSpeedKph(d, currentUnits()));
  const [mT, mM] = [lapMetrics(theirEntry), pick ? lapMetrics(pick.entry) : null];
  const metricRow = (label, fmt, va, vb, deltaFmt) => {
    const d = va != null && vb != null ? deltaFmt(vb - va) : "—";
    return `<tr><td>${label}</td><td class="num">${fmt(va)}</td>${
      pick ? `<td class="num">${fmt(vb)}</td><td class="num">${d}</td>` : ""
    }</tr>`;
  };
  const tableHtml = `<div class="table-wrap"><table>
    <thead><tr><th></th><th class="num">${esc(sideLabels[0])}</th>${
      pick ? `<th class="num">${esc(sideLabels[1])}</th><th class="num">Δ</th>` : ""
    }</tr></thead>
    <tbody>
      ${metricRow("Lap time", fmtMs, mT.timeMs, mM?.timeMs, fmtDelta)}
      ${metricRow("Top speed", mphFmt, mT.topSpeedKph, mM?.topSpeedKph, mphDelta)}
      ${metricRow("Min speed", mphFmt, mT.minSpeedKph, mM?.minSpeedKph, mphDelta)}
      ${metricRow("Avg speed", mphFmt, mT.avgSpeedKph, mM?.avgSpeedKph, mphDelta)}
      ${metricRow("Max lateral G", (v) => (v == null ? "—" : v.toFixed(2)), mT.maxLatG, mM?.maxLatG, signed((d) => d.toFixed(2)))}
      ${metricRow("Full throttle", (v) => (v == null ? "—" : `${v.toFixed(0)}% of lap`), mT.fullThrottlePct, mM?.fullThrottlePct, signed((d) => `${d.toFixed(1)}pp`))}
      ${metricRow("On the brakes", (v) => (v == null ? "—" : `${v.toFixed(0)}% of lap`), mT.brakingPct, mM?.brakingPct, signed((d) => `${d.toFixed(1)}pp`))}
    </tbody></table></div>`;

  const chartsHtml = [
    pick && proOk ? deltaChartSvg(aligned, lit, refIdx, sideLabels[refIdx]) : "",
    ...channelDefs(currentUnits()).flatMap((def) => [
      channelChartSvg(def, aligned, lit),
      def.key === "rpm" && proOk ? gearRibbonSvg(aligned, lit, (i) => sideLabels[i]) : "",
    ]),
  ]
    .filter(Boolean)
    .map((c) => `<div class="ch-chart">${c}</div>`)
    .join("");

  // The picker only exists once there is a choice to make; with one lap of your
  // own it is already the one shown, and a select with a single option is a
  // control that does nothing.
  const pickerHtml =
    mine.length > 1
      ? `<p class="sub"><span class="swatch" style="background:${sideColors[1]}"></span> Your lap:
           <select id="lb-mine">${mine
             .map(
               (r) =>
                 `<option value="${esc(r.key)}" ${r.key === pick.key ? "selected" : ""}>${fmtDate(r.date)} — Lap ${r.lapNum} — ${fmtMs(r.timeMs)}</option>`
             )
             .join("")}</select></p>`
      : "";

  const noneHtml = pick
    ? ""
    : emptyHtml({
        body: "No lap of yours with telemetry here yet. Import or record one to compare.",
        action: noTelemetryAction(myEvents, track?.name),
        compact: true,
      });

  const view = shell(`${headHtml}
    ${pickerHtml}
    ${warnHtml}
    ${noneHtml}
    ${mapHtml}
    <div id="lb-stage" class="lap-stage-box"></div>
    <h2>${pick ? "Head to head" : "This lap"}</h2>
    ${tableHtml}
    <div id="lb-analysis">
    ${proOk ? sectorTableHtml(aligned, lit, (i) => sideLabels[i]) : ""}
    <div class="chart-card">
      <div class="chart-title">Telemetry — shared driven-distance axis</div>
      ${
        pick && proOk
          ? `<div class="hint" style="margin:2px 0 6px">Delta shows where you gain or lose against this lap; the channels show why.</div>`
          : ""
      }
      <div class="ch-graphs" id="lb-charts">${chartsHtml}</div>
    </div>
    </div>
    ${
      proOk
        ? ""
        : proPanelHtml(
            "The rest of this lap",
            "Lap deltas, sector splits and every other channel the recording carries."
          )
    }
  `);

  if (lap.trace) renderTrackMap(view.querySelector("#lb-trackmap"), lap.trace);
  bindPairTooltip(view.querySelector("#lb-charts"), aligned, { sideColors, sideLabels, delta, refIdx });

  // The stage (NS-51). Their side is always replay — no clip ever reaches a
  // leaderboard — and yours plays your lap's video when it has one, which
  // makes yours the clock. B and the delta are Pro, as the delta chart is.
  const analysis = view.querySelector("#lb-analysis");
  const withB = pick && proOk;
  const myLap = pick ? mySessions.get(String(pick.sessionId))?.laps.find((l) => l.lap_num === pick.lapNum) ?? null : null;
  const deltaFor = (i, k) => (i === refIdx || !delta ? null : valueAt(delta, k));
  const lbStage = bindLapStage(view.querySelector("#lb-stage"), {
    a: { entry: aligned.laps[0], dStepM: aligned.dStepM, clip: null, label: theirLabel, best: false, color: "--chart-line" },
    b: withB
      ? { entry: aligned.laps[1], dStepM: aligned.dStepM, clip: stageClip(myLap), label: `You · ${fmtMs(pick.timeMs)}`, best: false, color: "--chart-line-b" }
      : null,
    canPlay: canSaveLapVideo(ent()),
    lockedHtml: stageLockedHtml(),
    clipUrl: stageClipUrl,
    describeError: stageErrorText,
    trace: lap.trace ?? null,
    corners: sessionCorners(aligned),
    units: currentUnits(),
    onFrame: (st, sides) =>
      showPlayhead(analysis, stageMark(st, sides, { idxA: 0, idxB: withB ? 1 : null, colorA: "--chart-line", colorB: "--chart-line-b", deltaFor })),
  });
  bindChartSeek(analysis, aligned.dStepM, (k, { final }) => lbStage?.seekGrid(k, { final }));

  const sel = view.querySelector("#lb-mine");
  if (sel)
    sel.onchange = () => {
      location.hash = `#/track/${trackId}/leaderboard/${lapId}?mine=${encodeURIComponent(sel.value)}`;
    };
}

// --- event detail ---

// Track best as of the previous render, so a re-render after adding laps /
// importing telemetry can tell "new personal best" from "just another save".
let pbWatch = null;

// Event ids whose setup notebook is expanded — collapsed by default, but the
// route() re-render after saving a sheet must not snap it shut mid-session.
const setupNotebookOpen = new Set();
// The channel panel's state per session id (open, tab, lit laps), kept for
// the same reason: the Car tab's actions save through route().
const channelPanelMemory = new Map();
// Which event day's setup sheet the Car tab's pressure loop reads, per
// session id — a session doesn't record its day, so the driver picks.
const healthDayBySession = new Map();

// ---------- best-lap video uploads (NS-47) ------------------------------------
//
// The browser's own uploader: a video import's best lap is re-encoded by
// clipencode.js (or cut passthrough by mp4cut.js where the browser can't encode,
// #430) and sent from this tab after its session saves. It lives here, at module
// level, so navigating the app never stops it; the shell's #clip-banner and the
// event page's per-session lines are painted in place from its subscription,
// the way #sync-banner is from the offline layer's.

const clipUploads = createClipUploads({
  cut: cutOrEncodeClip,
  // An encoded clip is held in memory until it's sent: cut no further ahead.
  maxReady: 2,
  create: liveCreate,
  putPart: livePutPart,
  complete: liveComplete,
  tempIdState,
  // A finished clip shows as soon as its event page re-reads — when that page
  // is the one on screen and nothing on it is mid-edit (a re-render would
  // lose the typing; the next navigation shows the clip anyway).
  onFinished: (sessionId) => {
    const shown = [...document.querySelectorAll("[data-clip-upload]")].some((el) =>
      clipForSession({ sessionId }, el.dataset.clipUpload)
    );
    const typing = document.activeElement?.matches?.("input, textarea, select");
    if (shown && !typing) route();
  },
});

window.addEventListener("online", () => clipUploads.kick());
// Closing the tab stops an upload (nothing outlives it), so ask first.
window.addEventListener("beforeunload", (e) => {
  if (!clipUploads.active()) return;
  e.preventDefault();
  e.returnValue = "";
});
clipUploads.subscribe(() => paintClipUploads());

// The import review's clip context: who can save one, how much room is left,
// and where a saved session's clip goes.
function clipImportContext() {
  return {
    entitlement: state.entitlement,
    storage: state.me?.clips ?? null,
    enqueue: (job) => clipUploads.enqueue(job),
    lockedHtml: (text) => proPanelHtml("Save best-lap video", esc(text)),
  };
}

// Whether a running or failed upload belongs to this session: its own id, or
// the temp id it was saved under offline.
const clipForSession = (status, sessionId) =>
  String(status.sessionId) === String(sessionId) || String(resolveId(status.sessionId)) === String(sessionId);

function paintClipUploads() {
  const statuses = clipUploads.statuses();
  const banner = document.getElementById("clip-banner");
  if (banner) {
    const text = clipBannerText(statuses);
    banner.hidden = !text;
    banner.textContent = text;
  }
  document.querySelectorAll("[data-clip-upload]").forEach((el) => {
    // A session saving every lap (NS-50) has a job per lap, said as one line.
    const lines = clipSessionLines(statuses.filter((st) => clipForSession(st, el.dataset.clipUpload)));
    el.hidden = !lines.length;
    el.innerHTML = lines
      .map(
        (line) => `<div class="clip-upload-line${line.keys.length ? " failed" : ""}">
          <span>${esc(line.text)}</span>
          ${line.keys.length ? `<button class="btn small ghost" type="button" data-clip-dismiss="${esc(line.keys.join(" "))}">Dismiss</button>` : ""}
        </div>`
      )
      .join("");
  });
}

document.addEventListener("click", (e) => {
  const btn = e.target instanceof Element ? e.target.closest("[data-clip-dismiss]") : null;
  if (btn) for (const key of btn.dataset.clipDismiss.split(" ")) clipUploads.dismiss(key);
});

// ---------- lap videos (NS-45, NS-50) -----------------------------------------
//
// A lap's video hangs off the lap itself, as on the phones' session cards: a ▶
// joined to the end of each lap chip that has a clip (lapPlayHtml — the plain
// lap list and the channel panel's chips both carry it), opening one player per
// session under the laps. The player names its lap and steps to the previous
// and next lap with a video, so a session saved lap by lap is one player rather
// than a stack of them.

// Which clip each session's player is showing, by session id: the ▶ controls
// read it to draw themselves pressed, including the channel panel's chips,
// which re-render on every toggle. Cleared whenever the event page renders,
// since a render closes every player.
const openLapVideos = new Map();

// The ▶ for one lap, or "" when it has no clip.
function lapPlayHtml(s, lap) {
  if (!lap?.clip) return "";
  const on = String(openLapVideos.get(String(s.id))) === String(lap.clip.id);
  const n = Number(lap.lap_num) || 0;
  const label = `${on ? "Hide" : "Play"} lap ${n} video`;
  return `<button type="button" class="lap-play${on ? " on" : ""}" data-video-play="${esc(lap.clip.id)}" data-video-session="${esc(s.id)}" data-lap-num="${n}"
    aria-pressed="${on}" aria-controls="lap-video-${esc(s.id)}" aria-label="${label}" title="${label}">▶</button>`;
}

// The session's player, closed until a ▶ opens it. Its lap list rides on the
// element, so the delegated handler below needs nothing but the DOM.
function lapVideosHtml(s) {
  for (const l of s.laps) if (l.clip) renderedClips.set(String(l.clip.id), l.clip);
  const list = lapVideoList(s.laps);
  if (!list.length) return "";
  return `<div class="lap-video" id="lap-video-${esc(s.id)}" data-lap-video-session="${esc(s.id)}" data-clips="${esc(JSON.stringify(list))}" hidden></div>`;
}

// The clips the event page last drew, by id — what the YouTube panel (NS-46)
// reads `clip.youtube` from when a player opens.
const renderedClips = new Map();

const studentVideoNote = () => `Lap videos play while ${esc(viewing?.name || "this driver")} has Pro.`;

// Redraw every ▶ of one session to say which lap is playing.
function paintLapPlays(sessionId) {
  const open = openLapVideos.get(String(sessionId));
  document.querySelectorAll(`[data-video-play][data-video-session="${CSS.escape(String(sessionId))}"]`).forEach((btn) => {
    const on = open != null && btn.dataset.videoPlay === String(open);
    const label = `${on ? "Hide" : "Play"} lap ${btn.dataset.lapNum} video`;
    btn.classList.toggle("on", on);
    btn.setAttribute("aria-pressed", String(on));
    btn.setAttribute("aria-label", label);
    btn.title = label;
  });
}

function closeLapVideo(box) {
  openLapVideos.delete(box.dataset.lapVideoSession);
  box.hidden = true;
  box.innerHTML = "";
  paintLapPlays(box.dataset.lapVideoSession);
}

// Show one lap in its session's player: the lap's name and time, the steps to
// its neighbours, then the video — a URL from the server every time (it
// expires in an hour, so it is never cached), seeked to PLAYBACK_LEAD_S before
// the lap once its metadata is in, so the crossing is on screen.
async function showLapVideo(box, clipId) {
  const list = JSON.parse(box.dataset.clips || "[]");
  const v = list.find((x) => String(x.clipId) === String(clipId));
  if (!v) return;
  const sid = box.dataset.lapVideoSession;
  openLapVideos.set(sid, v.clipId);
  paintLapPlays(sid);
  const prev = lapVideoStep(list, v.clipId, -1);
  const next = lapVideoStep(list, v.clipId, 1);
  const step = (to, dir) =>
    list.length > 1
      ? `<button class="btn small" type="button" data-video-step="${to ? esc(to.clipId) : ""}" ${to ? "" : "disabled"}>${
          dir < 0 ? `‹ ${to ? `Lap ${to.lapNum}` : "Previous"}` : `${to ? `Lap ${to.lapNum}` : "Next"} ›`
        }</button>`
      : "";
  box.hidden = false;
  box.innerHTML = `<div class="lap-video-head">
      <span class="lap-video-title"><strong>Lap ${v.lapNum} video</strong> <span class="t">${fmtMs(v.timeMs)}${v.best ? " ★" : ""}</span></span>
      <span class="grow"></span>
      <button class="btn small ghost" type="button" data-video-close>Hide video</button>
    </div>
    ${list.length > 1 ? `<div class="lap-video-steps">${step(prev, -1)}<span class="grow"></span>${step(next, 1)}</div>` : ""}
    <div class="lap-video-body"></div>`;
  const body = box.querySelector(".lap-video-body");
  // Still this lap: another step or Hide may have come while a URL was on its way.
  const current = () => !box.hidden && String(openLapVideos.get(sid)) === String(v.clipId);
  const id = v.clipId;
  if (!canSaveLapVideo(ent())) {
    body.innerHTML = readOnly()
      ? `<p class="hint">${studentVideoNote()}</p>`
      : proPanelHtml("Lap video", "Your lap video is kept. Pro plays it, downloads it and saves new ones from a video import.");
    // A link to a copy already on YouTube isn't Pro (NS-46).
    if (!readOnly()) youtubePanel(body, id);
    return;
  }
  // The frame the video will fill, with the loading mark already in it, so
  // the page doesn't jump when the URL arrives.
  body.innerHTML = `<div class="video-frame">${videoWaitHtml(true)}</div>`;
  let signed;
  try {
    signed = sharedView ? await sharedClipUrl(id) : await api(`/clips/${id}/url`, { cache: false });
  } catch (err) {
    if (!current()) return;
    body.innerHTML = `<p class="hint">${
      err instanceof OfflineError ? VIDEO_NEEDS_CONNECTION : err instanceof ApiError && err.status === 404 ? "This video has been deleted." : esc(err.message)
    }</p>`;
    return;
  }
  if (!current()) return;
  body.innerHTML = `<div class="video-frame"><video controls preload="metadata" playsinline></video>${videoWaitHtml(true)}</div>
    ${
      readOnly()
        ? ""
        : `<div class="btn-row">
      <a class="btn small" href="/api/clips/${encodeURIComponent(id)}/download">Download video</a>
      <button class="btn small danger" data-video-delete="${esc(id)}">Delete video</button>
    </div>`
    }`;
  youtubePanel(body, id);
  const video = body.querySelector("video");
  // Bound before the src is set, so the first `loadstart` is heard.
  bindVideoWait(video, body.querySelector(".video-wait"));
  // A couple of seconds of run-up, so the crossing is on screen — asked for
  // in the URL, so the browser's first fetch after the index is that place.
  const offsetS = playbackStartMs(Number(v.offsetMs)) / 1000;
  video.src = srcAt(signed.url, offsetS);
  // The backstop, for a browser that didn't take the fragment.
  video.addEventListener("loadedmetadata", () => {
    if (offsetS > 0 && offsetS < video.duration && Math.abs(video.currentTime - offsetS) > 0.05) video.currentTime = offsetS;
  }, { once: true });
  video.addEventListener("error", () => {
    if (!navigator.onLine) body.querySelector(".video-frame")?.insertAdjacentHTML("afterend", `<p class="hint">${VIDEO_NEEDS_CONNECTION}</p>`);
  }, { once: true });
  wireClipDelete(body, id);
}

// *Delete video* under a player: confirmed, then the page re-reads, which
// turns the lap's slot to replay and takes its ▶ away.
function wireClipDelete(body, id) {
  body.querySelector("[data-video-delete]")?.addEventListener("click", async () => {
    const onYouTube = renderedClips.get(String(id))?.youtube?.status === "done";
    if (!confirm(`Delete this lap video? The lap and its telemetry stay.${onYouTube ? ` ${YOUTUBE_DELETE_NOTE}` : ""}`)) return;
    try {
      await api(`/clips/${id}`, { method: "DELETE" });
    } catch (err) {
      alert(err instanceof OfflineError || err instanceof TypeError ? "Deleting a lap video needs a connection." : err.message);
      return;
    }
    route();
  });
}

// ---------- the lap stage (NS-51) ---------------------------------------------
//
// An imported session's lap video plays on a stage (js/lap-stage.js) rather
// than in a plain player: the video sits over the channel panel and every
// chart carries a playhead at the car's place in it. A lap with no video
// replays on the map. The same stage serves the event page's panel, the
// two-lap compare and the leaderboard lap; these helpers are what the three
// share.

// The stage's colours are custom property names; the panel's are var()s.
const cssVarName = (c) => String(c).replace(/^var\((.*)\)$/, "$1");
const stageClip = (lap) =>
  lap?.clip ? { id: lap.clip.id, lapOffsetMs: Number(lap.clip.lap_offset_ms) || 0, durationMs: lap.clip.duration_ms ?? null } : null;
const stageClipUrl = (id) => (sharedView ? sharedClipUrl(id) : api(`/clips/${id}/url`, { cache: false }));
const stageErrorText = (err) =>
  err instanceof OfflineError ? VIDEO_NEEDS_CONNECTION : err instanceof ApiError && err.status === 404 ? "This video has been deleted." : err.message;
const stageLockedHtml = () =>
  readOnly()
    ? `<p class="hint">${studentVideoNote()}</p>`
    : proPanelHtml("Lap video", "Your lap video is kept. Pro plays it, downloads it and saves new ones from a video import.");

// The playhead as the charts draw it: A's line, a dot per side on its own
// trace (apart in "Same time"), and on the delta chart each side's delta to
// that chart's own reference lap. idxA / idxB index the charts' lap list.
function stageMark(state, sides, { idxA, idxB = null, colorA, colorB, deltaFor }) {
  if (!state) return null;
  const laps = [{ chIdx: idxA, k: state.a.k, color: `var(${colorA})`, entry: sides.a.entry, delta: deltaFor?.(idxA, state.a.k) ?? null }];
  if (idxB != null && sides.b && state.b?.inLap)
    laps.push({ chIdx: idxB, k: state.b.k, color: `var(${colorB})`, entry: sides.b.entry, delta: deltaFor?.(idxB, state.b.k) ?? null });
  return { dStepM: sides.a.dStepM, k: state.a.k, n: sides.a.t.length, laps };
}

// The delta chart's value for lap i at grid index k: its time there minus the
// reference lap's, on time curves worked out once per lap.
function stageDeltaFor(laps, dStepM, refIdx) {
  const curves = new Map();
  const T = (i) => {
    if (!curves.has(i)) curves.set(i, lapTimeSeries(laps[i].speed, dStepM, laps[i].timeMs));
    return curves.get(i);
  };
  return (i, k) => (refIdx == null || refIdx < 0 || i === refIdx || !Array.isArray(laps[i]?.speed) ? null : valueAt(T(i), k) - valueAt(T(refIdx), k));
}

// Download / Delete / YouTube for the owner, under the stage, for side A's clip.
function stageClipActions(el, clipId) {
  if (!el) return;
  if (clipId == null || readOnly() || !canSaveLapVideo(ent())) {
    el.innerHTML = "";
    return;
  }
  el.innerHTML = `<div class="btn-row">
      <a class="btn small" href="/api/clips/${encodeURIComponent(clipId)}/download">Download video</a>
      <button class="btn small danger" data-video-delete="${esc(clipId)}">Delete video</button>
    </div>`;
  youtubePanel(el, clipId);
  wireClipDelete(el, clipId);
}

// The event page's stage box: the button that opens it on the lit lap, and the
// box itself, which the session's ▶ controls open too. It keeps the session's
// clip list so a clip on a lap with no channel entry still opens in the plain
// player (showLapVideo) in the same place.
function lapStageBoxHtml(s) {
  for (const l of s.laps) if (l.clip) renderedClips.set(String(l.clip.id), l.clip);
  return `<div class="stage-open-row"><button type="button" class="btn small" data-stage-open="${esc(s.id)}">▶ Play the lap</button>
      <span class="hint">${s.laps.some((l) => l.clip) ? "The video and the charts move together." : "Replays the lap on the map, with the charts."}</span></div>
    <div class="lap-stage-box" id="lap-video-${esc(s.id)}" data-stage-session="${esc(s.id)}" data-lap-video-session="${esc(s.id)}" data-clips="${esc(
      JSON.stringify(lapVideoList(s.laps))
    )}" hidden></div>`;
}

// Each event-page session's stage, by session id: what a ▶ or *Play the lap*
// asks to open. Cleared whenever the event page renders.
const stageOpeners = new Map();

// ---------- coach comments on sessions and laps (NS-52) ---------------------

// The event page's comments: what a coach said about a session, a lap or a
// place on a lap, and the driver's replies. They are read from their own
// route after the page has rendered — never part of the event detail — so the
// page never waits on them and a failure (offline with nothing cached) just
// leaves the blocks out. `commentCtx` is the event last loaded; viewEvent
// resets it on every render. A coach reading a student's event goes through
// the coach's own /api/coaching/students/<id>/… with `own: true`, the one
// exception to the read-only seam above.
const commentCtx = { event: null, comments: [], coaches: [], counts: { bySession: {}, byLap: {} } };
// Each session's channel panel on the page, for the composer's "at the marked
// place" and a placed comment's "show on lap".
const channelPanels = new Map();
// …and its lap stage's state while one is open, for the same two things:
// the composer reads the playhead's place, a placed comment seeks it.
const sessionStages = new Map();
// The event's own best-lap map and the session it traces.
let eventTrackMap = null;

// The driver's own heart rate on the event last loaded (NS-63), read the same
// way: after the page is up, from a route of its own, and only for the driver.
// `byLap` is null until there is some.
const heartCtx = { byLap: null, stats: new Map() };

const commentsBase = () => (viewing ? `/coaching/students/${viewing.id}` : "");
const draftKey = (sessionId, coachId) => `te-comment-draft:${viewing?.id ?? "me"}:${sessionId}:${coachId}`;
const readDraft = (key) => {
  try {
    return sessionStorage.getItem(key) || "";
  } catch {
    return "";
  }
};
const writeDraft = (key, text) => {
  try {
    if (text) sessionStorage.setItem(key, text);
    else sessionStorage.removeItem(key);
  } catch {
    /* a draft is a convenience */
  }
};

// The marker joined to a lap's chip: how many comments it has, accented while
// one is unread. Tapping it goes to them.
function lapCommentHtml(lap) {
  const n = commentCtx.counts.byLap[lap?.id];
  if (!n) return "";
  const label = `Lap ${Number(lap.lap_num) || 0}: ${commentCountText(n)}`;
  return `<button type="button" class="lap-play lap-note${n.unread ? " unread" : ""}" data-comment-jump="${esc(lap.id)}" aria-label="${esc(label)}" title="${esc(label)}">💬${n.count > 1 ? ` ${n.count}` : ""}</button>`;
}

// A plain (no-telemetry) session's lap chips; redrawn once comments arrive.
function plainLapsHtml(s) {
  const lapsMs = s.laps.map((l) => l.time_ms);
  const best = lapsMs.length ? Math.min(...lapsMs) : null;
  return s.laps
    .map((l) => {
      const chip = `<span class="lap${l.time_ms === best ? " best" : ""}">Lap ${l.lap_num} · ${fmtMs(l.time_ms)}${l.time_ms === best ? " ★" : ""}</span>`;
      const after = lapHeartHtml(l, heartCtx.byLap) + lapPlayHtml(s, l) + lapCommentHtml(l);
      return after ? `<span class="lap-group">${chip}${after}</span>` : chip;
    })
    .join("");
}

function commentHtml(c, s, corners, isOwner) {
  const now = Date.now();
  const when = commentWhen(c.created_at, now) ?? dateOfMs(c.created_at);
  const place = c.dist_m != null ? commentPlace(c.dist_m, s.channels?.dStepM, corners, currentUnits()) : null;
  const canShow = place && channelPanels.get(String(s.id))?.chIdxOf(c.lap_id) >= 0;
  const meta = [
    `<span class="comment-who">${c.mine ? "You" : esc(c.author?.name || "Someone")}</span>`,
    esc(when) + (c.edited_at ? " · edited" : ""),
    place
      ? canShow
        ? `<button type="button" class="linklike" data-comment-show="${c.id}" title="Show this place on the lap">◆ ${esc(place)}</button>`
        : `◆ ${esc(place)}`
      : "",
    c.mine && c.seen ? "seen" : "",
  ].filter(Boolean);
  const report = `mailto:${REPORT_EMAIL}?subject=${encodeURIComponent(reportSubject(c.id))}&body=${encodeURIComponent(reportBody(c.id))}`;
  const actions = [
    c.mine ? `<button type="button" class="linklike" data-comment-edit="${c.id}">Edit</button>` : "",
    c.mine || isOwner ? `<button type="button" class="linklike" data-comment-del="${c.id}">Delete</button>` : "",
    c.mine ? "" : `<a class="linklike" href="${esc(report)}">${esc(REPORT_LABEL)}</a>`,
  ].filter(Boolean);
  return `<div class="comment${!c.mine && !c.seen ? " unread" : ""}${c.mine ? " mine" : ""}" data-comment="${c.id}">
    <div class="comment-meta">${meta.join(" · ")}</div>
    <div class="comment-body">${esc(c.body)}</div>
    <div class="comment-actions">${actions.join(" ")}</div>
  </div>`;
}

function commentFormHtml(s, coachId, isOwner) {
  const key = draftKey(s.id, coachId);
  const label = isOwner ? REPLY_PLACEHOLDER : COMMENT_PLACEHOLDER;
  const hasPanel = !!s.channels?.laps?.length;
  return `<form class="comment-form" data-comment-form="${esc(coachId)}" data-draft="${esc(key)}">
    <textarea name="body" rows="2" placeholder="${esc(label)}" aria-label="${esc(label)}">${esc(readDraft(key))}</textarea>
    <div class="btn-row">
      <select name="lap" aria-label="What the comment is about">
        <option value="">${esc(WHOLE_SESSION)}</option>
        ${s.laps.map((l) => `<option value="${esc(l.id)}">Lap ${l.lap_num} · ${fmtMs(l.time_ms)}</option>`).join("")}
      </select>
      <span class="comment-place" data-place hidden><span data-place-text></span>
        <button type="button" class="linklike" data-place-clear aria-label="Remove the place">✕</button></span>
      ${hasPanel ? `<button type="button" class="btn small" data-place-pin title="Use the place marked on the channel graphs">◆ At the marked place</button>` : ""}
      <button class="btn small primary">${isOwner ? "Reply" : "Comment"}</button>
      <span class="goal-msg" data-comment-msg role="status"></span>
    </div>
  </form>`;
}

// One session's block: a thread per coach (the coach's own, for a coach).
function sessionCommentsHtml(s) {
  const isOwner = !viewing;
  const mine = commentCtx.comments.filter((c) => String(c.session_id) === String(s.id));
  // A coach always has their thread, empty or not — it is where they start.
  const threads = isOwner ? commentThreads(mine) : [{ coach_id: state.me?.id, comments: mine }];
  if (!threads.length) return "";
  let corners = [];
  try {
    corners = s.channels?.laps?.length ? sessionCorners(s.channels) : [];
  } catch {
    corners = [];
  }
  const one = (c) => commentHtml(c, s, corners, isOwner);
  const body = threads
    .map((t) => {
      const coach = commentCtx.coaches.find((u) => u.id === t.coach_id) ?? null;
      const g = groupComments(t.comments, s);
      const open = isOwner ? canReply(coach) : true;
      return `<div class="comment-thread" data-thread="${esc(t.coach_id)}">
        <div class="comment-thread-head">${esc(threadTitle(coach, isOwner))}</div>
        ${!isOwner && !t.comments.length ? `<div class="hint">${esc(coachAudienceNote(viewing?.name))}</div>` : ""}
        ${g.session.map(one).join("")}
        ${g.laps
          .map(
            (l) => `<div class="comment-lap" id="comments-lap-${esc(l.lap_id)}" tabindex="-1">
              <div class="comment-lap-head">Lap ${l.lap_num} · <span class="t">${fmtMs(l.time_ms)}</span></div>
              ${l.comments.map(one).join("")}
            </div>`
          )
          .join("")}
        ${open ? commentFormHtml(s, t.coach_id, isOwner) : `<div class="hint">${esc(THREAD_CLOSED)}</div>`}
      </div>`;
    })
    .join("");
  return `<div class="comments-head">${esc(COMMENTS_HEADING)}</div>${body}`;
}

function paintCommentsBadge() {
  const n = state.me?.comments_unread || 0;
  document.querySelectorAll("[data-comments-badge]").forEach((el) => {
    el.textContent = n ? String(n) : "";
    el.hidden = !n;
  });
}

// Draw every session's block and the lap markers from commentCtx, and wire
// the blocks. Handlers are properties on the fresh elements, so a redraw
// replaces rather than stacks them.
function renderComments(view) {
  const e = commentCtx.event;
  if (!e) return;
  view.querySelectorAll("[data-plain-laps]").forEach((el) => {
    const s = e.sessions.find((x) => String(x.id) === el.dataset.plainLaps);
    if (s) el.innerHTML = plainLapsHtml(s);
  });
  const placed = (s, lap, chIdx) => {
    const len = (s.channels.laps[chIdx]?.speed?.length ?? 1) - 1;
    return commentMarkers(commentCtx.comments, lap.id, len * s.channels.dStepM);
  };
  for (const [sid, panel] of channelPanels) {
    panel.rerenderChips();
    const s = e.sessions.find((x) => String(x.id) === sid);
    if (!s) continue;
    // A diamond on the charts and the panel's map wherever a lit lap has a
    // placed comment, in that lap's colour.
    panel.setNotes((lit) =>
      lit.flatMap((chIdx) => {
        const lap = panel.lapAt(chIdx);
        if (!lap) return [];
        const len = (s.channels.laps[chIdx]?.speed?.length ?? 1) - 1;
        return placed(s, lap, chIdx).map((m) => ({ chIdx, k: m.frac * len, color: panel.slotColor(chIdx), id: m.id }));
      })
    );
    // …and on the event's map, when it is this session's line: every lap's.
    if (eventTrackMap && String(eventTrackMap.sessionId) === sid)
      eventTrackMap.handle.setNotes(
        s.laps.flatMap((lap) => {
          const chIdx = panel.chIdxOf(lap.id);
          return chIdx < 0 ? [] : placed(s, lap, chIdx).map((m) => m.frac);
        })
      );
  }
  view.querySelectorAll("[data-comments]").forEach((box) => {
    const s = e.sessions.find((x) => String(x.id) === box.dataset.comments);
    const html = s ? sessionCommentsHtml(s) : "";
    box.innerHTML = html;
    box.hidden = !html;
    if (!s || !html) return;
    bindSessionComments(view, box, s);
  });
}

function bindSessionComments(view, box, s) {
  const panel = () => channelPanels.get(String(s.id)) ?? null;
  const reload = () => loadComments(view, commentCtx.event);
  const failed = (err) => commentError(err instanceof ApiError ? err.status : null, err?.message);

  box.querySelectorAll("[data-comment-form]").forEach((form) => {
    const msg = form.querySelector("[data-comment-msg]");
    const placeEl = form.querySelector("[data-place]");
    const setPlace = (distM) => {
      if (distM == null) delete form.dataset.distM;
      else form.dataset.distM = String(distM);
      if (!placeEl) return;
      placeEl.hidden = distM == null;
      if (distM != null) {
        let corners = [];
        try {
          corners = sessionCorners(s.channels);
        } catch {
          /* the distance alone */
        }
        placeEl.querySelector("[data-place-text]").textContent = `◆ ${commentPlace(distM, s.channels?.dStepM, corners, currentUnits())}`;
      }
    };
    form.body.oninput = () => writeDraft(form.dataset.draft, form.body.value);
    // A place belongs to the lap it was marked on.
    form.lap.onchange = () => setPlace(null);
    const clear = form.querySelector("[data-place-clear]");
    if (clear) clear.onclick = () => setPlace(null);
    const pin = form.querySelector("[data-place-pin]");
    if (pin)
      pin.onclick = () => {
        // The lap stage's playhead while it is open (side A first), else the
        // pinned cursor.
        const stage = sessionStages.get(String(s.id));
        const places = stage?.open && stage.mark ? stage.mark.laps : panel()?.pinPlaces() ?? [];
        if (!places.length) {
          msg.textContent = "Mark a place first: click a chart, or play the lap and pause where you mean.";
          return;
        }
        // The lap already chosen if the mark is on it, else the first lit lap.
        const chosen = form.lap.value ? panel().chIdxOf(form.lap.value) : -1;
        const at = places.find((p) => p.chIdx === chosen) ?? places[0];
        const lap = panel().lapAt(at.chIdx);
        if (!lap) {
          msg.textContent = "That lap isn't one of this session's saved laps.";
          return;
        }
        form.lap.value = String(lap.id);
        msg.textContent = "";
        setPlace(placeFromCursor(at.k, s.channels.dStepM));
      };
    form.onsubmit = async (evt) => {
      evt.preventDefault();
      const text = form.body.value.trim();
      if (!text) return;
      const coachId = Number(form.dataset.commentForm);
      const payload = {
        body: text,
        lap_id: form.lap.value ? Number(form.lap.value) : null,
        dist_m: form.dataset.distM != null ? Number(form.dataset.distM) : null,
        ...(viewing ? {} : { coach_id: coachId }),
      };
      const btn = form.querySelector("button.primary");
      btn.disabled = true;
      msg.textContent = "";
      try {
        await api(`${commentsBase()}/sessions/${s.id}/comments`, { method: "POST", body: payload, own: true });
        writeDraft(form.dataset.draft, "");
        await reload();
      } catch (err) {
        // The draft stays in the box, and in sessionStorage, for another try.
        btn.disabled = false;
        msg.textContent = failed(err);
      }
    };
  });

  box.onclick = async (evt) => {
    const t = evt.target;
    const show = t.closest?.("[data-comment-show]");
    if (show) {
      const c = commentCtx.comments.find((x) => String(x.id) === show.dataset.commentShow);
      const p = panel();
      const stage = sessionStages.get(String(s.id));
      // An open stage owns the playhead, so the place is a seek there.
      if (c && stage?.open && stage.handle) {
        stage.handle.seekGrid(c.dist_m / s.channels.dStepM, { final: true });
        view.querySelector(`[data-channel-graphs="${CSS.escape(String(s.id))}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" });
      } else if (c && p?.showPlace(p.chIdxOf(c.lap_id), c.dist_m))
        view.querySelector(`[data-channel-graphs="${CSS.escape(String(s.id))}"] .ch-details`)?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    const del = t.closest?.("[data-comment-del]");
    if (del) {
      if (!confirm("Delete this comment?")) return;
      try {
        await api(`/comments/${del.dataset.commentDel}`, { method: "DELETE", own: true });
        await reload();
      } catch (err) {
        alert(failed(err));
      }
      return;
    }
    const edit = t.closest?.("[data-comment-edit]");
    if (edit) {
      const c = commentCtx.comments.find((x) => String(x.id) === edit.dataset.commentEdit);
      const row = edit.closest("[data-comment]");
      if (!c || !row) return;
      row.innerHTML = `<form class="comment-form" data-comment-editing>
        <textarea name="body" rows="3" aria-label="Edit your comment">${esc(c.body)}</textarea>
        <div class="btn-row">
          <button class="btn small primary">Save</button>
          <button type="button" class="btn small" data-comment-edit-cancel>Cancel</button>
          <span class="goal-msg" data-comment-msg role="status"></span>
        </div>
      </form>`;
      const form = row.querySelector("form");
      form.body.focus();
      form.querySelector("[data-comment-edit-cancel]").onclick = () => renderComments(view);
      form.onsubmit = async (e2) => {
        e2.preventDefault();
        const text = form.body.value.trim();
        if (!text) return;
        try {
          await api(`/comments/${c.id}`, { method: "PUT", body: { body: text }, own: true });
          await reload();
        } catch (err) {
          form.querySelector("[data-comment-msg]").textContent = failed(err);
        }
      };
    }
  };
}

// Read the event's comments and draw them; then tell the server they have
// been seen. Never called by the offline prefetch — seeing is something a
// person does. A shared-link page has none and neither has the sample, and an
// event created offline has no server id to ask about yet.
async function loadComments(view, e) {
  if (sharedView || viewing?.sample || !state.me || String(e.id).startsWith("tmp-")) return;
  let data;
  try {
    data = await api(`${commentsBase()}/events/${e.id}/comments`, { own: true });
  } catch {
    return;
  }
  // The page may have moved on while this was in flight.
  if (commentCtx.event !== e || !view.isConnected) return;
  commentCtx.comments = data.comments ?? [];
  commentCtx.coaches = data.coaches ?? [];
  commentCtx.counts = commentCounts(commentCtx.comments);
  renderComments(view);
  if (commentCtx.comments.some((c) => !c.mine && !c.seen)) {
    api(`${commentsBase()}/events/${e.id}/comments/seen`, { method: "POST", own: true })
      .then((r) => {
        if (!state.me) return;
        state.me.comments_unread = Math.max(0, (state.me.comments_unread || 0) - (r?.seen || 0));
        paintCommentsBadge();
      })
      .catch(() => {});
  }
}

// Read the event's heart rate and draw it (NS-63): only for the driver, only
// with the switch on, and never from a cache, so offline the laps show without
// it. A failure leaves it out rather than saying anything.
async function loadHeartRate(view, e) {
  if (!state.me?.heart_rate || !canViewHeartRate(state.entitlement) || String(e.id).startsWith("tmp-")) return;
  let data;
  try {
    data = await api(`/events/${e.id}/heart-rate`, { cache: false });
  } catch {
    return;
  }
  if (commentCtx.event !== e || !view.isConnected || !data.laps?.length) return;
  heartCtx.byLap = heartByLap(data.laps);
  view.querySelectorAll("[data-plain-laps]").forEach((el) => {
    const s = e.sessions.find((x) => String(x.id) === el.dataset.plainLaps);
    if (s) el.innerHTML = plainLapsHtml(s);
  });
  for (const s of e.sessions) {
    if (!s.laps.some((l) => heartCtx.byLap.has(String(l.id)))) continue;
    const panel = channelPanels.get(String(s.id));
    panel?.rerenderChips();
    panel?.rerender();
    const item = heartStatItem(s.laps, heartCtx.byLap);
    const strip = view.querySelector(`[data-session-stats="${CSS.escape(String(s.id))}"]`);
    if (item && strip) strip.innerHTML = sessionStatsHtml([...(heartCtx.stats.get(String(s.id)) ?? []), item], s.laps.map((l) => l.time_ms));
    const del = view.querySelector(`[data-heart-session="${CSS.escape(String(s.id))}"]`);
    if (!del) continue;
    del.hidden = false;
    del.onclick = async () => {
      if (!confirm(HEART_SESSION_QUESTION)) return;
      try {
        await api(`/sessions/${s.id}/heart-rate`, { method: "DELETE" });
        await forgetHeartRate();
        route();
      } catch (err) {
        const msg = view.querySelector(`[data-session-edit-msg="${CSS.escape(String(s.id))}"]`);
        if (msg) msg.textContent = err.message;
      }
    };
  }
}

// A lap chip's marker scrolls to that lap's comments. Document-level because
// the chips are redrawn on every toggle.
document.addEventListener("click", (evt) => {
  const jump = evt.target.closest?.("[data-comment-jump]");
  if (!jump) return;
  const el = document.getElementById(`comments-lap-${jump.dataset.commentJump}`);
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.focus({ preventScroll: true });
});

// Where a feed row opens: the event, in whichever logbook it is.
const feedHref = (row) => (row.student ? `#/student/${row.student.id}/event/${row.event_id}` : `#/event/${row.event_id}`);

// The dashboard's card while something is unread: the comment itself when
// there is one, a count and the Coaching page's list when there are more.
function commentsCardHtml(feed) {
  const line = unreadLine(feed);
  if (!line) return "";
  const unread = feed.comments.filter((c) => !c.seen);
  const single = feed.unread === 1 && unread.length === 1 ? unread[0] : null;
  return `<a class="panel comments-card" href="${single ? feedHref(single) : "#/coaching"}">
    <span class="comments-card-title">💬 ${esc(line)}</span>
    ${single ? `<span class="comments-card-body">${esc(single.body)}</span>` : ""}
    <span class="hint">${single ? "Open →" : "See them all →"}</span>
  </a>`;
}

// The Coaching page's list: the newest things said to you, either way round.
function recentCommentsHtml(feed) {
  if (!feed?.comments?.length) return "";
  const now = Date.now();
  return `<h2>Recent comments</h2>
    <div class="panel">${feed.comments
      .slice(0, 10)
      .map(
        (c) => `<a class="check-item comment-feed-row${c.seen ? "" : " unread"}" href="${feedHref(c)}">
          <span><span class="comment-who">${esc(feedLine(c))}</span>
            <span class="hint-inline">${esc(commentWhen(c.created_at, now) ?? dateOfMs(c.created_at))}${c.seen ? "" : " · new"}</span>
            <span class="comments-card-body">${esc(c.body)}</span></span>
        </a>`
      )
      .join("")}</div>`;
}

// ---------- publishing a best-lap video to YouTube (NS-46) -------------------

// The consent explanation with its two documents linked, the same words on
// every client.
function youtubeConnectHtml() {
  let html = esc(YOUTUBE_CONNECT_TEXT);
  for (const l of YOUTUBE_LINKS)
    html = html.replace(esc(l.label), `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`);
  return html;
}

// Where a web connect comes back to: this page's route, without its query.
const youtubeConnectHref = () => `/youtube/connect?next=${encodeURIComponent((location.hash || "#/settings").split("?")[0])}`;

// The values a driver last sent, per clip, so Try again reopens the form with
// them rather than the draft.
const youtubeLastSent = new Map();
// One poll per clip panel; a re-render (the panel's body replaced) ends it.
const YOUTUBE_POLL_MS = 5000;

// Under a lap's player: the control `youtubeOffer` picks.
function youtubePanel(body, id) {
  const clip = renderedClips.get(String(id));
  const offer = youtubeOffer(clip, ent(), state.me, readOnly());
  if (offer === "none" || offer === "locked") return;
  const panel = document.createElement("div");
  panel.className = "yt-panel";
  panel.dataset.ytClip = String(id);
  body.append(panel);
  paintYouTube(panel, id, offer, clip.youtube);
}

function paintYouTube(panel, id, offer, upload) {
  if (!panel.isConnected) return;
  if (offer === "connect") {
    const offline = navigator.onLine === false;
    panel.innerHTML = `<p class="hint">${youtubeConnectHtml()}</p>
      <div class="btn-row">${
        offline
          ? `<button class="btn small" type="button" disabled>Connect YouTube…</button>`
          : `<a class="btn small" href="${esc(youtubeConnectHref())}">Connect YouTube…</a>`
      }</div>
      ${offline ? `<p class="hint">${YOUTUBE_OFFLINE}</p>` : ""}`;
    return;
  }
  if (offer === "upload") {
    panel.innerHTML = `<div class="btn-row"><button class="btn small" type="button" data-yt-open>Upload to YouTube…</button></div>`;
    panel.querySelector("[data-yt-open]").onclick = () => openYouTubeDialog(panel, id);
    return;
  }
  if (offer === "done") {
    panel.innerHTML = `<div class="yt-line">
      <span>${esc(youtubeStatusLine(upload))}</span>
      ${upload?.url ? `<a class="btn small" href="${esc(upload.url)}" target="_blank" rel="noopener">Open ↗</a>` : ""}
    </div>`;
    return;
  }
  // pending / failed: the full row (progress, the error) is the status route's.
  panel.innerHTML = `<div class="yt-line" role="status"><span>${esc(youtubeStatusLine(upload))}</span></div>`;
  refreshYouTube(panel, id, offer);
}

async function refreshYouTube(panel, id, offer) {
  let upload;
  try {
    upload = await api(`/clips/${id}/youtube`, { cache: false });
  } catch (err) {
    if (!panel.isConnected) return;
    if (err instanceof OfflineError) {
      panel.querySelector(".yt-line span").textContent = YOUTUBE_OFFLINE;
      setTimeout(() => panel.isConnected && refreshYouTube(panel, id, offer), YOUTUBE_POLL_MS);
    }
    // A 404: the upload is gone (the cron deleted it, or the clip went).
    return;
  }
  if (!panel.isConnected) return;
  // A failure may have been the grant going (revoked at Google): re-read /me
  // so the line offers Reconnect rather than a Try again that can't work.
  if (upload.status === "failed") await ensureMe().catch(() => {});
  if (!panel.isConnected) return;
  const clip = renderedClips.get(String(id));
  if (clip) clip.youtube = { status: upload.status, video_id: null, url: upload.url, privacy: upload.privacy };
  const now = youtubeOffer(clip, ent(), state.me, readOnly());
  if (now === "done") return paintYouTube(panel, id, now, upload);
  if (upload.status === "failed") {
    panel.innerHTML = `<div class="yt-line failed" role="status">
      <span>${esc(youtubeStatusLine(upload))}</span>
      ${now === "failed" ? `<button class="btn small" type="button" data-yt-retry>Try again</button>` : ""}
      ${now === "connect" ? `<a class="btn small" href="${esc(youtubeConnectHref())}">Reconnect YouTube…</a>` : ""}
    </div>`;
    panel.querySelector("[data-yt-retry]")?.addEventListener("click", () => openYouTubeDialog(panel, id));
    return;
  }
  panel.querySelector(".yt-line span").textContent = youtubeStatusLine(upload);
  if (youtubeIsPending(upload)) {
    setTimeout(() => {
      if (!panel.isConnected) return;
      if (document.hidden) document.addEventListener("visibilitychange", () => refreshYouTube(panel, id, offer), { once: true });
      else refreshYouTube(panel, id, offer);
    }, YOUTUBE_POLL_MS);
  }
}

// The form: pre-filled from the server's draft (or what was last sent), the
// title counted, the visibility a three-way choice defaulting to Unlisted.
async function openYouTubeDialog(panel, id) {
  const dialog = document.createElement("dialog");
  dialog.className = "modal yt-dialog";
  dialog.setAttribute("aria-labelledby", `yt-title-${id}`);
  dialog.innerHTML = `<div class="modal-head">
      <h2 id="yt-title-${id}">Upload to YouTube</h2>
      <button class="btn small" type="button" data-modal-close>Cancel</button>
    </div>
    <p class="hint">Loading…</p>`;
  document.body.append(dialog);
  dialog.addEventListener("close", () => dialog.remove());
  dialog.querySelector("[data-modal-close]").onclick = () => dialog.close();
  dialog.showModal();

  let draft;
  try {
    draft = await api(`/clips/${id}/youtube/draft`, { cache: false });
  } catch (err) {
    dialog.querySelector(".hint").textContent =
      err instanceof OfflineError ? YOUTUBE_OFFLINE : youtubeRequestError(err.message);
    return;
  }
  const values = { ...draft, ...(youtubeLastSent.get(String(id)) || {}) };
  const privacy = values.privacy || YOUTUBE_DEFAULT_PRIVACY;
  dialog.querySelector(".hint").remove();
  dialog.insertAdjacentHTML(
    "beforeend",
    `<form class="yt-form">
      <div class="field"><label for="yt-t-${id}">Title</label>
        <input id="yt-t-${id}" name="title" maxlength="100" required value="${esc(values.title)}">
        <div class="hint" data-yt-count></div></div>
      <div class="field"><label for="yt-d-${id}">Description</label>
        <textarea id="yt-d-${id}" name="description" rows="6">${esc(values.description)}</textarea></div>
      <fieldset class="field yt-privacy"><legend>Visibility</legend>
        <div class="yt-seg">${YOUTUBE_PRIVACY.map(
          (p) => `<label><input type="radio" name="privacy" value="${p.value}" ${p.value === privacy ? "checked" : ""}>${p.label}</label>`
        ).join("")}</div>
      </fieldset>
      <p class="hint">${draft.account ? `Uploading to ${esc(draft.account)} · ` : ""}${YOUTUBE_KIDS_TEXT}</p>
      <div data-yt-error role="alert"></div>
      <div class="btn-row"><button class="btn primary" type="submit">Upload</button></div>
    </form>`
  );
  const form = dialog.querySelector("form");
  const title = form.elements.title;
  const count = form.querySelector("[data-yt-count]");
  const recount = () => (count.textContent = `${[...title.value].length} / 100`);
  title.addEventListener("input", recount);
  recount();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const body = {
      title: title.value,
      description: form.elements.description.value,
      privacy: form.elements.privacy.value,
    };
    const errorEl = form.querySelector("[data-yt-error]");
    const submit = form.querySelector("[type=submit]");
    errorEl.textContent = "";
    submit.disabled = true;
    try {
      const upload = await api(`/clips/${id}/youtube`, { method: "POST", body });
      youtubeLastSent.set(String(id), body);
      const clip = renderedClips.get(String(id));
      if (clip) clip.youtube = { status: upload.status, video_id: null, url: null, privacy: upload.privacy };
      dialog.close();
      paintYouTube(panel, id, "pending", upload);
    } catch (err) {
      submit.disabled = false;
      errorEl.innerHTML = `<div class="error-banner">${esc(
        err instanceof OfflineError || err instanceof TypeError ? YOUTUBE_OFFLINE : youtubeRequestError(err.message)
      )}</div>`;
    }
  };
}

// Settings → YouTube, only while the feature is available to this account.
function youtubeSettingsHtml() {
  const yt = state.me?.youtube;
  if (!yt?.available) return "";
  return `<h2>YouTube</h2>
    <div class="hint" style="margin:0 0 4px">With Pro, upload a lap video to your YouTube channel from its lap.</div>
    <div class="panel" id="yt-settings">
      <p style="margin:0 0 10px">${esc(youtubeAccountLine(yt))}</p>
      ${
        yt.connected
          ? `<div class="btn-row">
              <button class="btn small danger" type="button" id="yt-disconnect">Disconnect YouTube</button>
              <a class="btn small" href="${GOOGLE_PERMISSIONS_URL}" target="_blank" rel="noopener">Google account permissions ↗</a>
            </div>
            <div class="hint" style="margin:8px 0 0">${YOUTUBE_DISCONNECT_NOTE}</div>`
          : `<p class="hint">${youtubeConnectHtml()}</p>
            <div class="btn-row"><a class="btn small" href="/youtube/connect?next=${encodeURIComponent("#/settings")}">${
              yt.account ? "Reconnect YouTube…" : "Connect YouTube…"
            }</a></div>`
      }
      <div id="yt-settings-error"></div>
    </div>`;
}

function bindYouTubeSettings(view) {
  const btn = view.querySelector("#yt-disconnect");
  if (!btn) return;
  btn.onclick = async () => {
    if (!confirm(`Disconnect YouTube? ${YOUTUBE_DISCONNECT_NOTE}`)) return;
    btn.disabled = true;
    try {
      await api("/youtube", { method: "DELETE" });
    } catch (err) {
      btn.disabled = false;
      view.querySelector("#yt-settings-error").innerHTML = `<div class="error-banner">${esc(
        err instanceof OfflineError || err instanceof TypeError ? "Disconnecting YouTube needs a connection." : err.message
      )}</div>`;
      return;
    }
    state.me.youtube = { ...state.me.youtube, connected: false, account: null, channel_title: null };
    route();
  };
}

// A connect round trip comes back as …?youtube=connected|denied|error: say so
// once, then take the query off so a reload doesn't say it again.
function showYouTubeResult(params) {
  const result = params.get("youtube");
  const text = result && YOUTUBE_RESULT_TEXT[result];
  if (!text) return;
  const banner = document.getElementById("yt-result");
  if (banner) {
    banner.textContent = text;
    banner.hidden = false;
  }
  params.delete("youtube");
  const [path] = (location.hash || "#/").split("?");
  const rest = params.toString();
  history.replaceState(null, "", `${location.pathname}${path}${rest ? `?${rest}` : ""}`);
}

// Delegated and bound once, rather than per render: the event page re-renders
// whole through shell(), and a click that lands while it does must still reach
// whichever button is under it. A ▶ opens its lap, or closes the player when
// that lap is the one showing.
document.addEventListener("click", (e) => {
  const el = e.target instanceof Element ? e.target : null;
  const play = el?.closest("[data-video-play]");
  // An imported session's ▶ opens its lap stage (NS-51).
  const opener = play && stageOpeners.get(play.dataset.videoSession);
  if (opener) {
    opener.toggleClip(play.dataset.videoPlay);
    return;
  }
  const stageOpen = el?.closest("[data-stage-open]");
  if (stageOpen) {
    stageOpeners.get(stageOpen.dataset.stageOpen)?.openLit();
    return;
  }
  if (play) {
    const box = document.getElementById(`lap-video-${play.dataset.videoSession}`);
    if (!box) return;
    if (!box.hidden && String(openLapVideos.get(box.dataset.lapVideoSession)) === play.dataset.videoPlay) closeLapVideo(box);
    else showLapVideo(box, play.dataset.videoPlay);
    return;
  }
  const box = el?.closest("[data-lap-video-session]");
  if (!box) return;
  const step = el.closest("[data-video-step]");
  if (step?.dataset.videoStep) showLapVideo(box, step.dataset.videoStep);
  else if (el.closest("[data-video-close]")) closeLapVideo(box);
});

// "Entry $450 · Fuel $120 · Travel & lodging $300" under a cost figure — only
// when there is more than one line item to break down; one item *is* the
// total. `by` is an event (its own line items) or a spendSummary's by_field.
function costBreakdownHtml(by) {
  const parts = COST_FIELDS.filter(([field]) => by?.[field] != null && by[field] > 0).map(
    ([field, label]) => `${label} ${fmtSpend(by[field])}`
  );
  return parts.length > 1 ? `<div class="hint cost-breakdown">${parts.join(" · ")}</div>` : "";
}

async function viewEvent(eventId) {
  // A shared event or session (NS-48) arrives whole in the public payload;
  // there is no track list or garage to read behind it.
  const [e, tracks, garage] = sharedView
    ? [sharedView.event, [], []]
    : await Promise.all([api(`/events/${eventId}`), api("/tracks"), readOnly() ? [] : api("/garage").catch(() => [])]);
  // Rendering closes every lap video player and stage, so none is open now.
  openLapVideos.clear();
  stageOpeners.clear();
  destroyAllStages();
  // Comments (NS-52) are read after the page is up; until then, none.
  channelPanels.clear();
  sessionStages.clear();
  eventTrackMap = null;
  Object.assign(commentCtx, { event: e, comments: [], coaches: [], counts: { bySession: {}, byLap: {} } });
  heartCtx.byLap = null;
  heartCtx.stats.clear();
  const track = tracks.find((t) => t.id === e.track_id);
  // Read-only is a coach reading a student's event (NS-38): no writes, no
  // setup notebook or checklist (neither is shared), and no personal-best
  // celebration, which is the driver's moment and would also cross the two
  // logbooks' best-lap watches.
  const ro = readOnly();
  const pb =
    !ro && pbWatch && track && pbWatch.trackId === track.id
      ? detectPB(pbWatch.best, track?.best_ms, track?.goal_ms)
      : null;
  if (track && !ro) pbWatch = { trackId: track.id, best: track.best_ms };

  const sessionsHtml = e.sessions
    .map((s) => {
      const lapsMs = s.laps.map((l) => l.time_ms);
      const best = lapsMs.length ? Math.min(...lapsMs) : null;
      // Imported sessions get their lap list from the channel panel (chips +
      // collapsible graphs); plain sessions render the same chip layout.
      const lapsHtml = s.channels?.laps?.length
        ? `<div data-channel-graphs="${s.id}"></div>`
        : `<div class="laps" data-plain-laps="${esc(s.id)}">${plainLapsHtml(s)}</div>`;
      // Session analysis as a strip of labelled figures (js/session-stats.js):
      // representative pace and how long it took to get up to speed, from the
      // laps alone — then what the channel data adds.
      const stats = lapStatItems(lapsMs);
      const ch = s.channels?.laps?.length ? s.channels : null;
      // Sector analysis (js/sectors.js): what stringing the session's best
      // sectors together would have been worth. The splits themselves are in
      // the channel panel below.
      const sec = pro() && ch ? sessionSectors(ch) : null;
      if (sec && sec.laps.length >= 2 && sec.gapMs > 0)
        stats.push({ key: "theoretical", label: "Theoretical best", value: fmtMs(sec.theoreticalBestMs) });
      // The session's top speed and peak cornering G.
      if (ch) stats.push(...peakStatItems(ch, currentUnits()));
      // Which way the car leaned, and in which corners (js/balance.js).
      const bal = ch ? balanceTendency(ch) : null;
      if (bal) stats.push({ key: "balance", label: "Balance", value: bal.value, ...(bal.note ? { note: bal.note } : {}) });
      // Where the car hit its limit (js/limits.js), as a short sentence.
      const lim = ch ? limitSummary(ch) : null;
      if (lim) stats.push({ key: "limits", label: "Limits", value: lim, text: true });
      heartCtx.stats.set(String(s.id), stats);
      // The AI Coach's session debrief (#319): for a session with laps that the
      // server knows by id. coachButtonHtml draws nothing in a read-only view.
      const debrief =
        s.laps.length && coachContext("session", { eventId: e.id, sessionId: s.id })
          ? coachButtonHtml("session", `data-coach-session="${esc(s.id)}"`)
          : "";
      return `<div class="session" data-session-card="${esc(s.id)}">
        <div class="s-head">
          <span class="s-label">${esc(s.label || "Session")}</span>
          <span class="s-best">${best != null ? `best <span class="t">${fmtMs(best)}</span> · ${s.laps.length} lap${s.laps.length === 1 ? "" : "s"}` : "No laps"}</span>
          ${conditionsChipHtml(s, usUnits())}
          <span class="grow"></span>
          ${debrief}
          ${
            ro
              ? ""
              : `<button class="btn small" data-edit-session="${s.id}" aria-expanded="false">Edit</button>
          <button class="btn small" data-share-session="${s.id}" aria-expanded="false" aria-controls="share-panel-${s.id}">Share</button>
          <button class="btn small danger" data-del-session="${s.id}">Delete</button>`
          }
        </div>
        ${ro ? "" : `<div class="panel share-item" id="share-panel-${s.id}" data-share-panel="${s.id}" hidden></div>`}
        <div data-session-stats="${esc(s.id)}">${sessionStatsHtml(stats, lapsMs)}</div>
        ${s.notes ? `<div class="notes-block" data-session-notes="${s.id}">${esc(s.notes)}</div>` : ""}
        ${
          ro
            ? ""
            : `<form class="session-edit" data-session-edit="${s.id}" hidden>
          <div class="field"><label for="session-label-${s.id}">Label</label>
            <input id="session-label-${s.id}" name="label" maxlength="200" value="${esc(s.label ?? "")}" placeholder="Session"></div>
          <div class="field"><label for="session-notes-${s.id}">Notes</label>
            <textarea id="session-notes-${s.id}" name="notes" placeholder="What to change next session — brake later into T5…">${esc(s.notes ?? "")}</textarea></div>
          <div class="btn-row">
            <button class="btn small primary">Save</button>
            <button class="btn small" type="button" data-session-edit-cancel="${s.id}">Cancel</button>
            <button class="btn small danger" type="button" data-heart-session="${s.id}" hidden>Delete heart rate</button>
            <span class="goal-msg" data-session-edit-msg="${s.id}"></span>
          </div>
        </form>`
        }
        ${lapsHtml}
        ${s.channels?.laps?.length ? "" : lapVideosHtml(s)}
        ${sharedView || viewing?.sample ? "" : `<div class="comments" data-comments="${esc(s.id)}" hidden></div>`}
        ${ro ? "" : `<div class="clip-upload" data-clip-upload="${esc(s.id)}" role="status" hidden></div>`}
        ${
          ro
            ? ""
            : `<div class="btn-row" style="margin-top:16px">
          <input class="add-laps-input" data-add-laps-input="${s.id}" placeholder="Add laps: 2:01.24, 2:03.1 …">
          <button class="btn small" data-add-laps="${s.id}">Add</button>
        </div>`
        }
      </div>`;
    })
    .join("");

  // Best-lap trace card: among imported sessions that stored a GPS trace,
  // show the racing line of the one holding the fastest lap.
  const traced = e.sessions.filter((s) => s.trace && s.trace.length >= 10 && s.laps.length);
  const traceSession = traced.length
    ? traced.reduce((a, b) =>
        Math.min(...b.laps.map((l) => l.time_ms)) < Math.min(...a.laps.map((l) => l.time_ms)) ? b : a
      )
    : null;
  // Limit markers for the map (#188): the trace is the best lap only, so the
  // marks come from the best lap's channel entry and the legend says so.
  let traceMarkers = [];
  // The channel lap the trace *is* — the friction circle's hover can only be
  // placed on the line for that one lap (#186), same reason the marks are.
  let traceBestChIdx = null;
  if (traceSession?.channels?.laps?.length) {
    const matched = matchLapsToChannels(traceSession.laps, traceSession.channels.laps).filter((r) => r.chIdx >= 0);
    const bestRow = matched.length ? matched.reduce((a, b) => (b.lap.time_ms < a.lap.time_ms ? b : a)) : null;
    if (bestRow) {
      traceBestChIdx = bestRow.chIdx;
      traceMarkers = limitMarkers(traceSession.channels.laps[bestRow.chIdx], traceSession.channels.dStepM, traceSession.trace);
    }
  }
  const markerKinds = LIMIT_KINDS.filter((k) => traceMarkers.some((m) => m.kind === k.key));
  const traceHtml = traceSession
    ? `<div class="chart-card">
        <div class="chart-title">Best lap trace — <span class="dir">brighter is faster</span>
          <span class="trackmap-lap">${fmtMs(Math.min(...traceSession.laps.map((l) => l.time_ms)))}</span>
          ${sharedView || viewing?.sample ? "" : `<a class="btn small ghost trackmap-open" href="${L(`#/event/${e.id}/session/${traceSession.id}/map`)}">Open on a map</a>`}</div>
        <div class="trackmap-wrap"><canvas id="trackmap" role="img" aria-label="Racing line of the best lap, colored by speed${markerKinds.length ? `, marked where ${markerKinds.map((k) => k.label).join(", ")} were active` : ""}"></canvas></div>
        <div class="trackmap-legend"><span>slow</span><span class="ramp" aria-hidden="true"></span><span>fast</span></div>
        ${
          markerKinds.length
            ? `<div class="trackmap-legend limit-legend"><span>at the limit on this lap:</span>${markerKinds
                .map((k) => `<span class="lk">${limitGlyphSvg(k)}${esc(k.label)}</span>`)
                .join("")}</div>`
            : ""
        }
      </div>`
    : "";

  // Setup notebook: one sheet per event day, resolved by the server (NS-61) —
  // the car's baseline on the event's date, with each day's own changes laid
  // on it and carried to the next. A day with no change of its own arrives
  // `inherited`; editing it stores only what differs.
  const partsById = garagePartsById(garage);
  const vehicleParts = e.vehicle_id
    ? garage.find((v) => String(v.id) === String(e.vehicle_id))?.parts ?? []
    : [];
  const setupsByDay = new Map((e.setups ?? []).map((s) => [s.day, s.data]));
  const setupDays = [...Array(Math.max(1, Math.ceil(e.days))).keys()].map((i) => i + 1);
  for (const s of e.setups ?? []) if (!setupDays.includes(s.day)) setupDays.push(s.day);
  const inheritedDays = new Set((e.setups ?? []).filter((s) => s.inherited).map((s) => s.day));
  const setupBaseline = e.setup_baseline ?? null;
  // What a day's values are marked against: the day before, or the car's
  // setup on day 1 — the marks read "what I changed at the track".
  const prevSheetFor = (day) => comparisonSheet(e.setups ?? [], setupBaseline?.data, day);
  const inheritedFrom = (day) => (previousSheet(e.setups ?? [], day) ? "same as the day before" : "the car's setup");
  const setupDayHtml = (day) => {
    const sheet = setupsByDay.get(day);
    return `<div class="session setup-day">
      <div class="s-head">
        <span class="s-label">Day ${day}</span>
        <span class="s-best">${setupDays.length > 1 || sheet ? fmtDate(eventDayISO(e.start_date, day)) : ""}</span>
        ${sheet && inheritedDays.has(day) ? `<span class="hint-inline">${inheritedFrom(day)}</span>` : ""}
        <span class="grow"></span>
        ${
          sheet
            ? `<button class="btn small" data-setup-edit="${day}">${inheritedDays.has(day) ? "Adjust" : "Edit"}</button>`
            : `<button class="btn small" data-setup-log="${day}">Log setup</button>`
        }
      </div>
      <div data-setup-body="${day}">${
        sheet
          ? setupSheetHtml(sheet, prevSheetFor(day), partsById)
          : emptyHtml({ body: "No setup sheet yet — pressures, alignment, dampers and which consumables were on the car.", compact: true })
      }</div>
    </div>`;
  };
  const sheetCount = (e.setups ?? []).filter((s) => !s.inherited).length;
  const eventCarHref = e.vehicle_id ? L(`#/vehicle/${e.vehicle_id}`) : null;
  const setupsAllowed = !ro && canUseSetups(state.entitlement);
  const setupNotebookHtml = `
    <details class="setup-notebook" id="setup-notebook"${setupNotebookOpen.has(e.id) ? " open" : ""}>
      <summary>
        <h2>Setup notebook</h2>
        <span class="ga-count">${
          !setupsAllowed
            ? "Pro"
            : sheetCount
              ? `${sheetCount} day sheet${sheetCount === 1 ? "" : "s"}`
              : setupBaseline
                ? "the car's setup"
                : "pressures, alignment, dampers…"
        }</span>
        <span class="ga-caret" aria-hidden="true">▸</span>
      </summary>
      ${
        !setupsAllowed
          ? proPanelHtml(
              "Setup notebook",
              "One sheet per event day — pressures, alignment, dampers and which consumables " +
                "were on the car — copied forward from the last one so only the changes need typing, " +
                "and diffed against your lap times on the track page."
            )
          : ""
      }
      ${
        setupsAllowed && setupBaseline
          ? `<div class="hint" style="margin:0 0 4px">Starts from <a href="${eventCarHref}">the car's setup</a> of ${fmtDate(setupBaseline.effective_on)}${
              setupBaseline.note ? ` — ${esc(setupBaseline.note)}` : ""
            }. Adjust a day for what you changed at the track.</div>`
          : ""
      }
      ${setupsAllowed && sheetCount ? `<div class="hint" style="margin:0 0 4px">Values <span class="sv changed">highlighted</span> changed from ${setupBaseline ? "the car's setup or the day before" : "the previous day"}.</div>` : ""}
      ${setupsAllowed ? setupDays.map(setupDayHtml).join("") : ""}
      ${
        setupsAllowed && !e.vehicle_id && garage.length
          ? `<div class="hint" style="margin:6px 0 0">Tip: pick a garage car for this event and it starts from that car's setup.</div>`
          : setupsAllowed && e.vehicle_id && !setupBaseline
            ? `<div class="hint" style="margin:6px 0 0">Tip: save this car's setup once on <a href="${eventCarHref}">its Garage page</a> and every event starts from it — you only log what you change at the track.</div>`
            : ""
      }
    </details>`;

  const upcoming = isUpcoming(e);
  const checklist = e.checklist;
  const showChecklist = !ro && (upcoming || checklist != null);
  const checklistHtml = !showChecklist
    ? ""
    : `<h2>Prep checklist</h2>
      <div class="panel" id="checklist-panel">
        ${(checklist ?? [])
          .map(
            (it, i) => `<label class="check-item${it.done ? " done" : ""}">
              <input type="checkbox" data-check-toggle="${i}" ${it.done ? "checked" : ""}>
              <span>${esc(it.text)}</span>
              <button type="button" class="x" data-check-del="${i}" title="Remove">✕</button>
            </label>`
          )
          .join("")}
        <div class="btn-row" style="margin-top:${checklist?.length ? 12 : 0}px">
          <input id="check-new" placeholder="Add item…" maxlength="200">
          <button class="btn small" id="check-add">Add</button>
          ${!checklist?.length ? `<button class="btn small" id="check-default">Use ${state.me?.checklist_template ? "my" : "default"} list</button>` : ""}
        </div>
      </div>`;

  const pbBanner = pb
    ? `<div class="pb-banner" id="pb-banner">
        <span class="pb-trophy" aria-hidden="true">🏆</span>
        <span class="pb-kicker">New personal best${pb.goalBeaten ? " · goal beaten" : ""}</span>
        <span class="pb-time">${fmtMs(pb.ms)}</span>
        <span class="pb-sub"><b>${fmtDelta(pb.delta).replace("+", "")}</b> faster than your previous best at ${esc(e.track_name)}${pb.goalBeaten ? ` — and under your <b>${fmtMs(track.goal_ms)}</b> goal` : ""}.</span>
        <div class="btn-row">
          <a class="btn small primary" href="#/track/${e.track_id}">${pb.goalBeaten ? "Set a new goal" : "See your progress"}</a>
          <button class="btn small ghost" id="pb-dismiss">Dismiss</button>
        </div>
      </div>`
    : "";

  const carHtml = e.car
    ? e.vehicle_id
      ? `<a href="${L(`#/vehicle/${e.vehicle_id}`)}">${esc(e.car)}</a>`
      : esc(e.car)
    : "";
  const view = (sharedView ? shareShell : shell)(`
    <h1>${esc(e.track_name)} — ${fmtDate(e.start_date)}</h1>
    <p class="sub">${[esc([e.club, e.run_group].filter(Boolean).join(" · ") || ""), carHtml, fmtConditions(e)]
      .filter(Boolean)
      .join(" · ")}</p>
    ${sharedView ? `<p class="hint shared-by">${{ session: "A session", lap: "A lap" }[sharedView.kind] ?? "A track day"} shared by ${esc(sharedView.name || "a driver")}.</p>` : ""}
    ${pbBanner}
    ${upcoming ? `<div class="panel countdown-banner"><strong>${fmtCountdown(e.start_date)}</strong> — ${ro ? "sessions show up here once they're logged." : "log sessions here once you're back from the track."}</div>` : ""}
    <div class="tiles">
      <div class="tile"><div class="label">Best time</div><div class="value">${fmtMs(e.best_ms)}</div></div>
      <div class="tile"><div class="label">Days</div><div class="value">${e.days}</div></div>
      <div class="tile"><div class="label">Laps recorded</div><div class="value">${e.lap_count}</div></div>
      <div class="tile"><div class="label">Consistency</div><div class="value">${fmtConsistency(e.consistency)}</div></div>
      ${e.cost_cents != null ? `<div class="tile"><div class="label">Cost</div><div class="value">${fmtSpend(e.cost_cents)}</div></div>` : ""}
    </div>
    ${costBreakdownHtml(e)}
    <div id="event-notes">${e.notes ? `<div class="panel notes-block">${esc(e.notes)}</div>` : ""}</div>
    ${
      ro
        ? ""
        : `<div class="btn-row">
      ${e.lap_count > 0 && coachContext("event", { eventId: e.id, trackId: e.track_id }) ? coachButtonHtml("event", `id="coach-event"`, "btn") : ""}
      <a class="btn" href="#/event/${e.id}/edit">Edit event</a>
      <button class="btn" id="share-event" aria-expanded="false" aria-controls="share-panel-event">Share</button>
      <button class="btn danger" id="del-event">Delete event</button>
    </div>
    <div class="panel share-item" id="share-panel-event" hidden></div>
    ${setupNotebookHtml}`
    }
    ${checklistHtml}
    ${traceHtml}
    <h2>Sessions</h2>
    ${e.sessions.some((s) => s.channels?.laps?.length) ? sampleProNoteHtml() : ""}
    ${sessionsHtml || emptyHtml({ body: "No sessions recorded yet." })}
    ${ro ? "" : `<h2>Add a session</h2>
    <div class="hint" style="margin:-4px 0 10px">Pull the laps out of a video or logger file, or type them in by hand.</div>
    <div class="pdr-dropzone" id="pdr-dropzone">
      <input type="file" id="pdr-files" accept="video/mp4,video/quicktime,.mp4,.mov,.vbo,.csv" multiple hidden>
      <div class="pdr-dropzone-inner">
        <span class="pdr-dropzone-icon">📼</span>
        <div>
          <button class="btn" id="pdr-import" type="button">Import video / telemetry…</button>
          <span class="pdr-dropzone-hint">or drag &amp; drop <code>.mp4</code> / <code>.mov</code> / <code>.vbo</code> / <code>.csv</code> files here</span>
        </div>
        <span class="hint" style="font-size:12px;color:var(--text-muted)">PDR, GoPro and SmartyCam video, VBO and Track Precision CSV. Files stay on your computer.</span>
      </div>
    </div>
    ${
      canViewChannels(state.entitlement)
        ? ""
        : proNoteHtml(IMPORT_FREE_NOTE)
    }
    <div id="pdr-review"></div>
    <form class="panel" id="add-session">
      <div class="add-session-head">Or enter lap times by hand</div>
      <div class="form-grid">
        <div class="field"><label>Session label</label><input name="label" placeholder="Day 1 — Session 2"></div>
      </div>
      <div class="field"><label>Lap times (comma / space / newline separated)</label>
        <textarea name="laps" placeholder="2:03.55&#10;2:01.24&#10;2:02.61"></textarea>
        <div class="hint">Formats: 2:01.24 · 2:01 · 121.24 (seconds)</div>
      </div>
      <div class="field"><label>Session notes</label><input name="notes" placeholder="Traffic, tire pressures, line changes…"></div>
      <button class="btn primary">Add session</button>
    </form>`}
  `);

  const trackMap = traceSession
    ? renderTrackMap(view.querySelector("#trackmap"), traceSession.trace, {
        markers: traceMarkers.map((m) => ({ idx: m.idx, ...kindDef(m.kind) })),
      })
    : null;
  if (trackMap) eventTrackMap = { handle: trackMap, sessionId: traceSession.id };

  if (pb) {
    const banner = view.querySelector("#pb-banner");
    view.querySelector("#pb-dismiss").onclick = () => banner.remove();
    const r = banner.getBoundingClientRect();
    confettiBurst(r.left + r.width / 2, r.top + 40);
  }

  const delEvent = view.querySelector("#del-event");
  if (delEvent)
    delEvent.onclick = async () => {
      if (!confirm("Delete this event and all its sessions/laps?")) return;
      await api(`/events/${e.id}`, { method: "DELETE" });
      location.hash = "#/";
    };

  if (showChecklist) {
    const items = checklist ?? [];
    const saveChecklist = async (next) => {
      await api(`/events/${e.id}`, { method: "PUT", body: { checklist: next.length ? next : null } });
      route();
    };
    view.querySelectorAll("[data-check-toggle]").forEach((box) => {
      box.onchange = () => {
        const next = items.map((it, i) => (i === Number(box.dataset.checkToggle) ? { ...it, done: box.checked } : it));
        saveChecklist(next);
      };
    });
    view.querySelectorAll("[data-check-del]").forEach((btn) => {
      btn.onclick = () => saveChecklist(items.filter((_, i) => i !== Number(btn.dataset.checkDel)));
    });
    const newInput = view.querySelector("#check-new");
    view.querySelector("#check-add").onclick = () => {
      const text = newInput.value.trim();
      if (!text) return;
      saveChecklist([...items, { text, done: false }]);
    };
    newInput.addEventListener("keydown", (evt) => {
      if (evt.key === "Enter") {
        evt.preventDefault();
        view.querySelector("#check-add").click();
      }
    });
    const useDefault = view.querySelector("#check-default");
    if (useDefault)
      useDefault.onclick = () => saveChecklist(checklistTemplate().map((text) => ({ text, done: false })));
  }
  const notebook = view.querySelector("#setup-notebook");
  notebook?.addEventListener("toggle", () => {
    if (notebook.open) setupNotebookOpen.add(e.id);
    else setupNotebookOpen.delete(e.id);
  });

  // Setup notebook: swap a day's display for the form on Edit / Adjust / Log
  // setup. The form holds the day's complete sheet — inherited values and
  // all — and the server keeps only what differs. `own` is a day that has a
  // sheet of its own to remove; `prefilled` is the hint over a form whose
  // values the driver did not type.
  const openSetupForm = (day, sheet, own, prefilled) => {
    const body = view.querySelector(`[data-setup-body="${day}"]`);
    const inherits = prevSheetFor(day) != null;
    body.innerHTML = `${
      prefilled
        ? `<div class="hint" style="margin:0 0 8px">${
            inheritedDays.has(day)
              ? "Starts from what the day inherits — change only what you adjusted at the track."
              : "Pre-filled from your last sheet — adjust what changed."
          }</div>`
        : ""
    }${setupFormHtml(day, sheet, vehicleParts, own, inherits)}`;
    const form = body.querySelector(`[data-setup-form="${day}"]`);
    const msg = body.querySelector(`[data-setup-msg="${day}"]`);
    form.onsubmit = async (evt) => {
      evt.preventDefault();
      const data = readSetupForm(form);
      if (!Object.keys(data).length) {
        msg.textContent = "Nothing filled in yet.";
        return;
      }
      try {
        await api(`/events/${e.id}/setups/${day}`, { method: "PUT", body: data });
        route();
      } catch (err) {
        msg.textContent = err.message;
      }
    };
    body.querySelector(`[data-setup-cancel="${day}"]`).onclick = () => route();
    const del = body.querySelector(`[data-setup-del="${day}"]`);
    if (del)
      del.onclick = async () => {
        if (!confirm(inherits ? `Reset day ${day} to the setup it inherits?` : `Delete the day ${day} setup sheet?`)) return;
        await api(`/events/${e.id}/setups/${day}`, { method: "DELETE" });
        route();
      };
  };
  view.querySelectorAll("[data-setup-edit]").forEach((btn) => {
    btn.onclick = () => {
      const day = Number(btn.dataset.setupEdit);
      openSetupForm(day, setupsByDay.get(day), !inheritedDays.has(day), inheritedDays.has(day));
    };
  });
  view.querySelectorAll("[data-setup-log]").forEach((btn) => {
    btn.onclick = async () => {
      const day = Number(btn.dataset.setupLog);
      let prefill = null;
      try {
        prefill = (await api(`/events/${e.id}/setups/prefill?day=${day}`)).data;
      } catch {
        // Offline or older server — start from a blank sheet.
      }
      openSetupForm(day, prefill, false, prefill != null);
    };
  });

  const addSession = view.querySelector("#add-session");
  if (addSession) addSession.onsubmit = async (evt) => {
    evt.preventDefault();
    const f = evt.target;
    const laps = parseLapList(f.laps.value);
    await api(`/events/${e.id}/sessions`, {
      method: "POST",
      body: { label: f.label.value.trim() || null, notes: f.notes.value.trim() || null, laps },
    });
    route();
  };
  // The channel panel owns the lap list for imported sessions; the graphs
  // inside it render lazily on first expand.
  view.querySelectorAll("[data-channel-graphs]").forEach((el) => {
    const s = e.sessions.find((x) => String(x.id) === el.dataset.channelGraphs);
    if (!s) return;
    // The Car tab's pressure loop (#190, web-only — it needs the setup
    // notebook): the sheet's cold pressures against the import's hot ones and
    // the vehicle's target. A session doesn't know its day, so the sheet
    // defaults to the last day with cold pressures logged and the driver can
    // pick another; the loop's context is rebuilt on every panel render.
    const vehicle = e.vehicle_id ? garage.find((v) => String(v.id) === String(e.vehicle_id)) ?? null : null;
    const defaultHealthDay = () => {
      const withCold = setupDays.filter((d) => setupsByDay.get(d)?.tp_cold);
      if (withCold.length) return withCold[withCold.length - 1];
      const withSheet = setupDays.filter((d) => setupsByDay.has(d));
      return withSheet.length ? withSheet[withSheet.length - 1] : 1;
    };
    const loopContext = () => {
      const day = healthDayBySession.get(s.id) ?? defaultHealthDay();
      const sheet = setupsByDay.get(day) ?? null;
      const loop = pressureLoop(s.channels, sheet, vehicle?.target_hot_psi ?? null);
      const nextDay = setupDays.includes(day + 1) ? day + 1 : null;
      return {
        loop,
        day,
        days: setupDays,
        sheet,
        vehicle: vehicle ? { id: vehicle.id, name: vehicle.name, target_hot_psi: vehicle.target_hot_psi ?? null } : null,
        nextDay,
        nextHasSheet: nextDay != null && setupsByDay.has(nextDay),
        noteLine: nextTimeNote(loop),
      };
    };
    if (!channelPanelMemory.has(s.id)) channelPanelMemory.set(s.id, {});
    // The lap stage (NS-51): opened from a lap's ▶ or *Play the lap*, it sits
    // between the chips and the charts and marks every chart with the
    // playhead. `mark` is re-applied after each chart render, since a chip
    // toggle rebuilds the charts whole.
    const stage = { handle: null, open: false, opened: null, aIdx: null, mark: null };
    sessionStages.set(String(s.id), stage);
    const panel = bindChannelGraphs(el, s.channels, s.laps, {
      // Each lap chip carries its video's ▶ (NS-50), as the plain lap list does.
      // …and a marker for its coach comments (NS-52).
      // …and, for the driver, its heart rate (NS-63).
      chipAfter: (lap) => lapHeartHtml(lap, heartCtx.byLap) + lapPlayHtml(s, lap) + lapCommentHtml(lap),
      afterChips: lapStageBoxHtml(s),
      // While the stage is shut the panel's own cursor holds the marks.
      onRender: (chartsEl) => {
        if (stage.open) showPlayhead(chartsEl, stage.mark);
      },
      onSelect: (lit) => {
        if (stage.open) lit.length ? buildStage() : closeStage();
      },
      // Sector splits + theoretical best for the highlighted laps above the
      // Traces tab's charts and the session's shift points under them, on
      // Grip the friction circle (#186) — a square scatter, so it gets its own
      // container rather than a slot on the distance axis — followed by the
      // balance scatter and per-corner table (#189), above the lateral-G and
      // yaw traces, and on Car the health strip (#190): the per-lap scalars
      // as small multiples, the tire spread, the pressure loop and the
      // per-lap table.
      renderExtras: (lit, dispN) => ({
        traces: {
          before: sectorTableHtml(s.channels, lit, (chIdx) => `Lap ${dispN[chIdx]}`),
          after: shiftTableHtml(s.channels),
        },
        grip:
          gripCircleHtml(s.channels, lit, (chIdx) => `Lap ${dispN[chIdx]}`) +
          balanceHtml(s.channels, lit, (chIdx) => `Lap ${dispN[chIdx]}`),
        car: healthHtml(s.channels, lit, (chIdx) => `Lap ${dispN[chIdx]}`, {
          units: usUnits(),
          loopHtml: setupsAllowed ? pressureLoopHtml(loopContext(), (chIdx) => `Lap ${dispN[chIdx]}`) : "",
        }),
      }),
      // The gear ribbon rides under the RPM trace (#187), where each shift
      // is the drop in the sawtooth above it.
      renderAfter: { rpm: (lit, dispN, axis) => gearRibbonSvg(s.channels, lit, (chIdx) => `Lap ${dispN[chIdx]}`, { axis }) },
      // The heart-rate chart (NS-63) under the others, once it has been read.
      ownChart: () => (heartCtx.byLap ? heartPanelChart(matchLapsToChannels(s.laps, s.channels.laps), s.channels, heartCtx.byLap) : null),
      // The cursor: a place picked on the charts shows as a dot per lit lap
      // on the panel's own map of this session's line, and on the event's
      // map too when that map is this session's. Off while the stage is
      // open, whose playhead it would fight.
      trace: s.trace ?? null,
      cursorEnabled: () => !stage.open,
      onCursor: (cursor) => {
        if (!trackMap || traceSession.id !== s.id) return;
        trackMap.setPlayhead(cursor ? cursor.places.map((p) => ({ frac: p.frac, color: p.color })) : null);
      },
      memory: channelPanelMemory.get(s.id),
      // A free account's channels arrive as speed, throttle and brake only
      // (#264); the panel skips the delta chart and the extras above, and
      // says what the rest of the file would show — to a coach, in words
      // about the student's plan rather than an offer to subscribe.
      pro: pro(),
      lockedHtml: pro() ? "" : ro ? `<p class="hint">${readOnlyFreeNote()}</p>` : proNoteHtml(PRO_CHANNELS_NOTE),
    });
    channelPanels.set(String(s.id), panel);
    // The loop's actions, delegated from the panel container because the
    // Car tab re-renders with every chip toggle. Saves go through route() —
    // the notebook shows the sheet too — and the panel memory above brings
    // the driver back to the Car tab afterwards.
    el.addEventListener("change", (evt) => {
      const sel = evt.target.closest?.("[data-health-day]");
      if (!sel) return;
      healthDayBySession.set(s.id, Number(sel.value));
      panel.rerender();
    });
    el.addEventListener("submit", async (evt) => {
      const form = evt.target.closest?.("[data-health-target]");
      if (!form) return;
      evt.preventDefault();
      const raw = form.target.value.trim();
      const target = raw === "" ? null : Number(raw);
      if (target != null && !Number.isFinite(target)) return;
      try {
        await api(`/vehicles/${form.dataset.healthTarget}`, { method: "PUT", body: { target_hot_psi: target } });
        route();
      } catch (err) {
        showError(err);
      }
    });
    el.addEventListener("click", async (evt) => {
      const record = evt.target.closest?.("[data-health-record]");
      const next = evt.target.closest?.("[data-health-next]");
      if (!record && !next) return;
      const ctx = loopContext();
      if (!ctx.loop) return;
      if (record) {
        // Hot pressures onto the day's sheet, plus the "next time" line in
        // its notes when there is a suggestion — notes copy forward, so the
        // suggestion is in the next sheet's form before it is typed.
        const data = recordHotSheet(ctx.sheet, ctx.loop);
        try {
          await api(`/events/${e.id}/setups/${ctx.day}`, { method: "PUT", body: data });
          route();
        } catch (err) {
          showError(err);
        }
        return;
      }
      // Open the next day's sheet with the suggested colds in place of the
      // day's: a new sheet copies this one forward (minus its hots, which
      // belong to today), an existing one keeps everything else it has.
      const day = Number(next.dataset.healthNext);
      // A day that only inherits counts as new here: it has no notes or fuel
      // of its own to keep, and the "next time" line rides in today's notes.
      const existing = inheritedDays.has(day) ? null : setupsByDay.get(day) ?? null;
      notebook.open = true;
      openSetupForm(day, nextDaySheet(existing, ctx.sheet, ctx.loop), existing != null, true);
      view.querySelector(`[data-setup-body="${day}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    // Hovering a point on the friction circle or the balance scatter answers
    // "which corner": the distance is marked on every chart that has a
    // distance axis, and — when this session owns the best-lap trace and the
    // hovered lap is the one the trace was drawn from — the place is ringed
    // on the map. A row of the balance table is a corner every lap shares
    // (chIdx null), so it rings the map whichever lap the trace is.
    const onHover = (hit) => {
      // On a time axis the mark goes at the hovered lap's time there (a
      // corner row names no lap: the first lit one stands in).
      const timeIdx = hit ? hit.chIdx ?? panel.lit()[0] : null;
      const t = hit && panel.axis() === "time" && timeIdx != null ? axisAtGrid(lapAxisSeries(s.channels.laps[timeIdx], s.channels.dStepM, "time"), hit.k) : null;
      showDistanceMark(el, hit?.d ?? null, t);
      if (!trackMap || traceSession.id !== s.id) return;
      trackMap.setHighlight(
        hit && (hit.chIdx == null || hit.chIdx === traceBestChIdx) ? traceIndexAtFraction(traceSession.trace, hit.frac) : null
      );
    };
    bindGripCircle(el, s.channels, { onHover });
    bindBalance(el, s.channels, { onHover });

    // The stage's sides follow the lit laps: A the lap it was opened for (or
    // the newest lit), B the fastest other lit lap — or, with one lap lit, no
    // second slot and the session's reference lap behind the delta. B and the
    // delta are Pro, as the panel's delta chart is.
    const chLaps = s.channels.laps;
    const dStepM = s.channels.dStepM;
    const matched = matchLapsToChannels(s.laps, chLaps);
    const lapOfCh = new Map(matched.filter((r) => r.chIdx >= 0).map((r) => [r.chIdx, r.lap]));
    const bestMs = Math.min(...s.laps.map((l) => l.time_ms));
    const box = el.querySelector(".lap-stage-box");
    const openRow = el.querySelector(".stage-open-row");
    const sideSpec = (i) => {
      const lap = lapOfCh.get(i);
      return {
        entry: chLaps[i],
        dStepM,
        clip: stageClip(lap),
        label: `Lap ${lap?.lap_num ?? chLaps[i].n} · ${fmtMs(lap?.time_ms ?? chLaps[i].timeMs)}`,
        best: lap != null && lap.time_ms === bestMs,
        color: cssVarName(panel.slotColor(i) ?? "var(--chart-line)"),
      };
    };
    function closeStage() {
      stage.open = false;
      stage.handle?.destroy();
      stage.handle = null;
      stage.mark = null;
      box.hidden = true;
      box.innerHTML = "";
      openRow.hidden = false;
      showPlayhead(panel.chartsEl, null);
      bindChartSeek(el, dStepM, null);
      panel.refreshCursor();
      openLapVideos.delete(String(s.id));
      paintLapPlays(s.id);
    }
    function buildStage() {
      const pick = stageSides(panel.lit(), chLaps, stage.opened);
      if (!pick) return closeStage();
      // A rebuilt stage keeps the playhead's place, and keeps playing.
      const prev = stage.handle;
      const startK = prev?.inLap() ? prev.k() : null;
      const startE = prev && !prev.inLap() ? prev.e() : null;
      const startPlaying = !!prev?.playing();
      prev?.destroy();
      const full = pro();
      const bIdx = full ? pick.b : null;
      const ref = full && bIdx == null ? referenceLap(matched, pick.a) : null;
      const a = sideSpec(pick.a);
      const b = bIdx != null ? sideSpec(bIdx) : null;
      const lit = panel.lit();
      // The delta chart's own reference: the fastest lit lap.
      const chartRef = lit.length >= 2 ? lit.reduce((x, y) => (chLaps[y].timeMs < chLaps[x].timeMs ? y : x)) : null;
      const deltaFor = full ? stageDeltaFor(chLaps, dStepM, chartRef) : null;
      const aLap = lapOfCh.get(pick.a);
      const list = lapVideoList(s.laps);
      const stepTo = (dir) => (aLap?.clip ? lapVideoStep(list, aLap.clip.id, dir) : null);
      stage.aIdx = pick.a;
      openRow.hidden = true;
      box.hidden = false;
      box.innerHTML = `<div class="stage-mount"></div><div class="stage-actions"></div>`;
      stage.handle = bindLapStage(box.querySelector(".stage-mount"), {
        a,
        b,
        reference: ref ? { entry: chLaps[ref.chIdx], dStepM, label: ref.lap.time_ms === bestMs ? "best" : `lap ${ref.lap.lap_num}` } : null,
        canPlay: canSaveLapVideo(ent()),
        lockedHtml: stageLockedHtml(),
        clipUrl: stageClipUrl,
        describeError: stageErrorText,
        trace: s.trace ?? null,
        corners: sessionCorners(s.channels),
        units: currentUnits(),
        startK,
        startE,
        startPlaying,
        onFrame: (state, sides) => {
          stage.mark = stageMark(state, sides, { idxA: pick.a, idxB: bIdx, colorA: a.color, colorB: b?.color, deltaFor });
          showPlayhead(panel.chartsEl, stage.mark);
        },
        // Lap stepping (NS-50's every-lap sessions): the neighbouring laps
        // with a video, keeping the playhead's place.
        stepper:
          list.length > 1 && aLap?.clip
            ? {
                prev: stepTo(-1) ? `Lap ${stepTo(-1).lapNum}` : null,
                next: stepTo(1) ? `Lap ${stepTo(1).lapNum}` : null,
                onStep: (dir) => {
                  const to = stepTo(dir);
                  const lap = to && s.laps.find((l) => String(l.clip?.id) === String(to.clipId));
                  const i = matched.find((r) => r.lap === lap)?.chIdx;
                  if (i != null && i >= 0) openStage(i);
                },
              }
            : null,
        onClose: closeStage,
      });
      stageClipActions(box.querySelector(".stage-actions"), aLap?.clip?.id ?? null);
      if (aLap?.clip) openLapVideos.set(String(s.id), aLap.clip.id);
      else openLapVideos.delete(String(s.id));
      paintLapPlays(s.id);
      // A time-axis chart seeks to A's grid index at the clicked time.
      bindChartSeek(el, dStepM, (k, { final }) => stage.handle?.seekGrid(k, { final }), {
        timeToK: (t) => {
          const xs = panel.axisSeries(pick.a);
          return xs ? gridAtElapsed(xs, t) : null;
        },
      });
      panel.refreshCursor();
    }
    function openStage(chIdx) {
      stage.opened = chIdx;
      stage.open = true;
      if (!panel.details.open) panel.details.open = true;
      if (!panel.lit().includes(chIdx)) panel.light(chIdx); // → onSelect → buildStage
      else buildStage();
    }
    stageOpeners.set(String(s.id), {
      toggleClip(clipId) {
        const lap = s.laps.find((l) => String(l.clip?.id) === String(clipId));
        const i = matched.find((r) => r.lap === lap)?.chIdx ?? -1;
        if (stage.open && i === stage.aIdx) return closeStage();
        if (i >= 0) return openStage(i);
        // A clip on a lap with no channel entry plays in the plain player.
        if (stage.open) closeStage();
        if (!box.hidden && String(openLapVideos.get(String(s.id))) === String(clipId)) closeLapVideo(box);
        else showLapVideo(box, clipId);
      },
      openLit() {
        const lit = panel.lit();
        const best = matched.filter((r) => r.chIdx >= 0).reduce((m, r) => (m == null || r.lap.time_ms < m.lap.time_ms ? r : m), null);
        const i = lit.length ? lit[lit.length - 1] : best?.chIdx;
        if (i != null) openStage(i);
      },
    });
  });

  view.querySelectorAll("[data-del-session]").forEach((btn) => {
    btn.onclick = async () => {
      if (!confirm("Delete this session and its laps?")) return;
      await api(`/sessions/${btn.dataset.delSession}`, { method: "DELETE" });
      route();
    };
  });
  // A session's label and notes (NS-40): the form sends only what changed,
  // since PUT /sessions/:id writes only the keys present, and an emptied field
  // is sent as null, which clears it. Queueable, so it works offline too.
  const sessionEditForm = (id) => view.querySelector(`[data-session-edit="${id}"]`);
  const toggleSessionEdit = (id, open) => {
    const form = sessionEditForm(id);
    if (!form) return;
    form.hidden = !open;
    view.querySelector(`[data-edit-session="${id}"]`)?.setAttribute("aria-expanded", String(open));
    if (open) form.querySelector("textarea")?.focus();
  };
  view.querySelectorAll("[data-edit-session]").forEach((btn) => {
    btn.onclick = () => toggleSessionEdit(btn.dataset.editSession, sessionEditForm(btn.dataset.editSession)?.hidden);
  });
  view.querySelectorAll("[data-session-edit-cancel]").forEach((btn) => {
    btn.onclick = () => toggleSessionEdit(btn.dataset.sessionEditCancel, false);
  });
  view.querySelectorAll("[data-session-edit]").forEach((form) => {
    form.onsubmit = async (evt) => {
      evt.preventDefault();
      const id = form.dataset.sessionEdit;
      const s = e.sessions.find((x) => String(x.id) === String(id));
      const body = {};
      for (const key of ["label", "notes"]) {
        const v = form.elements[key].value.trim() || null;
        if (v !== (s?.[key] ?? null)) body[key] = v;
      }
      if (!Object.keys(body).length) return toggleSessionEdit(id, false);
      try {
        await api(`/sessions/${id}`, { method: "PUT", body });
        route();
      } catch (err) {
        const msg = view.querySelector(`[data-session-edit-msg="${id}"]`);
        if (msg) msg.textContent = err.message;
      }
    };
  });
  view.querySelectorAll("[data-add-laps]").forEach((btn) => {
    btn.onclick = async () => {
      const input = view.querySelector(`[data-add-laps-input="${btn.dataset.addLaps}"]`);
      const laps = parseLapList(input.value);
      if (!laps.length) return;
      await api(`/sessions/${btn.dataset.addLaps}/laps`, { method: "POST", body: { laps } });
      route();
    };
  });

  if (!ro) bindItemShare(view, e);
  // The AI Coach (#319). A kept reply is appended to the notes it belongs to —
  // a session debrief to that session's (NS-40), the event question to the
  // event's — through the same free, queueable writes the edit forms use, and
  // labelled, since notes travel to a coach the driver has shared with. The
  // page is patched in place rather than re-routed, which would close the
  // drawer.
  view.querySelectorAll("[data-coach-session]").forEach((btn) => {
    const s = e.sessions.find((x) => String(x.id) === btn.dataset.coachSession);
    btn.onclick = () =>
      startCoach({
        entry: "session",
        context: coachContext("session", { eventId: e.id, sessionId: s.id }),
        subtitle: s.label || "Session debrief",
        save: async (reply) => {
          const notes = appendCoachNote(s.notes, reply, new Date());
          await api(`/sessions/${s.id}`, { method: "PUT", body: { notes } });
          s.notes = notes;
          const card = view.querySelector(`[data-session-card="${s.id}"]`);
          if (!card) return;
          let block = card.querySelector("[data-session-notes]");
          if (!block) {
            block = document.createElement("div");
            block.className = "notes-block";
            block.dataset.sessionNotes = s.id;
            card.querySelector("[data-session-edit]").before(block);
          }
          block.textContent = notes;
          card.querySelector("[data-session-edit] textarea").value = notes;
        },
      });
  });
  const coachEvent = view.querySelector("#coach-event");
  if (coachEvent)
    coachEvent.onclick = () =>
      startCoach({
        entry: "event",
        context: coachContext("event", { eventId: e.id, trackId: e.track_id }),
        subtitle: `${e.track_name} — next time`,
        save: async (reply) => {
          const notes = appendCoachNote(e.notes, reply, new Date());
          await api(`/events/${e.id}`, { method: "PUT", body: { notes } });
          e.notes = notes;
          const slot = view.querySelector("#event-notes");
          if (slot) slot.innerHTML = `<div class="panel notes-block">${esc(notes)}</div>`;
        },
      });
  // Coach comments (NS-52), once everything they hang off is on the page.
  loadComments(view, e);
  if (!ro) loadHeartRate(view, e);
  if (!ro) {
    // A file that was certainly driven at another known track says so in the
    // review (NS-57). Read in the background: the review works without it.
    let places = null;
    Promise.all([api("/tracks"), api("/catalog")])
      .then(([tracks, catalog]) => {
        places = { tracks, catalog, track: tracks.find((t) => t.id === e.track_id) ?? null };
      })
      .catch(() => {});
    bindTelemetryImport(view, e, route, { clips: clipImportContext(), locate: () => (places?.track ? places : null) });
  }
  paintClipUploads();
}

// ---------- share an event, a session, a lap or two laps (NS-48, NS-56) -------

// What every client says above the link — the same words on all three.
const SHARE_ITEM_TEXT = {
  event:
    "Anyone with this link can see this track day — its laps, racing line, telemetry and video. " +
    "Notes, costs and setup sheets stay private.",
  session:
    "Anyone with this link can see this session — its laps, racing line, telemetry and video. " +
    "Notes, costs and setup sheets stay private.",
  lap:
    "Anyone with this link can see this lap — its time, racing line, telemetry and video. " +
    "The rest of the session, notes, costs and setup sheets stay private.",
  compare:
    "Anyone with this link can see these two laps compared — their times, telemetry and video. " +
    "Nothing else in your logbook is shared.",
};
const SHARE_NEEDS_CONNECTION = "Sharing needs a connection.";
const isNetworkError = (err) => err instanceof OfflineError || err instanceof TypeError;

function shareItemPanelHtml(kind, link) {
  return `<p class="hint" style="margin:0 0 8px">${SHARE_ITEM_TEXT[kind]}</p>
    <div class="btn-row">
      <input class="share-item-url" readonly value="${esc(link.url)}" aria-label="Share link" data-share-url>
      <button class="btn small primary" type="button" data-share-copy>Copy</button>
      ${typeof navigator.share === "function" ? `<button class="btn small" type="button" data-share-system>Share…</button>` : ""}
      <button class="btn small danger" type="button" data-share-stop>Stop sharing</button>
      <span class="goal-msg" data-share-msg role="status"></span>
    </div>`;
}

// One item's link, drawn into `body`. `t` is { kind, path, title }. With
// `mint` the link is asked for with POST — which answers the one already out
// there, so it never makes a second; without it the link is only *read*, and
// an item with none yet gets a Create link button, so that browsing a
// session's laps in the chooser below doesn't publish each one looked at.
// Live requests: the offline queue doesn't carry them, so with no connection
// the panel says so.
async function showShareLink(body, t, { mint, onStopped }) {
  body.dataset.shareFor = t.path;
  const stale = () => !body.isConnected || body.dataset.shareFor !== t.path;
  body.innerHTML = `<p class="hint">Getting the link…</p>`;
  let link;
  try {
    link = await api(t.path, mint ? { method: "POST" } : { cache: false });
  } catch (err) {
    if (stale()) return;
    if (!mint && err instanceof ApiError && err.status === 404) {
      body.innerHTML = `<p class="hint" style="margin:0 0 8px">${SHARE_ITEM_TEXT[t.kind]}</p>
        <div class="btn-row"><button class="btn small primary" type="button" data-share-create>Create link</button></div>`;
      body.querySelector("[data-share-create]").onclick = () => showShareLink(body, t, { mint: true, onStopped });
      return;
    }
    body.innerHTML = `<p class="hint">${esc(isNetworkError(err) ? SHARE_NEEDS_CONNECTION : err.message)}</p>`;
    return;
  }
  if (stale()) return;
  body.innerHTML = shareItemPanelHtml(t.kind, link);
  const msg = body.querySelector("[data-share-msg]");
  const input = body.querySelector("[data-share-url]");
  input.onfocus = () => input.select();
  body.querySelector("[data-share-copy]").onclick = async () => {
    try {
      await navigator.clipboard.writeText(link.url);
      msg.textContent = "Copied.";
    } catch {
      input.focus();
      msg.textContent = "Selected — copy it with ⌘C or Ctrl+C.";
    }
  };
  body.querySelector("[data-share-system]")?.addEventListener("click", () => {
    navigator.share({ title: t.title, url: link.url }).catch(() => {});
  });
  body.querySelector("[data-share-stop]").onclick = async () => {
    if (!confirm("Stop sharing? The link stops working for everyone who has it.")) return;
    try {
      await api(t.path, { method: "DELETE" });
    } catch (err) {
      // Already stopped (from another device) is what was asked for.
      if (!(err instanceof ApiError && err.status === 404)) {
        msg.textContent = isNetworkError(err) ? SHARE_NEEDS_CONNECTION : err.message;
        return;
      }
    }
    onStopped();
  };
}

// A session's Share can be the session, one of its laps, or — for a lap with
// telemetry, on an account that has the compare — that lap against another
// (NS-56). The chooser's rows; null when the session has no lap the server
// knows yet, and the panel is then the session's link alone.
function shareChooser(session) {
  const laps = (session?.laps ?? []).filter((l) => !String(l.id).startsWith("tmp-"));
  if (!laps.length) return null;
  const withTelemetry = new Set(
    session.channels?.laps?.length && canViewChannels(ent())
      ? matchLapsToChannels(session.laps, session.channels.laps).filter((r) => r.chIdx >= 0).map((r) => String(r.lap.id))
      : []
  );
  const opt = (l, sel) => `<option value="${esc(l.id)}" ${sel ? "selected" : ""}>Lap ${l.lap_num} — ${fmtMs(l.time_ms)}</option>`;
  return {
    html: `<div class="share-what">
        <label>Share <select data-share-what><option value="">This session</option>${laps.map((l) => opt(l)).join("")}</select></label>
        <label data-share-vs-wrap hidden>compared with <select data-share-vs></select></label>
      </div>`,
    // The laps a picked lap can be put against: the others with telemetry.
    vsOptions: (lapId) =>
      withTelemetry.has(String(lapId)) && withTelemetry.size > 1
        ? `<option value="">—</option>${laps.filter((l) => String(l.id) !== String(lapId) && withTelemetry.has(String(l.id))).map((l) => opt(l)).join("")}`
        : "",
  };
}

// A Share button and the panel it opens under it. `target` is the button's
// own item ({ kind, path, title }), whose link is minted on opening;
// `target.session` adds the lap chooser above it.
function bindSharePanel(btn, panel, target) {
  if (!btn || !panel) return;
  const close = () => {
    panel.hidden = true;
    panel.innerHTML = "";
    btn.setAttribute("aria-expanded", "false");
  };
  btn.onclick = () => {
    if (!panel.hidden) return close();
    panel.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    const chooser = target.session ? shareChooser(target.session) : null;
    panel.innerHTML = `${chooser?.html ?? ""}<div data-share-body></div>`;
    const body = panel.querySelector("[data-share-body]");
    showShareLink(body, target, { mint: true, onStopped: close });
    if (!chooser) return;
    const what = panel.querySelector("[data-share-what]");
    const vs = panel.querySelector("[data-share-vs]");
    const vsWrap = panel.querySelector("[data-share-vs-wrap]");
    const show = () => {
      if (!what.value) return showShareLink(body, target, { mint: true, onStopped: close });
      const t = vs.value
        ? { kind: "compare", path: `/laps/${what.value}/compare/${vs.value}/share`, title: `${target.title} — two laps compared` }
        : { kind: "lap", path: `/laps/${what.value}/share`, title: `${target.title} — ${what.selectedOptions[0].textContent}` };
      showShareLink(body, t, { mint: false, onStopped: close });
    };
    what.onchange = () => {
      const opts = what.value ? chooser.vsOptions(what.value) : "";
      vs.innerHTML = opts;
      vsWrap.hidden = !opts;
      show();
    };
    vs.onchange = show;
  };
}

// The event's Share and each session's.
function bindItemShare(view, e) {
  const title = `${e.track_name} — ${fmtDate(e.start_date)}`;
  bindSharePanel(view.querySelector("#share-event"), view.querySelector("#share-panel-event"), {
    kind: "event",
    path: `/events/${e.id}/share`,
    title,
  });
  for (const btn of view.querySelectorAll("[data-share-session]")) {
    const id = btn.dataset.shareSession;
    bindSharePanel(btn, view.querySelector(`[data-share-panel="${id}"]`), {
      kind: "session",
      path: `/sessions/${id}/share`,
      title,
      session: e.sessions.find((x) => String(x.id) === id),
    });
  }
}

// --- event form (new / edit) ---

// Custom combobox for the track and car fields. A native <datalist> would be
// simpler, but iOS Safari never shows datalist suggestions and Android only
// surfaces a few after typing — so we render our own tappable option list.
//
// `opts.search(query)` replaces the default substring filter with a ranked
// list of labels (the catalog picker's matchCatalogCars), and `opts.onPick`
// hears which label was chosen — by tap or Enter — for fields where a pick
// means more than the text it leaves in the input. `opts.emptyText` is said
// in the list when a query matches nothing, rather than the list quietly
// closing — which reads as the field having stopped working.
function bindCombo(input, list, options, opts = {}) {
  let matches = [];
  let active = -1;

  const close = () => {
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    active = -1;
  };

  const setActive = (i) => {
    active = i;
    list.querySelectorAll(".combo-item").forEach((el, j) => el.classList.toggle("active", j === i));
    if (i >= 0) list.children[i].scrollIntoView({ block: "nearest" });
  };

  const pick = (i) => {
    input.value = matches[i];
    close();
    opts.onPick?.(matches[i]);
  };

  const open = () => {
    const q = input.value.trim().toLowerCase();
    matches = opts.search ? opts.search(q) : q ? options.filter((n) => n.toLowerCase().includes(q)) : options;
    if (!matches.length && q && opts.emptyText) {
      list.innerHTML = `<div class="combo-empty" role="option" aria-disabled="true">${esc(opts.emptyText)}</div>`;
      list.hidden = false;
      input.setAttribute("aria-expanded", "true");
      active = -1;
      return;
    }
    if (!matches.length || (matches.length === 1 && matches[0].toLowerCase() === q)) return close();
    list.innerHTML = matches.map((n, i) => `<div class="combo-item" role="option" data-i="${i}">${esc(n)}</div>`).join("");
    list.hidden = false;
    list.scrollTop = 0;
    input.setAttribute("aria-expanded", "true");
    active = -1;
  };

  input.addEventListener("focus", open);
  input.addEventListener("input", open);
  input.addEventListener("keydown", (e) => {
    if (list.hidden) {
      if (e.key === "ArrowDown") { open(); e.preventDefault(); }
      return;
    }
    if (!matches.length) {
      if (e.key === "Escape") close();
      return;
    }
    if (e.key === "ArrowDown") { setActive(Math.min(active + 1, matches.length - 1)); e.preventDefault(); }
    else if (e.key === "ArrowUp") { setActive(Math.max(active - 1, 0)); e.preventDefault(); }
    else if (e.key === "Enter" && active >= 0) { pick(active); e.preventDefault(); }
    else if (e.key === "Escape") close();
  });
  // pointerdown (not click) so selection wins the race against the input's blur,
  // and preventDefault keeps focus in the field after tapping an option.
  list.addEventListener("pointerdown", (e) => {
    const item = e.target.closest(".combo-item");
    if (!item) return;
    e.preventDefault();
    pick(Number(item.dataset.i));
  });
  input.addEventListener("blur", close);
}

// --- car catalog picker (#222) ---

// The markup for a catalog field: one searchable combobox over
// GET /api/car-catalog, in place of year → make → model dropdowns. The label
// says what a pick *does*, because that is the only reason to pick rather than
// type, and a driver who never opens the Grip tab can skip it with a clear
// conscience.
function catalogFieldHtml(id, pick, { hint = true } = {}) {
  return `<div class="field"><label>Find your car in the catalog (optional)</label>
    <div class="combo">
      <input name="catalog" autocomplete="off" role="combobox" aria-expanded="false"
        aria-autocomplete="list" aria-controls="${id}" value="${esc(pick ? catalogCarLabel(pick) : "")}"
        placeholder="Corvette C7, MX-5 ND, 718 Cayman…">
      <div class="combo-list" id="${id}" role="listbox" hidden></div>
    </div>
    ${hint ? `<div class="hint">Picking a car fills in its wheelbase and steering ratio. Not listed? Just type the name.</div>` : ""}
  </div>`;
}

// Wire a catalog field. `onPick(row)` fires for a chosen row and `onClear()`
// when the field is emptied; typing over a pick without choosing another puts
// the pick's label back on blur, so the field always shows what is picked.
function bindCatalogPicker(input, list, rows, { onPick, onClear, initial = null, emptyText }) {
  let pick = initial;
  const byLabel = new Map(rows.map((r) => [catalogCarLabel(r), r]));
  bindCombo(input, list, [], {
    search: (q) => matchCatalogCars(q, rows).slice(0, 12).map(catalogCarLabel),
    emptyText,
    onPick: (label) => {
      pick = byLabel.get(label) ?? null;
      if (pick) onPick(pick);
    },
  });
  input.addEventListener("input", () => {
    if (input.value.trim() === "" && pick) {
      pick = null;
      onClear();
    }
  });
  input.addEventListener("blur", () => {
    if (pick && input.value !== catalogCarLabel(pick)) input.value = catalogCarLabel(pick);
  });
}

const GEOMETRY_LABELS = { wheelbase_mm: "wheelbase", steering_ratio: "steering ratio" };
const fmtGeometry = (field, v) => (field === "wheelbase_mm" ? `${v} mm` : `${v}:1`);

async function viewEventForm(eventId, presetTrack, presetCar) {
  const [tracks, catalog, vehicles] = await Promise.all([
    api("/tracks"),
    api("/catalog"),
    api("/vehicles"),
  ]);
  const existing = eventId ? await api(`/events/${eventId}`) : null;
  const units = currentUnits();
  const tempSpec = tempInputSpec(units);
  // The user's own tracks first, then the rest of the seeded track catalog.
  const ownNames = tracks.map((t) => t.name);
  const seen = new Set(ownNames.map((n) => n.toLowerCase()));
  const trackOpts = [...ownNames, ...catalog.map((t) => t.name).filter((n) => !seen.has(n.toLowerCase()))];
  // New events start with the garage's default vehicle in the car field.
  // A car page's "Add an event" (#342) names its car instead.
  const defaultCar = presetCar || (vehicles.find((v) => v.is_default)?.name ?? "");

  const view = shell(`
    <h1>${existing ? "Edit event" : "New event"}</h1>
    <form class="panel" id="event-form">
      <div class="form-grid">
        <div class="field"><label>Track</label>
          <div class="combo">
            <input name="track" required autocomplete="off" role="combobox" aria-expanded="false"
              aria-autocomplete="list" aria-controls="track-combo-list"
              value="${esc(existing?.track_name ?? presetTrack ?? "")}" placeholder="Virginia International Raceway (Full)">
            <div class="combo-list" id="track-combo-list" role="listbox" hidden></div>
          </div>
          <div class="hint">Pick a track or type a new one. Name each layout separately — "(Full)" vs "(Patriot)".</div>
        </div>
        <div class="field"><label>Start date</label>
          <input name="start_date" type="date" required value="${esc(existing?.start_date ?? new Date().toISOString().slice(0, 10))}">
        </div>
        <div class="field"><label>Days</label>
          <input name="days" type="number" min="0.5" step="0.5" value="${existing?.days ?? 2}">
        </div>
        <div class="field"><label>On-track hours (optional)</label>
          <input name="track_hours" type="number" min="0.5" max="200" step="0.5" value="${existing?.track_hours ?? ""}" placeholder="from laps, or 1h15m/day">
          <div class="hint">For wear tracking. Blank uses your logged lap time, else 1h15m per day</div>
        </div>
        <div class="field"><label>Club / organizer</label>
          <input name="club" value="${esc(existing?.club ?? "")}" placeholder="VIR Club">
        </div>
        <div class="field"><label>Run group</label>
          <input name="run_group" value="${esc(existing?.run_group ?? "")}" placeholder="High Speed">
        </div>
        <div class="field"><label>Car</label>
          <div class="combo">
            <input name="car" autocomplete="off" role="combobox" aria-expanded="false"
              aria-autocomplete="list" aria-controls="car-combo-list"
              value="${esc(existing ? (existing.car ?? "") : defaultCar)}" placeholder="Corvette Z06, Miata, GT3…">
            <div class="combo-list" id="car-combo-list" role="listbox" hidden></div>
          </div>
          <div class="hint">Pick from your garage or type anything — manage cars in the <a href="#/garage">Garage</a></div>
        </div>
        <div class="field"><label>Conditions</label>
          <select name="conditions">
            <option value="">—</option>
            ${CONDITIONS.map(([v, l]) => `<option value="${v}"${existing?.conditions === v ? " selected" : ""}>${l}</option>`).join("")}
          </select>
        </div>
        <div class="field"><label>Temp ${tempUnit(units)} (optional)</label>
          <input name="temp_f" type="number" min="${tempSpec.min}" max="${tempSpec.max}" step="1" value="${tempToDisplay(existing?.temp_f, units) ?? ""}" placeholder="${tempSpec.placeholder}">
        </div>
        <div class="field"><label>Best time (optional)</label>
          <input name="best_time" value="${existing?.best_time_ms != null ? fmtMs(existing.best_time_ms) : ""}" placeholder="2:01.24">
          <div class="hint">Only needed when you don't log laps — logged laps compute this automatically</div>
        </div>
      </div>
      <div class="field"><label>Notes</label>
        <textarea name="notes" placeholder="Weather, setup changes, incidents…">${esc(existing?.notes ?? "")}</textarea>
      </div>
      <div class="add-session-head">What it cost (optional)</div>
      <div class="form-grid">
        ${COST_FIELDS.map(
          ([field, label, placeholder]) => `<div class="field"><label>${label} ($)</label>
          <input name="${field}" type="number" min="0" max="100000" step="0.01" inputmode="decimal" value="${centsToDollars(existing?.[field])}" placeholder="${esc(placeholder)}"></div>`
        ).join("")}
      </div>
      <div class="field"><div class="hint">Private. Rolled up per track, per car and in Year in review.</div></div>
    </form>
    ${
      existing
        ? ""
        : `<h2>Add laps</h2>
    <div class="hint" style="margin:-4px 0 10px">Optional — import a file or type laps in. You can add more later.</div>
    <div class="pdr-dropzone" id="pdr-dropzone">
      <input type="file" id="pdr-files" accept="video/mp4,video/quicktime,.mp4,.mov,.vbo,.csv" multiple hidden>
      <div class="pdr-dropzone-inner">
        <span class="pdr-dropzone-icon">📼</span>
        <div>
          <button class="btn" id="pdr-import" type="button">Import video / telemetry…</button>
          <span class="pdr-dropzone-hint">or drag &amp; drop <code>.mp4</code> / <code>.mov</code> / <code>.vbo</code> / <code>.csv</code> files here</span>
        </div>
        <span class="hint" style="font-size:12px;color:var(--text-muted)">PDR, GoPro and SmartyCam video, VBO and Track Precision CSV. Files stay on your computer.</span>
      </div>
    </div>
    ${
      canViewChannels(state.entitlement)
        ? ""
        : proNoteHtml(IMPORT_FREE_NOTE)
    }
    <div id="pdr-review"></div>
    <div class="staged-sessions" id="staged-sessions" hidden></div>
    <div class="panel" id="hand-session">
      <div class="add-session-head">Or enter lap times by hand</div>
      <div class="form-grid">
        <div class="field"><label>Session label</label><input id="session-label" placeholder="Day 1 — Session 2"></div>
      </div>
      <div class="field"><label>Lap times (comma / space / newline separated)</label>
        <textarea id="session-laps" placeholder="2:03.55&#10;2:01.24&#10;2:02.61"></textarea>
        <div class="hint">Formats: 2:01.24 · 2:01 · 121.24 (seconds)</div>
      </div>
      <div class="field"><label>Session notes</label><input id="session-notes" placeholder="Traffic, tire pressures, line changes…"></div>
    </div>`
    }
    <div id="form-error"></div>
    <div class="btn-row">
      <button class="btn primary" form="event-form" id="event-submit">${existing ? "Save changes" : "Create event"}</button>
      <a class="btn" href="${existing ? `#/event/${existing.id}` : "#/"}">Cancel</a>
    </div>
  `);

  // The "Add laps" section (new events only): the import review hands back
  // session bodies, which are held here until the event exists, and the
  // hand-entry fields are read at submit. The section sits *outside* the
  // <form> — the review panel has its own buttons — and the submit button
  // reaches the form through its `form` attribute.
  const staged = [];
  // The event the sessions were created for, once it exists: a session post
  // that fails must be retried against this id, never by creating the event
  // a second time.
  let createdId = null;
  const renderStaged = () => {
    const list = view.querySelector("#staged-sessions");
    list.hidden = !staged.length;
    list.innerHTML = staged
      .map(
        (s, i) => `<div class="staged-session">
          <span class="staged-label">${esc(s.label)}</span>
          <span class="staged-meta">${esc(stagedSummary(s))}</span>
          <button class="btn small" type="button" data-unstage="${i}" aria-label="Remove ${esc(s.label)}">Remove</button>
        </div>`
      )
      .join("");
    list.querySelectorAll("[data-unstage]").forEach((btn) => {
      btn.onclick = () => {
        staged.splice(Number(btn.dataset.unstage), 1);
        renderStaged();
      };
    });
  };
  if (!existing) {
    // The review's date warning reads the event's dates; on the form they
    // are whatever is typed right now.
    const pendingEvent = {
      get start_date() {
        return view.querySelector('[name="start_date"]').value;
      },
      get days() {
        return Number(view.querySelector('[name="days"]').value) || 1;
      },
    };
    bindTelemetryImport(view, pendingEvent, () => {}, {
      confirmLabel: "Add to this event",
      clips: clipImportContext(),
      onSessions: (bodies) => {
        staged.push(...bodies);
        renderStaged();
      },
    });
  }

  bindCombo(view.querySelector('[name="track"]'), view.querySelector("#track-combo-list"), trackOpts, {
    emptyText: "No match — it's saved as a new track.",
  });
  bindCombo(view.querySelector('[name="car"]'), view.querySelector("#car-combo-list"), vehicles.map((v) => v.name));

  view.querySelector("#event-form").onsubmit = async (evt) => {
    evt.preventDefault();
    const f = evt.target;
    const bestRaw = f.best_time.value.trim();
    const best = bestRaw ? parseTime(bestRaw) : null;
    if (bestRaw && best == null) {
      view.querySelector("#form-error").innerHTML = `<div class="error-banner">Couldn't parse best time "${esc(bestRaw)}" — use 2:01.24 format.</div>`;
      return;
    }
    const tempRaw = f.temp_f.value.trim();
    const hoursRaw = f.track_hours.value.trim();
    const body = {
      track_name: f.track.value.trim(),
      start_date: f.start_date.value,
      days: Number(f.days.value) || 1,
      track_hours: hoursRaw === "" ? null : Number(hoursRaw),
      club: f.club.value.trim() || null,
      run_group: f.run_group.value.trim() || null,
      car: f.car.value.trim() || null,
      conditions: f.conditions.value || null,
      // Entered in the user's system, stored in °F.
      temp_f: tempRaw === "" ? null : tempToStored(Number(tempRaw), units),
      notes: f.notes.value.trim() || null,
      best_time_ms: best,
      // Typed in dollars, stored in cents; blank clears (#147).
      ...Object.fromEntries(COST_FIELDS.map(([field]) => [field, dollarsToCents(f[field].value)])),
    };
    try {
      if (existing) {
        await api(`/events/${existing.id}`, { method: "PUT", body });
        location.hash = `#/event/${existing.id}`;
        return;
      }
      if (createdId == null) createdId = (await api("/events", { method: "POST", body })).id;
      // Then the laps, onto the event that now exists: staged imports first,
      // then the hand-typed session. Each is posted once — a failure leaves
      // the rest staged, the error on the form, and the next submit retries
      // only what is left.
      const hand = {
        label: view.querySelector("#session-label").value,
        laps: view.querySelector("#session-laps").value,
        notes: view.querySelector("#session-notes").value,
      };
      const handSession = sessionsToCreate([], hand);
      while (staged.length) {
        const saved = await api(`/events/${createdId}/sessions`, { method: "POST", body: staged[0] });
        // A staged import's lap clips (NS-47, NS-50) ride on the body, unsent,
        // until the session has an id to attach them to.
        if (saved?.id != null) for (const clip of staged[0].clips ?? []) clipUploads.enqueue({ sessionId: saved.id, ...clip });
        staged.shift();
        renderStaged();
      }
      if (handSession.length) {
        await api(`/events/${createdId}/sessions`, { method: "POST", body: handSession[0] });
        view.querySelector("#session-laps").value = "";
      }
      location.hash = `#/event/${createdId}`;
    } catch (err) {
      const prefix = createdId != null ? "The event was created, but a session couldn't be added: " : "";
      view.querySelector("#form-error").innerHTML = `<div class="error-banner">${esc(prefix + err.message)}</div>`;
      if (createdId != null) view.querySelector("#event-submit").textContent = "Add the laps";
    }
  };
}

// --- import laps with no event picked (NS-57) ---

// Files dropped here need no event and no track: each is placed by where it
// was driven (js/import/locate.js) and the review groups them into events to
// confirm (js/import/auto.js). The event page's and the New Event form's
// imports are unchanged — there the event is the driver's own answer.
// Today where the driver is, which is what an import calls upcoming by.
function localToday() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

async function viewImport() {
  const [tracks, catalog, events, vehicles] = await Promise.all([
    api("/tracks"),
    api("/catalog"),
    api("/events"),
    api("/vehicles"),
  ]);
  const view = shell(`
    <h1>Import laps</h1>
    <div class="hint" style="margin:-4px 0 12px">Drop files from any mix of days. Each is matched to its track and grouped into events — nothing saves until you confirm.</div>
    <div class="pdr-dropzone" id="pdr-dropzone">
      <input type="file" id="pdr-files" accept="video/mp4,video/quicktime,.mp4,.mov,.vbo,.csv" multiple hidden>
      <div class="pdr-dropzone-inner">
        <span class="pdr-dropzone-icon">📼</span>
        <div>
          <button class="btn" id="pdr-import" type="button">Import video / telemetry…</button>
          <span class="pdr-dropzone-hint">or drag &amp; drop <code>.mp4</code> / <code>.mov</code> / <code>.vbo</code> / <code>.csv</code> files here</span>
        </div>
        <span class="hint" style="font-size:12px;color:var(--text-muted)">PDR, GoPro and SmartyCam video, VBO and Track Precision CSV. Files stay on your computer.</span>
      </div>
    </div>
    ${canViewChannels(state.entitlement) ? "" : proNoteHtml(IMPORT_FREE_NOTE)}
    <div class="hint">Have a list of past track days instead? <a href="#/import/history">Bring it in from a spreadsheet</a></div>
    <div id="pdr-review"></div>
  `);
  const ctx = {
    tracks,
    catalog,
    events,
    defaultCar: vehicles.find((v) => v.is_default)?.name ?? null,
    today: localToday(),
    fmtDate,
    onDone: (eventIds) => {
      const ids = [...new Set(eventIds.map(String))];
      location.hash = ids.length === 1 ? `#/event/${ids[0]}` : "#/";
    },
  };
  const clips = clipImportContext();
  bindTelemetryImport(view, null, () => {}, { clips, auto: (box, results) => reviewAuto(box, results, ctx, { clips }) });
}

// Past track days from a spreadsheet (NS-64). Its own page rather than a file
// type on the one above: this one makes events from lines, that one laps from
// recordings. The page is js/import/history-ui.js; the reading, history.js.
async function viewImportHistory() {
  const [tracks, catalog, events, vehicles] = await Promise.all([
    api("/tracks"),
    api("/catalog"),
    api("/events"),
    api("/vehicles"),
  ]);
  const view = shell(`<h1>${HISTORY_TITLE}</h1><div id="hist"></div>`);
  bindHistoryImport(view.querySelector("#hist"), {
    user: state.me.id,
    logbook: { tracks, catalog, events, today: localToday(), units: currentUnits() },
    cars: vehicles.map((v) => v.name),
    shared: !!state.me.share_slug,
    bindCombo,
    onDone: ({ id, event_count }) => {
      importNotice = { id, text: importedText(event_count) };
      location.hash = "#/";
    },
  });
}

// What the dashboard says right after an import, or its undo: once, until the
// driver goes somewhere else. Undo stays in Settings.
let importNotice = null;
const importNoticeHtml = () =>
  importNotice
    ? `<div class="sync-banner import-notice" role="status">${esc(importNotice.text)}
        ${importNotice.id != null ? `<button type="button" class="btn small" data-import-undo="${importNotice.id}">Undo</button>` : ""}
        <span data-import-error></span>
      </div>`
    : "";
function bindImportNotice(view) {
  const btn = view.querySelector(".import-notice [data-import-undo]");
  if (!btn) return;
  btn.onclick = () =>
    undoImport(btn, view.querySelector("[data-import-error]"), (done) => {
      importNotice = { text: undoneText(done) };
      route();
    });
}

// Undo one import, after saying what goes and what stays. Asked of the server
// each time (`cache: false`): what stays depends on what each event holds now.
async function undoImport(btn, errorEl, onDone) {
  const id = Number(btn.dataset.importUndo);
  btn.disabled = true;
  errorEl.textContent = "";
  try {
    const row = (await api("/imports", { cache: false })).find((r) => r.id === id);
    if (row && !confirm(undoQuestion(row))) return;
    onDone(row ? await api(`/imports/${id}`, { method: "DELETE" }) : { deleted: 0, kept: 0 });
  } catch (err) {
    errorEl.textContent = isNetworkError(err) ? "You're offline. Undo needs a connection." : err.message;
  } finally {
    btn.disabled = false;
  }
}

// --- settings (garage + legal) ---

// Settings' tier card: what the account has, where it came from, and the
// action that makes sense for it. With Stripe selling (NS-49) a free account
// gets the two plans here — the one place on the web that mints a checkout —
// a web subscriber gets *Manage billing* (the Stripe portal), and a store
// subscriber's card is what it always was. Without Stripe, the card points at
// the phone apps as before.
//
// `notice` is the return leg's outcome: `{ ok: true }` after a checkout that
// came back Pro, `{ error }` when it didn't.
function subscriptionPanelHtml(notice = null) {
  const e = state.entitlement;
  const pro = isPro(e);
  const plans = state.plans;
  const selling = plansEnabled(plans);
  const web = e?.source === "stripe";
  const manage = manageUrl(e);
  const summary = entitlementSummary(e, (ms) => fmtDate(new Date(ms).toISOString().slice(0, 10)));
  const detail = !pro
    ? e?.source && e.source !== "legacy"
      ? endedText(e.source)
      : "The logbook is free. Pro adds the lap recorder, full telemetry analysis, the garage, the setup notebook and year in review."
    : e.source === "legacy"
      ? "You bought the app before subscriptions, so Pro is yours for life."
      : `${billedText(e.source) ?? ""}${e.auto_renew === false ? " Auto-renew is off — Pro runs until the date above." : ""}`;
  const legal = `<a href="${DOCS_URL}/docs/terms.html" target="_blank" rel="noopener">Terms of use</a> ·
    <a href="${DOCS_URL}/docs/privacy.html" target="_blank" rel="noopener">Privacy policy</a>`;
  const trial = selling ? trialLine(plans) : null;
  // The web's chooser, for a free account. A store subscriber who lapsed gets
  // it too: Stripe is a second way in, not a replacement for their store.
  const chooser =
    !pro && selling
      ? `<div class="btn-row" style="margin-top:12px" id="sub-plans">
           ${plans.plans
             .map(
               (p) =>
                 `<button type="button" class="btn small primary" data-plan="${esc(p.plan)}">${
                   p.plan === "yearly" ? "Yearly" : "Monthly"
                 } · ${esc(fmtPlanPrice(p))}</button>`
             )
             .join("")}
         </div>
         ${trial ? `<div class="hint" style="margin:8px 0 0">${esc(trial)}</div>` : ""}
         <div class="hint" style="margin:8px 0 0">Checkout is on Stripe — we never see your card. Cancel any time. ${legal}</div>`
      : "";
  const storeHint = pro
    ? ""
    : selling
      ? `<div class="hint" style="margin:10px 0 0">Or subscribe in the
           <a href="${APP_STORE_URL}" target="_blank" rel="noopener">iPhone</a> or
           <a href="${PLAY_STORE_URL}" target="_blank" rel="noopener">Android</a> app.</div>`
      : `<div class="hint" style="margin:10px 0 0">Sold in the phone apps — ${PRO_PRICE}. Sign in there with this account and Pro shows up here too.</div>`;
  const banner = notice?.ok
    ? `<div class="success-banner" role="status">Welcome to Pro — it's on everywhere you sign in.</div>`
    : notice?.error
      ? `<div class="error-banner" role="alert">${esc(notice.error)}</div>`
      : "";
  return `<div class="panel sub-panel" id="sub-panel">
    ${banner}
    <div class="sub-head">
      <span class="sub-tier${pro ? " pro" : ""}">${esc(summary)}</span>
    </div>
    <div class="hint" style="margin:8px 0 0">${esc(detail)}</div>
    ${chooser}
    <div class="btn-row" style="margin-top:12px">
      ${web && (pro || !selling) ? `<button type="button" class="btn small" id="sub-portal">Manage billing ↗</button>` : ""}
      ${
        manage
          ? `<a class="btn small" href="${manage}" target="_blank" rel="noopener">Manage subscription ↗</a>`
          : ""
      }
      ${
        (pro && (e.source === "legacy" || web)) || (!pro && selling)
          ? ""
          : `<a class="btn small${pro ? "" : " primary"}" href="${APP_STORE_URL}" target="_blank" rel="noopener">iPhone app ↗</a>
             <a class="btn small${pro ? "" : " primary"}" href="${PLAY_STORE_URL}" target="_blank" rel="noopener">Android app ↗</a>`
      }
    </div>
    ${storeHint}
    <div id="sub-error" role="alert"></div>
  </div>`;
}

// The card's two buttons that go to Stripe. Both are a server-minted URL —
// a checkout bound to this account, or a portal session for its customer —
// fetched live (neither is queueable offline) and then navigated to.
function bindSubscriptionPanel(view) {
  const errorBox = view.querySelector("#sub-error");
  const fail = (err, buttons) => {
    buttons.forEach((b) => (b.disabled = false));
    errorBox.innerHTML = `<div class="error-banner">${esc(err.message)}</div>`;
  };
  const planButtons = [...view.querySelectorAll("[data-plan]")];
  planButtons.forEach((btn) => {
    btn.onclick = async () => {
      planButtons.forEach((b) => (b.disabled = true));
      errorBox.innerHTML = "";
      try {
        const { url } = await api("/billing/stripe/checkout", { method: "POST", body: { plan: btn.dataset.plan } });
        location.href = url;
      } catch (err) {
        fail(err, planButtons);
      }
    };
  });
  const portal = view.querySelector("#sub-portal");
  if (portal)
    portal.onclick = async () => {
      portal.disabled = true;
      errorBox.innerHTML = "";
      try {
        const { url } = await api("/billing/stripe/portal", { method: "POST" });
        location.href = url;
      } catch (err) {
        fail(err, [portal]);
      }
    };
}

// The return leg (NS-49 rule 5): Stripe sends a completed checkout back to
// `#/settings?checkout=<id>`, and the id is posted so the server can read the
// subscription from Stripe and record it — Pro the moment the page loads,
// rather than whenever the webhook arrives. The parameter is dropped from the
// address once the server has answered either way, so a reload doesn't post it
// again; on a network failure it stays, so a reload retries.
async function completeCheckout(sessionId) {
  try {
    const res = await api("/billing/stripe", { method: "POST", body: { checkout_session_id: sessionId } });
    history.replaceState(null, "", "#/settings");
    // The purchase spent the trial, so the plans the chooser shows have changed.
    plansRequest = null;
    await ensureMe().catch(() => {});
    if (res.entitlement) state.entitlement = res.entitlement;
    return { ok: true };
  } catch (err) {
    if (err instanceof ApiError) history.replaceState(null, "", "#/settings");
    return { error: err instanceof ApiError ? err.message : `Your payment went through, but this page couldn't confirm it: ${err.message}. Reload to try again.` };
  }
}

// Whether the browser says it is offline — an export needs the server.
const exportOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

async function viewSettings(params = new URLSearchParams()) {
  const checkoutId = checkoutIdFrom(params);
  const subNotice = checkoutId ? await completeCheckout(checkoutId) : null;
  // The user's own list, or the built-in one shown as the starting point.
  const template = checklistTemplate();
  const isCustom = !!state.me?.checklist_template;

  const units = currentUnits();

  const view = shell(`
    <p style="margin:22px 0 0"><a class="backlink" href="#/">← Dashboard</a></p>
    <h1>Settings</h1>
    <h2>Subscription</h2>
    ${subscriptionPanelHtml(subNotice)}
    <h2>Units</h2>
    <div class="hint" style="margin:0 0 4px">Display only — nothing you've logged changes.</div>
    <div class="panel">
      <div class="btn-row" role="group" aria-label="Unit system" id="units-toggle">
        ${UNIT_SYSTEMS.map(
          ([id, label, examples]) =>
            `<button type="button" class="btn small${units === id ? " primary" : ""}" data-units="${id}" aria-pressed="${units === id}">${label} <span class="hint-inline">${examples}</span></button>`
        ).join("")}
      </div>
      <div id="units-error"></div>
    </div>
    <h2>Coaching</h2>
    <div class="panel">
      <div class="hint" style="margin:0 0 10px">Share your logbook with a coach, or open your students'.</div>
      <a class="btn small" href="#/coaching">Open Coaching →</a>
    </div>
    <h2>Prep checklist</h2>
    <div class="hint" style="margin:0 0 4px">The list new events start from. Existing checklists don't change.</div>
    <div class="panel" id="tmpl-panel">
      ${template
        .map(
          (text, i) => `<div class="check-item">
            <span>${esc(text)}</span>
            <button type="button" class="x" data-tmpl-up="${i}" title="Move up" ${i === 0 ? "disabled" : ""}>↑</button>
            <button type="button" class="x" data-tmpl-down="${i}" title="Move down" ${i === template.length - 1 ? "disabled" : ""}>↓</button>
            <button type="button" class="x" data-tmpl-del="${i}" title="Remove">✕</button>
          </div>`
        )
        .join("")}
      <div class="btn-row" style="margin-top:12px">
        <input id="tmpl-new" placeholder="Add item…" maxlength="200">
        <button class="btn small" id="tmpl-add">Add</button>
        ${isCustom ? `<button class="btn small" id="tmpl-reset">Reset to default</button>` : ""}
      </div>
      <div id="tmpl-error"></div>
    </div>
    <h2>Leaderboards</h2>
    <div class="panel">
      <label class="dry-toggle" style="display:block">
        <input type="checkbox" id="lb-opt" ${state.me?.leaderboard_opt_in ? "checked" : ""}>
        Appear on per-track leaderboards
      </label>
      <div class="hint" style="margin:8px 0 0">Shares your name and best device-timed lap at each track. Nothing else.</div>
      <label class="dry-toggle" style="display:block;margin-top:12px">
        <input type="checkbox" id="lb-share" ${state.me?.leaderboard_share_laps ? "checked" : ""} ${state.me?.leaderboard_opt_in ? "" : "disabled"}>
        Let other drivers open my ranked laps
      </label>
      <div class="hint" style="margin:8px 0 0">Also shares that lap's racing line and telemetry. No other lap, no notes.</div>
      <div id="lb-error"></div>
    </div>
    ${state.me?.heart_rate ? `<h2>Heart rate</h2>
    <div class="panel" id="heart-panel"></div>` : ""}
    ${youtubeSettingsHtml()}
    <h2>AI assistants</h2>
    <h3 class="settings-sub" id="ai-coach">${COACH_NAME}</h3>
    <div class="hint" style="margin:0 0 4px">A debrief of a session, two laps or a track day, on your own Anthropic, OpenAI or Google Gemini account. <a href="${DOCS_URL}/docs/ai.html#ai-coach" target="_blank" rel="noopener">How it works ↗</a></div>
    ${
      canUseAICoach(state.entitlement)
        ? `<div class="panel" id="ai-coach-panel"><div class="hint" style="margin:0">Loading…</div></div>`
        : proPanelHtml(COACH_NAME, COACH_PRO_WHAT, { underHeading: true })
    }
    <h3 class="settings-sub">Connected assistants</h3>
    <div class="hint" style="margin:0 0 4px">With Pro, connect Claude, ChatGPT or another assistant to your logbook. Read-only. <a href="${DOCS_URL}/docs/ai.html" target="_blank" rel="noopener">How to connect ↗</a></div>
    <div class="panel" id="conn-panel"><div class="hint" style="margin:0">Loading…</div></div>
    <h2>Your data</h2>
    <div class="hint" style="margin:0 0 4px">Download everything in your logbook, on any plan.</div>
    <div class="panel" id="export-panel">
      <div class="btn-row">
        ${EXPORT_FILES.map(
          (f) => `<button type="button" class="btn small" data-export="${f.kind}"${exportOffline() ? " disabled" : ""}>${f.label}</button>`
        ).join("")}
      </div>
      <label class="dry-toggle" style="float:none;display:flex;margin-top:12px">
        <input type="checkbox" id="export-telemetry"> Include telemetry in the JSON
      </label>
      <div class="hint" style="margin:6px 0 0">Telemetry adds about 1 MB per session. Lap videos aren't included — download each from its lap.</div>
      ${state.me?.clips ? `<div class="hint" style="margin:6px 0 0">${esc(clipStorageLine(state.me.clips))}</div>` : ""}
      <div id="export-status" role="status" aria-live="polite">${
        exportOffline() ? `<div class="hint" style="margin:8px 0 0">${EXPORT_OFFLINE}</div>` : ""
      }</div>
    </div>
    <h3 class="settings-sub">Past track days</h3>
    <div class="hint" style="margin:0 0 4px">Bring in the events you've kept in a spreadsheet.</div>
    <div class="panel" id="imports-panel">
      <a class="btn small" href="#/import/history">${HISTORY_TITLE}</a>
      <div id="imports-list"></div>
    </div>
    <h3 class="settings-sub">API tokens</h3>
    <div class="hint" style="margin:0 0 4px">Let your own scripts add events, sessions and laps. A token reaches your tracks, events, sessions and laps, and nothing else. <a href="${DOCS_URL}/docs/api.html" target="_blank" rel="noopener">API docs ↗</a></div>
    <div class="panel" id="token-panel"><div class="hint" style="margin:0">Loading…</div></div>
    <h2>New to track days?</h2>
    <div class="panel">
      <div class="hint" style="margin:0 0 10px">What to expect, what to bring and where to find an event.</div>
      <a class="btn small" href="${TRACK_DAYS_URL}" target="_blank" rel="noopener">Your first track day ↗</a>
    </div>
    <div id="sample-row" hidden>
      <h2>Sample logbook</h2>
      <div class="panel">
        <div class="hint" style="margin:0 0 10px">A made-up driver's two seasons, with every chart to open. It's never part of your logbook.</div>
        <a class="btn small" href="#/sample">Open the sample logbook</a>
      </div>
    </div>
    <h2>About &amp; legal</h2>
    <div class="panel">
      <div class="btn-row">
        <a class="btn small" href="${DOCS_URL}/docs/privacy.html" target="_blank" rel="noopener">Privacy policy ↗</a>
        <a class="btn small" href="${DOCS_URL}/docs/terms.html" target="_blank" rel="noopener">Terms of use ↗</a>
        <a class="btn small" href="${DOCS_URL}" target="_blank" rel="noopener">Documentation ↗</a>
        <button type="button" class="btn small" data-consent-open>Cookie settings</button>
      </div>
      <div class="hint" style="margin:10px 0 0">© ${new Date().getFullYear()} Speedshift LLC</div>
    </div>
  `);
  bindYouTubeSettings(view);
  // The sample's second door (NS-64), for a driver with events; before the
  // first one it is on the welcome card.
  hasAnyEvent().then((any) => {
    const row = view.querySelector("#sample-row");
    if (row) row.hidden = !any;
  });

  bindSubscriptionPanel(view);
  if (subNotice) view.querySelector("#sub-panel")?.scrollIntoView({ block: "center" });

  // --- units ---
  view.querySelectorAll("[data-units]").forEach((btn) => {
    btn.onclick = async () => {
      const next = btn.dataset.units;
      if (next === units) return;
      try {
        await api("/me/units", { method: "PUT", body: { units: next } });
        state.me.units = next;
        cacheUnits(next);
        route();
      } catch (err) {
        view.querySelector("#units-error").innerHTML = `<div class="error-banner">${esc(err.message)}</div>`;
      }
    };
  });

  // --- heart rate (NS-63) ---
  // Turned on only from a phone, so the block is here only while it is on: it
  // says what is stored and takes it back.
  const heartPanel = view.querySelector("#heart-panel");
  const drawHeart = (info) => {
    if (!heartPanel.isConnected) return;
    heartPanel.innerHTML = heartSettingsHtml(info, { pro: canViewHeartRate(state.entitlement), dayText: fmtDate });
    const act = (sel, question, send, done) => {
      const btn = heartPanel.querySelector(sel);
      if (!btn) return;
      btn.onclick = async () => {
        if (!confirm(question)) return;
        btn.disabled = true;
        try {
          await send();
          await forgetHeartRate();
          done();
        } catch (err) {
          btn.disabled = false;
          heartPanel.querySelector("[data-heart-error]").innerHTML = `<div class="error-banner">${esc(err.message)}</div>`;
        }
      };
    };
    act("[data-heart-off]", HEART_OFF_QUESTION, () => api("/me/heart-rate", { method: "PUT", body: { on: false } }), () => {
      state.me.heart_rate = false;
      route();
    });
    act("[data-heart-delete]", HEART_DELETE_QUESTION, () => api("/me/heart-rate", { method: "DELETE" }), () => drawHeart({ on: true, last: null }));
  };
  if (heartPanel) {
    drawHeart(null);
    api("/me/heart-rate", { cache: false }).then(drawHeart, () => drawHeart({ failed: true }));
  }

  // --- prep checklist template ---
  // Saved whole, not item by item: it is one ordered list, and a partial write
  // would leave the user staring at a list that isn't what they'll get.
  const saveTemplate = async (next) => {
    try {
      await api("/me/checklist-template", {
        method: "PUT",
        body: { checklist_template: next.length ? next : null },
      });
      // Keep the in-memory copy in step so the event page's button agrees
      // without a reload.
      state.me.checklist_template = next.length ? next : null;
      route();
    } catch (err) {
      view.querySelector("#tmpl-error").innerHTML = `<div class="error-banner">${esc(err.message)}</div>`;
    }
  };
  const swap = (i, j) => {
    const next = [...template];
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  };
  view.querySelectorAll("[data-tmpl-del]").forEach((btn) => {
    btn.onclick = () => saveTemplate(template.filter((_, i) => i !== Number(btn.dataset.tmplDel)));
  });
  view.querySelectorAll("[data-tmpl-up]").forEach((btn) => {
    btn.onclick = () => saveTemplate(swap(Number(btn.dataset.tmplUp), Number(btn.dataset.tmplUp) - 1));
  });
  view.querySelectorAll("[data-tmpl-down]").forEach((btn) => {
    btn.onclick = () => saveTemplate(swap(Number(btn.dataset.tmplDown), Number(btn.dataset.tmplDown) + 1));
  });
  const tmplInput = view.querySelector("#tmpl-new");
  view.querySelector("#tmpl-add").onclick = () => {
    const text = tmplInput.value.trim();
    if (!text) return;
    saveTemplate([...template, text]);
  };
  tmplInput.addEventListener("keydown", (evt) => {
    if (evt.key === "Enter") {
      evt.preventDefault();
      view.querySelector("#tmpl-add").click();
    }
  });
  const tmplReset = view.querySelector("#tmpl-reset");
  if (tmplReset) tmplReset.onclick = () => saveTemplate([]);

  // --- your data (NS-44) ---
  // Fetched rather than opened as plain links, so a refusal (the per-minute
  // limit, an expired session) or a JSON export that stopped partway is said
  // here in words instead of being saved as the file. Never through api(): an
  // export is a download, not data for the offline cache.
  const exportStatus = view.querySelector("#export-status");
  const exportButtons = [...view.querySelectorAll("[data-export]")];
  exportButtons.forEach((btn) => {
    btn.onclick = async () => {
      if (exportOffline()) {
        exportStatus.innerHTML = `<div class="hint" style="margin:8px 0 0">${EXPORT_OFFLINE}</div>`;
        return;
      }
      const kind = btn.dataset.export;
      const telemetry = view.querySelector("#export-telemetry").checked;
      exportButtons.forEach((b) => (b.disabled = true));
      exportStatus.innerHTML = `<div class="hint" style="margin:8px 0 0">Preparing ${esc(btn.textContent)}…</div>`;
      try {
        const res = await fetch(exportUrl(kind, telemetry), { credentials: "same-origin" });
        if (!res.ok) throw new Error(exportErrorText(res.status, await res.json().catch(() => null)));
        const blob = await res.blob();
        if (kind === "logbook" && exportStoppedPartway(await blob.slice(-4096).text())) {
          throw new Error("The export stopped partway through, so the file would be incomplete. Try again.");
        }
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = exportFilename(kind, res.headers.get("Content-Disposition"));
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
        if (exportStatus.isConnected) {
          exportStatus.innerHTML = `<div class="hint" style="margin:8px 0 0">Downloaded ${esc(a.download)}.</div>`;
        }
      } catch (err) {
        if (exportStatus.isConnected) {
          exportStatus.innerHTML = `<div class="error-banner">${esc(
            err instanceof TypeError ? EXPORT_OFFLINE : err.message
          )}</div>`;
        }
      } finally {
        exportButtons.forEach((b) => (b.disabled = exportOffline()));
      }
    };
  });

  // --- imports of past track days, each with its undo (NS-64) ---
  const importsList = view.querySelector("#imports-list");
  const drawImports = async (said = "") => {
    const rows = await api("/imports", { cache: false }).catch(() => []);
    if (!importsList.isConnected) return;
    const live = rows.filter((r) => r.remaining > 0);
    importsList.innerHTML = `${live
      .map(
        (r) => `<div class="check-item">
          <span>${r.remaining} event${r.remaining === 1 ? "" : "s"} <span class="hint-inline">brought in ${dateOfMs(r.created_at)}</span></span>
          <button type="button" class="btn small" data-import-undo="${r.id}">Undo</button>
        </div>`
      )
      .join("")}<div class="hint" id="imports-said" role="status">${esc(said)}</div>`;
    importsList.querySelectorAll("[data-import-undo]").forEach((b) => {
      b.onclick = () => undoImport(b, importsList.querySelector("#imports-said"), (done) => drawImports(undoneText(done)));
    });
  };
  drawImports();

  // --- the AI Coach's keys (#319) ---
  // Drawn after the page: reading what this browser remembered is async. A
  // button that found no key sends the driver here, to this block.
  const aiPanel = view.querySelector("#ai-coach-panel");
  const aiReady = aiPanel ? drawAiCoachSettings(aiPanel) : Promise.resolve();
  if (focusAiCoachSettings) {
    focusAiCoachSettings = false;
    aiReady.then(() => {
      view.querySelector("#ai-coach")?.scrollIntoView({ block: "start" });
      aiPanel?.querySelector("[data-ai-key]")?.focus({ preventScroll: true });
    });
  }

  // --- connected AI assistants (MCP, #316) ---
  // Loaded after the page draws: it is the one section that needs its own
  // request, and a failure here shouldn't hold up the rest of Settings.
  // Disconnecting is a live write (off the offline queue), like every other
  // account setting.
  const connPanel = view.querySelector("#conn-panel");
  const dayOf = (ms) => fmtDate(new Date(ms).toISOString().slice(0, 10));
  const drawConnections = async () => {
    let rows;
    try {
      rows = await api("/me/connections");
    } catch (err) {
      connPanel.innerHTML = `<div class="error-banner">${esc(err.message)}</div>`;
      return;
    }
    if (!connPanel.isConnected) return;
    connPanel.innerHTML = rows.length
      ? rows
          .map(
            (r) => `<div class="check-item">
              <span>${esc(r.name || "Unnamed app")} <span class="hint-inline">connected ${dayOf(r.connected_at)}${
                r.last_used_at ? ` · last used ${dayOf(r.last_used_at)}` : ""
              }</span></span>
              <button type="button" class="btn small" data-conn-del="${r.id}">Disconnect</button>
            </div>`
          )
          .join("") + `<div id="conn-error"></div>`
      : emptyHtml({ body: "No assistants connected.", compact: true });
    connPanel.querySelectorAll("[data-conn-del]").forEach((btn) => {
      btn.onclick = async () => {
        btn.disabled = true;
        try {
          await api(`/me/connections/${btn.dataset.connDel}`, { method: "DELETE" });
          drawConnections();
        } catch (err) {
          btn.disabled = false;
          connPanel.querySelector("#conn-error").innerHTML = `<div class="error-banner">${esc(err.message)}</div>`;
        }
      };
    });
  };
  drawConnections();

  // --- personal API tokens (migration 0044) ---
  // Like the connections above: its own request, drawn after the page, and
  // every change a live write. A new token's secret is shown once, here, in
  // the answer to the POST — the server keeps only its hash. A paired device
  // also shows the garage car it rides in, and lets the driver change it
  // (NS-62): GET /vehicles is free, unlike /garage.
  const tokenPanel = view.querySelector("#token-panel");
  const deviceCarHtml = (r, cars) => {
    if (!r.client_id || !cars.length) return "";
    const known = cars.some((v) => v.id === r.vehicle_id);
    return `<select data-token-car="${r.id}" aria-label="Car ${esc(r.name)} is in">
      <option value=""${known ? "" : " selected"}>No car</option>
      ${cars.map((v) => `<option value="${v.id}"${v.id === r.vehicle_id ? " selected" : ""}>${esc(v.name)}</option>`).join("")}
    </select>`;
  };
  const drawTokens = async (created = null) => {
    let rows;
    let cars;
    try {
      [rows, cars] = await Promise.all([api("/me/tokens"), api("/vehicles")]);
    } catch (err) {
      if (tokenPanel.isConnected) tokenPanel.innerHTML = `<div class="error-banner">${esc(err.message)}</div>`;
      return;
    }
    if (!tokenPanel.isConnected) return;
    const fresh = created
      ? `<div class="hint" style="margin:0 0 8px">Copy <strong>${esc(created.name)}</strong> now. It won't be shown again.</div>
         <div class="btn-row" style="margin:0 0 12px">
           <input id="token-secret" readonly value="${esc(created.token)}" class="mono">
           <button type="button" class="btn small" id="token-copy">Copy</button>
         </div>`
      : "";
    const list = rows.length
      ? rows
          .map(
            (r) => `<div class="check-item">
              <span>${esc(r.name)} <span class="hint-inline">…${esc(r.hint)} · ${r.client_id ? "paired" : "created"} ${dayOf(r.created_at)}${
                r.last_used_at ? ` · last used ${dayOf(r.last_used_at)}` : " · never used"
              }</span></span>
              ${deviceCarHtml(r, cars)}
              <button type="button" class="btn small" data-token-del="${r.id}">Revoke</button>
            </div>`
          )
          .join("")
      : emptyHtml({ body: "No API tokens.", compact: true });
    tokenPanel.innerHTML = `${fresh}${list}
      <div class="btn-row" style="margin-top:12px">
        <input id="token-name" placeholder="Name, e.g. Lap timer script" maxlength="60">
        <button type="button" class="btn small" id="token-add">Create token</button>
      </div>
      <div id="token-error"></div>`;
    const showError = (err) => {
      tokenPanel.querySelector("#token-error").innerHTML = `<div class="error-banner">${esc(err.message)}</div>`;
    };
    const copy = tokenPanel.querySelector("#token-copy");
    if (copy)
      copy.onclick = async () => {
        await navigator.clipboard.writeText(created.token);
        copy.textContent = "Copied";
      };
    const nameInput = tokenPanel.querySelector("#token-name");
    const add = tokenPanel.querySelector("#token-add");
    add.onclick = async () => {
      const name = nameInput.value.trim();
      if (!name) return nameInput.focus();
      add.disabled = true;
      try {
        drawTokens(await api("/me/tokens", { method: "POST", body: { name } }));
      } catch (err) {
        add.disabled = false;
        showError(err);
      }
    };
    nameInput.onkeydown = (e) => {
      if (e.key === "Enter") add.click();
    };
    tokenPanel.querySelectorAll("[data-token-car]").forEach((sel) => {
      sel.onchange = async () => {
        sel.disabled = true;
        try {
          await api(`/me/tokens/${sel.dataset.tokenCar}`, {
            method: "PUT",
            body: { vehicle_id: sel.value ? Number(sel.value) : null },
          });
          sel.disabled = false;
        } catch (err) {
          await drawTokens();
          showError(err);
        }
      };
    });
    tokenPanel.querySelectorAll("[data-token-del]").forEach((btn) => {
      btn.onclick = async () => {
        if (!confirm("Revoke this token? Anything using it will stop working.")) return;
        btn.disabled = true;
        try {
          await api(`/me/tokens/${btn.dataset.tokenDel}`, { method: "DELETE" });
          drawTokens();
        } catch (err) {
          btn.disabled = false;
          showError(err);
        }
      };
    });
  };
  drawTokens();

  // --- leaderboard opt-in, and the lap-sharing consent stacked on it (NS-35) ---
  const lbOpt = view.querySelector("#lb-opt");
  const lbShare = view.querySelector("#lb-share");
  const saveLeaderboard = async (optIn, shareLaps) => {
    try {
      await api("/me/leaderboard", { method: "PUT", body: { opt_in: optIn, share_laps: shareLaps } });
      state.me.leaderboard_opt_in = optIn;
      state.me.leaderboard_share_laps = optIn && shareLaps;
      view.querySelector("#lb-error").innerHTML = "";
      return true;
    } catch (err) {
      view.querySelector("#lb-error").innerHTML = `<div class="error-banner">${esc(err.message)}</div>`;
      return false;
    }
  };
  lbOpt.onchange = async () => {
    // Leaving the board clears lap sharing server-side; the checkbox follows so
    // it never shows a consent that is no longer stored.
    const ok = await saveLeaderboard(lbOpt.checked, lbOpt.checked && lbShare.checked);
    if (!ok) lbOpt.checked = !lbOpt.checked; // the write failed — don't lie about the state
    lbShare.disabled = !lbOpt.checked;
    if (!lbOpt.checked) lbShare.checked = false;
  };
  lbShare.onchange = async () => {
    if (!(await saveLeaderboard(true, lbShare.checked))) lbShare.checked = !lbShare.checked;
  };
}

// --- the garage (NS-37) ---

// What a free account is shown in place of the garage's Pro half, here and on
// a car's page: locked in place, never simply missing.
const GARAGE_PRO_WHAT =
  "Hours on pads, tires, rotors and fluid, wear projections, reminders before an event, and what the car has cost.";

async function viewGarage() {
  const pro = canUseGarage(state.entitlement);
  const [vehicles, events, carCatalog, garage] = await Promise.all([
    api("/vehicles"),
    api("/events"),
    api("/car-catalog").catch(() => []),
    // The Pro half rides alongside and is allowed to fail (offline, lapsed):
    // the tiles still render from the free list.
    pro ? api("/garage").catch(() => null) : null,
  ]);
  if (garage) noteGarage(garage);
  const today = todayISO();
  const catalogById = new Map(carCatalog.map((r) => [r.id, r]));
  // Vehicle writes need a live server (they are off the offline queue), so the
  // tile says so rather than failing on submit.
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;

  const tile = (v) => {
    const g = garage?.find((x) => x.id === v.id);
    const row = v.catalog_id == null ? null : catalogById.get(v.catalog_id);
    let proLines = "";
    if (g) {
      const active = onCarParts(g.parts);
      const alerts = garageAlerts([g]);
      proLines = `<div class="meta">${fmtHours(g.hours)} on track</div>
        <div class="meta garage-status ${alerts[0]?.status ?? "ok"}">${
          alerts.length
            ? `● ${alerts.length} item${alerts.length === 1 ? "" : "s"} due soon`
            : active.length
              ? "● consumables OK"
              : "No consumables tracked yet"
        }</div>`;
    }
    return `<a class="card car-card" href="#/vehicle/${v.id}">
      <div class="name">${esc(v.name)}${v.is_default ? ' <span class="default-badge">Default</span>' : ""}</div>
      ${row ? `<div class="meta">${esc(catalogCarLabel(row))}</div>` : ""}
      <div class="meta">${esc(vehicleTileLine(vehicleLogbook(v.id, events, today)))}</div>
      ${proLines}
    </a>`;
  };

  const addTile = `<button type="button" class="card add-card" id="car-add-open" ${offline ? "disabled" : ""}>
      <span class="add-plus" aria-hidden="true">+</span>
      <span class="name">Add car</span>
      <span class="meta">${
        offline
          ? "Adding a car needs a connection"
          : vehicles.length
            ? "Pick it from the catalog or type it in"
            : "Add the car you drive — new events fill it in, and its page keeps what it has done"
      }</span>
    </button>`;

  // Cars the logbook names that the garage doesn't have yet — usually events
  // logged before the car was added. Adding one by its name links them all.
  const unmatched = offline ? [] : unmatchedCars(events, vehicles);
  const unmatchedHtml = unmatched.length
    ? `<div class="panel unmatched-cars">
        <strong>Cars in your events</strong>
        <p class="meta">${
          unmatched.length === 1 ? "This car is" : "These cars are"
        } on your events but not in your garage. Add one${
          vehicles.length ? ", or pick the garage car it already is," : ""
        } and its events join that car's page.</p>
        <ul>${unmatched
          .map(
            (u, i) => `<li>
              <span class="name">${esc(u.name)}</span>
              <span class="meta">${u.events} event${u.events === 1 ? "" : "s"}</span>
              ${
                vehicles.length
                  ? `<select data-unmatched-map="${i}" aria-label="Change ${esc(u.name)} to a garage car">
                      <option value="">Change to garage car…</option>
                      ${vehicles.map((v) => `<option value="${v.id}">${esc(v.name)}</option>`).join("")}
                    </select>`
                  : ""
              }
              <button type="button" class="btn small" data-unmatched="${i}">Add to garage</button>
            </li>`
          )
          .join("")}</ul>
        <div id="unmatched-error"></div>
      </div>`
    : "";

  const view = shell(`
    <h1>Garage</h1>
    ${garage ? alertStripHtml(garage) : ""}
    <div class="cards">${vehicles.map(tile).join("")}${addTile}</div>
    ${unmatchedHtml}
    <form class="panel" id="veh-add" hidden>
      <div class="field"><label>Car</label><input name="name" required placeholder="2023 Corvette Z06"></div>
      ${catalogFieldHtml("veh-add-catalog-list", null)}
      <div class="field"><label>Modifications &amp; notes</label>
        <textarea name="notes" placeholder="Coilovers, pads, tires, alignment…"></textarea>
      </div>
      <label class="dry-toggle" style="display:block;margin:0 0 14px">
        <input type="checkbox" name="is_default" ${vehicles.length ? "" : "checked"}> Default car for new events
      </label>
      <div id="veh-error"></div>
      <div class="btn-row">
        <button class="btn primary">Add car</button>
        <button class="btn" type="button" id="veh-add-cancel">Cancel</button>
      </div>
    </form>
    ${pro ? "" : `<h2>Maintenance and costs</h2>${proPanelHtml("Maintenance and costs", GARAGE_PRO_WHAT, { underHeading: true })}`}
  `);

  // A new car picked from the catalog: the server pre-fills its wheelbase and
  // steering ratio from the row, and the pick names the car only when the
  // driver hasn't — a car already called "Betty" keeps its name.
  const vehAdd = view.querySelector("#veh-add");
  const openBtn = view.querySelector("#car-add-open");
  openBtn.onclick = () => {
    vehAdd.hidden = false;
    vehAdd.name.focus();
  };
  view.querySelector("#veh-add-cancel").onclick = () => {
    vehAdd.hidden = true;
    openBtn.focus();
  };
  let addPick = null;
  bindCatalogPicker(vehAdd.catalog, view.querySelector("#veh-add-catalog-list"), carCatalog, {
    emptyText: "No match — add it by name.",
    onPick: (row) => {
      addPick = row;
      if (vehAdd.name.value.trim() === "") vehAdd.name.value = catalogCarName(row);
    },
    onClear: () => {
      addPick = null;
    },
  });
  // The server claims the matching events on create, so the tile that comes
  // back already carries their track days. Staying on the garage lets the
  // driver add the next one.
  view.querySelectorAll("[data-unmatched]").forEach((btn) => {
    btn.onclick = async () => {
      btn.disabled = true;
      try {
        await api("/vehicles", { method: "POST", body: { name: unmatched[Number(btn.dataset.unmatched)].name } });
        route();
      } catch (err) {
        btn.disabled = false;
        view.querySelector("#unmatched-error").innerHTML = `<div class="error-banner">${esc(err.message)}</div>`;
      }
    };
  });
  // "Change to garage car": the events naming it move to the chosen car,
  // and their car text becomes that car's name — said before it happens,
  // because it rewrites what the events say.
  view.querySelectorAll("[data-unmatched-map]").forEach((sel) => {
    sel.onchange = async () => {
      const u = unmatched[Number(sel.dataset.unmatchedMap)];
      const v = vehicles.find((x) => String(x.id) === sel.value);
      if (!v) return;
      const n = `${u.events} event${u.events === 1 ? "" : "s"}`;
      if (!confirm(`Move ${n} from "${u.name}" to ${v.name}? Their car will read "${v.name}".`)) {
        sel.value = "";
        return;
      }
      sel.disabled = true;
      try {
        await api(`/vehicles/${v.id}/claim`, { method: "POST", body: { car: u.name } });
        route();
      } catch (err) {
        sel.disabled = false;
        sel.value = "";
        view.querySelector("#unmatched-error").innerHTML = `<div class="error-banner">${esc(err.message)}</div>`;
      }
    };
  });
  vehAdd.onsubmit = async (evt) => {
    evt.preventDefault();
    const f = evt.target;
    try {
      const body = { name: f.name.value.trim(), notes: f.notes.value.trim() || null };
      if (addPick) body.catalog_id = addPick.id;
      if (f.is_default.checked) body.is_default = true;
      const created = await api("/vehicles", { method: "POST", body });
      if (created?.id != null) location.hash = `#/vehicle/${created.id}`;
      else route();
    } catch (err) {
      view.querySelector("#veh-error").innerHTML = `<div class="error-banner">${esc(err.message)}</div>`;
    }
  };
}

// --- vehicle / garage page ---

async function viewVehicle(vehicleId) {
  // Every account gets the car (NS-37): its logbook, its best laps and its
  // form, from the free vehicle list and the cached events. The Pro half —
  // hours, parts, wear, spend and the measured steering ratio — reads
  // GET /api/garage; a free account sees it locked in place.
  const pro = canUseGarage(state.entitlement);
  // The car's per-session steering fits (#223) ride along with the page: the
  // form's measured-ratio line needs them, and a failed read means the line is
  // absent, never an error on a page that is about the parts.
  const [vehicles, events, carCatalog, garage, fitsRes] = await Promise.all([
    api("/vehicles"),
    api("/events"),
    api("/car-catalog"),
    pro ? api("/garage") : null,
    pro ? api(`/vehicles/${vehicleId}/steering-fit`).catch(() => null) : null,
  ]);
  if (garage) noteGarage(garage);
  const steeringFits = fitsRes?.fits ?? [];
  const v = (garage ?? vehicles).find((x) => String(x.id) === String(vehicleId));
  if (!v) return viewNotFound();
  const logbook = vehicleLogbook(v.id, events, todayISO());
  // The catalog row the car's numbers came from, if it was picked from one.
  const initialPick = v.catalog_id == null ? null : carCatalog.find((r) => r.id === v.catalog_id) ?? null;
  // On the car, on the shelf (a spare set, the street pads — off the car but
  // not thrown away), and retired. Cards read in the car's own order — pads,
  // tires front then rear, rotors, fluids — rather than by install date.
  const kindOrder = (p) => PART_KINDS.findIndex(([k]) => k === p.kind);
  const byKind = (a, b) => kindOrder(a) - kindOrder(b) || b.installed_on.localeCompare(a.installed_on);
  const active = pro ? onCarParts(v.parts).sort(byKind) : [];
  const shelf = pro ? v.parts.filter((p) => !p.retired_on && p.equipped === false).sort(byKind) : [];
  const retired = pro ? v.parts.filter((p) => p.retired_on) : [];
  // What the car has cost (#147): its parts and its track days, both summed
  // server-side on /garage (past events only — an upcoming one isn't spent).
  const spendCents = pro ? v.parts_cost_cents + v.event_cost_cents : 0;
  const today = todayISO();
  const units = currentUnits();

  const measurementChips = (p) =>
    p.measurements.length
      ? `<div class="laps">${p.measurements
          .map(
            (m) => `<span class="lap">${fmtDate(m.measured_on)} · ${m.value} ${esc(m.unit)}
              <button type="button" class="x" data-meas-del="${p.id}:${m.id}" title="Remove measurement">✕</button></span>`
          )
          .join("")}</div>`
      : "";

  // When a part last went on the car (migration 0030) — its latest mount's
  // start — and whether that's the day it was installed, in which case the
  // Installed field is that date and "When in the day" sits under it.
  const latestMount = (p) => (p.mounts ?? [])[p.mounts?.length - 1] ?? null;
  const fittedAtInstall = (p) => p.mounts?.length === 1 && p.mounts[0].mounted_on === p.installed_on;
  const mountPointValue = (m) => (m.mounted_event_id == null ? "" : String(m.mounted_after_session_id ?? ""));
  const partEditForm = (p) => {
    const m = latestMount(p);
    const atInstall = fittedAtInstall(p);
    return `
    <form class="part-edit" data-part-form="${p.id}" hidden>
      <div class="form-grid">
        <div class="field"><label>Type</label>
          <select name="kind">${PART_KINDS.map(([k, l]) => `<option value="${k}"${p.kind === k ? " selected" : ""}>${l}</option>`).join("")}</select></div>
        <div class="field"><label>Part / compound</label><input name="name" required value="${esc(p.name)}"></div>
        <div class="field"><label>Size (optional)</label><input name="size" maxlength="40" value="${esc(p.size ?? "")}" placeholder="${isTireKind(p.kind) ? "285/30R18" : ""}"></div>
        <div class="field"><label>Installed</label><input name="installed_on" type="date" required value="${esc(p.installed_on)}">
          ${atInstall ? swapSelectHtml() : ""}</div>
        ${m && !atInstall ? `<div class="field"><label>${p.equipped ? "On the car since" : "Last went on"}</label>
          <input name="mounted_on" type="date" required value="${esc(m.mounted_on)}" max="${today}">
          ${swapSelectHtml()}</div>` : ""}
        <div class="field"><label>Retired (blank = in service)</label><input name="retired_on" type="date" value="${esc(p.retired_on ?? "")}"></div>
        <div class="field"><label>Cost ($)</label><input name="cost" type="number" min="0" step="0.01" value="${p.cost_cents != null ? (p.cost_cents / 100).toFixed(2) : ""}"></div>
        <div class="field"><label>Expected life (track hours)</label><input name="expected_hours" type="number" min="0" step="0.1" value="${p.expected_hours ?? ""}"></div>
        <div class="field"><label>Replace at (measured value)</label><input name="wear_limit" type="number" min="0" step="0.5" value="${p.wear_limit ?? ""}" placeholder="${wearLimitHint(p.kind, units)}"></div>
      </div>
      <div class="field"><label>Notes</label><input name="notes" value="${esc(p.notes ?? "")}" placeholder="Sizes, torque specs, where bought…"></div>
      <div class="btn-row">
        <button class="btn small primary">Save</button>
        <button class="btn small" type="button" data-part-cancel="${p.id}">Cancel</button>
        <button class="btn small danger" type="button" data-part-delete="${p.id}">Delete part</button>
      </div>
    </form>`;
  };

  // When a part came off the car last, for a spare's meta line.
  const lastOff = (p) =>
    (p.mounts ?? []).reduce((max, m) => (m.removed_on && m.removed_on > max ? m.removed_on : max), "");
  // A spare that has never been on the car wasn't installed: its date is the
  // day it was added to the shelf (today, when it was added with no date).
  const neverFitted = (p) => p.equipped === false && !(p.mounts ?? []).length;

  // The Equipped switch and the small confirm row it opens: the date the swap
  // happened (today unless it was earlier) and, turning one on, what it takes
  // off — the server makes the same choice (equipSwapKinds).
  // Where in a track day a swap happened (migration 0030). The server works it
  // out on its own — after the last session logged so far — so Equip, Refresh
  // and adding a part don't ask; the take-off row and a part's edit form offer
  // this select to say otherwise. It fills itself with the sessions of this
  // car's event on the chosen date and stays hidden when there is none.
  const swapSelectHtml = () => `<select name="session_id" aria-label="When in the day" hidden></select>`;
  // `initial` is the row to preselect on the first fill (a session id, or ""
  // for the event's start); after that, and without one, the server's default.
  const bindSwapSessions = (form, dateInput, initial) => {
    const select = form.session_id;
    let token = 0;
    let first = true;
    const fill = async () => {
      const mine = ++token;
      delete select.dataset.ready;
      const ev = swapSessionEvent(v.id, dateInput.value, events);
      const detail = ev ? await api(`/events/${ev.id}`).catch(() => null) : null;
      if (mine !== token) return;
      const choices = detail ? swapSessionChoices(detail.sessions) : [];
      const want = first && initial !== undefined ? initial : String(defaultSwapChoice(detail?.sessions) ?? "");
      first = false;
      select.innerHTML = choices
        .map((c) => `<option value="${c.id ?? ""}"${String(c.id ?? "") === want ? " selected" : ""}>${esc(c.label)}</option>`)
        .join("");
      select.hidden = !choices.length;
      select.dataset.ready = "1";
    };
    dateInput.addEventListener("change", fill);
    fill();
    return fill;
  };
  // The body's after_session_id: left out when the date isn't a track day, null
  // for the event's start.
  const swapPointBody = (form) =>
    !form.session_id || form.session_id.hidden
      ? {}
      : { after_session_id: form.session_id.value ? Number(form.session_id.value) : null };

  // What turning a spare on will take off, said to a screen reader before the
  // one click does it.
  const equipNoteText = (p) => {
    const swaps = equipSwapsOff(p, v.parts);
    return swaps.length
      ? `Turning this on takes off ${swaps.map(partTitle).join(" and ")}.`
      : "Turning this on puts it on the car.";
  };
  const equipSwitchHtml = (p) => `
    <label class="equip-switch"><input type="checkbox" role="switch" data-part-equip="${p.id}"${p.equipped ? " checked" : ""}
      aria-describedby="${p.equipped ? `equip-note-${p.id}` : `equip-swap-${p.id}`}"> Equipped</label>
    ${p.equipped ? "" : `<span class="visually-hidden" id="equip-swap-${p.id}">${esc(equipNoteText(p))}</span>`}`;
  // Equip is one click (it writes as the switch turns on, dated today at the
  // server's point in the day); taking a part off confirms first, with the
  // date and where in the day.
  const equipFormHtml = (p) => {
    if (!p.equipped) return "";
    const min = (p.mounts ?? []).find((m) => m.removed_on == null)?.mounted_on ?? p.installed_on;
    return `<form class="btn-row equip-form" data-equip-form="${p.id}" hidden>
      <span class="hint-inline" id="equip-note-${p.id}">Take it off the car? It moves to Spares and stops wearing.</span>
      <input name="on" type="date" required value="${today}" min="${esc(min)}" max="${today}" aria-label="Swap date">
      ${swapSelectHtml()}
      <button class="btn small primary">Take off</button>
      <button class="btn small" type="button" data-equip-cancel="${p.id}">Cancel</button>
    </form>`;
  };

  const partCard = (p) => `
    <div class="panel part-card${p.equipped === false ? " spare" : ""}">
      <div class="part-head">
        <span class="part-kind">${esc(partKindLabel(p.kind))}</span>
        <span class="part-name">${esc(p.name)}</span>
        ${p.size ? `<span class="part-size hint-inline">${esc(p.size)}</span>` : ""}
        <span class="grow"></span>
        ${p.retired_on ? "" : equipSwitchHtml(p)}
        <button class="btn small" data-meas-toggle="${p.id}">Measure</button>
        ${p.retired_on ? "" : `<button class="btn small" data-part-refresh="${p.id}">Refresh</button>
        <button class="btn small" data-part-retire="${p.id}">Retire</button>`}
        <button class="btn small" data-part-edit="${p.id}">Edit</button>
      </div>
      <div class="part-meta">${neverFitted(p) ? "Added" : "Installed"} ${fmtDate(p.installed_on)}${
        p.equipped === false && lastOff(p) ? ` · off the car since ${fmtDate(lastOff(p))}` : p.equipped === false ? " · not fitted yet" : ""
      }${p.retired_on ? ` — retired ${fmtDate(p.retired_on)}` : ""}${p.cost_cents != null ? ` · ${fmtCost(p.cost_cents)}` : ""}${p.notes ? ` · ${esc(p.notes)}` : ""}</div>
      ${wearBarHtml(p.wear)}
      <div class="part-status">${wearStatusHtml(p)}</div>
      ${p.odometer ? `<div class="hint part-odometer">${esc(partOdometerLine(p.odometer, units))}</div>` : ""}
      ${p.retired_on ? "" : equipFormHtml(p)}
      ${measurementChips(p)}
      <form class="btn-row meas-form" data-meas-form="${p.id}" data-meas-kind="${esc(p.kind)}" hidden>
        <input name="value" type="number" step="0.1" min="0" required placeholder="Value" style="max-width:110px">
        <input name="unit" value="${esc(p.measurements[p.measurements.length - 1]?.unit ?? defaultMeasurementUnit(p.kind, units))}" placeholder="mm" style="max-width:90px">
        <input name="measured_on" type="date" required value="${today}">
        <button class="btn small primary">Log measurement</button>
        <span class="hint-inline">two or more measurements unlock the wear projection</span>
      </form>
      ${partEditForm(p)}
    </div>`;

  // "Buy another set of those": a fresh copy of a retired part's spec — name,
  // size, cost, replace-at — installed on the chosen date, and by default put
  // on the car in place of whatever is there now (POST /parts/:id/refresh on a
  // retired part retires nothing).
  const retiredRefreshNote = (p, equip) => {
    const swaps = equip ? equipSwapsOff({ id: null, kind: p.kind }, v.parts) : [];
    return swaps.length
      ? `Takes off ${swaps.map((x) => esc(partTitle(x))).join(" and ")} — ${swaps.length === 1 ? "it moves" : "they move"} to Spares.`
      : equip
        ? "Goes on the car with hours at zero."
        : "Goes to Spares with hours at zero.";
  };
  const retiredRefreshFormHtml = (p) => `
    <form class="btn-row equip-form" data-retired-refresh-form="${p.id}">
      <span class="hint-inline">A new set of ${esc(partTitle(p))}, installed</span>
      <input name="on" type="date" required value="${today}" min="${esc(p.installed_on)}" aria-label="Install date">
      <label class="equip-switch"><input type="checkbox" role="switch" name="equipped" checked> Equipped</label>
      <span class="hint-inline" data-retired-refresh-note>${retiredRefreshNote(p, true)}</span>
      <button class="btn small primary">Add new set</button>
      <button class="btn small" type="button" data-retired-refresh-cancel="${p.id}">Cancel</button>
    </form>`;

  const retiredRows = retired
    .map((p) => {
      const perHour = p.cost_cents != null && p.wear.hours > 0 ? `$${(p.cost_cents / 100 / p.wear.hours).toFixed(0)}/h` : "—";
      return `<tr>
        <td>${esc(partKindLabel(p.kind))}</td>
        <td>${esc(partTitle(p))}</td>
        <td class="date">${fmtDate(p.installed_on)} – ${fmtDate(p.retired_on)}</td>
        <td class="num">${fmtHours(p.wear.hours)}</td>
        <td class="num">${fmtCost(p.cost_cents) ?? "—"}</td>
        <td class="num">${perHour}</td>
        <td class="num"><button class="btn small" data-retired-refresh="${p.id}"
          aria-label="Refresh ${esc(partTitle(p))} into a new set">Refresh</button></td>
      </tr>
      <tr class="retired-refresh-row" data-retired-refresh-row="${p.id}" hidden>
        <td colspan="7">${retiredRefreshFormHtml(p)}</td>
      </tr>`;
    })
    .join("");

  const view = shell(`
    <p style="margin:22px 0 0"><a class="backlink" href="#/garage">← Garage</a></p>
    <h1>${esc(v.name)}${v.is_default ? ' <span class="default-badge">Default</span>' : ""}</h1>
    ${v.notes ? `<p class="sub">${esc(v.notes)}</p>` : ""}
    <div class="btn-row"><button class="btn small" id="veh-edit">Edit car</button>${
      logbook.bests.length
        ? `<button class="btn small" id="veh-bests" aria-haspopup="dialog">Best laps · ${logbook.bests.length} ${logbook.bests.length === 1 ? "track" : "tracks"}</button>`
        : ""
    }</div>
    ${bestsDialogHtml()}
    <form class="panel vehicle-edit" id="veh-form" hidden>
      <div class="field"><label>Car</label><input name="name" required value="${esc(v.name)}"></div>
      <div class="field"><label>Modifications &amp; notes</label>
        <textarea name="notes" placeholder="Coilovers, pads, tires, alignment…">${esc(v.notes ?? "")}</textarea>
      </div>
      <div class="form-grid">
        <div class="field"><label>Target hot tire pressure (psi, optional)</label>
          <input name="target_hot_psi" type="number" min="5" max="100" step="0.5" value="${v.target_hot_psi ?? ""}" placeholder="e.g. 34"></div>
        <div class="field"><label><input type="checkbox" name="is_default" ${v.is_default ? "checked" : ""}> Default car for new events</label></div>
      </div>
      ${catalogFieldHtml("veh-catalog-list", initialPick)}
      <div class="form-grid">
        <div class="field"><label>Wheelbase (mm, optional)</label>
          <input name="wheelbase_mm" type="number" min="1500" max="4500" step="1" value="${v.wheelbase_mm ?? ""}" placeholder="e.g. 2710"></div>
        <div class="field"><label>Steering ratio (optional)</label>
          <input name="steering_ratio" type="number" min="5" max="30" step="0.01" value="${v.steering_ratio ?? ""}" placeholder="e.g. 16.25 for 16.25:1"></div>
      </div>
      <div class="hint" id="veh-measured" hidden></div>
      <div id="veh-asks"></div>
      <div class="hint" id="veh-source" ${initialPick ? "" : "hidden"}>${initialPick ? esc(initialPick.source) : ""}</div>
      <div class="hint">Optional, from the spec sheet. They sharpen the understeer / oversteer read-out.</div>
      <div id="veh-error"></div>
      <div class="btn-row">
        <button class="btn small primary">Save</button>
        <button class="btn small" type="button" id="veh-cancel">Cancel</button>
        <span class="grow"></span>
        <button class="btn small danger" type="button" id="veh-delete">Delete car</button>
      </div>
    </form>
    ${pro ? proVehicleHtml() : freeVehicleHtml()}
  `);

  // The car's own setup (NS-61): dated entries, newest first. The top one is
  // what a new event on this car starts from; each is marked against the one
  // before it, so the list reads as the car's change log.
  function carSetupEntryHtml(entry, older) {
    return `<div class="session setup-day">
      <div class="s-head">
        <span class="s-label">From ${fmtDate(entry.effective_on)}</span>
        ${entry.note ? `<span class="hint-inline">${esc(entry.note)}</span>` : ""}
        <span class="grow"></span>
        <button class="btn small" data-car-setup-edit="${esc(entry.effective_on)}">Edit</button>
      </div>
      <div data-car-setup-body="${esc(entry.effective_on)}">${setupSheetHtml(entry.data, older?.data ?? null, null)}</div>
    </div>`;
  }
  function carSetupFormHtml(entry, sheet, prefilled) {
    return `<form class="panel setup-form" data-car-setup-form>
      ${prefilled ? `<div class="hint" style="margin:0 0 8px">${prefilled}</div>` : ""}
      <div class="form-grid">
        <div class="field"><label for="car-setup-date">In effect from</label>
          <input id="car-setup-date" name="effective_on" type="date" required value="${esc(entry?.effective_on ?? today)}"></div>
        <div class="field"><label for="car-setup-note">What changed (optional)</label>
          <input id="car-setup-note" name="note" maxlength="200" value="${esc(entry?.note ?? "")}" placeholder="Alignment, new coilovers…"></div>
      </div>
      <div class="form-grid setup-form-grid">${setupFieldInputsHtml(sheet, BASELINE_FIELDS)}</div>
      <div class="hint">Events on or after this date start from these values. Hot pressures, fuel and notes belong to a day at the track — log those on the event.</div>
      <div class="btn-row">
        <button class="btn small primary">Save car setup</button>
        <button class="btn small" type="button" data-car-setup-cancel>Cancel</button>
        ${entry ? `<button class="btn small danger" type="button" data-car-setup-del="${esc(entry.effective_on)}">Delete</button>` : ""}
        <span class="goal-msg" data-car-setup-msg></span>
      </div>
    </form>`;
  }
  function carSetupHtml() {
    const entries = v.setups ?? [];
    return `<h2>Setup</h2>
    <div class="hint" style="margin:0 0 4px">The setup the car leaves the garage with. Update it when you change the car — an alignment, new damper settings — and every event from that date starts from it.</div>
    <div class="btn-row"><button class="btn small" id="car-setup-new">${entries.length ? "Update setup" : "Add the car's setup"}</button></div>
    <div id="car-setup-new-body"></div>
    ${
      entries.length
        ? `${entries.length > 1 ? `<div class="hint" style="margin:0 0 4px">Values <span class="sv changed">highlighted</span> changed from the entry before.</div>` : ""}
           ${entries.map((entry, i) => carSetupEntryHtml(entry, entries[i + 1])).join("")}`
        : emptyHtml({ body: "No setup saved for this car yet — cold pressures, alignment, dampers and sway bars.", compact: true })
    }`;
  }

  function freeVehicleHtml() {
    return `<div class="tiles">
      <div class="tile"><div class="label">Track days</div><div class="value">${logbook.track_days}</div></div>
      <div class="tile"><div class="label">Events</div><div class="value">${logbook.events}</div></div>
    </div>
    ${logbookLineHtml()}
    <h2>Consumables, hours and costs</h2>
    ${proPanelHtml("Consumables, hours and costs", GARAGE_PRO_WHAT, { underHeading: true })}`;
  }

  // Last out and next up, each a link to the event — the same two facts the
  // car's tile words, for both tiers.
  function logbookLineHtml() {
    const bits = [];
    const { last_event: last, next_event: next } = logbook;
    if (last) bits.push(`Last out at <a href="#/event/${last.id}">${esc(last.track_name)}</a> on ${fmtDate(last.start_date)}`);
    if (next) bits.push(`next: <a href="#/event/${next.id}">${esc(next.track_name)}</a> on ${fmtDate(next.start_date)}`);
    if (!bits.length) {
      return emptyHtml({
        body: "No track days in this car yet — pick it on an event and they'll show up here.",
        action: { label: "Add an event", href: `#/new?car=${encodeURIComponent(v.name)}` },
      });
    }
    return `<p class="sub">${bits.join(" · ")}</p>`;
  }

  // Best in this car, per track — free, since it is the driver's own logbook.
  // A pop-up behind the *Best laps* button rather than a section of the page:
  // the car page is for managing its parts, and a table per track pushed them
  // a screen down. A coach's view of the car (`viewStudentVehicle`) has no
  // parts and keeps the table inline.
  function bestsDialogHtml() {
    if (!logbook.bests.length) return "";
    const rows = logbook.bests
      .map(
        (b) => `<tr>
          <td><a href="#/track/${b.track_id}">${esc(b.track_name)}</a></td>
          <td class="num">${fmtMs(b.best_ms)}</td>
          <td class="date"><a href="#/event/${b.event_id}">${fmtDate(b.start_date)}</a></td>
        </tr>`
      )
      .join("");
    return `<dialog class="modal" id="veh-bests-dialog" aria-labelledby="veh-bests-title">
      <div class="modal-head">
        <h2 id="veh-bests-title">Best in this car</h2>
        <button class="btn small" type="button" data-modal-close>Close</button>
      </div>
      <div class="table-wrap"><table><thead><tr><th>Track</th><th class="num">Best</th><th>Set on</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    </dialog>`;
  }

  function proVehicleHtml() {
    return `${alertStripHtml([v])}
    <div class="tiles">
      <div class="tile"><div class="label">Track hours</div><div class="value">${fmtHours(v.hours).replace(" h", "")}<span class="unit">h</span></div></div>
      <div class="tile"><div class="label">Track days</div><div class="value">${v.event_days}</div></div>
      <div class="tile"><div class="label">Events</div><div class="value">${v.event_count}</div></div>
      <div class="tile"><div class="label">Spent</div><div class="value">${spendCents ? fmtSpend(spendCents) : "—"}</div></div>
    </div>
    ${
      v.parts_cost_cents && v.event_cost_cents
        ? `<div class="hint cost-breakdown">Parts ${fmtSpend(v.parts_cost_cents)} · track days ${fmtSpend(v.event_cost_cents)}</div>`
        : ""
    }
    ${
      // The car's own odometer (#192): ground truth for distance beside the
      // hours estimate above, from video imports only — so the line names the
      // recorded session it came from rather than claiming to be current.
      v.odometer ? `<div class="hint vehicle-odometer">${esc(vehicleOdometerLine(v.odometer, units))}</div>` : ""
    }
    ${logbookLineHtml()}
    ${carSetupHtml()}
    <h2>On the car</h2>
    <div class="hint" style="margin:0 0 4px">Wear accrues from this car's events while a part is equipped. Log a measurement and the projection goes from estimated to measured.</div>
    ${active.map(partCard).join("") || emptyHtml({ body: "Nothing tracked yet — add pads, tires or fluid below." })}
    ${
      shelf.length
        ? `<h2>Spares</h2>
    <div class="hint" style="margin:0 0 4px">Off the car, not retired. Hours freeze until you equip them.</div>
    ${shelf.map(partCard).join("")}`
        : ""
    }
    <form class="panel" id="part-add">
      <div class="form-grid">
        <div class="field"><label>Type</label>
          <select name="kind">${PART_KINDS.map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select></div>
        <div class="field"><label>Part / compound</label><input name="name" required placeholder="Hawk DTC-60, Hoosier A7…"></div>
        <div class="field"><label>Size (optional)</label><input name="size" maxlength="40" placeholder="285/30R18"></div>
        <div class="field"><label for="part-add-installed">Installed (optional)</label><input id="part-add-installed" name="installed_on" type="date" aria-describedby="part-add-installed-hint">
          <div class="hint" id="part-add-installed-hint"></div></div>
        <div class="field"><label>Cost ($, optional)</label><input name="cost" type="number" min="0" step="0.01" placeholder="389"></div>
        <div class="field"><label>Expected life (track hours)</label><input name="expected_hours" type="number" min="0" step="0.1" placeholder="auto from history"></div>
        <div class="field"><label>Replace at (optional)</label><input name="wear_limit" type="number" min="0" step="0.5" placeholder="${wearLimitHint("pads_front", units)}"></div>
      </div>
      <div class="field"><label>Notes</label><input name="notes" placeholder="Torque specs, where bought…"></div>
      <div class="field"><label class="equip-switch"><input type="checkbox" role="switch" name="equipped" checked> Equipped — on the car now</label>
        <div class="hint" id="part-add-swap"></div></div>
      <div id="part-error"></div>
      <button class="btn primary">+ Add part</button>
    </form>
    ${retired.length ? `<h2>Retired parts</h2>
    <div class="table-wrap"><table><thead><tr><th>Type</th><th>Part</th><th>In service</th><th class="num">Hours</th><th class="num">Cost</th><th class="num">Cost/hour</th><th class="num"><span class="visually-hidden">Actions</span></th></tr></thead>
    <tbody>${retiredRows}</tbody></table></div>` : ""}`;
  }

  // The car itself — name, mods, the pressure the health strip aims at, and
  // whether new events start on it. This used to live only in Settings, a page
  // away from the garage it describes.
  const bestsDialog = view.querySelector("#veh-bests-dialog");
  if (bestsDialog) {
    view.querySelector("#veh-bests").onclick = () => bestsDialog.showModal();
    bestsDialog.querySelector("[data-modal-close]").onclick = () => bestsDialog.close();
    // A click on the backdrop lands on the <dialog> itself; one on a link
    // inside navigates, and the re-render takes the dialog with it.
    bestsDialog.onclick = (e) => {
      if (e.target === bestsDialog) bestsDialog.close();
    };
  }

  // The car's setup: the form replaces an entry's display (Edit) or opens
  // under the button (Update). An update starts from the newest entry; the
  // first one starts from what the car ran at its last event with a sheet.
  const openCarSetupForm = (body, entry, sheet, prefilled) => {
    body.innerHTML = carSetupFormHtml(entry, sheet, prefilled);
    const form = body.querySelector("[data-car-setup-form]");
    const msg = body.querySelector("[data-car-setup-msg]");
    form.onsubmit = async (evt) => {
      evt.preventDefault();
      const data = readSetupForm(form);
      if (!Object.keys(data).length) {
        msg.textContent = "Nothing filled in yet.";
        return;
      }
      const date = form.effective_on.value;
      try {
        await api(`/vehicles/${v.id}/setups/${date}`, { method: "PUT", body: { data, note: form.note.value.trim() || null } });
        // A changed date moves the entry: the old one goes once the new is in.
        if (entry && entry.effective_on !== date) await api(`/vehicles/${v.id}/setups/${entry.effective_on}`, { method: "DELETE" });
        route();
      } catch (err) {
        msg.textContent = err.message;
      }
    };
    body.querySelector("[data-car-setup-cancel]").onclick = () => route();
    const del = body.querySelector("[data-car-setup-del]");
    if (del)
      del.onclick = async () => {
        if (!confirm(`Delete the car's setup from ${fmtDate(entry.effective_on)}? Events since then fall back to the entry before it.`)) return;
        try {
          await api(`/vehicles/${v.id}/setups/${entry.effective_on}`, { method: "DELETE" });
          route();
        } catch (err) {
          msg.textContent = err.message;
        }
      };
    form.querySelector('[name="effective_on"]').focus();
  };
  const carSetupNew = view.querySelector("#car-setup-new");
  if (carSetupNew)
    carSetupNew.onclick = async () => {
      const body = view.querySelector("#car-setup-new-body");
      const latest = (v.setups ?? [])[0];
      if (latest) return openCarSetupForm(body, null, latest.data, "Starts from the current setup — change what you changed on the car.");
      let prefill = null;
      try {
        prefill = (await api(`/vehicles/${v.id}/setups/prefill`)).data;
      } catch {
        // Offline — start from a blank sheet.
      }
      openCarSetupForm(body, null, prefill, prefill ? "Pre-filled from this car's last event sheet — check it is what the car runs." : "");
    };
  view.querySelectorAll("[data-car-setup-edit]").forEach((btn) => {
    btn.onclick = () => {
      const entry = (v.setups ?? []).find((x) => x.effective_on === btn.dataset.carSetupEdit);
      if (entry) openCarSetupForm(view.querySelector(`[data-car-setup-body="${entry.effective_on}"]`), entry, entry.data, "");
    };
  });

  const vehForm = view.querySelector("#veh-form");
  view.querySelector("#veh-edit").onclick = () => {
    vehForm.hidden = !vehForm.hidden;
    if (!vehForm.hidden) vehForm.querySelector('[name="name"]').focus();
  };
  view.querySelector("#veh-cancel").onclick = () => {
    vehForm.hidden = true;
  };

  // The catalog pick. `pick` is the row the form's numbers came from — the
  // stored one to begin with — which is what lets a re-pick tell the previous
  // pick's numbers (replaced silently) from the driver's own (asked about, per
  // field, inline under the fields). Clearing the pick keeps the numbers: they
  // are the driver's now.
  const numOrNull = (raw) => (raw.trim() === "" ? null : Number(raw));
  let pick = initialPick;
  const sourceHint = view.querySelector("#veh-source");
  const asksEl = view.querySelector("#veh-asks");
  const showSource = () => {
    sourceHint.hidden = !pick;
    sourceHint.textContent = pick ? pick.source : "";
  };
  // The measured steering ratio (#223): the car's recent sessions' fits pooled
  // against the wheelbase *in the form* — the line follows both fields as they
  // are typed. With the ratio field empty it offers the number; with a number
  // in it, it is the typo check ("— matches" / "well off this; check the
  // units"). Absent, not "not enough data", when nothing can be measured yet.
  // "Use this" writes the field, never the row — the driver still saves.
  const measuredEl = view.querySelector("#veh-measured");
  const currentEstimate = () => estimateSteeringRatio(steeringFits, numOrNull(vehForm.wheelbase_mm.value));
  const renderMeasured = () => {
    const est = currentEstimate();
    const typed = numOrNull(vehForm.steering_ratio.value);
    const line = measuredRatioLine(est, typed);
    measuredEl.hidden = !line;
    if (!line) {
      measuredEl.innerHTML = "";
      return;
    }
    measuredEl.innerHTML = `<span id="veh-measured-line">${esc(line)}</span>${
      ratioAgrees(est, typed) ? "" : ` <button type="button" class="btn small" id="veh-measured-use">Use this</button>`
    }`;
  };
  measuredEl.addEventListener("click", (e) => {
    if (!e.target.closest("#veh-measured-use")) return;
    const est = currentEstimate();
    if (est) vehForm.steering_ratio.value = measuredRatioValue(est);
    renderMeasured();
  });
  vehForm.wheelbase_mm.addEventListener("input", renderMeasured);
  vehForm.steering_ratio.addEventListener("input", renderMeasured);
  renderMeasured();
  const renderAsks = (asks) => {
    asksEl.innerHTML = asks
      .map(
        ({ field, value }) => `<div class="hint" data-ask="${field}">The catalog says ${esc(fmtGeometry(field, value))} for the ${GEOMETRY_LABELS[field]}; you have ${esc(fmtGeometry(field, vehForm[field].value))}.
          <button type="button" class="btn small" data-ask-use="${field}">Use ${esc(fmtGeometry(field, value))}</button>
          <button type="button" class="btn small" data-ask-keep="${field}">Keep mine</button></div>`
      )
      .join("");
  };
  asksEl.addEventListener("click", (e) => {
    const use = e.target.closest("[data-ask-use]");
    const keep = e.target.closest("[data-ask-keep]");
    const btn = use ?? keep;
    if (!btn) return;
    const field = btn.dataset.askUse ?? btn.dataset.askKeep;
    if (use && pick) vehForm[field].value = pick[field] ?? "";
    asksEl.querySelector(`[data-ask="${field}"]`)?.remove();
    renderMeasured();
  });
  bindCatalogPicker(vehForm.catalog, view.querySelector("#veh-catalog-list"), carCatalog, {
    initial: initialPick,
    emptyText: "No car in the catalog matches that — type the wheelbase and steering ratio in below.",
    onPick: (row) => {
      const plan = catalogPrefill(
        row,
        { wheelbase_mm: numOrNull(vehForm.wheelbase_mm.value), steering_ratio: numOrNull(vehForm.steering_ratio.value) },
        pick
      );
      const asks = [];
      for (const [field, { value, action }] of Object.entries(plan)) {
        if (action === "fill") vehForm[field].value = value ?? "";
        else if (action === "ask") asks.push({ field, value });
      }
      pick = row;
      renderAsks(asks);
      if (vehForm.name.value.trim() === "") vehForm.name.value = catalogCarName(row);
      showSource();
      renderMeasured();
    },
    onClear: () => {
      pick = null;
      renderAsks([]);
      showSource();
    },
  });

  vehForm.onsubmit = async (evt) => {
    evt.preventDefault();
    const body = {
      name: vehForm.name.value.trim(),
      notes: vehForm.notes.value.trim() || null,
      target_hot_psi: numOrNull(vehForm.target_hot_psi.value),
      // The pick and both numbers together: the server pre-fills only the
      // numbers a body leaves out, and this form never leaves one out, so what
      // is on screen is what gets saved — the pick is recorded as identity.
      catalog_id: pick?.id ?? null,
      wheelbase_mm: numOrNull(vehForm.wheelbase_mm.value),
      steering_ratio: numOrNull(vehForm.steering_ratio.value),
    };
    // Only when it changed: a PUT with is_default false would silently unset
    // the default when the box was merely left alone.
    if (vehForm.is_default.checked !== Boolean(v.is_default)) body.is_default = vehForm.is_default.checked;
    try {
      await api(`/vehicles/${v.id}`, { method: "PUT", body });
      route();
    } catch (err) {
      view.querySelector("#veh-error").innerHTML = `<div class="error-banner">${esc(err.message)}</div>`;
    }
  };

  view.querySelector("#veh-delete").onclick = async () => {
    if (!confirm(`Delete ${v.name}? Past events keep the car name they were logged with${pro ? "; its consumables, measurements and wear history go with it" : ""}.`))
      return;
    try {
      await api(`/vehicles/${v.id}`, { method: "DELETE" });
      location.hash = "#/garage";
    } catch (err) {
      view.querySelector("#veh-error").innerHTML = `<div class="error-banner">${esc(err.message)}</div>`;
    }
  };

  // Everything below wires the Pro half, which a free account never renders.
  if (!pro) return;

  const partError = (err) => {
    view.querySelector("#part-error").innerHTML = `<div class="error-banner">${esc(err.message)}</div>`;
  };

  // The replace-at hint follows the chosen kind (tread depth is not a pad
  // thickness), in the user's tread-depth idiom.
  const partAdd = view.querySelector("#part-add");
  // What adding this part equipped will take off, said before it happens.
  const addSwapNote = () => {
    // No date is fine: equipped, it went on today; not, it's a spare that
    // hasn't been on the car.
    partAdd.querySelector("#part-add-installed-hint").textContent = partAdd.equipped.checked
      ? "Blank means today."
      : "Blank for a spare that hasn't been on the car yet.";
    const swaps = partAdd.equipped.checked ? equipSwapsOff({ id: null, kind: partAdd.kind.value }, v.parts) : [];
    partAdd.querySelector("#part-add-swap").textContent = swaps.length
      ? `Takes off ${swaps.map(partTitle).join(" and ")} — ${swaps.length === 1 ? "it moves" : "they move"} to Spares.`
      : "";
  };
  partAdd.kind.onchange = () => {
    partAdd.wear_limit.placeholder = wearLimitHint(partAdd.kind.value, units);
    partAdd.size.placeholder = isTireKind(partAdd.kind.value) ? "285/30R18" : "";
    addSwapNote();
  };
  partAdd.equipped.onchange = addSwapNote;
  addSwapNote();
  partAdd.onsubmit = async (evt) => {
    evt.preventDefault();
    const f = evt.target;
    try {
      await api(`/vehicles/${v.id}/parts`, {
        method: "POST",
        body: {
          kind: f.kind.value,
          name: f.name.value.trim(),
          size: f.size.value.trim() || null,
          // Blank: the server takes today.
          installed_on: f.installed_on.value || null,
          equipped: f.equipped.checked,
          swap: f.equipped.checked,
          cost_cents: f.cost.value.trim() === "" ? null : Math.round(Number(f.cost.value) * 100),
          expected_hours: numOrNull(f.expected_hours.value),
          wear_limit: numOrNull(f.wear_limit.value),
          notes: f.notes.value.trim() || null,
        },
      });
      route();
    } catch (err) {
      partError(err);
    }
  };

  view.querySelectorAll("[data-meas-toggle]").forEach((btn) => {
    btn.onclick = () => {
      const form = view.querySelector(`[data-meas-form="${btn.dataset.measToggle}"]`);
      form.hidden = !form.hidden;
      if (!form.hidden) form.querySelector('[name="value"]').focus();
    };
  });
  view.querySelectorAll("[data-meas-form]").forEach((form) => {
    form.onsubmit = async (evt) => {
      evt.preventDefault();
      try {
        await api(`/parts/${form.dataset.measForm}/measurements`, {
          method: "POST",
          body: {
            measured_on: form.measured_on.value,
            value: Number(form.value.value),
            unit: form.unit.value.trim() || defaultMeasurementUnit(form.dataset.measKind, units),
          },
        });
        route();
      } catch (err) {
        partError(err);
      }
    };
  });
  view.querySelectorAll("[data-meas-del]").forEach((btn) => {
    btn.onclick = async () => {
      const [partId, measId] = btn.dataset.measDel.split(":");
      await api(`/parts/${partId}/measurements/${measId}`, { method: "DELETE" });
      route();
    };
  });
  view.querySelectorAll("[data-part-refresh]").forEach((btn) => {
    btn.onclick = async () => {
      if (!confirm("Fresh set of the same part? This retires the current one, keeping its history, and installs a new one with the same details."))
        return;
      try {
        await api(`/parts/${btn.dataset.partRefresh}/refresh`, { method: "POST", body: {} });
        route();
      } catch (err) {
        partError(err);
      }
    };
  });
  view.querySelectorAll("[data-part-retire]").forEach((btn) => {
    btn.onclick = async () => {
      if (!confirm("Retire this part? Its wear stops accruing and it moves to the retired list.")) return;
      await api(`/parts/${btn.dataset.partRetire}`, { method: "PUT", body: { retired_on: today } });
      route();
    };
  });
  // The switch doesn't write on its own: it opens the confirm row (date, and
  // what comes off), and Cancel puts it back.
  view.querySelectorAll("[data-part-equip]").forEach((input) => {
    input.onchange = async () => {
      const id = input.dataset.partEquip;
      if (input.checked) {
        input.disabled = true;
        try {
          await api(`/parts/${id}/equip`, { method: "POST", body: {} });
          route();
        } catch (err) {
          input.checked = false;
          input.disabled = false;
          partError(err);
        }
        return;
      }
      const form = view.querySelector(`[data-equip-form="${id}"]`);
      form.hidden = false;
      form.querySelector("button.primary").focus();
    };
  });
  view.querySelectorAll("[data-equip-cancel]").forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.equipCancel;
      view.querySelector(`[data-equip-form="${id}"]`).hidden = true;
      const input = view.querySelector(`[data-part-equip="${id}"]`);
      input.checked = !input.checked;
      input.focus();
    };
  });
  view.querySelectorAll("[data-equip-form]").forEach((form) => {
    bindSwapSessions(form, form.on);
    form.onsubmit = async (evt) => {
      evt.preventDefault();
      if (!form.session_id.dataset.ready) return; // the select is still resolving its day
      try {
        await api(`/parts/${form.dataset.equipForm}/unequip`, {
          method: "POST",
          body: { on: form.on.value, ...swapPointBody(form) },
        });
        route();
      } catch (err) {
        partError(err);
      }
    };
  });
  view.querySelectorAll("[data-retired-refresh]").forEach((btn) => {
    btn.onclick = () => {
      const row = view.querySelector(`[data-retired-refresh-row="${btn.dataset.retiredRefresh}"]`);
      row.hidden = !row.hidden;
      if (!row.hidden) row.querySelector("button.primary").focus();
    };
  });
  view.querySelectorAll("[data-retired-refresh-cancel]").forEach((btn) => {
    btn.onclick = () => {
      view.querySelector(`[data-retired-refresh-row="${btn.dataset.retiredRefreshCancel}"]`).hidden = true;
      view.querySelector(`[data-retired-refresh="${btn.dataset.retiredRefreshCancel}"]`).focus();
    };
  });
  view.querySelectorAll("[data-retired-refresh-form]").forEach((form) => {
    const part = v.parts.find((p) => String(p.id) === form.dataset.retiredRefreshForm);
    form.equipped.onchange = () => {
      form.querySelector("[data-retired-refresh-note]").innerHTML = retiredRefreshNote(part, form.equipped.checked);
    };
    form.onsubmit = async (evt) => {
      evt.preventDefault();
      try {
        await api(`/parts/${part.id}/refresh`, {
          method: "POST",
          body: {
            installed_on: form.on.value,
            equipped: form.equipped.checked,
            swap: form.equipped.checked,
          },
        });
        route();
      } catch (err) {
        partError(err);
      }
    };
  });
  view.querySelectorAll("[data-part-edit]").forEach((btn) => {
    btn.onclick = () => {
      const form = view.querySelector(`[data-part-form="${btn.dataset.partEdit}"]`);
      form.hidden = !form.hidden;
    };
  });
  view.querySelectorAll("[data-part-cancel]").forEach((btn) => {
    btn.onclick = () => {
      view.querySelector(`[data-part-form="${btn.dataset.partCancel}"]`).hidden = true;
    };
  });
  view.querySelectorAll("[data-part-delete]").forEach((btn) => {
    btn.onclick = async () => {
      if (!confirm("Delete this part and its measurements? (Retire it instead to keep the history.)")) return;
      await api(`/parts/${btn.dataset.partDelete}`, { method: "DELETE" });
      route();
    };
  });
  view.querySelectorAll("[data-part-form]").forEach((form) => {
    const part = v.parts.find((p) => String(p.id) === form.dataset.partForm);
    const m = latestMount(part);
    const atInstall = fittedAtInstall(part);
    // The date the mount's start is edited through: its own field, or Installed.
    const mountDate = atInstall ? form.installed_on : form.mounted_on;
    if (m && mountDate) bindSwapSessions(form, mountDate, mountPointValue(m));
    form.onsubmit = async (evt) => {
      evt.preventDefault();
      // Until the select has resolved its day, it can't say the point changed.
      if (form.session_id && !form.session_id.dataset.ready) return;
      const point = swapPointBody(form);
      const moved =
        m &&
        mountDate &&
        (mountDate.value !== m.mounted_on ||
          ("after_session_id" in point && String(point.after_session_id ?? "") !== mountPointValue(m)) ||
          (m.mounted_event_id != null && !("after_session_id" in point)));
      try {
        await api(`/parts/${part.id}`, {
          method: "PUT",
          body: {
            kind: form.kind.value,
            name: form.name.value.trim(),
            size: form.size.value.trim() || null,
            // A part fitted the day it was installed moves both through the
            // mount below, which keeps what came off the car in step.
            ...(atInstall && moved ? {} : { installed_on: form.installed_on.value }),
            retired_on: form.retired_on.value || null,
            cost_cents: form.cost.value.trim() === "" ? null : Math.round(Number(form.cost.value) * 100),
            expected_hours: numOrNull(form.expected_hours.value),
            wear_limit: numOrNull(form.wear_limit.value),
            notes: form.notes.value.trim() || null,
          },
        });
        // When it went on the car, and where in that day; what came off at the
        // old point moves with it (PUT /parts/:id/mount).
        if (moved) await api(`/parts/${part.id}/mount`, { method: "PUT", body: { mounted_on: mountDate.value, ...point } });
        route();
      } catch (err) {
        partError(err);
      }
    };
  });
}

// --- year in review ---

// Shared renderer: works for both the authed view and the public share page.
// `wrapped` links the season to its Season Wrapped story (NS-36): the href for
// a year, and whose season it is, for the button's words.
function yearReviewHtml(events, year, hashBase, wrapped = null, { shared = false } = {}) {
  const past = events.filter((e) => !isUpcoming(e));
  const years = yearsAvailable(past);
  if (!years.length) {
    // On a share page the reader isn't the driver: no "your", and nothing to add.
    return shared
      ? emptyHtml({
          title: "Nothing to review yet",
          body: "Year in review adds up the seasons once there's an event in one.",
        })
      : emptyHtml({
          title: "Nothing to review yet",
          body: "Year in review adds up your seasons once there's an event in one.",
          action: { label: "Add an event", href: "#/new" },
        });
  }
  const y = years.includes(year) ? year : years[0];
  const r = yearReview(past, y);

  const picker = years
    .map((v) => (v === y ? `<span class="btn small primary">${v}</span>` : `<a class="btn small" href="${hashBase}?y=${v}">${v}</a>`))
    .join("");

  // The cost columns (#147) only appear once something in the year was
  // costed, so an uncosted logbook's review reads exactly as it did.
  const costed = r.spend != null;
  const gainRows = r.gains
    .map((g) => {
      const label =
        g.gain_ms == null
          ? `<span class="goal-status met">new track</span>`
          : g.gain_ms > 0
            ? `<span class="goal-status met">found ${fmtDelta(-g.gain_ms).replace("-", "")}</span>`
            : g.gain_ms === 0
              ? "matched PB"
              : `${fmtDelta(-g.gain_ms)} off PB`;
      return `<tr class="rowlink" data-href="#/track/${g.track_id}">
        <td>${esc(g.track_name)}</td>
        <td class="num">${fmtMs(g.best_before)}</td>
        <td class="num">${fmtMs(g.best_this_year)}</td>
        <td>${label}</td>
        ${costed ? `<td class="num">${fmtSpend(g.spend_cents) ?? "—"}</td><td class="num">${fmtPerSecond(g.cents_per_second) ?? "—"}</td>` : ""}
      </tr>`;
    })
    .join("");
  // The wry headline: the cheapest seconds of the year. A track-year that spent
  // money and got slower has no price per second, so it can't win this.
  const priced = r.gains.filter((g) => g.cents_per_second != null).sort((a, b) => a.cents_per_second - b.cents_per_second);
  const spendHtml = !costed
    ? ""
    : `<p class="sub">${fmtSpend(r.spend.total_cents)} across ${r.spend.costed_events} costed event${r.spend.costed_events === 1 ? "" : "s"}${
        r.spend.costed_events < r.spend.events ? ` (${r.spend.events - r.spend.costed_events} not costed)` : ""
      }${
        priced.length
          ? ` — every second found at <strong>${esc(priced[0].track_name)}</strong> cost <strong>${fmtPerSecond(priced[0].cents_per_second)}</strong>`
          : ""
      }.</p>
    ${costBreakdownHtml(r.spend.by_field)}`;

  return `
    <h1>${y} in review</h1>
    <div class="btn-row" style="margin-top:10px">${picker}</div>
    ${wrapped ? wrappedLinkHtml(y, wrapped) : ""}
    <div class="tiles">
      <div class="tile"><div class="label">Events</div><div class="value">${r.events}</div></div>
      <div class="tile"><div class="label">Track days</div><div class="value">${r.days}</div></div>
      <div class="tile"><div class="label">Laps logged</div><div class="value">${r.laps}</div></div>
      <div class="tile"><div class="label">Tracks visited</div><div class="value">${r.tracks_visited}</div></div>
      ${costed ? `<div class="tile"><div class="label">Spent</div><div class="value">${fmtSpend(r.spend.total_cents)}</div></div>` : ""}
    </div>
    ${spendHtml}
    ${r.new_tracks.length ? `<p class="sub">First time at ${r.new_tracks.map((t) => `<strong>${esc(t.track_name)}</strong>`).join(", ")} 🎉</p>` : ""}
    ${gainRows ? `<h2>Lap time progress</h2>
    <div class="table-wrap"><table><thead><tr><th>Track</th><th class="num">Best before ${y}</th><th class="num">Best in ${y}</th><th></th>${costed ? `<th class="num">Spent</th><th class="num">$/s found</th>` : ""}</tr></thead>
    <tbody>${gainRows}</tbody></table></div>` : emptyHtml({ body: `No timed events in ${y}.` })}
  `;
}

// The way from the table to the story. "So far" while the year is still
// running, the same moment the story itself says "through <date>".
function wrappedLinkHtml(year, { href, whose = "your" }) {
  const running = year === new Date().getFullYear();
  return `<div class="btn-row" style="margin-top:12px"><a class="btn small" href="${href(year)}">✨ See ${esc(whose)} ${year} Wrapped${running ? " so far" : ""} →</a></div>`;
}

async function viewYear(params) {
  if (!canViewYearInReview(state.entitlement)) {
    shell(`
      <p style="margin:22px 0 0"><a class="backlink" href="#/">← Dashboard</a></p>
      <h1>Year in review</h1>
      ${proPanelHtml(
        "Year in review",
        "Your season on one page: events, laps, tracks, and the time you found at each.",
        { underHeading: true }
      )}
      <p class="sub">Season Wrapped is free: <a href="#/wrapped${params.get("y") ? `/${esc(params.get("y"))}` : ""}">see your season as a story →</a></p>
    `);
    return;
  }
  const events = await api("/events");
  const view = shell(`
    <p style="margin:22px 0 0"><a class="backlink" href="#/">← Dashboard</a></p>
    ${yearReviewHtml(events, Number(params.get("y")), "#/year", { href: (y) => `#/wrapped/${y}` })}
  `);
  wireRowLinks(view);
}

// --- season wrapped (NS-36) ---

// The dashboard hero is dismissable per season. A per-viewer convenience, so
// localStorage — wrapped in try/catch like every other read of it here.
const wrappedDismissKey = (year) => `th-wrapped-dismissed-${year}`;
function wrappedDismissed(year) {
  try {
    return localStorage.getItem(wrappedDismissKey(year)) === "1";
  } catch {
    return false;
  }
}
function dismissWrapped(year) {
  try {
    localStorage.setItem(wrappedDismissKey(year), "1");
  } catch {
    /* private mode: the hero simply comes back next time */
  }
}

function wrappedHeroHtml(year) {
  return `<div class="wrapped-hero">
    <a href="#/wrapped/${year}"><span class="hero-kicker">Season Wrapped</span>Your ${year} Wrapped is ready →</a>
    <button type="button" id="wrapped-dismiss" aria-label="Hide the ${year} Wrapped reminder">✕</button>
  </div>`;
}

function wrappedYearPicker(years, current, hrefFor) {
  if (years.length < 2) return "";
  return `<div class="btn-row wr-years" role="group" aria-label="Year">${years
    .map((y) =>
      y === current
        ? `<span class="btn small primary" aria-current="page">${y}</span>`
        : `<a class="btn small" href="${hrefFor(y)}">${y}</a>`
    )
    .join("")}</div>`;
}

// The two Pro cards' way in on a free account — proPanelHtml's buttons,
// without the panel, since the card is already the panel's shape: Subscribe
// (to Settings' plan chooser) while the web sells, else the phone apps.
const wrappedLockedHtml = () => {
  const subscribe = subscribeLabel(state.plans);
  return `<div class="btn-row">${
    subscribe
      ? `<a class="btn small primary" href="#/settings">${esc(subscribe)}</a>`
      : `<a class="btn small primary" href="${APP_STORE_URL}" target="_blank" rel="noopener">Subscribe on iPhone ↗</a>
         <a class="btn small primary" href="${PLAY_STORE_URL}" target="_blank" rel="noopener">Subscribe on Android ↗</a>`
  }</div>
  <p class="hint">Track Evolution Pro is ${PRO_PRICE}. Wrapped itself is free.</p>`;
};

// A finished season with no track days won't get one; only the running year
// (or a later one) is "— yet". The same rule on all three clients.
function wrappedEmptyTitle(year) {
  return Number(year) < new Date().getFullYear() ? `No track days in ${year}` : `No track days in ${year} — yet`;
}

async function viewWrapped(yearParam) {
  let year = /^\d{4}$/.test(yearParam ?? "") ? Number(yearParam) : null;
  let years = null;
  const pastYears = async () => yearsAvailable((await api("/events")).filter((e) => !isUpcoming(e)));
  if (year == null) {
    years = await pastYears();
    year = years[0] ?? new Date().getFullYear();
  }
  let data;
  try {
    data = await api(`/wrapped/${year}`);
  } catch (err) {
    // A year with no track days is a page, not an error.
    if (!(err instanceof ApiError && err.status === 404)) throw err;
    years ??= await pastYears();
    shell(`
      <p style="margin:22px 0 0"><a class="backlink" href="#/">← Dashboard</a></p>
      <h1>${esc(wrappedEmptyTitle(year))}</h1>
      <p class="sub">Wrapped tells the story of a season once there's a track day in it.</p>
      ${wrappedYearPicker(years, year, (y) => `#/wrapped/${y}`) || (years.length ? `<div class="btn-row"><a class="btn small" href="#/wrapped/${years[0]}">See ${years[0]}</a></div>` : "")}
    `);
    return;
  }
  const slug = state.me.share_slug;
  const publicUrl = slug ? `${location.origin}/share/${encodeURIComponent(slug)}/wrapped/${data.year}` : null;
  const view = shell(
    wrappedStoryHtml(data, {
      units: currentUnits(),
      share: false,
      closeHref: "#/",
      yearPickerHtml: wrappedYearPicker(data.years, data.year, (y) => `#/wrapped/${y}`),
      lockedHtml: wrappedLockedHtml(),
      posterActionsHtml: `<div class="wr-actions">
        <div class="btn-row">
          <button type="button" class="btn small primary" data-wr="share">Share image</button>
          <button type="button" class="btn small" data-wr="save">Save image</button>
          <button type="button" class="btn small" data-wr="save-wide">Save wide</button>
          ${publicUrl ? `<button type="button" class="btn small" data-wr="copy">Copy link</button>` : ""}
        </div>
        ${
          publicUrl
            ? ""
            : `<p class="hint">Want a link to post instead? <a href="#/">Create a share link</a> on the dashboard and this season gets a page of its own.</p>`
        }
        <p class="hint" id="wr-msg" aria-live="polite"></p>
        <div class="btn-row"><a class="btn small ghost" href="#/year?y=${data.year}">The full year in review →</a></div>
      </div>`,
    })
  );
  const story = view.querySelector("#wrapped-story");
  bindWrappedStory(story);
  wireWrappedPoster(story, data, { share: false, publicUrl });
  // Never for a coach reading a student's season: the slug is the coach's own.
  if (publicUrl && !viewing) setTimeout(() => sendWrappedPreview(data), 800);
}

// The share link's preview image (#155): the wide poster, drawn here and kept
// by the server as the page's og:image. Sent when the owner opens a season
// that has a public page, and again only once what it says has changed — the
// last-sent words are remembered per year on this device. Best effort: a
// failure leaves the previous image (or the brand card) and says nothing.
async function sendWrappedPreview(data) {
  const key = `th-wrapped-preview-${data.year}`;
  const signature = `${state.me.share_slug}|${previewSignature(data, currentUnits())}`;
  try {
    if (localStorage.getItem(key) === signature) return;
    const res = await fetch(`/api/wrapped/${data.year}/image`, {
      method: "PUT",
      headers: { "Content-Type": PREVIEW_TYPE },
      body: await previewBlob(data, currentUnits()),
    });
    if (res.ok) localStorage.setItem(key, signature);
  } catch {
    /* offline, private mode, or a canvas that wouldn't draw — try next visit */
  }
}

// The poster's buttons. The story image is drawn as soon as the page is up,
// not on the tap: Safari lets navigator.share run only inside the tap's user
// activation, and a font load plus a 1080×1920 draw can outlast it.
function wireWrappedPoster(root, data, { share, publicUrl }) {
  const units = currentUnits();
  let storyBlob = null;
  const drawStory = () => (storyBlob ??= posterBlob(data, { units, share, size: "story" }));
  setTimeout(drawStory, 300);
  const msg = root.querySelector("#wr-msg");
  const say = (text) => {
    if (msg) msg.textContent = text;
  };
  root.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-wr]");
    if (!btn) return;
    try {
      if (btn.dataset.wr === "share") {
        const result = await sharePosterBlob(await drawStory(), {
          name: posterFileName(data.year, "story"),
          title: posterLines(data, units, { share }).title,
        });
        say(result === "downloaded" ? "This browser can't share images, so it was saved instead." : "");
      } else if (btn.dataset.wr === "save") {
        downloadBlob(await drawStory(), posterFileName(data.year, "story"));
      } else if (btn.dataset.wr === "save-wide") {
        downloadBlob(await posterBlob(data, { units, share, size: "wide" }), posterFileName(data.year, "wide"));
      } else if (btn.dataset.wr === "copy" && publicUrl) {
        await navigator.clipboard.writeText(publicUrl);
        say("Link copied.");
      }
    } catch (err) {
      say(err?.message || "Something went wrong.");
    }
  });
}

// ---------- share with a coach (NS-38) ----------------------------------------
//
// #/coaching is both halves of a grant: the students whose logbooks this
// account can read, and — for a Pro driver — the invite links and coaches
// reading theirs, with the driver profile they see. #/profile is the profile
// form, #/coach the page an invite link lands on, and #/student/<id>/… the
// student's logbook, read-only (see `viewing` at the top of this file).

const dateOfMs = (ms) => fmtDate(new Date(ms).toISOString().slice(0, 10));

// What a coach reads, as the Coaching page promises it before an invite is
// made — keep it in step with COACH_ROUTES in src/lib/coaching.ts.
const COACH_SHARES =
  "your events, laps, telemetry, lap videos, cars and driver profile. Never your notes, checklists, costs, " +
  "setup sheets, parts or email. They can't change anything; their comments are seen only by you and them.";

// Removing a coach stops new viewing at once, but a video URL already handed
// out keeps playing for up to an hour, and any player can save the file (NS-45).
const COACH_VIDEO_REVOKE = "Removing a coach stops them watching your videos; it can't take back a video they saved.";

// The driver profile as a card of labelled lines; empty when nothing is filled in.
function profileCardHtml(profile, { empty = "" } = {}) {
  const sections = profileSections(profile);
  if (!sections.length) return empty;
  return `<div class="panel profile-card">${sections
    .map(
      (g) => `<div class="profile-group">
        <h3>${esc(g.title)}</h3>
        <dl>${g.rows.map((r) => `<dt>${esc(r.label)}</dt><dd>${esc(r.value)}</dd>`).join("")}</dl>
      </div>`
    )
    .join("")}</div>`;
}

// A coach who has lost access — revoked, or left — shouldn't go on reading the
// student's logbook out of this device's caches: the offline layer's and the
// service worker's both answer when the network doesn't.
async function forgetStudent(studentId) {
  const prefix = `/students/${studentId}/`;
  await removeCachedPrefix(prefix).catch(() => {});
  if (!("caches" in window)) return;
  try {
    for (const name of (await caches.keys()).filter((k) => k.startsWith("th-data"))) {
      const cache = await caches.open(name);
      for (const req of await cache.keys()) {
        if (new URL(req.url).pathname.startsWith(`/api${prefix}`)) await cache.delete(req);
      }
    }
  } catch {
    // Cache Storage unavailable (private mode) — nothing was cached there.
  }
}

async function viewCoaching() {
  const [coaching, me, feed] = await Promise.all([
    api("/coaching"),
    api("/me/profile"),
    api("/coaching/comments").catch(() => null),
  ]);
  const now = Date.now();
  const newBadge = (n) => (n ? ` <span class="nav-badge" title="${n} unread comment${n === 1 ? "" : "s"}">${n}</span>` : "");
  const canInvite = isPro(state.entitlement);

  const studentsHtml = coaching.students.length
    ? `<h2>Your students</h2>
      <div class="panel" id="students-panel">${coaching.students
        .map(
          (st) => `<div class="check-item">
            <span><a href="#/student/${st.id}">${esc(st.name || "A driver")}</a>${newBadge(st.unread)}
              <span class="hint-inline">${esc(studentLine(st, fmtDate))}</span></span>
            <button type="button" class="btn small" data-leave-student="${st.id}" data-name="${esc(st.name || "this driver")}">Stop coaching</button>
          </div>`
        )
        .join("")}</div>`
    : "";

  const coachesHtml = coaching.coaches.length
    ? coaching.coaches
        .map(
          (c) => `<div class="check-item">
            <span>${esc(c.name || "A coach")}${newBadge(c.unread)} <span class="hint-inline">since ${dateOfMs(c.since)} · ${esc(lastViewedText(c.last_viewed_at, now))}</span></span>
            <button type="button" class="btn small danger" data-revoke-coach="${c.id}" data-name="${esc(c.name || "this coach")}">Remove</button>
          </div>`
        )
        .join("")
    : emptyHtml({ body: "Nobody can see your logbook yet.", compact: true });

  const invitesHtml = coaching.invites
    .map(
      (i) => `<div class="check-item">
        <span>Unused invite link <span class="hint-inline">${esc(inviteExpiryText(i.expires_at, now))}</span></span>
        <button type="button" class="btn small" data-withdraw-invite="${i.id}">Withdraw</button>
      </div>`
    )
    .join("");

  const view = shell(`
    <p style="margin:22px 0 0"><a class="backlink" href="#/">← Dashboard</a></p>
    <h1>Coaching</h1>
    ${recentCommentsHtml(feed)}
    ${studentsHtml}
    <h2>Share your logbook with a coach</h2>
    <div class="hint" style="margin:0 0 4px">Give an instructor or coach read-only access to your whole logbook. They see ${esc(COACH_SHARES)}</div>
    ${
      canInvite
        ? `<div class="panel">
            <div class="btn-row">
              <button class="btn small primary" id="invite-create">Create an invite link</button>
            </div>
            <div id="invite-out"></div>
            ${invitesHtml ? `<div style="margin-top:12px">${invitesHtml}</div>` : ""}
          </div>`
        : proPanelHtml(
            "Share with a coach",
            "Send a coach a link for read-only access to your logbook: every session, its telemetry and racing lines."
          )
    }
    <h3 style="margin:18px 0 6px">Coaches who can see your logbook</h3>
    <div class="panel" id="coaches-panel">${coachesHtml}</div>
    <div class="hint" style="margin:6px 0 0">${esc(COACH_VIDEO_REVOKE)}</div>
    <h2>Driver profile</h2>
    <div class="hint" style="margin:0 0 4px">What your coaches see about you. Only you and they can see it.</div>
    ${profileCardHtml(me.profile, { empty: `<div class="panel">${emptyHtml({ body: "Not filled in yet.", compact: true })}</div>` })}
    <div class="btn-row"><a class="btn small" href="#/profile">${me.profile ? "Edit profile" : "Fill in your profile"}</a></div>
    <div id="coaching-error"></div>
  `);

  const showError = (err) => {
    view.querySelector("#coaching-error").innerHTML = `<div class="error-banner">${esc(err.message)}</div>`;
  };

  // The link exists only in this response — the server keeps its hash — so it
  // is shown here once, with the two ways to send it.
  const create = view.querySelector("#invite-create");
  if (create)
    create.onclick = async () => {
      create.disabled = true;
      try {
        const inv = await api("/coaching/invites", { method: "POST" });
        const out = view.querySelector("#invite-out");
        out.innerHTML = `<div class="invite-link">
            <input id="invite-url" readonly value="${esc(inv.url)}" aria-label="Invite link">
            <button class="btn small" id="invite-copy">Copy</button>
            ${navigator.share ? `<button class="btn small" id="invite-share">Share…</button>` : ""}
          </div>
          <div class="hint" style="margin:6px 0 0">Send this to your coach. It works once, ${esc(inviteExpiryText(inv.expires_at, Date.now()))}, and can't be shown again — make a new one if it gets lost.</div>
          <div id="invite-msg" class="hint"></div>`;
        const url = inv.url;
        out.querySelector("#invite-url").onfocus = (evt) => evt.target.select();
        out.querySelector("#invite-copy").onclick = async () => {
          await navigator.clipboard.writeText(url);
          out.querySelector("#invite-msg").textContent = "Link copied.";
        };
        const shareBtn = out.querySelector("#invite-share");
        if (shareBtn)
          shareBtn.onclick = () =>
            navigator.share({ title: "Track Evolution", text: "Here's read-only access to my Track Evolution logbook", url }).catch(() => {});
      } catch (err) {
        create.disabled = false;
        showError(err);
      }
    };

  view.querySelectorAll("[data-withdraw-invite]").forEach((btn) => {
    btn.onclick = async () => {
      try {
        await api(`/coaching/invites/${btn.dataset.withdrawInvite}`, { method: "DELETE" });
        route();
      } catch (err) {
        showError(err);
      }
    };
  });
  view.querySelectorAll("[data-revoke-coach]").forEach((btn) => {
    btn.onclick = async () => {
      if (!confirm(`Stop sharing your logbook with ${btn.dataset.name}? They lose access straight away.`)) return;
      try {
        await api(`/coaching/coaches/${btn.dataset.revokeCoach}`, { method: "DELETE" });
        route();
      } catch (err) {
        showError(err);
      }
    };
  });
  view.querySelectorAll("[data-leave-student]").forEach((btn) => {
    btn.onclick = async () => {
      if (!confirm(`Stop coaching ${btn.dataset.name}? You'll need a new invite to see their logbook again.`)) return;
      try {
        await api(`/coaching/students/${btn.dataset.leaveStudent}`, { method: "DELETE" });
        await forgetStudent(btn.dataset.leaveStudent);
        route();
      } catch (err) {
        showError(err);
      }
    };
  });
}

// The profile form. Every field is optional, and the server validates; a
// select stands in for each yes/no, because an unticked box would answer a
// question the driver never did.
async function viewProfile() {
  const me = await api("/me/profile");
  const p = me.profile ?? {};
  const year = new Date().getFullYear();
  const fieldHtml = (f) => {
    const id = `pf-${f.key}`;
    const v = p[f.key];
    switch (f.kind) {
      case "long":
        return `<div class="field"><label for="${id}">${esc(f.label)}</label>
          <textarea id="${id}" name="${f.key}" rows="3" maxlength="${f.max}" placeholder="${esc(f.placeholder ?? "")}">${esc(v ?? "")}</textarea></div>`;
      case "year":
        return `<div class="field"><label for="${id}">${esc(f.label)}</label>
          <input id="${id}" name="${f.key}" type="number" min="1900" max="${year}" step="1" value="${v ?? ""}" placeholder="${esc(f.placeholder ?? "")}"></div>`;
      case "select":
        return `<div class="field"><label for="${id}">${esc(f.label)}</label>
          <select id="${id}" name="${f.key}"><option value="">—</option>${f.options
            .map(([val, label]) => `<option value="${val}"${v === val ? " selected" : ""}>${esc(label)}</option>`)
            .join("")}</select></div>`;
      case "bool":
        return `<div class="field"><label for="${id}">${esc(f.label)}</label>
          <select id="${id}" name="${f.key}">
            <option value=""${v == null ? " selected" : ""}>—</option>
            <option value="yes"${v === true ? " selected" : ""}>Yes</option>
            <option value="no"${v === false ? " selected" : ""}>No</option>
          </select></div>`;
      default:
        return `<div class="field"><label for="${id}">${esc(f.label)}</label>
          <input id="${id}" name="${f.key}" maxlength="${f.max}" value="${esc(v ?? "")}" placeholder="${esc(f.placeholder ?? "")}"></div>`;
    }
  };
  const view = shell(`
    <p style="margin:22px 0 0"><a class="backlink" href="#/coaching">← Coaching</a></p>
    <h1>Driver profile</h1>
    <p class="sub">Only you and your coaches see this. No birth date or emergency contact here — tell your instructor at the track.</p>
    <form class="panel" id="profile-form">
      ${PROFILE_GROUPS.map(
        (g) => `<h3>${esc(g.title)}</h3>
          <div class="form-grid">${g.fields.filter((f) => f.kind !== "long").map(fieldHtml).join("")}</div>
          ${g.fields.filter((f) => f.kind === "long").map(fieldHtml).join("")}`
      ).join("")}
      <div id="profile-msg"></div>
      <div class="btn-row">
        <button class="btn primary">Save profile</button>
        ${me.profile ? `<button type="button" class="btn small danger" id="profile-clear">Clear profile</button>` : ""}
      </div>
    </form>
  `);
  const form = view.querySelector("#profile-form");
  const msg = view.querySelector("#profile-msg");
  const save = async (profile) => {
    try {
      await api("/me/profile", { method: "PUT", body: { profile } });
      location.hash = "#/coaching";
    } catch (err) {
      msg.innerHTML = `<div class="error-banner">${esc(err.message)}</div>`;
    }
  };
  form.onsubmit = (evt) => {
    evt.preventDefault();
    const values = Object.fromEntries(new FormData(form).entries());
    save(profileBody(values));
  };
  const clear = view.querySelector("#profile-clear");
  if (clear)
    clear.onclick = () => {
      if (confirm("Clear your whole driver profile?")) save(null);
    };
}

// --- accepting an invite ---

// An invite link is /coach/<token>. The token is moved into sessionStorage and
// out of the address bar the moment the page loads (see the bottom of this
// file) — it outlives a sign-in round trip that way, and can't be bookmarked,
// shared from the address bar or sent as a referrer. The browser's own history
// still records the address it was opened at; the token is single-use and
// expires in a week, which is what bounds that.
const COACH_INVITE_KEY = "te.coachInvite";
// route() sends a signed-in page to the accept page once per load while an
// invite is waiting — once, so a preview that can't load (offline) never
// traps every other page behind it.
let inviteRedirectDone = false;
const pendingInvite = () => {
  try {
    return sessionStorage.getItem(COACH_INVITE_KEY);
  } catch {
    return null;
  }
};
const clearPendingInvite = () => {
  try {
    sessionStorage.removeItem(COACH_INVITE_KEY);
  } catch {
    // Storage unavailable — nothing was kept.
  }
};

async function viewAcceptInvite() {
  const token = pendingInvite();
  if (!token) {
    shell(`<h1>Coaching invite</h1>
      ${emptyHtml({
        body: `There's no invite to accept here. Invite links look like ${esc(serverHost())}/coach/…`,
        action: { label: "Go to Coaching", href: "#/coaching" },
      })}`);
    return;
  }
  // Read past the offline cache on purpose: the preview's path carries the
  // token, and a stale answer about a single-use link would be wrong anyway.
  let res;
  try {
    res = await fetch(`/api/coaching/invites/${encodeURIComponent(token)}`);
  } catch {
    const view = shell(`<h1>Coaching invite</h1><div class="panel">
      <p>Can't reach the server to check this invite. It's kept on this tab — try again once you're back online.</p>
      <div class="btn-row"><button class="btn small primary" id="invite-retry">Try again</button>
        <button class="btn small" id="invite-decline">Not now</button></div></div>`);
    view.querySelector("#invite-retry").onclick = () => route();
    view.querySelector("#invite-decline").onclick = () => {
      clearPendingInvite();
      location.hash = "#/";
    };
    return;
  }
  if (res.status === 401) return renderLogin();
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    clearPendingInvite();
    shell(`<h1>Coaching invite</h1><div class="panel"><p>${esc(body.error || "This invite link doesn't work any more.")}</p>
      <a class="btn small" href="#/">Back to your logbook</a></div>`);
    return;
  }
  const name = body.student.name || "A driver";
  if (body.own || body.already_coach) {
    clearPendingInvite();
    shell(`<h1>Coaching invite</h1><div class="panel">${
      body.own
        ? `<p>This is your own invite link. Send it to your coach — whoever opens it gets read-only access to your logbook.</p>
           <a class="btn small" href="#/coaching">Back to Coaching</a>`
        : `<p>You already coach ${esc(name)}.</p><a class="btn small primary" href="#/student/${body.student.id}">Open ${esc(name)}'s logbook</a>`
    }</div>`);
    return;
  }
  const view = shell(`
    <h1>Coaching invite</h1>
    <div class="panel">
      <p><strong>${esc(name)}</strong> wants to share their Track Evolution logbook with you, read-only.</p>
      <p class="hint">You'll see their events, laps, telemetry, cars and driver profile — not their notes, costs or setup sheets. Either of you can end it any time.</p>
      <p class="hint">Accepting shows ${esc(name)} your name and profile picture, and when you last looked at their logbook.</p>
      <div class="btn-row">
        <button class="btn primary" id="invite-accept">Accept</button>
        <button class="btn" id="invite-decline">Not now</button>
      </div>
      <div id="invite-error"></div>
    </div>
  `);
  view.querySelector("#invite-decline").onclick = () => {
    clearPendingInvite();
    location.hash = "#/";
  };
  view.querySelector("#invite-accept").onclick = async (evt) => {
    evt.target.disabled = true;
    try {
      const done = await api(`/coaching/invites/${encodeURIComponent(token)}/accept`, { method: "POST" });
      clearPendingInvite();
      location.hash = `#/student/${done.student.id}`;
    } catch (err) {
      evt.target.disabled = false;
      view.querySelector("#invite-error").innerHTML = `<div class="error-banner">${esc(err.message)}</div>`;
    }
  };
}

// --- a student's logbook (read-only) ---

async function routeStudent(studentId, rest, params) {
  // Who, and whether this account may still read them: the grant is checked
  // on every request, so a revoked one answers 404 here first.
  let student;
  try {
    student = await api(`/students/${encodeURIComponent(studentId)}/me/profile`);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      await forgetStudent(studentId);
      shell(`<h1>Not shared with you</h1>
        <div class="panel"><p>This logbook isn't shared with you — the driver may have stopped sharing it, or you left.
          Anything this device had kept of it has been cleared.</p>
          <a class="btn small" href="#/coaching">Go to Coaching</a></div>`);
      return;
    }
    throw err;
  }
  viewing = { id: student.id, api: `/students/${student.id}`, hash: `#/student/${student.id}`, name: student.name, picture: student.picture, pro: !!student.pro, profile: student.profile };
  if (rest.length === 0) return viewStudentHome();
  if (rest[0] === "event" && rest[1] && rest[2] === "session" && rest[3] && rest[4] === "map") return viewSessionMap(rest[1], rest[3]);
  if (rest[0] === "event" && rest[1]) return viewEvent(rest[1]);
  if (rest[0] === "track" && rest[1] && rest[2] === "compare") return viewCompare(rest[1], params);
  if (rest[0] === "track" && rest[1] && rest[2] === "lap-compare") return viewLapCompare(rest[1], params);
  if (rest[0] === "track" && rest[1] && !rest[2]) return viewTrack(rest[1], params);
  if (rest[0] === "vehicle" && rest[1]) return viewStudentVehicle(rest[1]);
  viewNotFound();
}

// The parts of a read-only front page that a student's logbook and the sample
// share, as HTML; each page lays them out its own way.
function logbookSections(tracks, events, vehicles) {
  const today = todayISO();
  const past = events.filter((e) => !isUpcoming(e));
  const trackDays = past.reduce((n, e) => n + (e.days || 0), 0);
  const withData = tracks.filter((t) => t.event_count > 0).sort((a, b) => (b.last_date || "").localeCompare(a.last_date || ""));
  const upcoming = events.filter(isUpcoming).sort((a, b) => a.start_date.localeCompare(b.start_date));

  const trackCards = withData
    .map(
      (t) => `<a class="card" href="${L(`#/track/${t.id}`)}">
        <div class="name">${esc(t.name)}</div>
        <div class="best">${fmtMs(t.best_ms)}</div>
        <div class="meta">${t.event_count} event${t.event_count === 1 ? "" : "s"} · ${t.track_days} day${t.track_days === 1 ? "" : "s"} · ${fmtDate(t.last_date)}</div>
      </a>`
    )
    .join("");
  const upcomingCards = upcoming
    .map(
      (e) => `<a class="card" href="${L(`#/event/${e.id}`)}">
        <div class="name">${esc(e.track_name)}</div>
        <div class="countdown">${fmtCountdown(e.start_date)}</div>
        <div class="meta">${fmtDate(e.start_date)}${e.club ? " · " + esc(e.club) : ""}${e.run_group ? " · " + esc(e.run_group) : ""}</div>
      </a>`
    )
    .join("");
  // The latest days out: where a coach usually starts, since it's what they
  // are being asked about.
  const recentRows = past
    .slice(0, 8)
    .map(
      (e) => `<tr class="rowlink" data-href="${L(`#/event/${e.id}`)}">
        <td class="date">${fmtDate(e.start_date)}</td>
        <td>${esc(e.track_name)}</td>
        <td>${esc(e.run_group ?? "")}</td>
        <td>${esc(e.car ?? "")}</td>
        <td class="num">${fmtMs(e.best_ms)}</td>
        <td class="num">${e.lap_count}</td>
      </tr>`
    )
    .join("");
  const carCards = vehicles
    .map(
      (v) => `<a class="card" href="${L(`#/vehicle/${v.id}`)}">
        <div class="name">${esc(v.name)}</div>
        <div class="meta">${esc(vehicleTileLine(vehicleLogbook(v.id, events, today)))}</div>
      </a>`
    )
    .join("");
  return { trackCards, upcomingCards, recentRows, carCards, trackDays, trackCount: withData.length };
}

const recentEventsTableHtml = (rows) =>
  `<div class="table-wrap"><table><thead><tr><th>Date</th><th>Track</th><th>Group</th><th>Car</th><th class="num">Best</th><th class="num">Laps</th></tr></thead><tbody>${rows}</tbody></table></div>`;

async function viewStudentHome() {
  const [tracks, events, vehicles] = await Promise.all([api("/tracks"), api("/events"), api("/vehicles").catch(() => [])]);
  const who = viewing.name || "This driver";
  const past = events.filter((e) => !isUpcoming(e));
  const { trackCards, upcomingCards, recentRows, carCards, trackDays, trackCount } = logbookSections(tracks, events, vehicles);

  const view = shell(`
    <h1>${esc(who)}</h1>
    <p class="sub">${viewing.pro ? "" : `${studentFreeNote()}`}</p>
    ${
      // An empty logbook is one sentence, not three zeros and two "nothing
      // yet"s — the coach's reading of the owner's first run (#344).
      events.length === 0
        ? emptyHtml({ body: `${esc(who)} hasn't logged an event yet.` })
        : `<div class="tiles">
      <div class="tile"><div class="label">Events</div><div class="value">${past.length}</div></div>
      <div class="tile"><div class="label">Track days</div><div class="value">${trackDays}</div></div>
      <div class="tile"><div class="label">Tracks</div><div class="value">${trackCount}</div></div>
    </div>`
    }
    <h2>Driver profile</h2>
    ${profileCardHtml(viewing.profile, { empty: emptyHtml({ body: `${esc(who)} hasn't filled in a driver profile yet.` }) })}
    ${upcomingCards ? `<h2>Upcoming</h2><div class="cards">${upcomingCards}</div>` : ""}
    ${
      events.length === 0
        ? ""
        : `<h2>Latest events</h2>
    ${
      recentRows
        ? recentEventsTableHtml(recentRows)
        : emptyHtml({ body: "No events logged yet." })
    }
    <h2>Tracks</h2>
    ${trackCards ? `<div class="cards">${trackCards}</div>` : emptyHtml({ body: "No tracks yet." })}`
    }
    ${carCards ? `<h2>Cars</h2><div class="cards">${carCards}</div>` : ""}
  `);
  wireRowLinks(view);
}

async function viewStudentVehicle(vehicleId) {
  const [vehicles, events, carCatalog] = await Promise.all([
    api("/vehicles"),
    api("/events"),
    // The sample's cars are typed in, not catalog picks.
    viewing.sample ? [] : api("/car-catalog").catch(() => []),
  ]);
  const v = vehicles.find((x) => String(x.id) === String(vehicleId));
  if (!v) return viewNotFound();
  const logbook = vehicleLogbook(v.id, events, todayISO());
  const pick = v.catalog_id == null ? null : carCatalog.find((r) => r.id === v.catalog_id) ?? null;
  const specs = [
    pick ? ["Model", catalogCarLabel(pick)] : null,
    v.wheelbase_mm != null ? ["Wheelbase", `${v.wheelbase_mm} mm`] : null,
    v.steering_ratio != null ? ["Steering ratio", `${v.steering_ratio}:1`] : null,
    v.target_hot_psi != null ? ["Target hot pressure", `${v.target_hot_psi} psi`] : null,
  ].filter(Boolean);
  const { last_event: last, next_event: next } = logbook;
  const line = [
    last ? `Last out at <a href="${L(`#/event/${last.id}`)}">${esc(last.track_name)}</a> on ${fmtDate(last.start_date)}` : "",
    next ? `next: <a href="${L(`#/event/${next.id}`)}">${esc(next.track_name)}</a> on ${fmtDate(next.start_date)}` : "",
  ].filter(Boolean);
  const bestRows = logbook.bests
    .map(
      (b) => `<tr>
        <td><a href="${L(`#/track/${b.track_id}`)}">${esc(b.track_name)}</a></td>
        <td class="num">${fmtMs(b.best_ms)}</td>
        <td class="date"><a href="${L(`#/event/${b.event_id}`)}">${fmtDate(b.start_date)}</a></td>
      </tr>`
    )
    .join("");
  shell(`
    <p style="margin:22px 0 0"><a class="backlink" href="${L("#/")}">← ${esc(viewing.name || "Logbook")}</a></p>
    <h1>${esc(v.name)}</h1>
    ${line.length ? `<p class="sub">${line.join(" · ")}</p>` : ""}
    <div class="tiles">
      <div class="tile"><div class="label">Track days</div><div class="value">${logbook.track_days}</div></div>
      <div class="tile"><div class="label">Events</div><div class="value">${logbook.events}</div></div>
    </div>
    ${logbook.events === 0 ? emptyHtml({ body: "No track days in this car yet." }) : ""}
    <h2>Modifications &amp; notes</h2>
    ${v.notes ? `<div class="panel notes-block">${esc(v.notes)}</div>` : emptyHtml({ body: "None listed." })}
    ${
      specs.length
        ? `<h2>Specs</h2><div class="panel profile-card"><dl>${specs
            .map(([k, val]) => `<dt>${esc(k)}</dt><dd>${esc(val)}</dd>`)
            .join("")}</dl></div>`
        : ""
    }
    ${
      bestRows
        ? `<h2>Best in this car</h2><div class="table-wrap"><table><thead><tr><th>Track</th><th class="num">Best</th><th>Set on</th></tr></thead><tbody>${bestRows}</tbody></table></div>`
        : ""
    }
  `);
}

// --- the sample logbook (NS-64) ---
//
// A made-up driver's two seasons, served from files at /api/sample and drawn
// by the pages above in their read-only mode. It is never in the viewer's own
// logbook, so there is nothing to clear afterwards; a wrong address in it is
// "Not found", with no grant to have lost and no cache to purge.

const sampleBannerHtml = () => `<div class="student-banner sample-banner" role="note">
  <span><a href="${L("#/")}"><strong>Sample logbook.</strong></a> This driver is made up.</span>
  ${
    // The one way out: a first event, or home for a driver who has one.
    sampleViewerHasEvents
      ? `<a class="btn small" href="#/">Back to your logbook</a>`
      : `<a class="btn small primary" href="#/new">Add your first event</a>`
  }
</div>`;

// Whether the signed-in driver has an event of their own. /me's total counts
// past events only, so a logbook holding nothing but an upcoming day asks the
// list — through apiFetch, since `viewing` may already be the sample.
const hasAnyEvent = async () =>
  state.totals?.events > 0 || apiFetch("/events").then((list) => list.length > 0, () => false);
let sampleViewerHasEvents = false;

async function routeSample(rest, params) {
  viewing = { sample: true, api: "/sample", hash: "#/sample", name: "Sample logbook", pro: true };
  sampleViewerHasEvents = await hasAnyEvent();
  if (rest.length === 0) return viewSampleHome();
  if (rest[0] === "event" && rest[1] && !rest[2]) return viewEvent(rest[1]);
  if (rest[0] === "track" && rest[1] && rest[2] === "compare") return viewCompare(rest[1], params);
  if (rest[0] === "track" && rest[1] && rest[2] === "lap-compare") return viewLapCompare(rest[1], params);
  if (rest[0] === "track" && rest[1] && !rest[2]) return viewTrack(rest[1], params);
  if (rest[0] === "vehicle" && rest[1]) return viewStudentVehicle(rest[1]);
  viewNotFound();
}

async function viewSampleHome() {
  const [tracks, events, vehicles, who] = await Promise.all([
    api("/tracks"), api("/events"), api("/vehicles"), api("/me/profile"),
  ]);
  const past = events.filter((e) => !isUpcoming(e));
  const { trackCards, upcomingCards, recentRows, carCards, trackDays, trackCount } = logbookSections(tracks, events, vehicles);
  // Three places to start: the track the driver keeps going back to, their
  // latest day with telemetry, and its two laps side by side.
  const { track, event } = sampleStarts(tracks, past);
  const start = (href, title, body) => `<a class="card" href="${L(href)}">
    <div class="name">${title}</div>
    <div class="meta">${body}</div>
  </a>`;
  const view = shell(`
    <h1>${esc(who.name)}'s logbook</h1>
    <p class="sub">What yours could look like after two seasons. Open anything.</p>
    ${
      track && event
        ? `<h2>Start here</h2><div class="cards">
      ${start(`#/track/${track.id}`, `How the times came down at ${esc(track.name)}`, `${track.event_count} visits on one chart`)}
      ${start(`#/event/${event.id}`, "A session with telemetry", "The racing line, speed, throttle and brakes, lap by lap")}
      ${start(`#/track/${track.id}/lap-compare`, "Two laps compared", "Where the quicker lap found its time")}
    </div>`
        : ""
    }
    <div class="tiles">
      <div class="tile"><div class="label">Events</div><div class="value">${past.length}</div></div>
      <div class="tile"><div class="label">Track days</div><div class="value">${trackDays}</div></div>
      <div class="tile"><div class="label">Tracks</div><div class="value">${trackCount}</div></div>
    </div>
    <h2>Tracks</h2>
    <div class="cards">${trackCards}</div>
    <h2>Latest events</h2>
    ${recentEventsTableHtml(recentRows)}
    ${upcomingCards ? `<h2>Coming up</h2><div class="cards">${upcomingCards}</div>` : ""}
    <h2>Cars</h2>
    <div class="cards">${carCards}</div>
  `);
  wireRowLinks(view);
}

// --- the racing line on a real map (NS-53) ---

// The traced lap's limit marks, for the map (a glyph each) and for the drawn
// line it falls back to. `entry` is the lap's own channel entry, or null.
function mapMarks(entry, dStepM, trace) {
  const found = entry ? limitMarkers(entry, dStepM, trace) : [];
  return {
    markers: found.map((m) => ({ idx: m.idx, label: kindDef(m.kind).label, glyphHtml: limitGlyphSvg(kindDef(m.kind)) })),
    lineMarkers: found.map((m) => ({ idx: m.idx, ...kindDef(m.kind) })),
  };
}

function drawMapViewer({ title, sub, closeHref, trace, geo, entry, dStepM }) {
  destroyAllStages();
  const view = shell(mapViewerHtml({ title, sub, closeHref }));
  bindMapViewer(view.querySelector("[data-map-viewer]"), {
    trace,
    geo: geo ?? null,
    entry,
    dStepM,
    units: currentUnits(),
    mapsOn: !!state.me?.maps?.web,
    ...mapMarks(entry, dStepM, trace),
  });
}

// One session's best lap on the map: #/event/:id/session/:sid/map, and the
// same under #/student/:id for a coach. Reads the event the page behind it
// already cached, so it opens offline — on the line, without imagery.
async function viewSessionMap(eventId, sessionId) {
  const e = await api(`/events/${eventId}`);
  const s = e.sessions.find((x) => String(x.id) === String(sessionId));
  if (!s?.trace || s.trace.length < 10 || !s.laps.length) return viewNotFound();
  // The lap the trace was drawn from is the session's best; its channel entry
  // is what the tap's read-out and the limit marks come from.
  const best = s.laps.reduce((a, b) => (b.time_ms < a.time_ms ? b : a));
  const matched = s.channels?.laps?.length ? matchLapsToChannels(s.laps, s.channels.laps).filter((r) => r.chIdx >= 0) : [];
  const row = matched.find((r) => r.lap.id === best.id);
  drawMapViewer({
    title: e.track_name,
    sub: `${fmtMs(best.time_ms)} · ${fmtDate(e.start_date)}`,
    closeHref: L(`#/event/${eventId}`),
    trace: s.trace,
    geo: s.trace_geo,
    entry: row ? s.channels.laps[row.chIdx] : null,
    dStepM: s.channels?.dStepM ?? null,
  });
}

// A leaderboard lap on the map: #/track/:id/leaderboard/:lapId/map.
async function viewLeaderboardLapMap(trackId, lapId) {
  const lap = await api(`/tracks/${trackId}/leaderboard/laps/${lapId}`);
  if (!lap.trace || lap.trace.length < 10) return viewNotFound();
  const tracks = await api("/tracks").catch(() => []);
  const track = tracks.find((t) => String(t.id) === String(trackId));
  drawMapViewer({
    title: track?.name ?? "Leaderboard lap",
    sub: `${fmtMs(lap.time_ms)} · ${lap.you ? "your lap" : (lap.name ?? "Driver")}`,
    closeHref: `#/track/${trackId}/leaderboard/${lapId}`,
    trace: lap.trace,
    geo: lap.trace_geo,
    entry: lap.channels?.laps?.[0] ?? null,
    dStepM: lap.channels?.dStepM ?? null,
  });
}

function viewNotFound() {
  // L(): inside a student's logbook the way back is their dashboard.
  shell(emptyHtml({ title: "Not found", body: `<a href="${L("#/")}">Back to dashboard</a>` }));
}

function wireRowLinks(view) {
  view.querySelectorAll("tr.rowlink").forEach((tr) => {
    tr.onclick = () => (location.hash = tr.dataset.href);
  });
}

// ---------- public share mode ------------------------------------------------
// Served at /share/<slug> via the SPA fallback: a read-only view of one user's
// history for anyone with the link (no sign-in). Hash-routes within the page.

// /share/<slug> is the logbook; /share/<slug>/wrapped/<year> is one season's
// Wrapped (NS-36), which renders the story and ignores the hash routes.
const SHARE_MATCH = location.pathname.match(/^\/share\/([^/]+)(?:\/wrapped\/(\d{4}))?\/?$/) || [];
const SHARE_SLUG = SHARE_MATCH[1];
const SHARE_WRAPPED_YEAR = SHARE_MATCH[2] ? Number(SHARE_MATCH[2]) : null;
let shareData = null;

function shareShell(content) {
  $app.innerHTML = `
    <header class="topbar">
      <div class="topbar-inner">
        <a class="brand" href="#/">${appLogoHtml()} Track Evolution</a>
        <span class="share-badge">Read-only shared view</span>
        <span class="spacer"></span>
        ${themeToggleHtml()}
        <a class="btn small" href="/">Track your own laps</a>
      </div>
    </header>
    <div class="shell">
      <div id="view">${content}</div>
      ${footerHtml({ legal: true })}
    </div>`;
  wireThemeToggle();
  return document.getElementById("view");
}

function shareEventRows(events, { withTrack = false } = {}) {
  return events
    .map(
      (e) => `<tr${withTrack ? ` class="rowlink" data-href="#/track/${e.track_id}"` : ""}>
        <td class="date">${fmtDate(e.start_date)}</td>
        ${withTrack ? `<td>${esc(e.track_name)}</td>` : ""}
        <td>${e.days}</td>
        <td>${esc(e.club ?? "")}</td>
        <td>${esc(e.run_group ?? "")}</td>
        <td>${esc(e.car ?? "")}</td>
        <td>${fmtConditions(e)}</td>
        <td class="num">${fmtMs(e.best_ms)}</td>
        <td class="num">${fmtConsistency(e.consistency)}</td>
      </tr>`
    )
    .join("");
}

function shareDashboard() {
  const { name, totals, tracks, events } = shareData;
  const withData = tracks
    .filter((t) => t.event_count > 0)
    .sort((a, b) => (b.last_date || "").localeCompare(a.last_date || ""));

  const cards = withData
    .map(
      (t) => `<a class="card" href="#/track/${t.id}">
        <div class="name">${esc(t.name)}</div>
        <div class="best">${fmtMs(t.best_ms)}</div>
        <div class="meta">${t.event_count} event${t.event_count === 1 ? "" : "s"} · ${t.track_days} day${t.track_days === 1 ? "" : "s"} · ${fmtDate(t.last_date)}</div>
      </a>`
    )
    .join("");

  const view = shareShell(`
    <h1>${esc(name || "Driver")} — Track Evolution</h1>
    <p class="sub">Track-day and HPDE history, shared read-only.</p>
    <div class="tiles">
      <div class="tile"><div class="label">Events</div><div class="value">${totals.events}</div></div>
      <div class="tile"><div class="label">Track days</div><div class="value">${totals.track_days}</div></div>
      <div class="tile"><div class="label">Tracks</div><div class="value">${withData.length}</div></div>
    </div>
    ${
      // Year in review counts past events only, as on the owner's dashboard.
      events.some((e) => !isUpcoming(e)) ? `<div class="btn-row"><a class="btn small" href="#/year">Year in review</a></div>` : ""
    }
    <h2>Tracks</h2>
    ${cards ? `<div class="cards">${cards}</div>` : emptyHtml({ body: "No events shared yet." })}
    ${events.length ? `<h2>All events</h2>
    <div class="table-wrap"><table><thead><tr><th>Date</th><th>Track</th><th>Days</th><th>Club</th><th>Group</th><th>Car</th><th>Conditions</th><th class="num">Best</th><th class="num">Consistency</th></tr></thead>
    <tbody>${shareEventRows(events, { withTrack: true })}</tbody></table></div>` : ""}
  `);
  wireRowLinks(view);
}

function shareYear(params) {
  const view = shareShell(`
    <p style="margin:22px 0 0"><a class="backlink" href="#/">← Overview</a></p>
    ${yearReviewHtml(shareData.events, Number(params.get("y")), "#/year", {
      href: (y) => `/share/${encodeURIComponent(SHARE_SLUG)}/wrapped/${y}`,
      whose: shareData.name ? `${shareData.name}'s` : "the",
    }, { shared: true })}
  `);
  wireRowLinks(view);
}

function shareTrack(trackId) {
  const track = shareData.tracks.find((t) => String(t.id) === String(trackId));
  if (!track) {
    shareShell(emptyHtml({ title: "Not found", body: `<a href="#/">Back</a>` }));
    return;
  }
  const events = shareData.events.filter((e) => String(e.track_id) === String(trackId));
  const chrono = [...events].reverse().filter((e) => e.best_ms != null);
  const points = chrono.map((e) => ({
    x: new Date(e.start_date).getTime(),
    y: e.best_ms,
    xlabel: fmtDate(e.start_date),
    tip: `${fmtDate(e.start_date)}${e.club ? " · " + e.club : ""}${fmtConditions(e) ? " · " + fmtConditions(e) : ""}`,
  }));
  // Same conditions band as the signed-in track page (#191): the share payload
  // carries the event's ambient range, which is weather rather than anything
  // the driver wrote down.
  const band = conditionsBand(chrono);
  // One timed event is a dot, not a trend — the chart waits for a second.
  const chart = points.length >= 2
    ? lineChart(points, {
        goal: track.goal_ms,
        bands: band ? { cells: band.cells, label: bandLabel(band, usUnits()) } : null,
      })
    : null;
  const elevM = trackElevationM(events);
  const bests = events.map((e) => e.best_ms).filter((v) => v != null);
  const pb = bests.length ? Math.min(...bests) : null;

  const view = shareShell(`
    <p style="margin:22px 0 0"><a class="backlink" href="#/">← All tracks</a></p>
    <h1>${esc(track.name)}</h1>
    <p class="sub">Personal best <strong>${fmtMs(pb)}</strong> · ${events.length} event${events.length === 1 ? "" : "s"}${elevM != null ? ` · ${esc(elevationText(elevM, usUnits()))}` : ""}</p>
    ${chart ? `<div class="chart-card"><div class="chart-title">Best lap per event — <span class="dir">down is faster</span></div><div class="chart-wrap" id="chart">${chart.svg}</div>${conditionsLegendHtml(band)}</div>` : `<div class="chart-card">${emptyHtml({ body: CHART_WAITS, compact: true })}</div>`}
    <h2>Events</h2>
    <div class="table-wrap"><table><thead><tr><th>Date</th><th>Days</th><th>Club</th><th>Group</th><th>Car</th><th>Conditions</th><th class="num">Best</th><th class="num">Consistency</th></tr></thead>
    <tbody>${shareEventRows(events)}</tbody></table></div>
  `);
  if (chart) chart.bind(view.querySelector("#chart"));
}

function shareNotFound(heading, text) {
  $app.innerHTML = `
    <div class="login-wrap">
      <div class="login-card">
        <div class="flag">${appLogoHtml("lg")}</div>
        <h1>${esc(heading)}</h1>
        <p>${esc(text)}</p>
        <a class="btn primary" href="/">Go to Track Evolution</a>
        ${footerHtml({ legal: true })}
      </div>
    </div>`;
}

// A shared season: the same story as the owner's, through the same renderer,
// with the free card set the public API serves — no Pro cards, locked or not.
async function shareWrapped(year) {
  const slug = encodeURIComponent(SHARE_SLUG);
  const res = await fetch(`/api/share/${slug}/wrapped/${year}`);
  if (!res.ok) {
    // A live link to a year with no track days is a page, not a dead link —
    // the server says which it is.
    const err = await res.json().catch(() => null);
    if (res.status === 404 && /^no events in /.test(err?.error ?? "")) {
      shareShell(`
        <p style="margin:22px 0 0"><a class="backlink" href="/share/${slug}">← Logbook</a></p>
        ${emptyHtml({ title: wrappedEmptyTitle(year), body: "Wrapped tells the story of a season once there's a track day in it." })}
      `);
      return;
    }
    shareNotFound("Nothing to show", "This season isn't shared, or the link has been disabled.");
    return;
  }
  const data = await res.json();
  document.title = `${data.name || "A driver"}'s ${data.year} — Track Evolution`;
  const view = shareShell(
    wrappedStoryHtml(data, {
      units: currentUnits(),
      share: true,
      closeHref: `/share/${slug}`,
      yearPickerHtml: wrappedYearPicker(data.years, data.year, (y) => `/share/${slug}/wrapped/${y}`),
      posterActionsHtml: `<div class="wr-actions">
        <div class="btn-row">
          <a class="btn small primary" href="/">Track your own laps</a>
          <a class="btn small" href="/share/${slug}">${data.name ? `${esc(data.name)}'s` : "Their"} logbook →</a>
        </div>
      </div>`,
    })
  );
  bindWrappedStory(view.querySelector("#wrapped-story"));
}

async function shareRoute() {
  if (SHARE_WRAPPED_YEAR) return shareWrapped(SHARE_WRAPPED_YEAR);
  if (!shareData) {
    const res = await fetch(`/api/share/${encodeURIComponent(SHARE_SLUG)}`);
    if (!res.ok) {
      shareNotFound("Link not found", "This share link doesn't exist or has been disabled.");
      return;
    }
    shareData = await res.json();
    document.title = `${shareData.name || "Driver"} — Track Evolution`;
  }
  const [sharePath, shareQuery] = (location.hash || "#/").slice(1).split("?");
  const shareParams = new URLSearchParams(shareQuery || "");
  const parts = sharePath.split("/").filter(Boolean);
  if (parts[0] === "track" && parts[1]) return shareTrack(parts[1]);
  if (parts[0] === "year") return shareYear(shareParams);
  shareDashboard();
}

// ---------- one shared event or session (NS-48) -----------------------------
// /share/e/<token> is a track day and /share/s/<token> one session of it,
// opened by anyone with the link. The page is viewEvent itself, read-only,
// over the public payload (see `sharedView`), in the share page's own shell.
const ITEM_SHARE_MATCH = location.pathname.match(/^\/share\/([eslc])\/([A-Za-z0-9_-]+)\/?$/) || [];

// A URL to play a best-lap video on the shared item — outside api(), which
// would send the visitor's own session (if any) and cache the answer.
async function sharedClipUrl(id) {
  const res = await fetch(
    `/api/share/${sharedView.prefix}/${encodeURIComponent(sharedView.token)}/clips/${encodeURIComponent(id)}/url`
  );
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(body?.error || `request failed (${res.status})`, res.status);
  return body;
}

async function shareItemRoute() {
  const [, prefix, token] = ITEM_SHARE_MATCH;
  let res;
  try {
    res = await fetch(`/api/share/${prefix}/${encodeURIComponent(token)}`);
  } catch {
    shareNotFound("Couldn't load this", OFFLINE_UNCACHED);
    return;
  }
  if (!res.ok) {
    sharedView = null;
    shareNotFound("Link not found", "This link doesn't exist or has been turned off.");
    return;
  }
  const data = await res.json();
  sharedView = { ...data, prefix, token };
  const who = data.name || "A driver";
  if (data.kind === "compare") {
    document.title = `${who}'s lap comparison at ${data.a.event.track_name} — Track Evolution`;
    return viewSharedCompare(data);
  }
  const e = data.event;
  document.title = `${who}'s ${SHARED_NOUN[data.kind]} at ${e.track_name} — Track Evolution`;
  await viewEvent(e.id);
}
const SHARED_NOUN = { event: "track day", session: "session", lap: "lap" };

// Two shared laps compared (NS-56): the compare page's own rendering over the
// two sides, with no pickers. Each side is a one-lap event, so its lap's row
// is the only one `comparableLaps` finds — or none, for a lap with no
// telemetry. The comparison is a Pro view and follows the *owner's* tier, as
// everything on a shared page does; without it the page is the two lap times.
function viewSharedCompare(data) {
  destroyAllStages();
  const sides = [data.a, data.b].map((x) => ({ row: comparableLaps([x.event])[0] ?? null, session: x.event.sessions[0], event: x.event }));
  const who = esc(data.name || "a driver");
  const lapText = (x) => {
    const lap = x.session.laps[0];
    return `Lap ${lap.lap_num} · ${fmtDate(x.event.start_date)} — <span class="t">${fmtMs(lap.time_ms)}</span>`;
  };
  const head = `
    <h1>${esc(data.a.event.track_name)} — two laps compared</h1>
    <p class="sub">
      <span class="swatch" style="background:${LAP_PAIR_COLORS[0]}"></span> ${lapText(sides[0])}
      &nbsp;vs&nbsp;
      <span class="swatch" style="background:${LAP_PAIR_COLORS[1]}"></span> ${lapText(sides[1])}
    </p>
    <p class="hint shared-by">Two laps compared, shared by ${who}.</p>`;
  const note = !data.pro
    ? `${esc(data.name || "This driver")} is on the free plan, so this link shows the two lap times. The comparison shows while they have Pro.`
    : sides.some((x) => !x.row)
      ? "These laps have no telemetry to compare, so this link shows the two lap times."
      : null;
  if (note) return shareShell(`${head}<div class="panel"><p class="hint" style="margin:0">${note}</p></div>`);
  renderLapPair(sides, head);
}

// ---------- router ----------------------------------------------------------

// Skeleton placeholder while the next route's data loads. Only rendered on
// hash navigation (not in-place refreshes after edits, where a flash would be
// worse than the wait), and only when a previous render left a #view to fill.
function showSkeleton() {
  const v = document.getElementById("view");
  if (!v) return;
  v.innerHTML = `
    <div class="tiles skeleton" aria-hidden="true">
      ${'<div class="tile"><div class="sk-line w40"></div><div class="sk-line big"></div></div>'.repeat(3)}
    </div>
    <div class="cards skeleton" aria-hidden="true">
      ${'<div class="card"><div class="sk-line w40"></div><div class="sk-line big"></div><div class="sk-line w70"></div></div>'.repeat(3)}
    </div>`;
}

async function route() {
  await routeView();
  // After the page has drawn: a YouTube connect's result, said once (NS-46).
  showYouTubeResult(new URLSearchParams((location.hash || "").split("?")[1] || ""));
}

async function routeView() {
  const hash = location.hash || "#/";
  // Every navigation starts as the signed-in driver; only a #/student/<id> or
  // #/sample route turns the read-only view back on (routeStudent, routeSample).
  viewing = null;
  // …and with no map: the viewer (NS-53) holds a live map until told to let go.
  destroyMapViewer();
  // The AI Coach drawer belongs to the page it was opened from (#319).
  closeCoach();
  try {
    await ensureMe();
  } catch (err) {
    // A 401 already rendered the login view; anything else means the server
    // never answered (offline, server down) — show that instead
    // of a blank page.
    if (err.message !== "unauthorized") renderUnreachable(err);
    return;
  }
  const [path, query] = hash.slice(1).split("?");
  const params = new URLSearchParams(query || "");
  const parts = path.split("/").filter(Boolean);
  if (parts.length) importNotice = null;
  // An invite link opened while signed out comes back here after sign-in with
  // the token still waiting; send it to the page that accepts it.
  if (pendingInvite() && parts[0] !== "coach" && !inviteRedirectDone) {
    inviteRedirectDone = true;
    location.hash = "#/coach";
    return;
  }
  try {
    if (parts.length === 0) return await viewDashboard();
    if (parts[0] === "student" && parts[1]) return await routeStudent(parts[1], parts.slice(2), params);
    if (parts[0] === "sample") return await routeSample(parts.slice(1), params);
    if (parts[0] === "coaching") return await viewCoaching();
    if (parts[0] === "profile") return await viewProfile();
    if (parts[0] === "coach") return await viewAcceptInvite();
    if (parts[0] === "track" && parts[1] && parts[2] === "compare") return await viewCompare(parts[1], params);
    if (parts[0] === "track" && parts[1] && parts[2] === "lap-compare") return await viewLapCompare(parts[1], params);
    if (parts[0] === "track" && parts[1] && parts[2] === "leaderboard" && parts[3] && parts[4] === "map")
      return await viewLeaderboardLapMap(parts[1], parts[3]);
    if (parts[0] === "event" && parts[1] && parts[2] === "session" && parts[3] && parts[4] === "map")
      return await viewSessionMap(parts[1], parts[3]);
    if (parts[0] === "track" && parts[1] && parts[2] === "leaderboard" && parts[3])
      return await viewLeaderboardLap(parts[1], parts[3], params);
    if (parts[0] === "track" && parts[1] && parts[2] === "leaderboard") return await viewLeaderboard(parts[1]);
    if (parts[0] === "track" && parts[1]) return await viewTrack(parts[1], params);
    if (parts[0] === "event" && parts[1] && parts[2] === "edit") return await viewEventForm(parts[1]);
    if (parts[0] === "event" && parts[1]) return await viewEvent(parts[1]);
    if (parts[0] === "garage") return await viewGarage();
    if (parts[0] === "vehicle" && parts[1]) return await viewVehicle(parts[1]);
    if (parts[0] === "import" && parts[1] === "history") return await viewImportHistory();
    if (parts[0] === "import") return await viewImport();
    if (parts[0] === "new") return await viewEventForm(null, params.get("track"), params.get("car"));
    if (parts[0] === "year") return await viewYear(params);
    if (parts[0] === "wrapped") return await viewWrapped(parts[1]);
    if (parts[0] === "settings") return await viewSettings(params);
    viewNotFound();
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      viewNotFound();
    } else if (err.message !== "unauthorized") {
      // Anything else retries through one control, as on the phones. Offline
      // with nothing cached is the common case: the sync banner already says
      // the device is offline, and OFFLINE_UNCACHED says what that means here.
      const offline = err instanceof OfflineError;
      const view = shell(`<div class="panel${offline ? " offline-uncached" : ""}">${emptyHtml({
        title: "Couldn't load this",
        body: esc(err.message),
        action: { label: "Try again", id: "load-retry" },
        compact: true,
      })}</div>`);
      view.querySelector("#load-retry").onclick = () => route();
    }
  }
}

// A coach invite link (/coach/<token>, NS-38): keep the token for the accept
// page and take it out of the address bar before anything else runs (see
// COACH_INVITE_KEY for what that does and doesn't keep it out of).
{
  const invite = location.pathname.match(/^\/coach\/([0-9a-f]{64})\/?$/);
  if (invite) {
    try {
      sessionStorage.setItem(COACH_INVITE_KEY, invite[1]);
    } catch {
      // Storage unavailable — the accept page will say there's nothing to accept.
    }
    history.replaceState(null, "", "/#/coach");
  }
}

// Page views are reported per navigation, never per route() — route() also
// re-runs after every edit and on pull-to-refresh. Started only now, with any
// invite token out of the address bar (see js/analytics.js).
initAnalytics();
trackPageView();
window.addEventListener("hashchange", () => trackPageView());

if (ITEM_SHARE_MATCH.length) {
  // One page, no hash routes: nothing to listen for.
  shareItemRoute();
} else if (SHARE_SLUG) {
  window.addEventListener("hashchange", shareRoute);
  shareRoute();
} else {
  window.addEventListener("hashchange", () => {
    showSkeleton();
    route();
  });
  route();
}

// Pull-to-refresh (touch devices): re-run the current route's fetches in
// place — no skeleton, same as the post-edit refreshes. On share pages the
// cached payload is dropped so the pull re-fetches, not just re-renders.
initPullRefresh({
  chevronHtml: ssBars("", "var(--accent-ink)"),
  onRefresh: () => {
    if (ITEM_SHARE_MATCH.length) return shareItemRoute();
    if (SHARE_SLUG) {
      shareData = null;
      return shareRoute();
    }
    return route();
  },
});
