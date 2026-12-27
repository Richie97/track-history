// Cross-language fixtures for ported pure logic (specs: NS-13/NS-14 and on).
//
// Same idea as the golden API captures next door, one level down: the web
// implementation in public/js/ is the reference, so we run it and commit what it
// produced. The Swift and Kotlin ports then assert *identical* output — for lap
// times, identical to the millisecond. Reimplementing the fixture generator in
// each language would only prove the three of them agree with each other.
//
// Deterministic by construction: the inputs are analytic (a circle driven at a
// constant speed), there is no clock and no randomness. Regenerating without a
// change to public/js must produce a byte-identical tree, or `contracts:check`
// is worthless.
//
// Run with: npm run contracts:logic

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  bestLapTrace,
  buildGate,
  deriveLaps,
  gateCrossings,
  KX as geoKX,
  KY as geoKY,
  nearestOnTrace,
  projectTrace,
  speedRuns,
  traceGeoBounds,
  traceOrigin,
  unprojectTrace,
} from "../public/js/import/geo.js";
import { parseTelemetryFile } from "../public/js/import/parse.js";
import {
  DATE_SLACK_DAYS,
  GATE_HALF_WIDTH_M,
  gateFromSf,
  knownLines,
  lineFits,
  CATALOG_LONG_TOLERANCE,
  CATALOG_SHORT_TOLERANCE,
  LENGTH_TOLERANCE,
  OWN_RADIUS_M,
  VENUE_RADIUS_M,
  distanceM,
  eventBodyFor,
  eventForDate,
  groupImports,
  locateTrack,
  otherTrackHere,
  recordingPlace,
  traceLengthM,
} from "../public/js/import/locate.js";
import { lapsFromLaptime } from "../public/js/import/csv.js";
import { applyGate } from "../public/js/import/ui.js";
import { anchorPdrBatch } from "../public/js/import/pdr-laps.js";
import { CHANNEL_NAMES, attachLapChannels } from "../public/js/import/channels.js";
import { TABS as PANEL_TABS, TAB_OF as PANEL_TAB_OF, deltaSeries, lapTimeSeries, matchLapsToChannels } from "../public/js/channel-graphs.js";
import {
  AXIS_MODES,
  DEFAULT_AXIS,
  TIME_TICK_STEPS,
  TIME_TICK_TARGET,
  axisAtGrid,
  axisExtent,
  axisPlaces,
  fmtAxisSeconds,
  fmtAxisValue,
  gridAtAxis,
  lapAxisSeries,
  timeAxisTicks,
} from "../public/js/lap-axis.js";
import * as HR from "../public/js/heart-rate.js";
import { sectorTimes, sessionSectors } from "../public/js/sectors.js";
import { traceIndexAtFraction } from "../public/js/trackmap.js";
import {
  BRAKING_WORD_PCT,
  DEFAULT_SYNC_MODE,
  FOLLOW_RATE_MAX,
  FOLLOW_RATE_MIN,
  RESYNC_MS,
  SYNC_MODES,
  clipTimeAtGrid,
  cornerPlace,
  cornerStops,
  fmtDeltaS,
  fmtGap,
  fmtStageTime,
  followRate,
  gridAtElapsed,
  makeSide,
  matchByFraction,
  needsResync,
  playheadAt,
  playheadText,
  referenceLap,
  scrubRange,
  sideAtClipTime,
  stageSides,
  valueAt,
} from "../public/js/video-sync.js";
import {
  MAX_CLIP_S,
  PLAYBACK_LEAD_S,
  POST_ROLL_S,
  PRE_ROLL_S,
  VIDEO_KINDS,
  EVERY_LAP_KINDS,
  CLIP_SCOPES,
  clipCandidate,
  clipCandidates,
  clipRowTitle,
  everyLapFullText,
  everyLapOfferText,
  offersEveryLap,
  reviewClipBytes,
  reviewClipCount,
  clipFullText,
  clipOffer,
  clipOfferNote,
  clipOfferText,
  clipStorageLine,
  playbackStartMs,
  clipWindow,
  estimateClipBytes,
  fmtClipBytes,
  clipNeedsEncode,
  clipEncodeSize,
  CLIP_VIDEO_BPS,
  CLIP_AUDIO_BPS,
  CLIP_MAX_LONG,
  CLIP_MAX_SHORT,
} from "../public/js/import/clip.js";
import { PROFILE_GROUPS, profileBody, profileSections } from "../public/js/profile.js";
import { inviteExpiryText, lastViewedText, studentLine } from "../public/js/coaching.js";
import * as commentsJs from "../public/js/comments.js";
import {
  activeLimitLabels,
  limitMarkers,
  limitRuns,
  limitSummary,
  sessionLimits,
} from "../public/js/limits.js";
import {
  gearDisagreements,
  gearSegments,
  lapShifts,
  shiftNotes,
  shiftPoints,
} from "../public/js/gears.js";
import {
  gripPoints,
  gripShares,
  latSign,
  peakCombinedG,
  sessionGrip,
} from "../public/js/grip.js";
import {
  cornerAt,
  cornerDirs,
  cornerLabel,
  cornersFromDirs,
  lapCorners,
  lateralSigns,
  sessionCorners,
  sessionDirs,
} from "../public/js/corners.js";
import {
  balanceLabel,
  balancePoints,
  balanceReference,
  balanceSummary,
  balanceTendency,
  cornerBalance,
  estimateSteeringRatio,
  fmtBalance,
  fmtSteeringRatio,
  measuredRatioLine,
  measuredRatioValue,
  median,
  referenceGain,
  sessionBalance,
  steeringFit,
  usableAt,
  yawGain,
  yawSign,
} from "../public/js/balance.js";
import {
  HEALTH_DEFS,
  HEALTH_GROUPS,
  TYRE_CORNERS,
  defFor,
  displayDelta,
  displayValue,
  fuelBurn,
  hasHealthData,
  healthLaps,
  healthStatus,
  healthSummary,
  hotPressures,
  lapValue,
  roundPsi,
  scalarSeries,
  sessionHealth,
  sessionSpread,
  suggestCold,
  tyreSpread,
} from "../public/js/health.js";
import {
  BAND_MAX_ALPHA,
  BAND_MIN_ALPHA,
  BAND_MIN_EVENTS,
  BAND_MIN_SPAN_C,
  ambientMidC,
  ambientText,
  bandAlpha,
  bandLabel,
  cToF,
  conditionsBand,
  elevationText,
  eventAmbient,
  fToC,
  mToFt,
  sessionAmbientC,
  sessionElevationM,
  tempText,
  trackElevationM,
} from "../public/js/conditions.js";
import {
  alignLapPair,
  comparableLaps,
  defaultComparePicks,
  drivenLengthM,
  lapMetrics,
  lengthMismatchRatio,
  resampleChannelLap,
} from "../public/js/compare-laps.js";
import {
  PART_KINDS,
  WEAR_LIMIT_HINTS,
  catalogCarLabel,
  catalogCarName,
  catalogPrefill,
  defaultMeasurementUnit,
  fmtCost,
  fmtHours,
  fmtRemaining,
  matchCatalogCars,
  partKindLabel,
  partOdometerLine,
  partStatus,
  partTitle,
  equipSwapKinds,
  equipSwapsOff,
  isTireKind,
  unmatchedCars,
  vehicleLogbook,
  vehicleOdometerLine,
  vehicleTileLine,
  swapSessionEvent,
  swapSessionChoices,
  defaultSwapChoice,
  eventLastDay,
  wearLimitHint,
} from "../public/js/garage.js";
import {
  DEFAULT_UNITS,
  UNIT_SYSTEMS,
  convSpeedMps,
  fmtAccuracy,
  fmtDist,
  fmtOdometer,
  fmtSpeedKph,
  fmtTemp,
  tempInputSpec,
  tempToDisplay,
  tempToStored,
} from "../public/js/units.js";
import {
  addFix,
  createRecording,
  serializeRecording,
  shouldAutoStop,
  toParsed,
  trimIdle,
} from "../public/js/record/core.js";
import { pickRecordingEvent } from "../public/js/record/remote.js";
import {
  addTimingFix,
  createLiveTiming,
  liveTimingDisplay,
} from "../public/js/record/live-timing.js";
import { DEFAULT_CHECKLIST } from "../public/js/checklist.js";
import { CLEAN_FACTOR, MIN_CONSISTENCY_LAPS, cleanLaps, eventConsistency } from "../public/js/lap-stats.js";
import {
  AXLE_KEYS as SETUP_AXLE_KEYS,
  CORNER_KEYS as SETUP_CORNER_KEYS,
  PART_REFS as SETUP_PART_REFS,
  SETUP_FIELDS,
  diffSetups,
  flatLabel,
  flatUnit,
  flattenSetup,
  fmtSetupValue,
  previousSheet,
  BASELINE_FIELDS, BASELINE_KEYS, CARRY_KEYS, activeBaseline, baselineSheet, carriedInto, carrySetup,
  comparisonSheet, mergeSetup, mirrorSetupWrite, overrideOf, resolveSetups,
  setupFieldFor,
  setupStep,
  setupToDisplay,
  setupToStored,
  setupUnit,
} from "../public/js/garage.js";
import { nextDaySheet, nextTimeNote, pressureLoop, recordHotSheet } from "../public/js/health.js";
import { COST_FIELDS, centsToDollars, dollarsToCents, fmtSpend } from "../public/js/costs.js";
import { fmtDays, fmtGain, posterLines, trackDistance, wrappedCards, wrappedSeason } from "../public/js/wrapped.js";
import { previewSignature } from "../public/js/wrapped-image.js";
import { sessionsToCreate, stagedSummary } from "../public/js/event-form.js";
import {
  BACKOFF_BASE_MS,
  BACKOFF_MAX_MS,
  DropReason,
  MAX_RESTARTS,
  apply as clipApply,
  backoffMs as clipBackoffMs,
  createBody as clipCreateBody,
  newJob as clipNewJob,
  nextAction as clipNextAction,
  partRange as clipPartRange,
  sessionState as clipSessionState,
} from "../public/js/import/clip-upload.js";
import {
  canRecord,
  canUseGarage,
  canUseSetups,
  canViewChannels,
  canViewYearInReview,
  canViewSpend,
  canCompareEvents,
  entitlementSummary,
  canSaveLapVideo,
  canUseAICoach,
  canViewCornerTrends,
  canViewHeartRate,
  FREE_CHANNELS,
  canViewChannel,
  isPro,
  manageUrl,
} from "../public/js/entitlement.js";
import {
  GOOGLE_PERMISSIONS_URL,
  YOUTUBE_CONNECT_TEXT,
  YOUTUBE_DEFAULT_PRIVACY,
  YOUTUBE_DELETE_NOTE,
  YOUTUBE_DISCONNECT_NOTE,
  YOUTUBE_KIDS_TEXT,
  YOUTUBE_LINKS,
  YOUTUBE_OFFLINE,
  YOUTUBE_PRIVACY,
  YOUTUBE_RESULT_TEXT,
  youtubeAccountLine,
  youtubeIsPending,
  youtubeOffer,
  youtubeRequestError,
  youtubeStatusLine,
} from "../public/js/youtube.js";
import {
  LAP_S,
  buildGpmfMp4,
  buildPdrDeltaMp4,
  buildPdrMp4,
  buildPdr25Mp4,
  buildPdrRealMp4,
  buildSmartyCamMov,
  buildTrackPrecisionCsv,
  buildVboText,
  circleTrace,
} from "../test/fixtures/build.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(ROOT, "contracts", "logic");

// The same circular trace test/unit/geo.test.js uses: 3.3 revolutions of a 300 m
// circle at 40 m/s, sampled at 10 Hz. A lap is 47.12 s, so a picked point a
// quarter-turn in is index round(0.25 · 47.12 · 10).
const points = circleTrace();
const lapS = LAP_S();
const pickedIndex = Math.round(0.25 * lapS * 10);

const trace = projectTrace(points);
const gate = buildGate(trace, pickedIndex);
if (!gate) throw new Error("buildGate returned null for the fixture pick");

const fixture = {
  description:
    "Lap geometry reference output from public/js/import/geo.js. The native ports " +
    "(NS-13 iOS, NS-14 Android) must reproduce laps[].timeMs exactly and the " +
    "geometry to within 1e-9. Regenerate with `npm run contracts:logic`.",
  source: "public/js/import/geo.js",
  input: {
    // Decimal degrees, t in seconds — what a recorder or a GPS file yields.
    points: points.map((p) => ({ t: p.t, lat: p.lat, lon: p.lon })),
    pickedIndex,
    lapS,
  },
  expected: {
    // Projection is exercised via the first/last point plus every derived value
    // below, which all depend on the whole projected trace.
    projectedFirst: pick(trace[0]),
    projectedLast: pick(trace[trace.length - 1]),
    gate,
    crossings: gateCrossings(trace, gate),
    laps: deriveLaps(trace, gate),
    bestLapTrace: bestLapTrace(trace, gate),
  },
};

function pick(p) {
  return { t: p.t, x: p.x, y: p.y };
}

// ---------------------------------------------------------------------------
// Recorder core: a synthetic track day, checkpointed exactly as the live
// recorder checkpoints one (public/js/record/core.js). `checkpoint` below is the
// literal string the web app stores under localStorage["recording.pending"], so
// the native ports prove they can read a recording written by another client —
// and then agree on every derived value.

const REC_LAT0 = 36.56;
const REC_LON0 = -79.2;
const REC_KX = 111320 * Math.cos((REC_LAT0 * Math.PI) / 180);
const REC_KY = 110540;

// Mirrors the helper in test/unit/record.test.js: idle in the paddock, 5 laps of
// a 200 m circle at 25 m/s (~50.3 s/lap) at 1 Hz, then idle again.
function syntheticRecording({
  idleBeforeS = 120,
  laps = 5,
  idleAfterS = 120,
  speed = 25,
  startedAtMs = 1750000000000,
} = {}) {
  const rec = createRecording("ev1", startedAtMs);
  const r = 200;
  const lapS = (2 * Math.PI * r) / speed;
  const driveS = Math.round(laps * lapS);
  let t = 0;
  const push = (lat, lon, v) =>
    addFix(rec, { timeMs: startedAtMs + t++ * 1000, lat, lon, speed: v, accuracy: 5 });
  for (let i = 0; i < idleBeforeS; i++) push(REC_LAT0, REC_LON0 - 500 / REC_KX, 0);
  for (let i = 0; i <= driveS; i++) {
    const a = (i * speed) / r;
    push(REC_LAT0 + (r * Math.sin(a)) / REC_KY, REC_LON0 + (r * Math.cos(a)) / REC_KX, speed);
  }
  for (let i = 0; i < idleAfterS; i++) push(REC_LAT0, REC_LON0 - 500 / REC_KX, 0);
  return { rec, lapS, driveS, idleBeforeS };
}

const { rec, lapS: recLapS, driveS, idleBeforeS } = syntheticRecording();
const trimmed = trimIdle(rec.fixes);
const parsed = toParsed(rec);
const drivingEndMs = rec.startedAtMs + (idleBeforeS + driveS) * 1000;
// The same line-pick flow the review panel runs: pick a point mid-drive.
const recTrace = projectTrace(parsed.gps);
const recPickedIndex = Math.floor(recTrace.length / 2);
const recGate = buildGate(recTrace, recPickedIndex);

const recorderFixture = {
  description:
    "A synthetic track day recorded and checkpointed by public/js/record/core.js. " +
    "`checkpoint` is the literal localStorage[\"recording.pending\"] string, so the " +
    "native ports (NS-11 iOS, NS-12 Android) must deserialize it and reproduce every " +
    "expected value below. Deliberately excludes toParsed's date/time, which are " +
    "local-time formatting and so depend on the generating machine's zone. " +
    "Regenerate with `npm run contracts:logic`.",
  source: "public/js/record/core.js",
  input: {
    checkpoint: serializeRecording(rec),
    lapS: recLapS,
    driveS,
    idleBeforeS,
    pickedIndex: recPickedIndex,
    // Wall-clock instants the auto-stop expectations below are evaluated at.
    nowMs: {
      fiveMinutesAfterDriving: drivingEndMs + 5 * 60 * 1000,
      sixteenMinutesAfterDriving: drivingEndMs + 16 * 60 * 1000,
    },
  },
  expected: {
    fixCount: rec.fixes.length,
    firstFix: rec.fixes[0],
    lastFix: rec.fixes[rec.fixes.length - 1],
    trimmedCount: trimmed.length,
    trimmedFirstT: trimmed[0][0],
    trimmedLastT: trimmed[trimmed.length - 1][0],
    autoStopAtFiveMinutes: shouldAutoStop(rec, drivingEndMs + 5 * 60 * 1000),
    autoStopAtSixteenMinutes: shouldAutoStop(rec, drivingEndMs + 16 * 60 * 1000),
    parsed: {
      kind: parsed.kind,
      needsLine: parsed.needsLine,
      startedAtMs: parsed.startedAtMs,
      durationS: parsed.durationS,
      gpsCount: parsed.gps.length,
      firstGps: parsed.gps[0],
      lastGps: parsed.gps[parsed.gps.length - 1],
    },
    // Laps the recording yields once the user picks a start/finish line.
    laps: deriveLaps(recTrace, recGate),
  },
};


// ---------------------------------------------------------------------------
// Live lap timing (public/js/record/live-timing.js): the recorder's on-track
// lap counter and predictive delta. The ports must agree fix-for-fix — a gate
// anchored one fix later, or a delta interpolated differently, shows the
// driver a different number at 130 mph — so the fixture pins the delta after
// every fix, not just the end state.
//
// The input is a synthetic session on a 200 m circle at 5 Hz: a slow lead-in
// below track pace (the disarmed phase), then laps at 25, 25, 20 and 28 m/s —
// a repeat, a slower lap (positive delta), and a new best in progress.

const LT_LAT0 = 36.56;
const LT_LON0 = -79.2;
const LT_KX = 111320 * Math.cos((LT_LAT0 * Math.PI) / 180);
const LT_KY = 110540;
const LT_R = 200;

function liveTimingFixes() {
  const fixes = [];
  let t = 0;
  let a = 0;
  const dt = 1 / 5;
  const push = (v) => {
    fixes.push([
      Math.round(t * 100) / 100,
      Math.round((LT_LAT0 + (LT_R * Math.sin(a)) / LT_KY) * 1e6) / 1e6,
      Math.round((LT_LON0 + (LT_R * Math.cos(a)) / LT_KX) * 1e6) / 1e6,
      v,
      5,
    ]);
    t += dt;
    a += (v * dt) / LT_R;
  };
  // 10 s below ARM_MPS: the gate must not anchor here.
  for (let i = 0; i < 50; i++) push(5);
  for (const v of [25, 25, 20, 28]) {
    const n = Math.round(((2 * Math.PI * LT_R) / v) * 5);
    for (let i = 0; i < n; i++) push(v);
  }
  return fixes;
}

const ltFixes = liveTimingFixes();
const lt = createLiveTiming();
const ltDeltas = [];
for (const f of ltFixes) {
  addTimingFix(lt, f);
  ltDeltas.push(lt.deltaS);
}

const liveTimingFixture = {
  description:
    "Live lap timing reference output from public/js/record/live-timing.js. " +
    "Ports must reproduce the gate to 1e-9, lap times exactly, and every " +
    "per-fix delta to 1e-9 (null included). Regenerate with `npm run contracts:logic`.",
  source: "public/js/record/live-timing.js",
  input: { fixes: ltFixes },
  expected: {
    gate: lt.gate,
    lapCount: lt.lapCount,
    lastLapMs: lt.lastLapMs,
    bestLapMs: lt.bestLapMs,
    // lt.deltaS after every addTimingFix call, in input order.
    deltaAfterEachFix: ltDeltas,
    finalDisplay: liveTimingDisplay(lt, ltFixes[ltFixes.length - 1][0]),
  },
};

// ---------------------------------------------------------------------------
// Lap overlay: matching a session's stored lap rows to its channel entries.
//
// The reference is matchLapsToChannels in public/js/channel-graphs.js. Both
// lists come from the same parsed laps at import time, but laps added by hand
// afterwards have no channel data and duplicate lap times have to pair up in
// order — which is the whole reason this is a greedy in-order match rather than
// a lookup, and the reason it is worth pinning across languages.
const channelLaps = [
  { n: 1, timeMs: 121900 },
  { n: 2, timeMs: 120400 },
  { n: 3, timeMs: 120400 },
];
const sessionLaps = [
  { lap_num: 1, time_ms: 121900 },
  { lap_num: 2, time_ms: 120400 },
  // Same time as lap 2: the pairing must stay one-to-one and in order.
  { lap_num: 3, time_ms: 120400 },
  // Typed in after the import, so no channel entry exists for it.
  { lap_num: 4, time_ms: 119800 },
];

const channelsFixture = {
  description:
    "Lap-to-channel matching reference output from public/js/channel-graphs.js. " +
    "The native ports must reproduce chIdx exactly, -1 included. Regenerate with " +
    "`npm run contracts:logic`.",
  source: "public/js/channel-graphs.js",
  input: { sessionLaps, channelLaps },
  expected: {
    chIdx: matchLapsToChannels(sessionLaps, channelLaps).map((r) => r.chIdx),
  },
};
// ---------------------------------------------------------------------------
// Lap delta: the time-delta trace between two laps on the shared distance grid
// (lapTimeSeries / deltaSeries in public/js/channel-graphs.js). Two things are
// worth pinning: the trapezoidal integration with its walking-pace clamp, and
// the end-scaling to the timed duration — a port that skips the scale still
// draws a plausible chart, it just quietly disagrees with the lap timer.
//
// Speeds are analytic (a sinusoid, rounded to 1 decimal exactly as
// buildLapChannels stores them) and the second lap is slower mid-lap and has a
// slightly shorter grid, so truncation to the overlap is exercised too.
const round1 = (v) => Math.round(v * 10) / 10;
const deltaRefLap = {
  timeMs: 91200,
  speed: Array.from({ length: 90 }, (_, k) => round1(130 + 45 * Math.sin(k / 7))),
};
const deltaSlowLap = {
  timeMs: 93450,
  speed: Array.from({ length: 87 }, (_, k) => round1(126 + 44 * Math.sin(k / 7 + 0.15))),
};
const deltaZeroClampLap = {
  // Two stationary samples at the start: the DELTA_MIN_KPH clamp keeps the
  // cell finite and the end-scale absorbs the error.
  timeMs: 95000,
  speed: [0, 0, ...Array.from({ length: 85 }, (_, k) => round1(120 + 40 * Math.sin(k / 6)))],
};

const lapDeltaFixture = {
  description:
    "Lap-delta reference output from public/js/channel-graphs.js (lapTimeSeries / " +
    "deltaSeries). Ports must reproduce every value to within 1e-9. Regenerate " +
    "with `npm run contracts:logic`.",
  source: "public/js/channel-graphs.js",
  input: {
    dStepM: 20,
    refLap: deltaRefLap,
    slowLap: deltaSlowLap,
    zeroClampLap: deltaZeroClampLap,
  },
  expected: {
    refTimeSeries: lapTimeSeries(deltaRefLap.speed, 20, deltaRefLap.timeMs),
    // Unscaled integration (no timed duration): the raw trapezoid sums.
    refTimeSeriesUnscaled: lapTimeSeries(deltaRefLap.speed, 20, null),
    slowVsRef: deltaSeries(deltaSlowLap, deltaRefLap, 20),
    zeroClampVsRef: deltaSeries(deltaZeroClampLap, deltaRefLap, 20),
  },
};

// ---------------------------------------------------------------------------
// Sectors and the theoretical best lap (#146): public/js/sectors.js. What is
// worth pinning: the fractional-of-own-distance boundaries with their linear
// interpolation of the time series, the round-then-residual rule that makes
// every lap's splits sum exactly to its lap time (a port that rounds all n
// sectors is off by a millisecond and disagrees with the lap timer), and the
// best-per-sector reduction with its earliest-lap tie rule. The laps are the
// delta fixture's, plus a lap with no speed series that must be skipped.
const sectorLaps = [
  deltaRefLap,
  deltaSlowLap,
  deltaZeroClampLap,
  { timeMs: 92000, rpm: Array.from({ length: 90 }, () => 5000) }, // no speed: left out
  { timeMs: 91200, speed: deltaRefLap.speed }, // ties every sector with lap 0: the earlier lap keeps it
];
const sectorChannels = { v: 1, dStepM: 20, laps: sectorLaps.map((l, i) => ({ n: i + 1, ...l })) };
const sectorsFixture = {
  description:
    "Sector-split reference output from public/js/sectors.js (sectorTimes / " +
    "sessionSectors). Ports must reproduce every integer exactly. Regenerate with " +
    "`npm run contracts:logic`.",
  source: "public/js/sectors.js",
  input: { channels: sectorChannels, n: 3, microsectorN: 6 },
  expected: {
    session: sessionSectors(sectorChannels, 3),
    // A finer split of one lap (microsectors), and the degenerate single sector.
    refMicrosectors: sectorTimes(deltaRefLap, 20, 6),
    refSingleSector: sectorTimes(deltaRefLap, 20, 1),
    // An untimed lap falls back to the integrated duration.
    untimedSectors: sectorTimes({ speed: deltaRefLap.speed, timeMs: null }, 20, 3),
    noSpeed: sectorTimes(sectorLaps[3], 20, 3),
  },
};

// ---------------------------------------------------------------------------
// Gear ribbon and shift points (#187): public/js/gears.js. What is worth
// pinning: the run cutting (gear 0 kept as its own run), the shift rule that
// reads rpm at the last sample in the *old* gear and skips a clutch-in blip
// between two gears (3 → 0 → 4 is one shift from 3rd, read before the blip),
// the per-gear min / median / max with its round-the-median rule, the
// disagreement runs with their MIN_DISAGREE_POINTS threshold, and the note
// phrasing — the ports must say the same sentence. Lap A short-shifts out of
// 2nd and lap B takes 3rd to the top, so both notes fire.
const gearLapA = {
  n: 1,
  timeMs: 90000,
  gear: [2, 2, 2, 3, 3, 3, 3, 0, 4, 4, 4, 4, 4, 4, 3, 3, 3, 4, 4, 4],
  rpm: [5000, 6000, 6100, 4500, 5500, 6500, 7100, 7100, 4800, 5200, 5600, 6000, 6300, 6600, 6900, 5000, 6200, 4700, 5100, 5500],
};
const gearLapB = {
  n: 2,
  timeMs: 89000,
  gear: [2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 4, 4, 4], // stays in 3rd where lap A takes 4th
  rpm: [5000, 6000, 6200, 6300, 4700, 5300, 5800, 6200, 6600, 6900, 7100, 7200, 7250, 7300, 7300, 7300, 7300, 4900, 5200, 5600],
};
const gearLapC = { n: 3, timeMs: 91000, gear: [2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3] }; // no rpm: shifts but no rpm figures
const gearLapD = { n: 4, timeMs: 92000, speed: Array.from({ length: 20 }, () => 100) }; // no gear
const gearChannels = { v: 1, dStepM: 20, laps: [gearLapA, gearLapB, gearLapC, gearLapD] };
const gearPoints = shiftPoints(gearChannels);
const gearsFixture = {
  description:
    "Gear ribbon / shift-point reference output from public/js/gears.js " +
    "(gearSegments / lapShifts / shiftPoints / shiftNotes / gearDisagreements). " +
    "Ports must reproduce every integer and every note string exactly. " +
    "Regenerate with `npm run contracts:logic`.",
  source: "public/js/gears.js",
  input: { channels: gearChannels },
  expected: {
    segments: gearChannels.laps.map((l) => gearSegments(l.gear)),
    shifts: gearChannels.laps.map((l) => lapShifts(l)),
    shiftPoints: gearPoints,
    notes: shiftNotes(gearPoints),
    // Only laps with gear and rpm count; a session without any is null.
    noRpm: shiftPoints({ v: 1, dStepM: 20, laps: [gearLapC, gearLapD] }),
    disagreementsAB: gearDisagreements([gearLapA.gear, gearLapB.gear]),
    disagreementsABC: gearDisagreements([gearLapA.gear, gearLapB.gear, gearLapC.gear]),
    // A one-point offset is a shift, not a choice — dropped at the default
    // threshold, kept at 1.
    offsetDefault: gearDisagreements([[2, 2, 3, 3, 3], [2, 2, 2, 3, 3]]),
    offsetMinRun1: gearDisagreements([[2, 2, 3, 3, 3], [2, 2, 2, 3, 3]], 1),
  },
};

// ---------------------------------------------------------------------------
// Where the car is at its limit (#188): public/js/limits.js. What is worth
// pinning: the flag bits and the slip thresholds, the run merging across
// MERGE_GAP_POINTS clear points (an ABS pulse train is one braking zone),
// the per-kind union across laps that counts *places* rather than events,
// the summary sentence, and the distance-fraction placement of a run onto a
// trace whose length differs from the grid's.
const limitLapA = {
  n: 1,
  timeMs: 90000,
  speed: Array.from({ length: 20 }, () => 100),
  flags: [0, 0, 1, 0, 1, 1, 0, 0, 0, 2, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  wheelSlip: [0, 0, 0, -4, -1, 0, 0, 0, 0.5, 6, 7.5, 4.5, 0, 0, 0, 0, 0, 0, 0, 0],
};
const limitLapB = {
  n: 2,
  timeMs: 91000,
  speed: Array.from({ length: 20 }, () => 100),
  flags: [0, 0, 1, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 4], // ABS in a second zone, VSC once; no slip channel
};
const limitLapC = { n: 3, timeMs: 92000, speed: Array.from({ length: 20 }, () => 100) }; // neither channel
const limitChannels = { v: 1, dStepM: 20, laps: [limitLapA, limitLapB, limitLapC] };
// A 190 m straight-line trace at 10 m spacing: half the grid's 380 m, so the
// placement has to scale by fraction rather than by metres.
const limitTrace = Array.from({ length: 20 }, (_, i) => [i * 10, 0, 50]);
const limitsFixture = {
  description:
    "Limit-event reference output from public/js/limits.js (limitRuns / " +
    "sessionLimits / limitSummary / activeLimitLabels / limitMarkers). Ports " +
    "must reproduce every integer and the summary string exactly. Regenerate " +
    "with `npm run contracts:logic`.",
  source: "public/js/limits.js",
  input: { channels: limitChannels, trace: limitTrace },
  expected: {
    runs: limitChannels.laps.map((l) => limitRuns(l)),
    session: sessionLimits(limitChannels),
    summary: limitSummary(limitChannels),
    quietSummary: limitSummary({ v: 1, dStepM: 20, laps: [{ n: 1, flags: Array.from({ length: 20 }, () => 0) }] }),
    noData: limitSummary({ v: 1, dStepM: 20, laps: [limitLapC] }),
    labelsAt: [0, 3, 10].map((k) => activeLimitLabels(limitLapA, k)),
    markers: limitMarkers(limitLapA, 20, limitTrace),
    noTrace: limitMarkers(limitLapA, 20, null),
  },
};

// ---------------------------------------------------------------------------
// The friction circle (#186): public/js/grip.js. What is worth pinning: the
// side derivation (the stored latG is a magnitude, so left/right comes from
// the sign of the steering trace, and a lap without steering is one-sided —
// get that wrong and one port draws half a circle), the two quadrant
// thresholds at their exact boundaries (both are inclusive), the MIN_LOAD_G
// gate that decides the denominator, and the percentile that must *not* be the
// maximum. Lap A trails the brake and feeds the power out of two corners in
// opposite directions; lap B brakes in a straight line and stores no steering;
// lap C carries neither channel and must drop out everywhere.
const gripLapA = {
  n: 1,
  timeMs: 90000,
  latG: [0, 0.3, 0.9, 1.3, 1.5, 1.4, 1.1, 0.7, 0.3, 0, 0.2, 0.8, 1.2, 1.5, 1.5, 1.2, 0.8, 0.4, 0.1, 0],
  longG: [0.4, -1.2, -1, -0.6, -0.2, 0.1, 0.4, 0.6, 0.7, 0.5, -1.4, -0.9, -0.4, 0, 0.3, 0.5, 0.6, 0.6, 0.5, 0.4],
  // first corner left (negative steering), second right
  steering: [0, -5, -20, -60, -90, -80, -60, -30, -10, 0, 5, 25, 70, 95, 90, 60, 30, 10, 2, 0],
};
const gripLapB = {
  n: 2,
  timeMs: 92000,
  latG: [0, 0, 0, 0, 1.4, 1.4, 1.3, 0, 0, 0, 0, 0, 0, 1.5, 1.5, 1.3, 0, 0, 0, 0],
  longG: [0.4, -1.3, -1.3, -1.2, 0, 0, 0, 0.5, 0.6, 0.6, 0.4, -1.4, -1.3, 0, 0, 0, 0.5, 0.6, 0.6, 0.4],
  // no steering: every sample plots on one side, which is a legitimate outcome
};
const gripLapC = { n: 3, timeMs: 93000, speed: Array.from({ length: 20 }, () => 100) };
const gripChannels = { v: 1, dStepM: 20, laps: [gripLapA, gripLapB, gripLapC] };
// Each sample sits exactly on a threshold: k0/k1 count as trail braking (both
// bounds are inclusive), k2 fails the lateral bound, k3 counts as power, k4
// fails the longitudinal bound, and k5 never loads the tire at all.
const gripEdgeLap = {
  n: 1,
  timeMs: 60000,
  latG: [0.25, 0.2, 0.19, 1, 1, 0.2],
  longG: [-0.25, -0.25, -1, 0.2, 0.19, 0.22],
};
// 100 samples at 1 G with one 3 G kerb strike: the arc must stay at 1 G.
const gripSpikeLap = {
  n: 1,
  timeMs: 60000,
  latG: Array.from({ length: 100 }, (_, i) => (i === 42 ? 3 : 1)),
  longG: Array.from({ length: 100 }, () => 0),
};
const gripSpikeChannels = { v: 1, dStepM: 20, laps: [gripSpikeLap] };
const gripFixture = {
  description:
    "Friction-circle reference output from public/js/grip.js (latSign / " +
    "gripPoints / gripShares / peakCombinedG / sessionGrip). Ports must " +
    "reproduce the counts exactly and the doubles to 1e-9. Regenerate with " +
    "`npm run contracts:logic`.",
  source: "public/js/grip.js",
  input: { channels: gripChannels, edgeLap: gripEdgeLap, spikeChannels: gripSpikeChannels },
  expected: {
    // The side derivation, sampled where it matters: straight, left, right,
    // past the end of the trace, and a lap with no steering at all.
    latSignA: [0, 3, 13, 99].map((k) => latSign(gripLapA, k)),
    latSignB: [0, 4, 13].map((k) => latSign(gripLapB, k)),
    points: gripChannels.laps.map((l) => gripPoints(l)),
    shares: gripChannels.laps.map((l) => gripShares(l)),
    edgeShares: gripShares(gripEdgeLap),
    session: sessionGrip(gripChannels),
    peak: peakCombinedG(gripChannels),
    // The percentile is the point: at 0.99 the kerb strike is outside the
    // envelope, at 1 it sets it.
    spikePeak: peakCombinedG(gripSpikeChannels),
    spikeMax: peakCombinedG(gripSpikeChannels, 1),
    noData: sessionGrip({ v: 1, dStepM: 20, laps: [gripLapC] }),
  },
};

// ---------------------------------------------------------------------------
// Corner segmentation (#189): public/js/corners.js. Sectors cut a lap by
// distance; this cuts it by lateral load, and everything per-corner segments
// through it — so a port that disagrees about where T4 is disagrees about
// every reading hung off it. What is worth pinning: the threshold at its exact
// boundary (inclusive, and latG's own sign is never a direction), the merge
// that makes a double apex one corner rather than two, the minimum length that
// drops a kerb strike, the *direction* rule — a change of direction ends a
// corner whatever the gap, read from yaw, else steering, and not at all when a
// lap has neither — and the session rules: any lap's load makes a point a
// corner, in the direction more laps turn (the earliest lap's on a tie), with
// a lap from a recorder of the opposite convention put the same way round
// first and the whole session falling back to magnitude when one lap has no
// direction.
const cornerLatG = [0, 0.1, 0.5, 0.9, 1.0, 0.6, 0.1, 0, 0, 0.7, 0.8, 0.2, 0.9, 0.7, 0.1, 0, 0, 1.4, 0, 0, 0.1, 0, 0, 0];
const cornerLapA = { n: 1, timeMs: 90000, speed: Array.from({ length: 24 }, () => 100), latG: cornerLatG };
// Takes the first corner a point wider and never loads the tire in the double apex.
const cornerLapB = {
  n: 2,
  timeMs: 91000,
  speed: Array.from({ length: 24 }, () => 100),
  latG: cornerLatG.map((g, k) => (k === 1 ? 0.4 : k >= 9 && k <= 13 ? 0.1 : g)),
};
// Carries no latG at all: it must drop out of the session rather than shorten it.
const cornerLapC = { n: 3, timeMs: 92000, speed: Array.from({ length: 24 }, () => 100) };
const cornerChannels = { v: 1, dStepM: 20, laps: [cornerLapA, cornerLapB, cornerLapC] };
// Esses: left at k 1–3, right at k 5–7 with one clear point between, then a
// left double apex at k 11–13 and k 15–17. One corner then one by magnitude;
// three by direction.
const essG = [0, 0.6, 0.8, 0.7, 0.2, 0.7, 0.9, 0.8, 0.1, 0, 0, 0.6, 0.7, 0.6, 0.1, 0.5, 0.6, 0.5, 0, 0, 0];
const essYaw = [1, 5, 6, 5, 1, -5, -6, -5, -1, 1, 1, 4, 4, 4, 1, 4, 4, 4, 1, 1, 1];
const essSpeed = Array.from({ length: 21 }, () => 100);
const essLap = { n: 1, timeMs: 60000, speed: essSpeed, latG: essG, yaw: essYaw };
const essLaps = {
  a: essLap,
  // The same lap again, so a vote has a majority.
  again: { ...essLap, n: 2 },
  // A recorder whose yaw is positive the other way.
  flipped: { n: 3, timeMs: 60000, speed: essSpeed, latG: essG, yaw: essYaw.map((v) => -v) },
  // Still loaded left through k 4 and k 5, where the others have let go or
  // are already turning right.
  late: {
    n: 4,
    timeMs: 60000,
    speed: essSpeed,
    latG: essG.map((g, k) => (k === 4 || k === 5 ? 0.5 : g)),
    yaw: essYaw.map((v, k) => (k === 4 || k === 5 ? 3 : v)),
  },
  // No yaw: the direction comes from steering, here of the opposite sign.
  steered: { n: 5, timeMs: 60000, speed: essSpeed, latG: essG, steering: essYaw.map((v) => v * -3) },
  // Neither: no direction to read.
  bare: { n: 6, timeMs: 60000, speed: essSpeed, latG: essG },
};
const essSession = (...laps) => ({ v: 1, dStepM: 20, laps });
const cornerTurns = [1, 1, 1, -1, 1, 1, 1];
const cornersFixture = {
  description:
    "Corner-segmentation reference output from public/js/corners.js " +
    "(lateralSigns / cornerDirs / cornersFromDirs / lapCorners / sessionDirs / sessionCorners / cornerAt). " +
    "Ports must reproduce the windows exactly and the peaks to 1e-9. " +
    "Regenerate with `npm run contracts:logic`.",
  source: "public/js/corners.js",
  input: {
    channels: cornerChannels,
    latG: [0, 0.34, 0.35, -0.9],
    signs: [1, -1, -1, 1],
    turns: cornerTurns,
    esses: essLaps,
  },
  expected: {
    // The threshold is inclusive and reads |latG|, so a negative is a corner
    // and not a direction; the direction is the sign handed in.
    dirs: cornerDirs([0, 0.34, 0.35, -0.9]),
    signedDirs: cornerDirs([0, 0.34, 0.35, -0.9], [1, -1, -1, 1]),
    // The double apex's one-point dip merges; the single-point kerb strike drops.
    runs: cornersFromDirs(cornerDirs(cornerLatG)),
    // Both options, so a port can't hard-code either bound.
    tightRuns: cornersFromDirs(cornerDirs(cornerLatG), { mergeGap: 0 }),
    shortRuns: cornersFromDirs(cornerDirs(cornerLatG), { mergeGap: 0, minPoints: 2 }),
    strikeRuns: cornersFromDirs(cornerDirs(cornerLatG), { minPoints: 1 }),
    // An opposite flick keeps two same-direction runs apart even inside the
    // merge distance, and still does when it is itself too short to count.
    turnRuns: cornersFromDirs(cornerTurns),
    turnRunsAll: cornersFromDirs(cornerTurns, { minPoints: 1 }),
    // Yaw, then steering, then nothing.
    signs: {
      a: lateralSigns(essLaps.a),
      steered: lateralSigns(essLaps.steered),
      bare: lateralSigns(essLaps.bare),
    },
    lapA: lapCorners(cornerLapA),
    essLap: lapCorners(essLaps.a),
    essSteered: lapCorners(essLaps.steered),
    essBare: lapCorners(essLaps.bare),
    session: sessionCorners(cornerChannels),
    labels: sessionCorners(cornerChannels).map(cornerLabel),
    // Inside a corner, inside the double apex's dip (still that corner), on a
    // straight, and past the end of the lap.
    at: [3, 11, 7, 99].map((k) => cornerAt(sessionCorners(cornerChannels), k)?.n ?? null),
    noData: sessionCorners({ v: 1, dStepM: 20, laps: [cornerLapC] }),
    // [a, flipped]: the second comes back the first's way round. [a, bare]:
    // no direction at all.
    flippedDirs: sessionDirs([essLaps.a, essLaps.flipped]),
    bareDirs: sessionDirs([essLaps.a, essLaps.bare]),
    essFlipped: sessionCorners(essSession(essLaps.a, essLaps.flipped)),
    // Two against one at k 5; then one against one, each way round.
    essVote: sessionCorners(essSession(essLaps.a, essLaps.again, essLaps.late)),
    essTie: sessionCorners(essSession(essLaps.a, essLaps.late)),
    essTieLate: sessionCorners(essSession(essLaps.late, essLaps.a)),
    essMixed: sessionCorners(essSession(essLaps.a, essLaps.bare)),
  },
};

// ---------------------------------------------------------------------------
// Balance — understeer or oversteer (#189): public/js/balance.js. What is
// worth pinning: the alignment sign, which is *measured* rather than assumed
// (a recorder whose yaw opposes its steering must read the same corners the
// same way); the two usability bounds at their exact values (both inclusive)
// and the stationary sample that leaves the scatter entirely; the reference
// gain, which is a median over the session and not a per-lap figure; the
// per-corner reading as Σ delivered ÷ Σ asked-for rather than a mean of
// per-sample ratios (`mixedLap` below reads +46% summed and +100% averaged,
// so a port that averages fails on that one number); the corner a segmenter
// finds but the diagnosis can't read; and the wording, including the point at
// which corners are counted rather than named.
const balK = 0.03;
const balV = 100 / 3.6;
const balSteering = [0, 0, 20, 40, 40, 20, 0, 0, 0, -30, -30, -30, 0, 0, 0];
const balLatG = [0, 0, 0.5, 0.9, 0.9, 0.5, 0, 0, 0, 0.8, 0.8, 0.8, 0, 0, 0];
const balSpeed = Array.from({ length: 15 }, () => 100);
const balYaw = (scaleAt) => balSteering.map((d, k) => balK * balV * d * scaleAt(k));
// A right-hander at k 2–5 and a left-hander at k 9–11. The neutral lap answers
// the steering exactly in both; the pushing lap delivers three quarters of the
// rotation asked for in the left-hander.
const balNeutral = { n: 1, timeMs: 90000, speed: balSpeed, steering: balSteering, latG: balLatG, yaw: balYaw(() => 1) };
const balPushing = {
  n: 2,
  timeMs: 91000,
  speed: balSpeed,
  steering: balSteering,
  latG: balLatG,
  yaw: balYaw((k) => (k >= 9 ? 0.75 : 1)),
};
// Cornering force but no yaw channel: it shapes the corner list and appears in
// none of the readings.
const balNoYaw = { n: 3, timeMs: 92000, speed: balSpeed, steering: balSteering, latG: balLatG };
const balanceChannels = { v: 1, dStepM: 20, laps: [balNeutral, balPushing, balNoYaw] };
// The same lap on a recorder whose yaw convention opposes its steering.
const balFlipped = { v: 1, dStepM: 20, laps: [{ ...balNeutral, yaw: balNeutral.yaw.map((y) => -y) }] };
// k0 sits exactly on the steering bound and k2 exactly on the speed bound —
// both count. k1 is a tenth under, k3 a tenth slow, and k4 is stationary, so it
// has no rotation per metre and leaves the scatter altogether.
const balEdgeLap = {
  n: 1,
  timeMs: 60000,
  speed: [100, 100, 30, 29.9, 0, 100],
  steering: [10, 9.9, 40, 40, 40, 40],
  yaw: [10, 10, 20, 20, 20, 20].map((d, k) => balK * balV * d * (k === 5 ? 1.2 : 1)),
  latG: [0.8, 0.8, 0.8, 0.8, 0.8, 0.8],
};
// One corner taken with two big steering inputs answered exactly and two small
// ones answered three times over — the case that separates summing from
// averaging.
const balMixedLap = {
  n: 1,
  timeMs: 60000,
  speed: Array.from({ length: 6 }, () => 100),
  steering: [0, 40, 40, 12, 12, 0],
  yaw: [0, 40, 40, 36, 36, 0].map((d) => balK * balV * d),
  latG: [0, 0.8, 0.8, 0.8, 0.8, 0],
};
// Lateral load with the wheel straight — a banked straight, say. The segmenter
// finds a corner; the diagnosis has nothing to divide by and drops it.
const balBankedLap = { ...balNeutral, steering: balSteering.map((d, k) => (k >= 9 ? 0 : d)) };
// Eight corners, the odd ones pushing: past three, corners are counted.
const balManySteer = [], balManyLatG = [], balManyYaw = [];
for (let c = 0; c < 8; c++) {
  balManySteer.push(0, 0, 30, 30, 30, 0);
  balManyLatG.push(0, 0, 0.8, 0.8, 0.8, 0);
  const s = c % 2 ? 0.7 : 1;
  balManyYaw.push(0, 0, balK * balV * 30 * s, balK * balV * 30 * s, balK * balV * 30 * s, 0);
}
const balManyLap = {
  n: 1,
  timeMs: 90000,
  speed: Array.from({ length: balManySteer.length }, () => 100),
  steering: balManySteer,
  latG: balManyLatG,
  yaw: balManyYaw,
};
const balFewLap = {
  n: 1,
  timeMs: 90000,
  speed: Array.from({ length: 36 }, () => 100),
  steering: balManySteer.slice(0, 36),
  latG: balManyLatG.slice(0, 36),
  yaw: balManyYaw.slice(0, 36),
};
// The measured steering ratio (#223): `steeringFit` over a lap generated *from*
// the bicycle model — yaw = v·(δ/R) / (L·(1 + K·v²)) — with a known ratio,
// wheelbase and understeer gradient the fit must give back; the same lap on a
// recorder whose yaw opposes its steering; a lap at one speed, which has no
// slope to fit and must be null; one under the sample floor; and a noisy one
// whose r² sits below 1, since a port that gets the residual arithmetic wrong
// still recovers the exact case. Then `estimateSteeringRatio` pooling three
// sessions and a null, and every wording of the measured line.
const fitLap = ({ ratio, wheelbaseM, K, n = 24, kphFrom = 60, kphTo = 175, noise = () => 0 }) => {
  const speed = [], steering = [], yaw = [];
  for (let k = 0; k < n; k++) {
    const kph = kphFrom + ((kphTo - kphFrom) * k) / (n - 1);
    const v = kph / 3.6;
    const deg = (15 + (k % 5) * 10) * (k % 2 ? -1 : 1);
    speed.push(kph);
    steering.push(deg);
    yaw.push((v * (deg / ratio)) / (wheelbaseM * (1 + K * v * v)) + noise(k));
  }
  return { n: 1, timeMs: 100000, speed, steering, yaw };
};
const fitModel = fitLap({ ratio: 16.25, wheelbaseM: 2.71, K: 0.0014 });
const fitFlipped = { ...fitModel, yaw: fitModel.yaw.map((y) => -y) };
const fitFlat = fitLap({ ratio: 16.25, wheelbaseM: 2.71, K: 0.0014, kphFrom: 100, kphTo: 100 });
const fitShort = fitLap({ ratio: 16.25, wheelbaseM: 2.71, K: 0.0014, n: 19 });
const fitNoisy = fitLap({ ratio: 16.25, wheelbaseM: 2.71, K: 0.0014, noise: (k) => (((k * 7) % 5) - 2) * 4 });
const fitLoose = fitLap({ ratio: 12, wheelbaseM: 2.71, K: 0.0005, n: 30, kphFrom: 50, kphTo: 140 });
const fitSessions = {
  model: { v: 1, dStepM: 20, laps: [fitModel] },
  flipped: { v: 1, dStepM: 20, laps: [fitFlipped] },
  flat: { v: 1, dStepM: 20, laps: [fitFlat] },
  short: { v: 1, dStepM: 20, laps: [fitShort] },
  noisy: { v: 1, dStepM: 20, laps: [fitNoisy] },
  loose: { v: 1, dStepM: 20, laps: [fitLoose] },
  twoLaps: { v: 1, dStepM: 20, laps: [fitModel, { ...fitModel, n: 2 }] },
};
const fitOf = Object.fromEntries(Object.entries(fitSessions).map(([k, ch]) => [k, steeringFit(ch)]));
const poolFits = [fitOf.model, fitOf.noisy, null, fitOf.loose];
const poolEstimate = estimateSteeringRatio(poolFits, 2710);
const lineEstimate = { ratio: 15.8321, sessions: 6, r2: 0.96 };
const steeringFixture = {
  sessions: fitSessions,
  poolFits,
  wheelbaseMm: 2710,
  lineEstimate,
  typed: [null, 15.7, 12, 16.25],
};
const steeringExpected = {
  fits: fitOf,
  pooled: poolEstimate,
  pooledOneSession: estimateSteeringRatio([fitOf.model], 2710),
  noWheelbase: estimateSteeringRatio(poolFits, null),
  noFits: estimateSteeringRatio([null], 2710),
  lines: steeringFixture.typed.map((t) => measuredRatioLine(lineEstimate, t)),
  looseLine: measuredRatioLine({ ...lineEstimate, r2: 0.5 }, null),
  looseOffLine: measuredRatioLine({ ...lineEstimate, r2: 0.5 }, 12),
  oneSessionLine: measuredRatioLine({ ...lineEstimate, sessions: 1 }, null),
  noEstimateLine: measuredRatioLine(null, 12),
  value: measuredRatioValue(lineEstimate),
  formatted: [16.25, 15.7, 12, 15.8321].map(fmtSteeringRatio),
};
// The speed-aware reference (`balanceReference`). Two corners *from* the
// bicycle model — a slow one at 80 km/h (k 2–13) and a fast one at 200 km/h
// (k 18–29) — so the car answers its steering in both and both are neutral,
// though it rotates far less per degree at 200 than at 80. Against one gain
// for every speed (`blindReadings`) the fast corner reads understeer and the
// slow one oversteer; a port that drops the (1 + K·v²) term reproduces those
// instead of the session. `pushed` adds a lap that delivers 70% of the
// rotation in the fast corner, which must still be found. The three fallbacks
// to the median with K = 0 are pinned too: no fit (the constant-speed
// `channels` above), a fit under MIN_FIT_R2, and a fit with a negative K.
const refLap = (scaleAt = () => 1) => {
  const speed = [], steering = [], latG = [], yaw = [];
  for (let k = 0; k < 32; k++) {
    const slow = k >= 2 && k <= 13, fast = k >= 18 && k <= 29;
    const kph = fast ? 200 : 80;
    const v = kph / 3.6;
    const deg = slow ? 60 : fast ? -20 : 0;
    speed.push(kph);
    steering.push(deg);
    latG.push(slow || fast ? 0.9 : 0);
    yaw.push(((v * (deg / 16.25)) / (2.71 * (1 + 0.0014 * v * v))) * scaleAt(k));
  }
  return { n: 1, timeMs: 100000, speed, steering, latG, yaw };
};
const refSessions = {
  twoSpeed: { v: 1, dStepM: 20, laps: [refLap()] },
  pushed: { v: 1, dStepM: 20, laps: [refLap(), { ...refLap((k) => (k >= 18 ? 0.7 : 1)), n: 2 }] },
  constantSpeed: balanceChannels,
  poorFit: { v: 1, dStepM: 20, laps: [fitLap({ ratio: 16.25, wheelbaseM: 2.71, K: 0.0014, noise: (k) => (((k * 7) % 5) - 2) * 12 })] },
  negativeGradient: { v: 1, dStepM: 20, laps: [fitLap({ ratio: 16.25, wheelbaseM: 2.71, K: -0.0003, kphTo: 150 })] },
  noData: { v: 1, dStepM: 20, laps: [{ n: 1, timeMs: 1000, speed: [100] }] },
};
const refPushed = balanceReference(refSessions.pushed);
const refTwoSpeedCorners = sessionCorners(refSessions.twoSpeed);
const referenceExpected = {
  references: Object.fromEntries(Object.entries(refSessions).map(([k, ch]) => [k, balanceReference(ch)])),
  twoSpeedSession: sessionBalance(refSessions.twoSpeed),
  twoSpeedSummary: balanceSummary(refSessions.twoSpeed),
  // One gain for every speed — what the reading was before, and must not be.
  blindReadings: refTwoSpeedCorners.map((c) => cornerBalance(refSessions.twoSpeed.laps[0], c, referenceGain(refSessions.twoSpeed))),
  pushedSession: sessionBalance(refSessions.pushed),
  pushedSummary: balanceSummary(refSessions.pushed),
  // The scatter's points with the speed term divided out.
  pushedPoints: balancePoints(refSessions.pushed.laps[1], 1, refPushed.K),
};
const balCorners = sessionCorners(balanceChannels);
// Either side of both wording thresholds, and the two figures the JS rounds.
const balPcts = [0, 7.9, -8, 19.9, -20, 40, -25.4, 12, 3];
const balanceFixture = {
  description:
    "Balance reference output from public/js/balance.js (yawSign / usableAt / " +
    "yawGain / referenceGain / balanceReference / balancePoints / cornerBalance / sessionBalance / " +
    "balanceLabel / fmtBalance / balanceSummary / balanceTendency, plus #223's steeringFit / " +
    "estimateSteeringRatio / measuredRatioLine / measuredRatioValue / " +
    "fmtSteeringRatio under `steering`). Ports must reproduce the " +
    "wording exactly and the doubles to 1e-9. Regenerate with " +
    "`npm run contracts:logic`.",
  source: "public/js/balance.js",
  input: {
    channels: balanceChannels,
    flipped: balFlipped,
    edgeLap: balEdgeLap,
    mixedLap: balMixedLap,
    bankedLap: balBankedLap,
    manyLap: balManyLap,
    fewLap: balFewLap,
    refGain: balK,
    pcts: balPcts,
    steering: steeringFixture,
    reference: { sessions: refSessions },
  },
  expected: {
    // Measured, not assumed: the flipped recorder reads -1 and, once aligned,
    // reports the same balance.
    sign: yawSign(balanceChannels),
    flippedSign: yawSign(balFlipped),
    flippedSummary: balanceSummary(balFlipped),
    // Both bounds inclusive; the stationary sample is absent from the points.
    edgeUsable: balEdgeLap.speed.map((_, k) => usableAt(balEdgeLap, k)),
    edgePoints: balancePoints(balEdgeLap),
    // A gain per usable sample, null elsewhere — and the same gain whatever the
    // corner's direction, since the sign cancels.
    gainsAt: [0, 3, 9].map((k) => yawGain(balNeutral, k)),
    pushingGainsAt: [3, 9].map((k) => yawGain(balPushing, k)),
    refGain: referenceGain(balanceChannels),
    medians: [median([3, 1, 2]), median([4, 1, 3, 2]), median([])],
    points: [balancePoints(balNeutral), balancePoints(balPushing)],
    corners: balCorners,
    // Every readable lap through every corner, at a reference passed in rather
    // than measured, so the reading is pinned independently of the median.
    cornerReadings: balCorners.map((c) => [cornerBalance(balNeutral, c, balK), cornerBalance(balPushing, c, balK)]),
    // Summed, not averaged: +46% here, +100% for a port that means the ratios.
    mixed: cornerBalance(balMixedLap, sessionCorners({ v: 1, dStepM: 20, laps: [balMixedLap] })[0], balK),
    session: sessionBalance(balanceChannels),
    // The segmenter finds two corners on the banked lap; only one can be read.
    banked: sessionBalance({ v: 1, dStepM: 20, laps: [balBankedLap] }).corners.map((c) => c.n),
    labels: balPcts.map(balanceLabel),
    formatted: balPcts.map(fmtBalance),
    summary: balanceSummary(balanceChannels),
    // The stats tile: the same readings as one word and its corners.
    tendency: balanceTendency(balanceChannels),
    neutralTendency: balanceTendency({ v: 1, dStepM: 20, laps: [balNeutral] }),
    manyTendency: balanceTendency({ v: 1, dStepM: 20, laps: [balManyLap] }),
    fewTendency: balanceTendency({ v: 1, dStepM: 20, laps: [balFewLap] }),
    noDataTendency: balanceTendency({ v: 1, dStepM: 20, laps: [{ n: 1, timeMs: 1000, speed: [100] }] }),
    neutralSummary: balanceSummary({ v: 1, dStepM: 20, laps: [balNeutral] }),
    manySummary: balanceSummary({ v: 1, dStepM: 20, laps: [balManyLap] }),
    fewSummary: balanceSummary({ v: 1, dStepM: 20, laps: [balFewLap] }),
    noData: balanceSummary({ v: 1, dStepM: 20, laps: [{ n: 1, timeMs: 1000, speed: [100] }] }),
    // Cornering force, no yaw: nowhere to read a balance from.
    noYaw: sessionBalance({ v: 1, dStepM: 20, laps: [balNoYaw] }),
    steering: steeringExpected,
    reference: referenceExpected,
  },
};

// ---------------------------------------------------------------------------
// Session health (#190): public/js/health.js. What is worth pinning: the
// reduction per column (the importer's own rule — a peak, a minimum, or the
// value at lap end — restated, never re-derived), the one derivation (boost's
// per-lap peak off the gridded trace), both threshold bounds at their exact
// values *and* the floor columns whose hazard is below the line rather than
// above it (a port that spells one `>=` where a `<=` belongs shades the wrong
// half of the session), the cross-corner spread that needs all four corners,
// the fuel median over drops with a refuel skipped, and the wording of the
// stats line in both unit systems — the numbers are stored units, the words
// are not.
const healthFull = {
  n: 1,
  timeMs: 118_000,
  // Everything inside its lines: this lap must contribute no status.
  oilC: 104,
  coolantC: 96,
  transC: 88,
  oilKpa: 340,
  fuelPct: 62,
  battV: 13.8,
  tyreKpaLF: 214,
  tyreKpaRF: 210,
  tyreKpaLR: 206,
  tyreKpaRR: 205,
  tyreCLF: 78,
  tyreCRF: 71,
  tyreCLR: 66,
  tyreCRR: 64,
  // A gridded trace, not a scalar: its per-lap peak is the only figure this
  // module derives.
  boost: [12, 88, 141.5, 96, 33],
};
// Exactly on the lines, which is the case a port gets wrong: oil temp at
// `watch`, oil pressure at `watch`, battery at `over`, fuel at `over`.
const healthEdge = {
  n: 2,
  timeMs: 117_400,
  oilC: 120,
  coolantC: 110,
  oilKpa: 200,
  fuelPct: 10,
  battV: 12.5,
  tyreKpaLF: 231,
  tyreKpaRF: 228,
  tyreKpaLR: 219,
  tyreKpaRR: 214,
  tyreCLF: 96,
  tyreCRF: 84,
  tyreCLR: 71,
  tyreCRR: 70,
  boost: [40, 152, 120],
};
// Past every line, and the session's worst case for each: the extreme is the
// maximum for a peak and the *minimum* for a floor, so a port that takes one
// max for everything reports this lap's oil pressure as fine.
const healthHot = {
  n: 3,
  timeMs: 119_900,
  oilC: 134,
  coolantC: 122,
  transC: 128,
  oilKpa: 110,
  fuelPct: 41,
  battV: 12.2,
  tyreKpaLF: 244,
  tyreKpaRF: 236,
  tyreKpaLR: 225,
  tyreKpaRR: 221,
  tyreCLF: 108,
  tyreCRF: 92,
  tyreCLR: 77,
  tyreCRR: 75,
};
// Three corners and a guess is not a spread, so `tyreSpread` must refuse it.
const healthPartial = { n: 4, timeMs: 120_500, oilC: 118, tyreCLF: 90, tyreCRF: 82, tyreCLR: 70 };
// A hand-entered lap: no health figure at all, so it never reaches the strip.
const healthBare = { n: 5, timeMs: 121_000, speed: [80, 90, 100] };
const healthChannels = {
  v: 1,
  dStepM: 20,
  laps: [healthFull, healthEdge, healthHot, healthPartial, healthBare],
};
// Fuel: one refuel (an increase between laps) that must be skipped rather than
// counted as a negative drop, and enough real drops to clear MIN_FUEL_DROPS.
const fuelLap = (n, fuelPct) => ({ n, timeMs: 118_000, fuelPct });
const healthFuelChannels = {
  v: 1,
  dStepM: 20,
  laps: [fuelLap(1, 80), fuelLap(2, 68), fuelLap(3, 57), fuelLap(4, 95), fuelLap(5, 84)],
};
// Exactly MIN_FUEL_DROPS − 1 drops: one lap's noise is not a burn rate.
const healthOneDropChannels = { v: 1, dStepM: 20, laps: [fuelLap(1, 50), fuelLap(2, 42)] };
// A single lap of fuel left, so the sentence has to read "1 lap", not "1 laps".
const healthLastLapChannels = {
  v: 1,
  dStepM: 20,
  laps: [fuelLap(1, 30), fuelLap(2, 20), fuelLap(3, 10)],
};
const healthFixture = {
  description:
    "Session-health reference output from public/js/health.js (lapValue / " +
    "healthStatus / sessionExtreme / sessionHealth / tyreSpread / sessionSpread / " +
    "fuelBurn / hotPressures / roundPsi / suggestCold / displayValue / " +
    "displayDelta / healthSummary). Values are the stored units (°C, kPa, V, %); " +
    "only the display helpers convert. Ports must reproduce the wording exactly " +
    "and the doubles to 1e-9. Regenerate with `npm run contracts:logic`.",
  source: "public/js/health.js",
  input: {
    channels: healthChannels,
    fuelChannels: healthFuelChannels,
    oneDropChannels: healthOneDropChannels,
    lastLapChannels: healthLastLapChannels,
    // The columns a port must know about, in display order, so a port that
    // drops one or reorders them fails here rather than on a screen.
    defs: HEALTH_DEFS,
    groups: HEALTH_GROUPS,
    corners: TYRE_CORNERS,
    // Values either side of both lines for a peak column (oil temp) and a
    // floor column (oil pressure), plus the exact bounds.
    statusProbes: [
      ["oilC", 119.9],
      ["oilC", 120],
      ["oilC", 129.9],
      ["oilC", 130],
      ["oilKpa", 200.1],
      ["oilKpa", 200],
      ["oilKpa", 120.1],
      ["oilKpa", 120],
      ["tyreCLF", 300],
    ],
    psiProbes: [34.2, 34.25, 34.26, 34.75, -0.3],
    suggestProbes: [
      [31, 36, 34],
      [30, 30, 34],
      [31.4, 36.9, 34],
      [null, 36, 34],
      [31, 36, null],
    ],
  },
  expected: {
    // The importer's rule per column, and the one derived figure.
    lapValues: HEALTH_DEFS.map((d) => [d.key, lapValue(healthFull, d.key), lapValue(healthPartial, d.key)]),
    boostPeak: lapValue(healthFull, "boost"),
    noBoost: lapValue(healthHot, "boost"),
    hasData: healthChannels.laps.map((l) => hasHealthData(l)),
    healthLaps: healthLaps(healthChannels).map((l) => l.chIdx),
    series: scalarSeries(healthChannels, "oilC"),
    statuses: [
      ["oilC", 119.9],
      ["oilC", 120],
      ["oilC", 129.9],
      ["oilC", 130],
      ["oilKpa", 200.1],
      ["oilKpa", 200],
      ["oilKpa", 120.1],
      ["oilKpa", 120],
      ["tyreCLF", 300],
    ].map(([key, v]) => healthStatus(defFor(key), v)),
    // The worst case per column: a max for a peak, a min for a floor.
    session: sessionHealth(healthChannels),
    spreadFull: tyreSpread(healthFull),
    spreadPressures: tyreSpread(healthFull, "tyreKpa"),
    spreadPartial: tyreSpread(healthPartial),
    sessionSpread: sessionSpread(healthChannels),
    fuel: fuelBurn(healthFuelChannels),
    fuelOneDrop: fuelBurn(healthOneDropChannels),
    hot: hotPressures(healthChannels),
    noHot: hotPressures({ v: 1, dStepM: 20, laps: [healthBare] }),
    roundPsi: [34.2, 34.25, 34.26, 34.75, -0.3].map(roundPsi),
    suggestions: [
      [31, 36, 34],
      [30, 30, 34],
      [31.4, 36.9, 34],
      [null, 36, 34],
      [31, 36, null],
    ].map(([c, h, t]) => suggestCold(c, h, t)),
    // Stored units in, both systems out — the numbers are pinned, the locale
    // is not.
    displayMetric: HEALTH_DEFS.map((d) => displayValue(d, 100, "metric")),
    displayUs: HEALTH_DEFS.map((d) => displayValue(d, 100, "us")),
    // A temperature delta scales but must not offset: +10 °C is +18 °F, not 50.
    deltaMetric: [displayDelta(defFor("tyreCLF"), 10, "metric"), displayDelta(defFor("tyreKpaLF"), 13.8, "metric")],
    deltaUs: [displayDelta(defFor("tyreCLF"), 10, "us"), displayDelta(defFor("tyreKpaLF"), 13.8, "us")],
    // Worst first, then the fuel outlook; the plural is a real case.
    summaryMetric: healthSummary(healthChannels, "metric"),
    summaryUs: healthSummary(healthChannels, "us"),
    summaryFuelOnly: healthSummary(healthFuelChannels, "metric"),
    summaryOneLap: healthSummary(healthLastLapChannels, "metric"),
    summaryQuiet: healthSummary({ v: 1, dStepM: 20, laps: [healthFull] }, "metric"),
    summaryNoData: healthSummary({ v: 1, dStepM: 20, laps: [healthBare] }, "metric"),
    noData: sessionHealth({ v: 1, dStepM: 20, laps: [healthBare] }),
  },
};

// ---------------------------------------------------------------------------
// Compare two laps (#165): the pure half of the cross-event lap comparison
// (public/js/compare-laps.js). What is worth pinning: the picker flattening
// (which rides on matchLapsToChannels, so hand-added laps drop out), the
// "current me vs best me" default picks, the linear resample that puts two
// sessions' grids together (exercised at a non-integer ratio), and the
// head-to-head reductions with their inclusive thresholds.

const cmpRound1 = (v) => Math.round(v * 10) / 10;
const cmpSpeed = (len, phase) =>
  Array.from({ length: len }, (_, k) => cmpRound1(120 + 45 * Math.sin(k / 7 + phase)));

const cmpEvents = [
  {
    id: 71,
    start_date: "2026-05-02",
    club: "NASA",
    sessions: [
      {
        id: 401,
        label: "Sat AM",
        laps: [
          { lap_num: 1, time_ms: 92150 },
          { lap_num: 2, time_ms: 90480 },
          // Hand-added after the import: no channel entry, must not be pickable.
          { lap_num: 3, time_ms: 90100 },
        ],
        channels: {
          v: 1,
          dStepM: 20,
          laps: [
            { n: 1, timeMs: 92150, speed: cmpSpeed(90, 0) },
            { n: 2, timeMs: 90480, speed: cmpSpeed(90, 0.1) },
          ],
        },
      },
      // A session with laps but no stored channels contributes nothing.
      { id: 402, label: "Sat PM", laps: [{ lap_num: 1, time_ms: 91000 }], channels: null },
    ],
  },
  {
    id: 72,
    start_date: "2026-07-11",
    club: null,
    sessions: [
      {
        id: 410,
        label: null,
        laps: [
          { lap_num: 1, time_ms: 93400 },
          { lap_num: 2, time_ms: 91020 },
        ],
        // A coarser grid than the May session, so the pair needs resampling.
        channels: {
          v: 1,
          dStepM: 25,
          laps: [
            { n: 1, timeMs: 93400, speed: cmpSpeed(72, 0.2) },
            { n: 2, timeMs: 91020, speed: cmpSpeed(72, 0.3) },
          ],
        },
      },
    ],
  },
];

const cmpRows = comparableLaps(cmpEvents);
const cmpPicks = defaultComparePicks(cmpRows);

// The overall best is also the latest event's best: the fallback case.
// defaultComparePicks reads only date and timeMs, so the rows carry no more.
const cmpFallbackRows = [
  { date: "2026-05-01", timeMs: 95000 },
  { date: "2026-07-01", timeMs: 90000 },
  { date: "2026-07-01", timeMs: 91000 },
];

// A fully-instrumented entry (every channel a PDR import stores) for the
// metrics and resample expectations. Values rounded exactly as
// buildLapChannels would store them.
const cmpFullEntry = {
  n: 2,
  timeMs: 90480,
  speed: cmpSpeed(90, 0),
  rpm: Array.from({ length: 90 }, (_, k) => Math.round(4500 + 1800 * Math.sin(k / 5))),
  latG: Array.from({ length: 90 }, (_, k) => Math.round(1.1 * Math.abs(Math.sin(k / 9)) * 1000) / 1000),
  throttle: Array.from({ length: 90 }, (_, k) => cmpRound1(50 + 50 * Math.sin(k / 4))),
  brake: Array.from({ length: 90 }, (_, k) => cmpRound1(Math.max(0, 80 * Math.sin(k / 3)))),
  steering: Array.from({ length: 90 }, (_, k) => cmpRound1(120 * Math.sin(k / 8))),
};
const cmpSpeedOnlyEntry = { n: 1, timeMs: 93400, speed: cmpSpeed(72, 0.2) };

const cmpPairA = cmpEvents[0].sessions[0].channels.laps[1];
const cmpPairB = cmpEvents[1].sessions[0].channels.laps[1];

const compareLapsFixture = {
  description:
    "Cross-event lap comparison reference output from public/js/compare-laps.js. " +
    "Ports must reproduce the rows and picks exactly, and every resampled or " +
    "reduced value to within 1e-9 (null included). Regenerate with " +
    "`npm run contracts:logic`.",
  source: "public/js/compare-laps.js",
  input: {
    events: cmpEvents,
    fallbackRows: cmpFallbackRows,
    fullEntry: cmpFullEntry,
    speedOnlyEntry: cmpSpeedOnlyEntry,
  },
  expected: {
    comparableLaps: cmpRows,
    defaultComparePicks: cmpPicks,
    defaultPicksFallback: defaultComparePicks(cmpFallbackRows),
    // 25 m → 20 m is a non-integer ratio, so every interior point interpolates.
    resampledTo20: resampleChannelLap(cmpPairB, 25, 20),
    resampledTo50: resampleChannelLap(cmpFullEntry, 20, 50),
    alignedPair: alignLapPair(cmpPairA, 20, cmpPairB, 25),
    drivenLengthA: drivenLengthM(cmpPairA, 20),
    drivenLengthB: drivenLengthM(cmpPairB, 25),
    lengthMismatchRatio: lengthMismatchRatio(cmpPairA, 20, cmpPairB, 25),
    metricsFull: lapMetrics(cmpFullEntry),
    metricsSpeedOnly: lapMetrics(cmpSpeedOnlyEntry),
  },
};

// ---------------------------------------------------------------------------
// Garage: how a server-computed wear estimate is turned into words.
//
// The wear *math* is server-side (src/lib/wear.ts) and arrives pre-computed, so
// there is nothing to port and nothing to pin about it. What the clients do port
// is the reading of it — the due/low/ok thresholds and the "≈2 track days"
// phrasing — and those thresholds are exactly where three implementations would
// drift apart unnoticed: a boundary off by one hour still looks plausible on
// screen. Every case below sits on or beside a threshold for that reason.

const wear = (over = {}) => ({
  hours: 0,
  events: 0,
  cycles: 0,
  expected_hours: null,
  remaining_hours: null,
  pct_used: null,
  source: null,
  wear_per_hour: null,
  last_value: null,
  unit: null,
  ...over,
});

const wearCases = [
  ["no basis for an estimate", wear({ hours: 3.5, events: 2 })],
  ["comfortably in service", wear({ remaining_hours: 9.4, pct_used: 0.3, source: "expected" })],
  // 4h is exactly 2 track days: the low/ok boundary, inclusive on the low side.
  ["exactly at the low threshold", wear({ remaining_hours: 4, pct_used: 0.6, source: "expected" })],
  ["just above the low threshold", wear({ remaining_hours: 4.1, pct_used: 0.6, source: "expected" })],
  ["low, half a day left", wear({ remaining_hours: 1, pct_used: 0.9, source: "measured", wear_per_hour: 0.12 })],
  ["low, one day left", wear({ remaining_hours: 2, pct_used: 0.85, source: "expected" })],
  ["nothing left", wear({ remaining_hours: 0, pct_used: 1, source: "measured", wear_per_hour: 0.2 })],
  // pct_used ≥ 1 makes it due even with hours nominally remaining — a measured
  // fit and a plain expectation can disagree, and the pessimistic one wins.
  ["used up despite remaining hours", wear({ remaining_hours: 1.5, pct_used: 1, source: "expected" })],
  ["overdue", wear({ remaining_hours: -2, pct_used: 1.4, source: "expected" })],
  // Rounds to 2 days, so the noun is plural even though 2 is not 1.
  ["rounds to two track days", wear({ remaining_hours: 4.4, pct_used: 0.5, source: "expected" })],
  // Below 2 days the phrasing keeps half-day precision: 3.4h → ≈1.5 days.
  ["keeps half-day precision", wear({ remaining_hours: 3.4, pct_used: 0.7, source: "expected" })],
  // Exactly one day: the only case that says "track day" singular.
  ["one track day", wear({ remaining_hours: 2, pct_used: 0.8, source: "expected" })],
];

const garageFixture = {
  description:
    "Wear-estimate presentation captured from public/js/garage.js: the due/low/ok " +
    "thresholds and the remaining-life phrasing. The wear math itself is server-side " +
    "(src/lib/wear.ts) and is not ported. Regenerate with `npm run contracts:logic`.",
  source: "public/js/garage.js",
  cases: wearCases.map(([name, w]) => ({
    name,
    wear: w,
    status: partStatus(w),
    remaining: fmtRemaining(w),
  })),
  // fmtHours is used for accrued hours, expected life and remaining life alike,
  // so its rounding shows up in three places on the garage page.
  hours: [null, 0, 0.04, 0.05, 2, 4.25, 4.35, 12.5, 100].map((h) => ({
    input: h,
    output: fmtHours(h),
  })),
  cost: [null, 0, 5, 38900, 38950, 100000].map((c) => ({ input: c, output: fmtCost(c) })),
  kinds: PART_KINDS.map(([kind]) => ({
    kind,
    label: partKindLabel(kind),
    wearLimitHint: WEAR_LIMIT_HINTS[kind] ?? null,
    isTire: isTireKind(kind),
    swapKinds: equipSwapKinds(kind),
  })),
  // The Equipped switch (migration 0029): what equipping a part takes off, said
  // before it happens. The shelf is chosen for the ways a port goes wrong: a
  // full set and a staggered pair both fitted, a retired set that is still
  // `equipped: false`, a spare of the same kind, a part with no `equipped`
  // (cached before 0029 — never swapped), and `other`, which swaps nothing.
  equip: (() => {
    const shelf = [
      { id: 1, kind: "tires", name: "RE-71RS", size: "255/40R17", equipped: true, retired_on: null },
      { id: 2, kind: "tires_front", name: "A7", size: "275/35R18", equipped: true, retired_on: null },
      { id: 3, kind: "tires_rear", name: "A7", size: "315/30R18", equipped: true, retired_on: null },
      { id: 4, kind: "tires", name: "Street", size: null, equipped: false, retired_on: null },
      { id: 5, kind: "tires_rear", name: "Old A7", size: null, equipped: false, retired_on: "2026-05-01" },
      { id: 6, kind: "pads_front", name: "DTC-60", size: null, equipped: true, retired_on: null },
      { id: 7, kind: "pads_front", name: "Street pads", size: null, equipped: false, retired_on: null },
      { id: 8, kind: "other", name: "Wipers", size: null, equipped: true, retired_on: null },
      { id: 9, kind: "pads_rear", name: "Cached", size: null, retired_on: null },
    ];
    const probes = [
      { id: 4, kind: "tires" },
      { id: 2, kind: "tires_front" },
      { id: null, kind: "tires_rear" },
      { id: 7, kind: "pads_front" },
      { id: null, kind: "pads_rear" },
      { id: null, kind: "other" },
    ];
    return {
      parts: shelf,
      cases: probes.map((part) => ({ part, swapsOff: equipSwapsOff(part, shelf).map((p) => p.id) })),
    };
  })(),
  titles: [
    { name: "Hoosier A7", size: "285/30R18" },
    { name: "DTC-60", size: null },
    { name: "DTC-60", size: "" },
  ].map((p) => ({ part: p, title: partTitle(p) })),
  // The car's own odometer beside the hours (#192). Rows chosen for the ways a
  // port goes wrong: a half that rounds up, a reading that needs two group
  // separators, the singular and plural skipped-reading suffix, and null.
  odometer: ["imperial", "metric"].flatMap((units) =>
    [
      null,
      { km: 71130, on: "2026-05-02", readings: 3, other_car: 0 },
      { km: 999.5, on: "2026-05-02", readings: 1, other_car: 1 },
      { km: 1234567, on: "2026-06-30", readings: 12, other_car: 2 },
    ].map((vehicle) => ({ units, vehicle, line: vehicleOdometerLine(vehicle, units) }))
  ),
  partOdometer: ["imperial", "metric"].flatMap((units) =>
    [
      null,
      { km: 0, from: "2026-03-10", to: "2026-03-10", readings: 2 },
      { km: 4.5, from: "2026-03-10", to: "2026-03-10", readings: 2 },
      { km: 1180, from: "2026-03-10", to: "2026-04-20", readings: 3 },
    ].map((part) => ({ units, part, line: partOdometerLine(part, units) }))
  ),
};

// Which event a CarPlay-started recording attaches to (NS-19). The rule is
// deliberately conservative and the two clients must agree on it exactly: the phone
// and the head unit deciding differently would put one drive in two logbook entries.
//
// `localTodayIso` is deliberately absent. It reads the generating machine's local
// calendar date, so a fixture built from it would encode whoever ran the generator
// rather than the behaviour — it is covered by unit tests on each side instead.
const attachEvents = {
  // [id, start_date, days?]
  threeSingleDays: [
    ["a", "2026-07-25", 1],
    ["b", "2026-07-21", 1],
    ["c", "2026-07-01", 1],
  ],
  weekend: [["a", "2026-07-19", 3]],
  gapAroundToday: [
    ["a", "2026-07-20", 1],
    ["b", "2026-07-22", 1],
  ],
  overlapping: [
    ["long", "2026-07-18", 7],
    ["today", "2026-07-21", 1],
  ],
  // The event form steps by 0.5, so half days reach this rule.
  halfDay: [["h", "2026-07-19", 1.5]],
  twoAndAHalf: [["t", "2026-07-19", 2.5]],
  zeroDays: [["z", "2026-07-21", 0]],
  negativeDays: [["n", "2026-07-21", -3]],
  missingDays: [["x", "2026-07-21"]],
  monthEnd: [["m", "2026-07-31", 2]],
  yearEnd: [["y", "2026-12-31", 2]],
  // US spring forward 2026 is Sunday 8 March; fall back is Sunday 1 November.
  springForward: [["s", "2026-03-07", 2]],
  fallBack: [["f", "2026-10-31", 2]],
  empty: [],
};

const toEvent = ([id, start_date, days]) =>
  days === undefined ? { id, start_date } : { id, start_date, days };

const attachCases = [
  ["threeSingleDays", "2026-07-21"],
  ["weekend", "2026-07-19"],
  ["weekend", "2026-07-21"],
  ["weekend", "2026-07-22"],
  ["gapAroundToday", "2026-07-21"],
  ["overlapping", "2026-07-21"],
  ["halfDay", "2026-07-19"],
  ["halfDay", "2026-07-20"],
  ["twoAndAHalf", "2026-07-20"],
  ["twoAndAHalf", "2026-07-21"],
  ["zeroDays", "2026-07-21"],
  ["zeroDays", "2026-07-22"],
  ["negativeDays", "2026-07-21"],
  ["missingDays", "2026-07-21"],
  ["missingDays", "2026-07-22"],
  ["monthEnd", "2026-08-01"],
  ["yearEnd", "2027-01-01"],
  ["springForward", "2026-03-08"],
  ["springForward", "2026-03-09"],
  ["fallBack", "2026-11-01"],
  ["fallBack", "2026-11-02"],
  ["empty", "2026-07-21"],
].map(([set, todayIso]) => {
  const events = attachEvents[set].map(toEvent);
  return {
    events: set,
    todayIso,
    // What the web implementation actually picks. Null means "record unattached".
    expectedId: pickRecordingEvent(events, todayIso)?.id ?? null,
  };
});

const remoteFixture = {
  note:
    "Reference output of pickRecordingEvent in public/js/record/remote.js. " +
    "Regenerate with `npm run contracts:logic`; never hand-edit.",
  events: Object.fromEntries(
    Object.entries(attachEvents).map(([name, rows]) => [name, rows.map(toEvent)])
  ),
  cases: attachCases,
};

// ---------------------------------------------------------------------------
// Video telemetry parsers (NS-30): the MP4s themselves, and what the JS parsers
// make of them.
//
// Unlike every other fixture here, the input is *binary* — the synthetic MP4s
// from test/fixtures/build.mjs are written to contracts/logic/video/ and
// committed, because a Swift or Kotlin reimplementation of the fixture builder
// would only prove the two builders agree. The parsers are what has to agree,
// and a byte-identical file is the only way to ask them the same question.
//
// The PDR decoder in particular is reverse-engineered sign extension and running
// state (see the comment block in public/pdr.js), so what is pinned below is
// deliberately deep: lap times to the millisecond with their `estimated` flags,
// the GPS trace, the session metrics, and every per-lap channel array element by
// element.

const VIDEO_DIR = path.join(OUT_DIR, "video");

// Every sampled coordinate, so a decoder that is subtly off is caught rather
// than averaged away — but not every one of ~1,500 fixes, which would make the
// fixture unreadable. First, last and every 50th.
const GPS_STRIDE = 50;

function sampleGps(gps) {
  if (!gps) return null;
  const idx = new Set([0, gps.length - 1]);
  for (let i = 0; i < gps.length; i += GPS_STRIDE) idx.add(i);
  return [...idx]
    .sort((a, b) => a - b)
    .map((i) => ({ i, t: gps[i].t, lat: gps[i].lat, lon: gps[i].lon, v: gps[i].v ?? null }));
}

const lapOut = (l) => ({
  lapNumber: l.lapNumber ?? null,
  timeMs: l.timeMs,
  estimated: !!l.estimated,
  startT: l.startT ?? null,
  endT: l.endT ?? null,
});

function parsedOut(p) {
  return {
    kind: p.kind,
    date: p.date ?? null,
    time: p.time ?? null,
    durationS: p.durationS,
    needsLine: !!p.needsLine,
    beaconCount: p.beaconCount ?? 0,
    metrics: p.metrics
      ? {
          topSpeedKph: p.metrics.topSpeedKph ?? null,
          maxRpm: p.metrics.maxRpm ?? null,
          maxLatG: p.metrics.maxLatG ?? null,
          maxBrakeG: p.metrics.maxBrakeG ?? null,
          maxBoostKpa: p.metrics.maxBoostKpa ?? null,
          maxOilC: p.metrics.maxOilC ?? null,
        }
      : null,
    sessionMeta: p.sessionMeta
      ? {
          ambientC: p.sessionMeta.ambientC ?? null,
          intakeC: p.sessionMeta.intakeC ?? null,
          elevationM: p.sessionMeta.elevationM ?? null,
          odometerKm: p.sessionMeta.odometerKm ?? null,
        }
      : null,
    gpsCount: p.gps?.length ?? 0,
    gpsSample: sampleGps(p.gps),
    laps: p.laps.map(lapOut),
    lapChannels: p.lapChannels ?? null,
    lapRecovery: p.lapRecovery
      ? {
          lapM: p.lapRecovery.lapM,
          r: p.lapRecovery.r,
          anchored: p.lapRecovery.anchored,
          phaseR: p.lapRecovery.phaseR ?? null,
          lapCount: p.lapRecovery.laps.length,
        }
      : null,
    // The odometer and raw-latitude series feed lap recovery; their extent is
    // enough to catch a decoder that dropped or duplicated samples.
    channels: p.channels
      ? {
          latCount: p.channels.latPts.length,
          odoCount: p.channels.odoPts.length,
          odoFirst: p.channels.odoPts[0] ?? null,
          odoLast: p.channels.odoPts[p.channels.odoPts.length - 1] ?? null,
        }
      : null,
  };
}

// The three revolutions of the reference circle every fixture drives, and the
// beacon times that make three crossings out of them.
const beaconTimes = [30, 30 + lapS, 30 + 2 * lapS];

const videoFixtures = [
  {
    file: "gopro.mp4",
    note: "GoPro GPMF, GPS5 stream at 10 Hz. No lap markers: needs a picked line.",
    bytes: buildGpmfMp4(points),
    pick: true,
  },
  {
    file: "pdr-beacons.mp4",
    note: "PDR, full records only, beacon-timed laps plus a deg*1e7 GPS trace.",
    bytes: buildPdrMp4({ beaconTimes, gpsPoints: points }),
  },
  {
    file: "pdr-delta.mp4",
    note: "PDR in the real-firmware shape: delta framing, channel dictionary, car channels.",
    bytes: buildPdrDeltaMp4({ beaconTimes }),
  },
  {
    file: "pdr-delta-nobeacon.mp4",
    note: "The same delta-encoded firmware shape without beacons — the input the JS decoder unit tests use, so the Swift ones can ask the same question.",
    bytes: buildPdrDeltaMp4(),
    pick: true,
  },
  {
    file: "pdr-nobeacon.mp4",
    note: "PDR with a GPS trace and no beacons: the line picker times the laps.",
    bytes: buildPdrMp4({ beaconTimes: [], gpsPoints: points }),
    pick: true,
  },
  {
    file: "pdr-real-beacons.mp4",
    note: "PDR whose GPS can't be decoded (one longitude fix) but which has beacons — the lap template a batch anchors against.",
    bytes: buildPdrRealMp4({ beaconTimes }),
  },
  {
    file: "pdr25-laps.mp4",
    note: "AliveDrive PDR 2.5 (2025-on GM, the Cadillac Blackwing's recorder): self-describing 'adco' entry, untagged scheduled records at 20/10/5/1 Hz, lap.start/lap.end events, four samples per chunk.",
    bytes: buildPdr25Mp4({ lapCrossings: beaconTimes }),
  },
  {
    file: "pdr25-nolaps.mp4",
    note: "The same PDR 2.5 recording with no lap events (the recorder didn't know the track): the line picker times the laps.",
    bytes: buildPdr25Mp4(),
    pick: true,
  },
  {
    file: "pdr-real-shifted.mp4",
    note: "The same track from a different pit-out angle, no beacons: laps recovered from lat+odometer periodicity, then anchored by the file above.",
    bytes: buildPdrRealMp4({ startAngle: 1.0 }),
  },
];

mkdirSync(VIDEO_DIR, { recursive: true });
const videoCases = [];
for (const f of videoFixtures) {
  writeFileSync(path.join(VIDEO_DIR, f.file), Buffer.from(f.bytes));
  const parsed = await parseTelemetryFile(new File([f.bytes], f.file));
  const entry = { file: f.file, note: f.note, expected: parsedOut(parsed), picked: null };
  if (f.pick) {
    // The same flow the review panel runs: project on the file's own first fix,
    // tap a quarter of a lap in, and let applyGate re-derive laps and channels.
    const pickedIndex = Math.round(0.25 * lapS * 10);
    const state = { results: [{ file: f.file, parsed }], origin: parsed.gps[0], gate: null };
    state.gate = buildGate(projectTrace(parsed.gps, state.origin), pickedIndex);
    applyGate(state);
    entry.picked = {
      pickedIndex,
      gate: state.gate,
      laps: parsed.laps.map(lapOut),
      bestLapTrace: parsed.bestLapTrace,
      traceGeo: parsed.traceGeo ?? null,
      lapChannels: parsed.lapChannels ?? null,
    };
  }
  videoCases.push({ entry, parsed });
}

// Batch pass, exactly as the import flow runs it: a beacon-timed recording of
// the same track re-anchors the recovered laps of a beacon-less one, and the
// per-lap channels follow the moved boundaries.
const batchResults = videoCases.map(({ entry, parsed }) => ({ file: entry.file, parsed }));
anchorPdrBatch(batchResults);
for (const r of batchResults) {
  if (r.parsed?.kind === "pdr" && r.parsed.lapRecovery) attachLapChannels(r.parsed);
}
const anchored = batchResults
  .filter((r) => r.parsed?.lapRecovery)
  .map((r) => ({ file: r.file, expected: parsedOut(r.parsed) }));

// ---------------------------------------------------------------------------
// lap-clips.json — which lap of an imported video gets saved, and the window
// cut around it (NS-45, public/js/import/clip.js). The inputs are written out
// in full (kind, duration, laps, file size), so a port asserts the clip rule
// without running its parsers; the committed video fixtures supply real lap
// shapes — after the line pick and the batch anchor, exactly as a review holds
// them — and the synthetic rows are the ways a port goes wrong.

const clipLapIn = (l) => ({
  timeMs: l.timeMs,
  estimated: !!l.estimated,
  startT: l.startT ?? null,
  endT: l.endT ?? null,
});
const clipInputs = [
  ...videoCases.map(({ entry, parsed }) => ({
    name: entry.file,
    kind: parsed.kind,
    durationS: parsed.durationS,
    fileBytes: videoFixtures.find((f) => f.file === entry.file).bytes.length,
    laps: parsed.laps.map(clipLapIn),
  })),
  {
    name: "a best lap tied on time: the lower lap number wins",
    kind: "pdr",
    durationS: 900,
    fileBytes: 700_000_000,
    laps: [
      { timeMs: 101_500, estimated: false, startT: 100, endT: 201.5 },
      { timeMs: 100_250, estimated: false, startT: 201.5, endT: 301.75 },
      { timeMs: 100_250, estimated: false, startT: 301.75, endT: 402 },
    ],
  },
  {
    name: "pre-roll would start before 0",
    kind: "gopro",
    durationS: 400,
    fileBytes: 1_200_000_000,
    laps: [{ timeMs: 98_400, estimated: true, startT: 1.25, endT: 99.65 }],
  },
  {
    name: "a lap ending within POST_ROLL_S of the file's end",
    kind: "pdr",
    durationS: 250.5,
    fileBytes: 333_333_333,
    laps: [
      { timeMs: 120_000, estimated: false, startT: 10, endT: 130 },
      { timeMs: 119_700, estimated: false, startT: 130.8, endT: 250.5 },
    ],
  },
  {
    name: "a lap at exactly MAX_CLIP_S is inclusive; one over gets no clip",
    kind: "pdr",
    durationS: 1500,
    fileBytes: 900_000_000,
    laps: [
      { timeMs: 600_001, estimated: false, startT: 10, endT: 610.001 },
      { timeMs: 600_000, estimated: false, startT: 700, endT: 1300 },
    ],
  },
  {
    name: "a recovered PDR session: every lap estimated, still a candidate",
    kind: "pdr",
    durationS: 700,
    fileBytes: 650_000_000,
    laps: [
      { timeMs: 99_870, estimated: true, startT: 55.3, endT: 155.17 },
      { timeMs: 99_120, estimated: true, startT: 155.17, endT: 254.29 },
    ],
  },
  {
    name: "the fastest lap has no window; the next best is the candidate",
    kind: "gopro",
    durationS: 500,
    fileBytes: 2_000_000_000,
    laps: [
      { timeMs: 95_000, estimated: false, startT: null, endT: null },
      { timeMs: 96_000, estimated: true, startT: 30, endT: 126 },
      { timeMs: 94_000, estimated: false, startT: 450, endT: 544 },
    ],
  },
  {
    name: "a phone recording has no video",
    kind: "live",
    durationS: 900,
    fileBytes: 0,
    laps: [{ timeMs: 100_000, estimated: false, startT: 10, endT: 110 }],
  },
  {
    name: "a .vbo has no video",
    kind: "vbo",
    durationS: 900,
    fileBytes: 4_000_000,
    laps: [{ timeMs: 100_000, estimated: false, startT: 10, endT: 110 }],
  },
  {
    name: "a Track Precision .csv has no video",
    kind: "trackprecision",
    durationS: 900,
    fileBytes: 4_000_000,
    laps: [{ timeMs: 100_000, estimated: false, startT: 10, endT: 110 }],
  },
  {
    name: "no laps at all (a clip still waiting for a line)",
    kind: "gopro",
    durationS: 600,
    fileBytes: 3_000_000_000,
    laps: [],
  },
];
const clipCases = clipInputs.map((input) => {
  const c = clipCandidate(input);
  return {
    input,
    expected: {
      candidateIndex: c ? c.index : null,
      candidateLapNum: c ? c.lapNum : null,
      window: c ? clipWindow(c.lap, input.durationS) : null,
      // NS-50: what "every" saves from this file alone — every windowed lap of
      // a PDR, the best lap of any other video.
      everyLapNums: clipCandidates(input, "every").map((x) => x.lapNum),
      estimateBytes: c ? estimateClipBytes(c.lap, input.fileBytes, input.durationS) : null,
      // Every lap's own window, so a port's clamping is checked lap by lap.
      windows: input.laps.map((l) => clipWindow(l, input.durationS)),
    },
  };
});

// clipOffer over whole reviews: which items are included, which tier, how
// full the storage is.
const PRO = { tier: "pro", source: "apple", expires_at: 1_800_000_000_000, auto_renew: true };
const FREE = { tier: "free", source: null, expires_at: null, auto_renew: null };
const GiB = 1024 ** 3;
const clipItem = (name, include) => {
  const input = clipInputs.find((i) => i.name === name);
  return { name, include, parsed: { kind: input.kind, durationS: input.durationS, laps: input.laps }, fileBytes: input.fileBytes };
};
const clipOfferCases = [
  { name: "a Pro import with room", items: [["pdr-beacons.mp4", true], ["gopro.mp4", true]], entitlement: PRO, clips: { used_bytes: 0, quota_bytes: 20 * GiB, coach_count: 0 } },
  { name: "the same, free: drawn locked", items: [["pdr-beacons.mp4", true]], entitlement: FREE, clips: { used_bytes: 0, quota_bytes: 20 * GiB, coach_count: 0 } },
  { name: "nothing cached: free", items: [["pdr-beacons.mp4", true]], entitlement: null, clips: null },
  { name: "a phone recording: no row", items: [["a phone recording has no video", true]], entitlement: PRO, clips: null },
  { name: "a .vbo and a .csv: no row", items: [["a .vbo has no video", true], ["a Track Precision .csv has no video", true]], entitlement: PRO, clips: null },
  { name: "the only video unticked: no row", items: [["pdr-beacons.mp4", false], ["a .vbo has no video", true]], entitlement: PRO, clips: null },
  { name: "a clip still waiting for its line: no row yet", items: [["no laps at all (a clip still waiting for a line)", true]], entitlement: PRO, clips: null },
  { name: "full once this review's clips are added", items: [["pre-roll would start before 0", true]], entitlement: PRO, clips: { used_bytes: 20 * GiB - 30_000_000, quota_bytes: 20 * GiB, coach_count: 2 } },
  { name: "exactly at the quota is not over it", items: [["pdr-beacons.mp4", true]], entitlement: PRO, clips: { used_bytes: 20 * GiB, quota_bytes: 20 * GiB + 0, coach_count: 0 }, note: "estimate added" },
  { name: "a cached /me older than the field: never full", items: [["pdr-beacons.mp4", true]], entitlement: PRO, clips: null },
  // NS-50: the every-lap scope over the same reviews.
  { name: "every lap, with room", scope: "every", items: [["pdr-beacons.mp4", true], ["gopro.mp4", true]], entitlement: PRO, clips: { used_bytes: 0, quota_bytes: 50 * GiB, coach_count: 0 } },
  { name: "every lap, free: drawn locked", scope: "every", items: [["pdr-beacons.mp4", true]], entitlement: FREE, clips: null },
  { name: "every lap of a GoPro is its best lap", scope: "every", items: [["gopro.mp4", true]], entitlement: PRO, clips: null },
  { name: "every lap full while the best lap fits", scope: "every", items: [["a best lap tied on time: the lower lap number wins", true]], entitlement: PRO, clips: { used_bytes: 50 * GiB - 120_000_000, quota_bytes: 50 * GiB, coach_count: 0 } },
  { name: "the same review, best lap", scope: "best", items: [["a best lap tied on time: the lower lap number wins", true]], entitlement: PRO, clips: { used_bytes: 50 * GiB - 120_000_000, quota_bytes: 50 * GiB, coach_count: 0 } },
].map((c) => {
  const items = c.items.map(([name, include]) => clipItem(name, include));
  const clips = c.note === "estimate added"
    ? { ...c.clips, quota_bytes: c.clips.used_bytes + estimateClipBytes(clipCandidate(items[0].parsed).lap, items[0].fileBytes, items[0].parsed.durationS) }
    : c.clips;
  const scope = c.scope ?? "best";
  return {
    name: c.name,
    scope,
    items: items.map(({ name, include }) => ({ input: name, include })),
    entitlement: c.entitlement,
    clips,
    expected: clipOffer(items, c.entitlement, clips, scope),
    offersEveryLap: offersEveryLap(items),
    count: { best: reviewClipCount(items, "best"), every: reviewClipCount(items, "every") },
    bytes: { best: reviewClipBytes(items, "best"), every: reviewClipBytes(items, "every") },
  };
});

// Whole byte counts, as the API answers them. 3.25 GiB and 3.35 GiB are the
// toFixed ties: the first is exact in binary and rounds up, the second sits
// just below its decimal and rounds down — a port formatting with %.1f gets
// one of them wrong.
const clipBytesSamples = [0, -5, 1, 512 * 1024, 1024 * 1024, 150_000_000, 1073741823, 1073217536, GiB, Math.round(3.2 * GiB), 3.25 * GiB, Math.round(3.35 * GiB), 20 * GiB, Math.round(20.05 * GiB)];
const lapClipsFixture = {
  description:
    "Best-lap video clips (NS-45) from public/js/import/clip.js: clipCandidate, clipWindow and " +
    "estimateClipBytes over the committed video fixtures and synthetic laps, clipOffer over whole " +
    "reviews, the row's and Settings' wording, and (#430) clipNeedsEncode and clipEncodeSize. Both phones' ports must match it exactly " +
    "(windows to 1e-9). Regenerate with `npm run contracts:logic`; never hand-edit.",
  source: "public/js/import/clip.js",
  PRE_ROLL_S,
  POST_ROLL_S,
  PLAYBACK_LEAD_S,
  MAX_CLIP_S,
  VIDEO_KINDS,
  EVERY_LAP_KINDS,
  CLIP_SCOPES,
  playbackStartMs: [0, 1, 1999, 2000, 2001, 3317, 5000].map((ms) => [ms, playbackStartMs(ms)]),
  cases: clipCases,
  offers: clipOfferCases,
  offerNote: [null, { coach_count: 0 }, { coach_count: 1 }, { coach_count: 3 }].map((c) => [c, clipOfferNote(c)]),
  offerText: [null, 0, 150_000_000, 2 * GiB].map((b) => [b, clipOfferText(b)]),
  fullText: [null, { used_bytes: 20 * GiB, quota_bytes: 20 * GiB, coach_count: 0 }].map((c) => [c, clipFullText(c)]),
  storageLine: [null, { used_bytes: 0, quota_bytes: 20 * GiB, coach_count: 0 }, { used_bytes: Math.round(3.2 * GiB), quota_bytes: 20 * GiB, coach_count: 1 }].map((c) => [c, clipStorageLine(c)]),
  fmtClipBytes: clipBytesSamples.map((b) => [b, fmtClipBytes(b)]),
  everyLapOfferText: [[0, 0], [1, 0], [1, 95_000_000], [14, Math.round(1.3 * GiB)], [65, 6 * GiB]].map(([n, b]) => [n, b, everyLapOfferText(n, b)]),
  everyLapFullText: [null, { used_bytes: 49 * GiB, quota_bytes: 50 * GiB, coach_count: 0 }].map((c) => [c, everyLapFullText(c)]),
  clipRowTitle: [false, true].map((v) => [v, clipRowTitle(v)]),
  // #430: what a clip is encoded to, and when it is cut passthrough instead.
  CLIP_VIDEO_BPS,
  CLIP_AUDIO_BPS,
  CLIP_MAX_LONG,
  CLIP_MAX_SHORT,
  clipNeedsEncode: [
    [1_000_000_000, 1000],
    [387_000_000, 1000],
    [387_000_001, 1000],
    [100_000_000, 1000],
    [null, 1000],
    [1_000_000_000, 0],
    [41_000_000 * 60, 60 * 60],
  ].map(([b, d]) => [b, d, clipNeedsEncode(b, d)]),
  clipEncodeSize: [
    [1280, 720],
    [1920, 1080],
    [3840, 2160],
    [2160, 3840],
    [5312, 2988],
    [4000, 3000],
    [2704, 1520],
    [853, 481],
    [640, 360],
    [0, 720],
    [null, 720],
  ].map(([w, h]) => [w, h, clipEncodeSize(w, h)]),
};

const videoFixture = {
  description:
    "Reference output of the video telemetry parsers (public/pdr.js, " +
    "public/js/import/pdr25.js, gpmf.js, channels.js, pdr-laps.js) over the committed MP4s " +
    "in contracts/logic/video/. The iOS port (NS-30) must reproduce lap times to " +
    "the millisecond, coordinates to 1e-9 and every channel array element for " +
    "element. Regenerate with `npm run contracts:logic`; never hand-edit.",
  source: "public/pdr.js, public/js/import/pdr25.js, public/js/import/gpmf.js, public/js/import/channels.js, public/js/import/pdr-laps.js",
  gpsStride: GPS_STRIDE,
  files: videoCases.map(({ entry }) => entry),
  // What anchorPdrBatch changed once every file in the batch was parsed.
  afterBatchAnchor: anchored,
};

// ---------------------------------------------------------------------------
// Racelogic .vbo parser (public/js/import/vbo.js), on the same terms as the
// video parsers above: the synthetic files are committed under
// contracts/logic/vbo/ and the ports parse those exact bytes. The cases are
// chosen for the ways a port goes wrong — the two [column names] layouts, the
// two [laptiming] endpoint orders, a short line the car drives just past the
// end of (widenGate), a recording started and stopped at the line
// (edgeCrossings), and Track Precision's car channels with a zeroed column,
// a "no reading" tire sentinel and G columns scaled by 1/9.81 — plus the
// 2024 firmware's _PTPA columns in m/s² (accelToG) and a car that stops
// reporting mid-session (carSilent).

const VBO_DIR = path.join(OUT_DIR, "vbo");
const edgeTrimmed = (() => {
  const q = lapS / 4;
  const kept = circleTrace({ revolutions: 4 }).filter((p) => p.t > q + 0.3 && p.t < q + 3 * lapS - 0.3);
  const t0 = kept[0].t;
  return kept.map((p) => ({ ...p, t: p.t - t0 }));
})();
const vboFixtures = [
  {
    file: "vbox-noline.vbo",
    note: "VBOX layout, no [laptiming]: needs a picked line.",
    text: buildVboText(points),
    pick: true,
  },
  {
    file: "vbox-laptiming.vbo",
    note: "VBOX layout with Racelogic's longitude-first [laptiming] line.",
    text: buildVboText(points, { withLapTiming: true }),
  },
  {
    file: "vbox-laptiming-latfirst.vbo",
    note: "The same line written latitude-first, as some exporters do.",
    text: buildVboText(points, { withLapTiming: true, latFirst: true }),
  },
  {
    file: "vbox-shortline.vbo",
    note: "A 14 m line the circle (radius 310 m) passes 3 m beyond the end of: timed only once the gate is widened.",
    text: buildVboText(circleTrace({ radius: 310 }), { withLapTiming: true, lineHalfM: 7 }),
  },
  {
    file: "trackprecision-2026-06-06-09-53-45.vbo",
    note: "Porsche Track Precision layout: one column name per line, car channels, started and stopped just either side of the line.",
    text: buildVboText(edgeTrimmed, { withLapTiming: true, trackPrecision: true }),
  },
  {
    file: "trackprecision-2024-06-08-09-20-29.vbo",
    note: "2024 Track Precision firmware: LatAcc_PTPA in m/s², stored as G.",
    text: buildVboText(points, { withLapTiming: true, trackPrecision: true, accelMs2: true }),
  },
  {
    file: "trackprecision-2026-07-26-14-35-55.vbo",
    note: "The car stops reporting at 60 s (every car column 0) while the GPS carries on: its car channels end there.",
    text: buildVboText(points, { withLapTiming: true, trackPrecision: true, silentAfterS: 60 }),
  },
];

const summarizeSeries = (pts) =>
  pts
    ? { count: pts.length, first: pts[0], last: pts[pts.length - 1], sample: pts.filter((_, i) => i % 100 === 0) }
    : null;

mkdirSync(VBO_DIR, { recursive: true });
const vboCases = [];
for (const f of vboFixtures) {
  writeFileSync(path.join(VBO_DIR, f.file), f.text);
  const parsed = await parseTelemetryFile(new File([f.text], f.file));
  const entry = {
    file: f.file,
    note: f.note,
    expected: {
      ...parsedOut(parsed),
      bestLapTrace: parsed.bestLapTrace ?? null,
      traceGeo: parsed.traceGeo ?? null,
      carChannels: Object.fromEntries(Object.entries(parsed.carChannels ?? {}).map(([k, v]) => [k, summarizeSeries(v)])),
      lapScalarChannels: Object.fromEntries(
        Object.entries(parsed.lapScalarChannels ?? {}).map(([k, v]) => [k, summarizeSeries(v)])
      ),
    },
    picked: null,
  };
  if (f.pick) {
    const pickedIndex = Math.round(0.25 * lapS * 10);
    const state = { results: [{ file: f.file, parsed }], origin: parsed.gps[0], gate: null };
    state.gate = buildGate(projectTrace(parsed.gps, state.origin), pickedIndex);
    applyGate(state);
    entry.picked = {
      pickedIndex,
      gate: state.gate,
      laps: parsed.laps.map(lapOut),
      bestLapTrace: parsed.bestLapTrace,
      traceGeo: parsed.traceGeo ?? null,
      lapChannels: parsed.lapChannels ?? null,
    };
  }
  vboCases.push(entry);
}
const vboFixture = {
  description:
    "Reference output of the Racelogic .vbo parser (public/js/import/vbo.js, then " +
    "channels.js) over the committed files in contracts/logic/vbo/. The iOS and Android " +
    "ports must reproduce lap times to the millisecond, coordinates to 1e-9 and every " +
    "per-lap channel array element for element. Car channel series are summarized " +
    "(count, first, last, every 100th). Regenerate with `npm run contracts:logic`; never hand-edit.",
  source: "public/js/import/vbo.js, public/js/import/channels.js",
  gpsStride: GPS_STRIDE,
  files: vboCases,
};

// ---------------------------------------------------------------------------
// Porsche Track Precision CSV parser (public/js/import/csv.js), on the same
// terms as the .vbo one: the synthetic files are committed under
// contracts/logic/csv/ and the ports parse those exact bytes. The cases are
// the firmware differences a port has to get right — the speed column in m/s
// or km/h (speedToMs against the GPS), accelerations in G or m/s²
// (accelToG), ", " separators, a lap timer that writes 0 at the line, a
// recording stopped just short of the line (the extrapolated last lap), a
// car that stops reporting, and a timer that never runs (the line picker,
// and the UTC timestamp standing in for a name with no date).
//
// lapsFromLaptime is also pinned on its own over small timer tables, since
// its keep/drop rules — a pit stop, a last lap short of EDGE_M or below
// EDGE_PACE — are what the committed files are too regular to reach.

const CSV_DIR = path.join(OUT_DIR, "csv");
const csvTrimmed = (() => {
  const q = lapS / 4;
  const kept = circleTrace({ revolutions: 4 }).filter((p) => p.t > q + 0.3 && p.t < q + 3 * lapS - 0.3);
  const t0 = kept[0].t;
  return { points: kept.map((p) => ({ ...p, t: p.t - t0 })), firstCrossT: q - t0 };
})();
const noTimer = (text) =>
  text
    .split("\n")
    .map((l, i) => (i === 0 || !l ? l : l.replace(/^((?:[^,]*,){8})[^,]*/, "$10")))
    .join("\n");
const csvFixtures = [
  {
    file: "recording-2026-06-06-09-53-45.csv",
    note: "Current firmware: speed in m/s, accelerations in G, three laps from the app's timer.",
    text: buildTrackPrecisionCsv(points),
  },
  {
    file: "recording-2024-06-08-11-21-21.csv",
    note: "2024 firmware: speed in km/h, accelerations in m/s², a timer that writes 0 on the first sample of a lap.",
    text: buildTrackPrecisionCsv(points, { speedUnit: "kmh", accelMs2: true, zeroAtLine: true }),
  },
  {
    file: "recording-2025-07-19-09-47-12.csv",
    note: "', ' separators; started just past the line and stopped 0.3 s short of it: the last lap is extrapolated.",
    text: buildTrackPrecisionCsv(csvTrimmed.points, { spaced: true, firstCrossT: csvTrimmed.firstCrossT }),
  },
  {
    file: "recording-2026-07-26-14-35-55.csv",
    note: "The car stops reporting at 60 s: its car channels end there and later laps carry speed alone.",
    text: buildTrackPrecisionCsv(points, { silentAfterS: 60 }),
  },
  {
    file: "session.csv",
    note: "A timer that never runs: needs a picked line; no date in the name, so the UTC timestamp's.",
    text: noTimer(buildTrackPrecisionCsv(points)),
    pick: true,
  },
];

mkdirSync(CSV_DIR, { recursive: true });
const csvCases = [];
for (const f of csvFixtures) {
  writeFileSync(path.join(CSV_DIR, f.file), f.text);
  const parsed = await parseTelemetryFile(new File([f.text], f.file));
  const entry = {
    file: f.file,
    note: f.note,
    expected: {
      ...parsedOut(parsed),
      bestLapTrace: parsed.bestLapTrace ?? null,
      traceGeo: parsed.traceGeo ?? null,
      carChannels: Object.fromEntries(Object.entries(parsed.carChannels ?? {}).map(([k, v]) => [k, summarizeSeries(v)])),
      lapScalarChannels: Object.fromEntries(
        Object.entries(parsed.lapScalarChannels ?? {}).map(([k, v]) => [k, summarizeSeries(v)])
      ),
    },
    picked: null,
  };
  if (f.pick) {
    const state = { results: [{ file: f.file, parsed }], origin: parsed.gps[0], gate: null };
    state.gate = buildGate(projectTrace(parsed.gps, state.origin), pickedIndex);
    applyGate(state);
    entry.picked = {
      pickedIndex,
      gate: state.gate,
      laps: parsed.laps.map(lapOut),
      bestLapTrace: parsed.bestLapTrace,
      traceGeo: parsed.traceGeo ?? null,
      lapChannels: parsed.lapChannels ?? null,
    };
  }
  csvCases.push(entry);
}

// Timer tables for lapsFromLaptime: 1 Hz samples (the rules don't depend on
// the rate, and the fixture shouldn't carry 10 Hz of them) round an 1800 m
// circuit, each lap at its own steady speed (the unit test's `timer`), or at
// `v`.
const timerRows = (laps, { t0 = 0.05, until = Infinity, v = null } = {}) => {
  const out = [];
  let start = t0;
  for (const len of laps) {
    for (let t = Math.ceil(start); t < start + len && t < until; t++) {
      out.push({ t, lapMs: Math.round((t - start) * 1000), lapM: ((t - start) / len) * 1800, v: v ?? 1800 / len });
    }
    start += len;
  }
  return out;
};
const pitStop = timerRows([40, 45, 46, 1]).map((x) => (x.t >= 60 && x.t < 85.05 ? { ...x, lapMs: 0 } : x));
const zeroAtLine = timerRows([40, 45, 46, 3]).map((x, i, all) =>
  i && x.lapMs < all[i - 1].lapMs ? { ...x, lapMs: 0 } : x
);
const laptimeCases = [
  { name: "three laps and a trailing part-lap", rows: timerRows([40, 45, 46, 20]) },
  { name: "crossings finer than the rows", rows: timerRows([40.013, 45.027, 1]) },
  { name: "a 0 row at each line", rows: zeroAtLine },
  { name: "a pit stop drops the lap it interrupted", rows: pitStop },
  { name: "last lap 0.05 s short at pace: extrapolated", rows: timerRows([40, 45, 46], { until: 131.01 }) },
  { name: "last lap 1.05 s (41 m) short: left untimed", rows: timerRows([40, 45, 46], { until: 130.01 }) },
  {
    name: "last lap reaches the line's distance at pit-lane speed: left untimed",
    rows: [...timerRows([40, 45]), ...timerRows([225], { t0: 85.05, until: 309.5, v: 8 })],
  },
  { name: "the timer never runs", rows: timerRows([40, 45]).map((x) => ({ ...x, lapMs: 0 })) },
].map((c) => ({ ...c, laps: lapsFromLaptime(c.rows).map(lapOut) }));

const csvFixture = {
  description:
    "Reference output of the Porsche Track Precision CSV parser (public/js/import/csv.js, then " +
    "channels.js) over the committed files in contracts/logic/csv/, and of lapsFromLaptime over " +
    "small timer tables. The iOS and Android ports must reproduce lap times to the millisecond, " +
    "coordinates to 1e-9 and every per-lap channel array element for element. Car channel series " +
    "are summarized (count, first, last, every 100th). Regenerate with `npm run contracts:logic`; " +
    "never hand-edit.",
  source: "public/js/import/csv.js, public/js/import/channels.js",
  gpsStride: GPS_STRIDE,
  files: csvCases,
  lapsFromLaptime: laptimeCases,
};

// ---------------------------------------------------------------------------
// AiM SmartyCam parser (NS-55, public/js/import/smartycam.js), on the same
// terms as the other parsers: the synthetic .MOVs are committed under
// contracts/logic/smartycam/ and the ports parse those exact bytes. It has a
// fixture of its own, rather than joining video-parsers.json, so the ports'
// video contract tests — which walk every file listed there — keep passing
// until each port lands. The cases are the format's traps: frames dropped
// inside a lap (the lap is shorter in the file than on the logger's clock),
// stale x1e7 coordinates beside the ECEF fix, NO_VALUE readings, a file that
// starts mid-session, a lap counter that resets, and a car field that isn't
// what it is taken to be.

const SMARTYCAM_DIR = path.join(OUT_DIR, "smartycam");
const smartyCamFixtures = [
  {
    file: "smartycam-laps.mov",
    note:
      "Counter from 0 through four steps: the out-lap is dropped and three laps follow. The second lap " +
      "loses a third of its frames for 12 s, so it is ~4 s shorter in video time than its 47.12 s. " +
      "The x1e7 latitude/longitude trail the ECEF fix; the car fields read NO_VALUE for 4 s.",
    bytes: buildSmartyCamMov(),
  },
  {
    file: "smartycam-midsession.mov",
    note:
      "Starts with the counter at 3 and resets it to 0 at 80 s (a second logger run in one file): two " +
      "laps. The gear field holds values past 8, so that channel is dropped. No XML block: the date " +
      "and time come from the mvhd creation time, in UTC.",
    bytes: buildSmartyCamMov({ startCount: 3, resetAtS: 80, badGear: true, dropped: [], meta: null }),
  },
];

mkdirSync(SMARTYCAM_DIR, { recursive: true });
const smartyCamCases = [];
for (const f of smartyCamFixtures) {
  writeFileSync(path.join(SMARTYCAM_DIR, f.file), Buffer.from(f.bytes));
  const parsed = await parseTelemetryFile(new File([f.bytes], f.file));
  smartyCamCases.push({
    file: f.file,
    note: f.note,
    expected: {
      ...parsedOut(parsed),
      bestLapTrace: parsed.bestLapTrace ?? null,
      traceGeo: parsed.traceGeo ?? null,
      carChannels: Object.fromEntries(Object.entries(parsed.carChannels ?? {}).map(([k, v]) => [k, summarizeSeries(v)])),
    },
  });
}
const smartyCamFixture = {
  description:
    "Reference output of the AiM SmartyCam parser (NS-55: public/js/import/smartycam.js, then " +
    "channels.js) over the committed files in contracts/logic/smartycam/. A port must reproduce lap " +
    "times to the millisecond, lap windows and coordinates to 1e-9 and every per-lap channel array " +
    "element for element. Every time here except a lap's timeMs is VIDEO time (frame / fps). Car " +
    "channel series are summarized (count, first, last, every 100th). Regenerate with " +
    "`npm run contracts:logic`; never hand-edit.",
  source: "public/js/import/smartycam.js, public/js/import/channels.js",
  gpsStride: GPS_STRIDE,
  files: smartyCamCases,
};

// --- event consistency over clean laps (NS-42) -----------------------------
// lap-stats.js's eventConsistency, which every offline mirror calls and the
// server computes in SQL. The cases are the ways a port goes wrong: an out-lap
// and a cool-down, a lap exactly at 107% (inclusive in doubles), two sessions
// judged against their own bests, 3 laps of which 1 is clean, single-lap
// sessions, nothing at all.
const consistencyCases = [
  { name: "out-lap and cool-down", sessions: [[160000, 122000, 121000, 123000, 150000]] },
  { name: "exactly at 107%", sessions: [[100000, 107000, 100000]] },
  { name: "just over 107%", sessions: [[100000, 107001, 100000, 101000]] },
  { name: "two sessions, own bests", sessions: [[120000, 121000], [132000, 133000]] },
  { name: "one clean of three", sessions: [[100000, 110000, 120000]] },
  { name: "single-lap sessions", sessions: [[121000], [121500], [122000]] },
  { name: "single lap beside a full session", sessions: [[90000], [121000, 122000, 123500, 124000]] },
  { name: "identical laps", sessions: [[120000, 120000, 120000]] },
  { name: "no sessions", sessions: [] },
  { name: "empty session", sessions: [[]] },
];
const consistencyFixture = {
  description:
    "eventConsistency from public/js/lap-stats.js (NS-42): the coefficient of variation of an " +
    "event's clean laps — within CLEAN_FACTOR of their own session's best — null under " +
    "MIN_CONSISTENCY_LAPS. Both OfflineMirrors.recomputeDetail ports call LapStats.eventConsistency " +
    "and must match to 1e-12. Regenerate with `npm run contracts:logic`; never hand-edit.",
  source: "public/js/lap-stats.js",
  CLEAN_FACTOR,
  MIN_CONSISTENCY_LAPS,
  cases: consistencyCases.map((c) => ({
    ...c,
    clean: c.sessions.map((laps) => cleanLaps(laps)),
    consistency: eventConsistency(c.sessions),
  })),
};

// ---------------------------------------------------------------------------
// The prep checklist a new event starts from.
//
// Not logic — a list of strings — but it is *product copy carried in two
// clients*, and the web and iOS copies drifting is invisible until someone
// notices their phone offering a different default from their laptop. A user
// who edits the list in Settings gets their own (`users.checklist_template`);
// this is only what they start from.
const checklistFixture = {
  description:
    "The built-in prep checklist from public/js/checklist.js. The iOS port " +
    "(EventDates.DEFAULT_CHECKLIST) must match it item for item, in order. " +
    "Regenerate with `npm run contracts:logic`; never hand-edit.",
  source: "public/js/checklist.js",
  DEFAULT_CHECKLIST,
};

// Season Wrapped (NS-36, public/js/wrapped.js): the dashboard hero's window,
// which cards a season gets, and the poster's words. The numbers themselves
// are the server's (GET /api/wrapped/:year), so only this presentation layer
// is ported — as `WrappedStory` in the Kit and `:core`, under the same names.
// The seasons are chosen for the ways a port goes wrong: the reveal window's
// four edges, half days, a free account (locked cards), a Pro account with one
// card empty, the public share (no `pro` key at all — neither locked nor
// shown), a season whose distance nobody could measure, and a first-year gain.
const wrappedBase = {
  year: 2026,
  years: [2026, 2025],
  through: null,
  name: "Eric",
  totals: { events: 9, track_days: 14, tracks: 6, laps: 1923, hours: 31.5, miles: 4281.4, miles_tracks_counted: 5 },
  most_driven: { track_id: 3, track_name: "Virginia International Raceway (Full)", track_days: 5, laps: 612, best_ms: 120030 },
  improvement: { track_id: 7, track_name: "Summit Point (Main Circuit)", best_before: 94120, best_this_year: 89290, gain_ms: 4830, baseline: "prior_years" },
  fastest: { track_id: 3, track_name: "Virginia International Raceway (Full)", best_ms: 120030, event_id: 41, date: "2026-06-14" },
  new_tracks: [{ track_id: 9, track_name: "Road Atlanta" }],
  hottest: { event_id: 44, track_name: "Virginia International Raceway (Full)", date: "2026-07-19", temp_c: 34.5 },
  pro: null,
};
const wrappedTire = { part_id: 1, vehicle_id: 1, vehicle_name: "Corvette C7", name: "Continental ExtremeContact Force", track_days: 6, hours: 12 };
const { pro: _unusedPro, ...wrappedShared } = wrappedBase;
const wrappedSeasons = [
  { name: "free", data: wrappedBase },
  { name: "pro-both", data: { ...wrappedBase, pro: { tire: wrappedTire, top_speed: { kph: 254.3, track_id: 3, track_name: "Virginia International Raceway (Full)", event_id: 41, date: "2026-06-14" } } } },
  { name: "pro-tire-only", data: { ...wrappedBase, pro: { tire: wrappedTire, top_speed: null } } },
  { name: "pro-empty", data: { ...wrappedBase, pro: { tire: null, top_speed: null } } },
  { name: "shared", data: wrappedShared },
  {
    name: "sparse",
    data: {
      ...wrappedBase,
      name: null,
      totals: { events: 1, track_days: 0.5, tracks: 1, laps: 1, hours: 1, miles: 0, miles_tracks_counted: 0 },
      most_driven: { track_id: 1, track_name: "Home Circuit", track_days: 0.5, laps: 1, best_ms: null },
      improvement: null,
      fastest: null,
      new_tracks: [],
      hottest: null,
    },
  },
  {
    name: "first-year",
    data: {
      ...wrappedBase,
      improvement: { track_id: 2, track_name: "Home Circuit", best_before: 95000, best_this_year: 92000, gain_ms: 3000, baseline: "first_event" },
    },
  },
];
const wrappedFixture = {
  description:
    "Season Wrapped's presentation rules from public/js/wrapped.js: the dashboard hero's window " +
    "(wrappedSeason), the card list with its skip and locked rules (wrappedCards — `locked` only on " +
    "the two Pro cards when `pro` is null, and no Pro card at all when the key is absent), and the " +
    "poster's words (posterLines) in both unit systems, owner and shared, plus the link preview's " +
    "lines and its skip-the-upload signature (previewSignature, public/js/wrapped-image.js). Both native ports " +
    "(WrappedStory) assert equality with it. Regenerate with `npm run contracts:logic`; never hand-edit.",
  source: "public/js/wrapped.js",
  season: [
    "2026-01-01", "2026-01-31", "2026-02-01", "2026-06-15", "2026-10-31", "2026-11-01", "2026-12-31", "2027-01-15",
  ].map((today) => ({ today, expected: wrappedSeason(today) })),
  seasons: wrappedSeasons.map(({ name, data }) => ({
    name,
    data,
    cards: wrappedCards(data),
    poster: {
      imperial: posterLines(data, "imperial"),
      metric: posterLines(data, "metric"),
      shared: posterLines(data, "imperial", { share: true }),
    },
    // The share link's preview image (#155): the lines it draws — the public
    // poster, so never the Pro tire row — and the string an upload is skipped on.
    preview: {
      lines: posterLines({ ...data, pro: null }, "imperial", { share: true }),
      signature: { imperial: previewSignature(data, "imperial"), metric: previewSignature(data, "metric") },
    },
  })),
  format: {
    fmtDays: [14, 2.5, 0.5, 1].map((d) => ({ d, expected: fmtDays(d) })),
    fmtGain: [4830, 500, 12345, 10].map((ms) => ({ ms, expected: fmtGain(ms) })),
    trackDistance: [0, 21.4, 4281.4, 999.5].flatMap((miles) =>
      ["imperial", "metric"].map((units) => ({ miles, units, expected: trackDistance(miles, units) }))
    ),
  },
};

// The New Event form's "Add laps" section (public/js/event-form.js): which
// sessions a new event is created with, in which order, and how a staged one
// is summarised. Small, but it is the rule all three forms post by — staged
// imports first, then the hand-typed session, dropped when no lap parses —
// and a port that posts the typed one first reorders the logbook.
const eventFormCases = [
  {
    name: "ordered",
    staged: [
      { label: "PDR 09:15:00", notes: "Imported from a.mp4", laps: [121240, 120100] },
      { label: "GoPro 10:30:00", notes: "Imported from b.mp4", laps: [119900] },
    ],
    hand: { label: " Day 1 — Session 3 ", laps: "2:03.55\n2:01.24", notes: "traffic" },
  },
  { name: "emptyHand", staged: [], hand: { label: "Only a label", laps: "nonsense", notes: "" } },
  { name: "blankToNull", staged: [], hand: { label: "  ", laps: "121.24", notes: "  " } },
  { name: "noHand", staged: [{ label: "PDR 09:15:00", notes: null, laps: [121240] }], hand: null },
];
const eventFormFixture = {
  description:
    "sessionsToCreate / stagedSummary from public/js/event-form.js. Both ports " +
    "(EventFormSessions in the Kit and :core) must agree case for case. " +
    "Regenerate with `npm run contracts:logic`; never hand-edit.",
  source: "public/js/event-form.js",
  cases: eventFormCases.map((c) => ({ ...c, expected: sessionsToCreate(c.staged, c.hand) })),
  summaries: [[121240, 120100, 125000], [121240], []].map((laps) => ({ laps, expected: stagedSummary({ laps }) })),
};

// ---------------------------------------------------------------------------
// entitlement predicates (NS-32): the `entitlement` object on GET /api/me → every
// client-side tier decision. Both ports must agree with public/js/entitlement.js
// case for case, including that a stale-but-pro cached answer still records.
// ---------------------------------------------------------------------------

const FIXED_EXPIRY = 1_800_000_000_000;
const entitlementCases = [
  { name: "free, never subscribed", entitlement: { tier: "free", source: null, expires_at: null, auto_renew: null } },
  { name: "nothing cached (signed out / never fetched)", entitlement: null },
  { name: "pro via apple, renewing", entitlement: { tier: "pro", source: "apple", expires_at: FIXED_EXPIRY, auto_renew: true } },
  { name: "pro via google, cancelled but paid up", entitlement: { tier: "pro", source: "google", expires_at: FIXED_EXPIRY, auto_renew: false } },
  { name: "pro via apple, auto_renew unknown", entitlement: { tier: "pro", source: "apple", expires_at: FIXED_EXPIRY, auto_renew: null } },
  { name: "legacy (paid app)", entitlement: { tier: "pro", source: "legacy", expires_at: null, auto_renew: null } },
  { name: "lapsed apple subscriber", entitlement: { tier: "free", source: "apple", expires_at: 1_700_000_000_000, auto_renew: false } },
  { name: "lapsed google subscriber", entitlement: { tier: "free", source: "google", expires_at: 1_700_000_000_000, auto_renew: false } },
  { name: "stale cached pro — expires_at already past on the client's clock", entitlement: { tier: "pro", source: "apple", expires_at: 1, auto_renew: true } },
  // A web subscription as a phone sees it (NS-49 rule 4): the server withholds
  // `source: "stripe"` from a bearer token, since both ports' Source enums are
  // closed, and keeps tier, expiry and renewal. So it reads "Pro · renews …"
  // with nothing to manage. There is deliberately no `source: "stripe"` case:
  // the ports could not decode it, and they never receive one.
  { name: "pro, source withheld (a web subscription, as the phones see it)", entitlement: { tier: "pro", source: null, expires_at: FIXED_EXPIRY, auto_renew: true } },
].map((c) => ({
  ...c,
  expected: {
    isPro: isPro(c.entitlement),
    canRecord: canRecord(c.entitlement),
    canViewChannels: canViewChannels(c.entitlement),
    // Per channel (#264): the free three are true for everyone, the rest
    // follow the tier. Keyed by every gridded channel name the importer writes.
    canViewChannel: Object.fromEntries(CHANNEL_NAMES.map(([k]) => [k, canViewChannel(c.entitlement, k)])),
    canUseGarage: canUseGarage(c.entitlement),
    canUseSetups: canUseSetups(c.entitlement),
    canViewYearInReview: canViewYearInReview(c.entitlement),
    canViewSpend: canViewSpend(c.entitlement),
    canCompareEvents: canCompareEvents(c.entitlement),
    canSaveLapVideo: canSaveLapVideo(c.entitlement),
    canUseAICoach: canUseAICoach(c.entitlement),
    canViewCornerTrends: canViewCornerTrends(c.entitlement),
    canViewHeartRate: canViewHeartRate(c.entitlement),
    manageUrl: manageUrl(c.entitlement),
    // The date text is locale work; the fixture pins the shape around it.
    summary: entitlementSummary(c.entitlement, (ms) => `<${ms}>`),
  },
}));

const entitlementFixture = {
  description:
    "Tier predicates from public/js/entitlement.js over the `entitlement` object GET /api/me " +
    "returns. Ports (Entitlement in the iOS Kit and Android :core) must match every expected " +
    "value; the summary's date is rendered as <ms> so the ports pin the wording without a locale. " +
    "Regenerate with `npm run contracts:logic`; never hand-edit.",
  source: "public/js/entitlement.js",
  freeChannels: [...FREE_CHANNELS],
  cases: entitlementCases,
};

// --- session conditions (#191) ----------------------------------------------
// The band behind the progress chart, the per-session chip and the track's
// elevation line, over events shaped like the rows GET /api/events returns.
const condEvent = (o = {}) => ({
  ambient_lo_c: null,
  ambient_hi_c: null,
  elevation_m: null,
  temp_f: null,
  ...o,
});
// Oldest to newest, the order the chart plots: a cool recorded day, a day that
// warmed up 12 °C between sessions (so a port that shades by `lo` or by `hi`
// instead of the midpoint lands somewhere else), a day with only a typed
// temperature — most logbooks have no telemetry and must still get a band — an
// event with nothing known at all, which must produce a *null* cell rather than
// the coolest shade, and the hottest day of the set.
const condEvents = [
  condEvent({ ambient_lo_c: 10, ambient_hi_c: 10, elevation_m: 38 }),
  condEvent({ ambient_lo_c: 14, ambient_hi_c: 26, elevation_m: 41.4 }),
  condEvent({ temp_f: 86 }),
  condEvent({}),
  condEvent({ ambient_lo_c: 31.8, ambient_hi_c: 31.8, elevation_m: 39 }),
];
// Exactly BAND_MIN_SPAN_C apart, and a hair under it: the bound is inclusive,
// so a port that spells one `<` for a `<=` draws a band on the wrong one.
const condSpanAtLimit = [condEvent({ ambient_lo_c: 10, ambient_hi_c: 10 }), condEvent({ ambient_lo_c: 10 + BAND_MIN_SPAN_C, ambient_hi_c: 10 + BAND_MIN_SPAN_C })];
const condSpanUnder = [condEvent({ ambient_lo_c: 10, ambient_hi_c: 10 }), condEvent({ ambient_lo_c: 12.9, ambient_hi_c: 12.9 })];
// One known event is not a comparison; an empty list is not a chart.
const condOneKnown = [condEvent({ ambient_lo_c: 10, ambient_hi_c: 30 }), condEvent({})];
// A recorded column, a blob-only fallback (a response cached before migration
// 0020, or a free account whose `channels` survived locally), and a session
// with neither — hand-entered or GPS-recorded.
const condSessions = [
  { ambient_c: 18.5, elevation_m: 38, channels: { meta: { ambientC: 99, elevationM: 99 } } },
  { ambient_c: null, elevation_m: null, channels: { meta: { ambientC: 24, elevationM: 12 } } },
  { ambient_c: null, elevation_m: null, channels: null },
  {},
];
// Rounding probes. The negative halves are the port trap: JavaScript's
// Math.round is half-*up* (-12.5 → -12), while Swift's `rounded()` and any
// "away from zero" rule give -13. A port must round toward +infinity on a tie.
const condTempProbes = [21.4, 21.8, 0, -0.5, -12.5, -17.5, 31.8];
const condElevProbes = [41.4, 0.5, 12];

const conditionsFixture = {
  description:
    "Session-conditions reference output from public/js/conditions.js " +
    "(sessionAmbientC / sessionElevationM / eventAmbient / ambientMidC / trackElevationM / " +
    "tempText / ambientText / elevationText / conditionsBand / bandAlpha / bandLabel). " +
    "Temperatures are °C and elevations metres in; only the text helpers convert, so the " +
    "numbers are pinned and the locale is not. Ports (SessionConditions in the iOS Kit and " +
    "Android :core — the plain name is taken by the dry/damp/wet enum) must reproduce the " +
    "wording exactly and the doubles to 1e-9. Regenerate with `npm run contracts:logic`.",
  source: "public/js/conditions.js",
  input: {
    events: condEvents,
    spanAtLimit: condSpanAtLimit,
    spanUnder: condSpanUnder,
    oneKnown: condOneKnown,
    sessions: condSessions,
    tempProbes: condTempProbes,
    elevProbes: condElevProbes,
    alphaProbes: [-1, 0, 0.5, 1, 2],
    constants: {
      BAND_MIN_EVENTS,
      BAND_MIN_SPAN_C,
      BAND_MIN_ALPHA,
      BAND_MAX_ALPHA,
    },
  },
  expected: {
    convert: { cToF: [cToF(0), cToF(21.4), cToF(-40)], fToC: [fToC(32), fToC(86), fToC(-40)], mToFt: [mToFt(41.4), mToFt(1)] },
    sessionAmbientC: condSessions.map((x) => sessionAmbientC(x)),
    sessionElevationM: condSessions.map((x) => sessionElevationM(x)),
    eventAmbient: condEvents.map((e) => eventAmbient(e)),
    // A range handed over the wrong way round is ordered, not trusted.
    reversedRange: eventAmbient(condEvent({ ambient_lo_c: 30, ambient_hi_c: 12 })),
    ambientMidC: condEvents.map((e) => ambientMidC(eventAmbient(e))),
    trackElevationM: [trackElevationM(condEvents), trackElevationM([condEvent({}), condEvent({})]), trackElevationM([])],
    tempTextMetric: condTempProbes.map((c) => tempText(c, "metric")),
    tempTextUs: condTempProbes.map((c) => tempText(c, "us")),
    // The last case is the collapse: 21.4–21.8 °C is 70.5–71.2 °F, one number.
    ambientText: [
      ambientText(eventAmbient(condEvents[1]), "us"),
      ambientText(eventAmbient(condEvents[1]), "metric"),
      ambientText(eventAmbient(condEvents[2]), "us"),
      ambientText(null, "us"),
      ambientText({ loC: 21.4, hiC: 21.8 }, "us"),
    ],
    elevationTextMetric: condElevProbes.map((m) => elevationText(m, "metric")),
    elevationTextUs: condElevProbes.map((m) => elevationText(m, "us")),
    noElevationText: elevationText(null, "us"),
    band: conditionsBand(condEvents),
    bandAtLimit: conditionsBand(condSpanAtLimit),
    bandUnder: conditionsBand(condSpanUnder),
    bandOneKnown: conditionsBand(condOneKnown),
    bandEmpty: conditionsBand([]),
    bandAlpha: [-1, 0, 0.5, 1, 2].map(bandAlpha),
    bandLabel: [bandLabel(conditionsBand(condEvents), "us"), bandLabel(conditionsBand(condEvents), "metric"), bandLabel(null, "us")],
  },
};

// ---------------------------------------------------------------------------
// Placing a driven-distance fraction on a stored trace (NS-34 ticket 3):
// public/js/trackmap.js `traceIndexAtFraction`. This is the mapping behind
// "which corner is this dot" — the friction circle and balance scatter hand
// over a fraction of the lap, and the map rings the point that far along the
// racing line. What is worth pinning is that the walk is along *cumulative
// chord length*, not sample index: a trace is denser where the car was slower,
// so the two answers differ by whole corners on any real lap. The clamping at
// both ends and the degenerate cases (a single point, a stationary trace whose
// total length is zero) are the rest of the contract.
const traceRing = [
  [0, 0, 30],
  [100, 0, 30],
  // A dense, slow section: five samples covering the same 100m as one above.
  [120, 0, 12],
  [140, 0, 12],
  [160, 0, 12],
  [180, 0, 12],
  [200, 0, 12],
  [200, 100, 25],
  [0, 100, 25],
  [0, 0, 30],
];
const trackmapFixture = {
  description:
    "Reference output from public/js/trackmap.js `traceIndexAtFraction` — the " +
    "fraction-to-trace-point mapping the friction circle's hover uses to ring a " +
    "corner on the map. Ports must reproduce every index exactly. Regenerate " +
    "with `npm run contracts:logic`.",
  source: "public/js/trackmap.js",
  input: { trace: traceRing },
  expected: {
    // Across the lap, including both ends and the out-of-range clamp.
    atFraction: [-0.5, 0, 0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9, 1, 1.5].map((f) => ({
      frac: f,
      idx: traceIndexAtFraction(traceRing, f),
    })),
    // Degenerate traces answer null rather than 0 — there is no point to ring.
    tooShort: traceIndexAtFraction([[0, 0, 10]], 0.5),
    empty: traceIndexAtFraction([], 0.5),
    stationary: traceIndexAtFraction([[5, 5, 0], [5, 5, 0], [5, 5, 0]], 0.5),
  },
};

// --- the setup notebook's pure half (NS-40) --------------------------------
// garage.js's setup-sheet helpers and health.js's pressure loop, which both
// phones port so a sheet logged or loop-recorded on a phone is the sheet the
// web would write. Inputs are chosen for the ports' traps: every field in both
// unit systems, a bar value that doesn't land on the psi step, a sheet with
// every key (the part refs too, which a model that drops one silently erases),
// days with gaps, and the loop's record action run twice — the note must not
// double.
const SETUP_UNIT_SYSTEMS = ["imperial", "metric"];
const fullSheet = {
  tp_cold: { fl: 26, fr: 26.5, rl: 24, rr: 24 },
  tp_hot: { fl: 33.5, fr: 34, rl: 31, rr: 31.5 },
  camber: { f: -3.2, r: -2.1 },
  toe: { f: -0.05, r: 0.12 },
  caster: { f: 7.5, r: 0 },
  rebound: { f: 8, r: 6 },
  compression: { f: 4, r: 3 },
  sway: { f: 2, r: 1 },
  fuel: 12.5,
  tires_id: 11,
  tires_f_id: 12,
  tires_r_id: 13,
  pads_f_id: 14,
  pads_r_id: 15,
  notes: "Pushing in T5; went two clicks stiffer front.",
};
const nextSheet = {
  ...fullSheet,
  tp_cold: { fl: 25.5, fr: 26.5, rl: 24, rr: 23.5 },
  camber: { f: -3.5, r: -2.1 },
  fuel: null,
  tires_f_id: 16,
  pads_r_id: undefined,
};
delete nextSheet.pads_r_id;
const setupValueProbes = [
  ["tp_cold.fl", 26],
  ["tp_cold.fl", 29.01],
  ["tp_hot.rr", 34.5],
  ["camber.f", -3.2],
  ["toe.r", 0.12],
  ["caster.f", 7.5],
  ["rebound.f", 8],
  ["sway.r", 1],
  ["fuel", 12.5],
  ["fuel", 0],
  ["tires_id", 11],
  ["nonsense", 3],
  ["tp_cold.fl", null],
];
const displayProbes = [26, 29.01, 31.5, 2.14, 0, 12.5];
const loopSheet = { tp_cold: { fl: 26, fr: 26, rl: 24, rr: 24 }, notes: "Day one." };
const loop = pressureLoop(healthChannels, loopSheet, 34);
const loopNoTarget = pressureLoop(healthChannels, loopSheet, null);
const recordedOnce = recordHotSheet(loopSheet, loop);
const baselineSheetOfFull = baselineSheet(fullSheet);
const setupsFixture = {
  description:
    "The setup notebook's pure half (NS-40): garage.js's setup-sheet helpers (SETUP_FIELDS, " +
    "setupUnit / setupStep / setupToDisplay / setupToStored, flattenSetup / flatLabel / " +
    "flatUnit / fmtSetupValue / diffSetups, previousSheet) and health.js's pressure loop " +
    "(pressureLoop / nextTimeNote / recordHotSheet / nextDaySheet). Both phones' ports must " +
    "match it exactly — strings verbatim, doubles to 1e-9. Units are the account's " +
    "'imperial' / 'metric'. Regenerate with `npm run contracts:logic`; never hand-edit.",
  source: ["public/js/garage.js", "public/js/health.js"],
  SETUP_FIELDS,
  CORNER_KEYS: SETUP_CORNER_KEYS,
  AXLE_KEYS: SETUP_AXLE_KEYS,
  PART_REFS: SETUP_PART_REFS,
  fields: SETUP_UNIT_SYSTEMS.flatMap((units) =>
    SETUP_FIELDS.map((f) => ({
      key: f.key,
      units,
      unit: setupUnit(f, units),
      step: setupStep(f, units),
      display: displayProbes.map((v) => [v, setupToDisplay(f, v, units)]),
      // Displayed → stored, including the displayed values of the probes
      // above, so a round trip is pinned as well as each direction.
      stored: displayProbes.map((v) => [v, setupToStored(f, v, units)]),
    }))
  ),
  fieldFor: ["tp_cold.fl", "camber.r", "fuel", "tires_id", "notes", "nonsense.x"].map((k) => [
    k,
    setupFieldFor(k)?.key ?? null,
  ]),
  flat: {
    sheet: fullSheet,
    flatten: flattenSetup(fullSheet),
    labels: flattenSetup(fullSheet).map(([k]) => [k, flatLabel(k)]),
    unknownLabel: flatLabel("nonsense"),
    units: SETUP_UNIT_SYSTEMS.map((units) => ({
      units,
      units_of: flattenSetup(fullSheet).map(([k]) => [k, flatUnit(k, units)]),
      values: setupValueProbes.map(([k, v]) => [k, v, fmtSetupValue(k, v, units)]),
    })),
    emptyFlatten: flattenSetup(null),
  },
  diff: {
    prev: fullSheet,
    cur: nextSheet,
    changes: diffSetups(fullSheet, nextSheet),
    fromNothing: diffSetups(null, { tp_cold: { fl: 26 }, fuel: 10 }),
    toNothing: diffSetups({ camber: { f: -3 } }, null),
    same: diffSetups(fullSheet, { ...fullSheet }),
  },
  previous: {
    setups: [
      { day: 3, data: { fuel: 3 } },
      { day: 1, data: { fuel: 1 } },
    ],
    cases: [1, 2, 3, 4, 9].map((day) => [
      day,
      previousSheet(
        [
          { day: 3, data: { fuel: 3 } },
          { day: 1, data: { fuel: 1 } },
        ],
        day
      ),
    ]),
    none: previousSheet([], 2),
  },
  // What a day inherits (NS-61): the car's baseline, each day's override and
  // the carry between days. `rows` are stored overrides; `resolved` is what
  // the server sends and the phones' offline mirrors must reproduce.
  inherit: (() => {
    const baselines = [
      { effective_on: "2026-01-10", note: null, data: { camber: { f: -2.8, r: -1.8 } } },
      { effective_on: "2026-04-12", note: "Alignment", data: baselineSheetOfFull },
    ];
    const base = baselineSheetOfFull;
    const rows = [
      { day: 1, data: { tp_cold: { rl: 23 }, tp_hot: { fl: 34 }, fuel: 9, notes: "Rear down a psi." } },
      { day: 3, data: { sway: { f: 3 }, tires_id: 11 } },
    ];
    const resolved = resolveSetups(base, rows, 2);
    return {
      BASELINE_KEYS,
      CARRY_KEYS,
      BASELINE_FIELDS: BASELINE_FIELDS.map((f) => f.key),
      fullSheet,
      baselineOfFull: baselineSheet(fullSheet),
      baselineOfNothing: [baselineSheet(null), baselineSheet({ fuel: 4, notes: "x" })],
      carryOfFull: carrySetup(fullSheet),
      baselines,
      active: ["2025-12-31", "2026-01-10", "2026-04-11", "2026-04-12", "2027-01-01"].map((date) => [
        date,
        activeBaseline(baselines, date)?.effective_on ?? null,
      ]),
      activeOfNone: activeBaseline(null, "2026-04-12"),
      merge: [
        [base, rows[0].data, mergeSetup(base, rows[0].data)],
        [null, rows[1].data, mergeSetup(null, rows[1].data)],
        [base, null, mergeSetup(base, null)],
        [null, null, mergeSetup(null, null)],
      ],
      override: [
        // Equal to what is inherited: nothing stored.
        [base, base, overrideOf(base, base)],
        // One corner and the day's readings differ.
        [mergeSetup(base, rows[0].data), base, overrideOf(mergeSetup(base, rows[0].data), base)],
        // Nothing inherited: the whole sheet is the override.
        [fullSheet, null, overrideOf(fullSheet, null)],
        // A value left out of the sheet is inherited, never an override.
        [{ camber: { f: -3 } }, base, overrideOf({ camber: { f: -3 } }, base)],
      ],
      base,
      rows,
      resolved,
      resolvedNoBaseline: resolveSetups(null, rows, 3),
      resolvedBaselineOnly: resolveSetups(base, [], 2.5),
      resolvedNothing: resolveSetups(null, [], 2),
      carriedInto: [1, 2, 3, 4].map((day) => [day, carriedInto(base, rows, day)]),
      carriedIntoNoBaseline: [1, 2].map((day) => [day, carriedInto(null, rows, day)]),
      comparison: [1, 2, 3].map((day) => [day, comparisonSheet(resolved, base, day)]),
      comparisonNoBaseline: comparisonSheet([], null, 1),
      mirror: {
        // An edit to an inherited day makes it the day's own; later inherited
        // days follow it.
        put: mirrorSetupWrite(resolved, base, 3, 2, { ...resolved[1].data, sway: { f: 4, r: 1 } }),
        // Removing a day's own sheet puts back what it inherits.
        del: mirrorSetupWrite(resolved, base, 3, 1, null),
        delNoBaseline: mirrorSetupWrite(resolveSetups(null, [rows[0]], 1), null, 1, 1, null),
      },
    };
  })(),
  loop: {
    channels: "health.json input.channels",
    sheet: loopSheet,
    targetPsi: 34,
    loop,
    loopNoTarget,
    loopNoSheet: pressureLoop(healthChannels, null, 34),
    note: nextTimeNote(loop),
    noteNoTarget: nextTimeNote(loopNoTarget),
    recordedOnce,
    recordedTwice: recordHotSheet(recordedOnce, loop),
    recordedOnNothing: recordHotSheet(null, loop),
    nextFromToday: nextDaySheet(null, fullSheet, loop),
    nextKeepsItsOwn: nextDaySheet({ camber: { f: -2 }, tp_cold: { fl: 20 } }, fullSheet, loop),
    nextNoSuggestion: nextDaySheet(null, fullSheet, loopNoTarget),
  },
};

// --- the cost form's pure half (NS-40) --------------------------------------
// costs.js's form helpers, which both phones port for the event form. The
// trap is dollarsToCents: Math.round of the binary product, so "0.285" is 28
// cents, not 29 — a port that rounds the decimal string is a cent out.
const dollarInputs = ["12.5", "12", "", "   ", "-1", "1,200", "12.345", "0.285", "0.1", "1e3", "abc", "389.50", null];
const costsFixture = {
  description:
    "The cost form's pure half (NS-40): COST_FIELDS, dollarsToCents, centsToDollars and " +
    "fmtSpend from public/js/costs.js. Both phones' ports must match it exactly. " +
    "Regenerate with `npm run contracts:logic`; never hand-edit.",
  source: "public/js/costs.js",
  COST_FIELDS,
  dollarsToCents: dollarInputs.map((v) => [v, dollarsToCents(v)]),
  centsToDollars: [38950, 38900, 5, 0, 100, 123456, null].map((c) => [c, centsToDollars(c)]),
  fmtSpend: [0, 99, 100, 123456, 100000000, null].map((c) => [c, fmtSpend(c)]),
};

// ---------------------------------------------------------------------------
// clip-upload.json — the best-lap clip uploader's state machine (NS-47,
// public/js/import/clip-upload.js, the port of the iOS Kit's ClipUploadQueue
// that is now the reference). Every row of the transition table is one or more
// steps here: `nextAction` rows (job + session + clock → action) and `apply`
// rows (job + action + response + clock → outcome), so a port replays the walk
// without a network. Temp session ids are the web's "tmp-N"; a port reads
// "tmp-N" as its own temp id for N (the phones use -N). Rows marked `webOnly`
// (a source file that stopped being readable) have no phone counterpart.

const CLIP_MiB = 1024 * 1024;
const clipNow = 1_800_000_000_000;
const clipJob = (sessionId = 42) =>
  clipNewJob({
    id: "job-1",
    sessionId,
    timeMs: 121_345,
    lapNum: 4,
    sizeBytes: 120 * CLIP_MiB,
    durationMs: 126_400,
    lapOffsetMs: 3_317,
    createdAtMs: clipNow,
  });
const clipCreate = { kind: "create", sessionId: 42, body: clipCreateBody(clipJob()) };
const clipPart = (n) => {
  const { offset, length } = clipPartRange(120 * CLIP_MiB, 50 * CLIP_MiB, 3, n);
  return { kind: "uploadPart", clipId: 7, part: n, offset, length };
};
const clipStarted = (uploaded = []) =>
  clipApply(clipJob(), clipCreate, { kind: "created", start: { clipId: 7, partBytes: 50 * CLIP_MiB, parts: 3, uploaded } }, clipNow).job;
const clipStatus = (status, error = null) => ({ kind: "status", status, error });
const clipReal = { kind: "real", id: 42 };

const clipNextRows = [];
const nextRow = (name, job, session, nowMs = clipNow) =>
  clipNextRows.push({ name, job, session, nowMs, action: clipNextAction(job, session, nowMs) });
const clipApplyRows = [];
const applyRow = (name, job, action, response, nowMs = clipNow, extra = {}) => {
  const outcome = clipApply(job, action, response, nowMs);
  clipApplyRows.push({ name, ...extra, job, action, response, nowMs, outcome });
  return outcome;
};

nextRow("a fresh job starts with the create", clipJob(), clipReal);
nextRow("a job from before lap numbers posts without lap_num", { ...clipJob(), lapNum: null }, clipReal);
nextRow("a temp session waits while its create is queued", clipJob("tmp-3"), { kind: "waiting" });
nextRow("a temp session the server refused drops the job", clipJob("tmp-3"), { kind: "lost" });
nextRow("a mapped temp session creates under the real id", clipJob("tmp-3"), clipReal);
nextRow("a temp session waits even during a backoff", { ...clipJob("tmp-3"), notBeforeMs: clipNow + 10_000 }, { kind: "waiting" });
nextRow("after the create, the first part", clipStarted(), clipReal);
nextRow("a resume picks up after the parts held", clipStarted([2, 1, 9]), clipReal);
nextRow("every part held means complete", clipStarted([1, 2, 3]), clipReal);
nextRow("a backoff waits until its time", { ...clipStarted(), failures: 1, notBeforeMs: clipNow + 30_000 }, clipReal);
nextRow("a backoff that has passed tries again", { ...clipStarted(), failures: 1, notBeforeMs: clipNow + 30_000 }, clipReal, clipNow + 30_000);

applyRow("create answered", clipJob(), clipCreate, { kind: "created", start: { clipId: 7, partBytes: 50 * CLIP_MiB, parts: 3, uploaded: [] } });
applyRow("create answered a resume (a part number past the count is ignored)", clipJob(), clipCreate, {
  kind: "created",
  start: { clipId: 7, partBytes: 50 * CLIP_MiB, parts: 3, uploaded: [2, 1, 9] },
});
applyRow("create answered with no parts", clipJob(), clipCreate, { kind: "created", start: { clipId: 7, partBytes: 0, parts: 0, uploaded: [] } });
applyRow("create: storage full", clipJob(), clipCreate, clipStatus(409, DropReason.storageFull));
applyRow("create: lap already has a clip", clipJob(), clipCreate, clipStatus(409, DropReason.alreadyHasClip));
applyRow("create: another 409", clipJob(), clipCreate, clipStatus(409, "something else"));
applyRow("create: 402", clipJob(), clipCreate, clipStatus(402, "pro required"));
applyRow("create: 404", clipJob(), clipCreate, clipStatus(404, "not found"));
applyRow("create: 400", clipJob(), clipCreate, clipStatus(400, "clip too long"));
applyRow("part sent", clipStarted(), clipPart(1), { kind: "ok" });
applyRow("part sent again (already held)", clipStarted([1]), clipPart(1), { kind: "ok" });
applyRow("part: the clip is already ready", clipStarted(), clipPart(1), clipStatus(409, "clip already uploaded"));
applyRow("part: wrong size", clipStarted(), clipPart(1), clipStatus(400, "part 1 must be 52428800 bytes"));
applyRow("part: no length", clipStarted(), clipPart(1), clipStatus(411));
applyRow("part: the source can't be read", clipStarted(), clipPart(1), { kind: "unreadable" }, clipNow, { webOnly: true });
let lostJob = clipStarted([1]);
for (let r = 1; r <= MAX_RESTARTS + 1; r++) {
  const out = applyRow(`part: the server lost the upload (restart ${r})`, lostJob, clipPart(2), clipStatus(404, "not found"));
  if (out.kind === "continue") lostJob = { ...out.job, clipId: 7, partBytes: 50 * CLIP_MiB, parts: 3, uploaded: [1] };
}
applyRow("complete", clipStarted([1, 2, 3]), { kind: "complete", clipId: 7 }, { kind: "ok" });
applyRow("complete: parts missing", clipStarted([1, 2, 3]), { kind: "complete", clipId: 7 }, { kind: "missingParts", missing: [2] });
applyRow("complete: the server lost the upload", clipStarted([1, 2, 3]), { kind: "complete", clipId: 7 }, clipStatus(404, "not found"));
applyRow("complete: refused", clipStarted([1, 2, 3]), { kind: "complete", clipId: 7 }, clipStatus(400, "bad"));
let backoffJob = clipStarted();
[{ kind: "transport" }, clipStatus(503), clipStatus(429), clipStatus(401), clipStatus(408), { kind: "transport" }].forEach((resp, i) => {
  const out = applyRow(`retryable answer ${i + 1} backs off`, backoffJob, clipPart(1), resp);
  backoffJob = out.job;
});
applyRow("a success after a backoff resets it", backoffJob, clipPart(1), { kind: "ok" }, backoffJob.notBeforeMs);

const clipUploadFixture = {
  description:
    "The best-lap clip uploader's state machine (NS-47) from public/js/import/clip-upload.js, " +
    "the reference both phones' ClipUploadQueue ports assert against. Jobs, actions, responses " +
    "and outcomes are written as the JS objects (camelCase, a `kind` tag). Temp session ids are " +
    '"tmp-N"; a port reads them as its own temp id for N. `webOnly` rows have no phone counterpart. ' +
    "Regenerate with `npm run contracts:logic`; never hand-edit.",
  source: "public/js/import/clip-upload.js",
  BACKOFF_BASE_MS,
  BACKOFF_MAX_MS,
  MAX_RESTARTS,
  DropReason,
  sessionState: [
    [42, null, false],
    ["tmp-3", null, true],
    ["tmp-3", 42, false],
    ["tmp-3", 42, true],
    ["tmp-3", null, false],
  ].map(([id, mapped, queued]) => ({ sessionId: id, mapped, queued, state: clipSessionState(id, mapped, queued) })),
  backoffMs: [0, 1, 2, 3, 7, 8, 9, 21, 500].map((f) => [f, clipBackoffMs(f)]),
  partRange: [
    [120 * CLIP_MiB, 50 * CLIP_MiB, 3, 1],
    [120 * CLIP_MiB, 50 * CLIP_MiB, 3, 3],
    [100 * CLIP_MiB, 50 * CLIP_MiB, 2, 2],
    [2048, 50 * CLIP_MiB, 1, 1],
  ].map(([size, bytes, parts, part]) => ({ sizeBytes: size, partBytes: bytes, parts, part, ...clipPartRange(size, bytes, parts, part) })),
  nextAction: clipNextRows,
  apply: clipApplyRows,
};

// --- where a trace lies on Earth (NS-53) ---------------------------------------
// The pure half of drawing a stored trace on a real map, from
// public/js/import/geo.js: the anchor a save sends, the way back to degrees,
// the bounds a camera fits, the tap's hit test and the line's colour runs.
// The trace is deliberately uneven — dense through a slow corner, sparse down
// a straight — because a port that hit-tests or cuts runs by index rather than
// by distance agrees with the reference on an even trace and nowhere else.
const anchorGeo = { lat: 36.5607123, lon: -79.2064456 };
const anchorTrace = [];
for (let i = 0; i < 40; i++) {
  const a = (i / 39) * 2 * Math.PI;
  const slow = Math.sin(a) > 0.6;
  const r = slow ? 180 : 420;
  anchorTrace.push([
    Math.round(r * Math.sin(a) * 10) / 10,
    Math.round((300 - r * Math.cos(a)) * 10) / 10,
    Math.round((slow ? 18 + i * 0.3 : 52 - (i % 7) * 2.5) * 100) / 100,
  ]);
}
const anchorTaps = [
  [0, -120, 24],
  [140, 310, 24],
  [140, 310, Infinity],
  [-400, 300, 40],
  [10, 480, 12],
  [900, 900, 24],
  [anchorTrace[5][0], anchorTrace[5][1], 1],
];
const geoAnchorFixture = {
  description:
    "NS-53: a stored trace on a real map. Generated from public/js/import/geo.js; ports assert equality " +
    "(coordinates to 1e-9 degrees, metres to 1e-6).",
  constants: { KY: geoKY, KX_at: [0, 36.5607123, -37.85, 60].map((lat) => ({ lat, kx: geoKX(lat) })) },
  traceOrigin: [
    { gps: [{ lat: 36.56071234567, lon: -79.20644567891 }, { lat: 36.57, lon: -79.21 }], origin: null },
    { gps: [{ lat: 36.5, lon: -79.2 }], origin: { lat: -33.80391234567, lon: 150.87041234567 } },
    { gps: [{ lat: 0, lon: 0 }], origin: null },
    { gps: [{ lat: 0.005, lon: -0.009 }], origin: null },
    { gps: [{ lat: 0, lon: 101.7 }], origin: null },
    { gps: [{ lat: 86, lon: 10 }], origin: null },
    { gps: [], origin: null },
  ].map((c) => ({ ...c, expected: c.origin ? traceOrigin(c.gps, c.origin) : traceOrigin(c.gps) })),
  geo: anchorGeo,
  trace: anchorTrace,
  unprojected: unprojectTrace(anchorTrace, anchorGeo),
  bounds: traceGeoBounds(anchorTrace, anchorGeo),
  nearest: anchorTaps.map(([x, y, maxM]) => ({
    x,
    y,
    maxM: Number.isFinite(maxM) ? maxM : null,
    expected: nearestOnTrace(anchorTrace, x, y, maxM),
  })),
  speedRuns: [4, 16].map((buckets) => ({ buckets, expected: speedRuns(anchorTrace, buckets) })),
  flatSpeedRuns: speedRuns(anchorTrace.map(([x, y]) => [x, y, 30]), 16),
};

// --- NS-57: which track, which event ------------------------------------------
// Rows chosen for the ways a port goes wrong: a place exactly inside and just
// outside each radius, a length either side of the tolerance, two layouts at one
// venue, a catalog row with no length, an own track beating the catalog, a
// weekend across a month end, and a file dated the day after its event.
const locCircle = (lengthM, points = 120) => {
  const r = lengthM / (2 * Math.PI);
  return Array.from({ length: points }, (_, i) => {
    const a = (2 * Math.PI * i) / points;
    return [Math.round(r * Math.sin(a) * 10) / 10, Math.round(r * Math.cos(a) * 10) / 10, 40];
  });
};
const locNorth = (p, m) => ({ lat: p.lat + m / geoKY, lon: p.lon });
const LOC_VIR = { lat: 36.5617, lon: -79.2047 };
const LOC_SP = { lat: 39.2344, lon: -77.9753 };
const locCatalog = [
  { id: 1, name: "Virginia International Raceway (Full)", lat: 36.5617, lon: -79.2047, length_m: 5262 },
  { id: 2, name: "Virginia International Raceway (North)", lat: 36.5655, lon: -79.2055, length_m: 3621 },
  { id: 3, name: "Virginia International Raceway (South)", lat: 36.5565, lon: -79.205, length_m: 2655 },
  { id: 4, name: "Summit Point (Main Circuit)", lat: 39.2344, lon: -77.9753, length_m: 3219 },
  { id: 5, name: "Pocono Raceway", lat: 41.0554, lon: -75.5115, length_m: null },
  { id: 6, name: "Twin Layout A", lat: 45, lon: -100, length_m: 3000 },
  { id: 7, name: "Twin Layout B", lat: 45.001, lon: -100, length_m: 3060 },
  { id: 8, name: "Nowhere Yet", lat: null, lon: null, length_m: 4000 },
];
const locOwn = [
  { id: 11, name: "Summit Point (Main Circuit)", catalog_id: 4, geo: null },
  { id: 12, name: "The Farm", catalog_id: null, geo: { lat: 40.5, lon: -90.5, length_m: 1800 } },
  { id: 13, name: "VIR full course", catalog_id: null, geo: { lat: 36.5618, lon: -79.2046, length_m: 5230 } },
  { id: 14, name: "Unanchored", catalog_id: null, geo: null },
];
const locPlaces = [
  { name: "VIR Full, catalog only", place: { ...LOC_VIR, lengthM: 5200 }, own: [] },
  { name: "VIR Full, own track wins", place: { ...LOC_VIR, lengthM: 5200 }, own: locOwn },
  { name: "VIR North by length", place: { ...LOC_VIR, lengthM: 3600 }, own: [] },
  { name: "VIR, a length no layout has", place: { ...LOC_VIR, lengthM: 4400 }, own: [] },
  { name: "VIR before a line is picked", place: { ...LOC_VIR, lengthM: null }, own: locOwn },
  { name: "length long, just inside tolerance", place: { ...LOC_SP, lengthM: 3219 * (1 + CATALOG_LONG_TOLERANCE) - 1 }, own: [] },
  { name: "length long, just past tolerance: venue only", place: { ...LOC_SP, lengthM: 3219 * (1 + CATALOG_LONG_TOLERANCE) + 1 }, own: [] },
  { name: "length short, just inside tolerance", place: { ...LOC_SP, lengthM: 3219 * (1 - CATALOG_SHORT_TOLERANCE) + 1 }, own: [] },
  { name: "length short, just past tolerance: venue only", place: { ...LOC_SP, lengthM: 3219 * (1 - CATALOG_SHORT_TOLERANCE) - 1 }, own: [] },
  { name: "venue only, a row the driver has a track for", place: { ...LOC_SP, lengthM: 2800 }, own: locOwn },
  { name: "own track, short of it by more than its tolerance", place: { ...locOwn[1].geo, lengthM: 1800 * (1 - LENGTH_TOLERANCE) - 1 }, own: locOwn },
  { name: "catalog row the driver has a track for", place: { ...LOC_SP, lengthM: 3200 }, own: locOwn },
  { name: "venue radius, just inside", place: { ...locNorth(LOC_SP, VENUE_RADIUS_M - 1), lengthM: 3200 }, own: [] },
  { name: "venue radius, just outside", place: { ...locNorth(LOC_SP, VENUE_RADIUS_M + 1), lengthM: 3200 }, own: [] },
  { name: "own radius, just inside", place: { ...locNorth(locOwn[1].geo, OWN_RADIUS_M - 1), lengthM: 1800 }, own: locOwn },
  { name: "own radius, just outside", place: { ...locNorth(locOwn[1].geo, OWN_RADIUS_M + 1), lengthM: 1800 }, own: locOwn },
  { name: "own track, another layout's length", place: { ...locOwn[1].geo, lengthM: 2400 }, own: locOwn },
  { name: "no length on the catalog row", place: { lat: 41.0554, lon: -75.5115, lengthM: 4000 }, own: [] },
  { name: "two layouts length cannot separate", place: { lat: 45.0004, lon: -100, lengthM: 3030 }, own: [] },
  { name: "nothing known here", place: { lat: 10, lon: 10, lengthM: 3000 }, own: locOwn },
  { name: "null island", place: { lat: 0, lon: 0, lengthM: 3000 }, own: locOwn },
  { name: "no place", place: null, own: locOwn },
];
const locParsed = [
  { name: "laps and an anchor", parsed: { bestLapTrace: locCircle(3219), traceGeo: LOC_SP, gps: [{ lat: 1, lon: 1 }] } },
  { name: "no laps yet", parsed: { bestLapTrace: null, traceGeo: null, gps: [{ lat: 36.55, lon: -79.21 }, { lat: 36.57, lon: -79.2 }, { lat: 0, lon: 0 }, { lat: 36.56, lon: -79.19 }] } },
  { name: "a trace with no anchor", parsed: { bestLapTrace: locCircle(3219), traceGeo: null, gps: [] } },
  { name: "nothing", parsed: { laps: [] } },
];
const locEvents = [
  { id: 101, track_id: 11, start_date: "2026-05-02", days: 1 },
  { id: 102, track_id: 13, start_date: "2026-03-14", days: 2 },
  { id: 103, track_id: 13, start_date: "2026-03-15", days: 1 },
  { id: 104, track_id: 12, start_date: "2026-05-02", days: 1 },
];
const locItem = (id, date, time, place, own) => ({ id, date, time, place, located: locateTrack(place, own, locCatalog) });
const locBatches = [
  {
    name: "two catalog tracks, an unknown place, a weekend across a month end",
    own: [],
    events: [],
    items: [
      locItem(0, "2026-03-31", "10:00", { ...LOC_VIR, lengthM: 5200 }, []),
      locItem(1, "2026-04-01", "09:00", { ...LOC_VIR, lengthM: 5210 }, []),
      locItem(2, "2026-03-31", "14:00", { ...LOC_VIR, lengthM: 5190 }, []),
      locItem(3, "2026-05-02", "11:00", { ...LOC_SP, lengthM: 3200 }, []),
      locItem(4, "2026-06-20", "11:00", { lat: 10, lon: 10, lengthM: 2500 }, []),
      locItem(5, "2026-06-20", "13:00", { lat: 10.001, lon: 10, lengthM: 2500 }, []),
      locItem(6, "2026-04-03", "09:00", { ...LOC_VIR, lengthM: 5200 }, []),
    ],
    choices: {},
  },
  {
    name: "joining existing events: slack a day either side, never another track's event, the newer of two",
    own: locOwn,
    events: locEvents,
    items: [
      locItem(0, "2026-05-03", "08:00", { ...LOC_SP, lengthM: 3200 }, locOwn),
      locItem(1, "2026-05-04", "08:00", { ...LOC_SP, lengthM: 3200 }, locOwn),
      locItem(2, "2026-03-15", "08:00", { ...LOC_VIR, lengthM: 5200 }, locOwn),
      locItem(3, "2026-03-13", "08:00", { ...LOC_VIR, lengthM: 5200 }, locOwn),
      locItem(4, "2026-03-12", "08:00", { ...LOC_VIR, lengthM: 5200 }, locOwn),
    ],
    choices: {},
  },
  {
    name: "the driver's answer outranks the match, and names an own track or a new one",
    own: locOwn,
    events: locEvents,
    items: [
      locItem(0, "2026-05-02", "08:00", { lat: 10, lon: 10, lengthM: 2500 }, locOwn),
      locItem(1, "2026-05-02", "09:00", { ...LOC_VIR, lengthM: 3600 }, locOwn),
      locItem(2, null, null, { lat: 41.0554, lon: -75.5115, lengthM: 4000 }, locOwn),
      locItem(3, "2026-07-01", "09:00", null, locOwn),
    ],
    choices: { 0: { name: "the farm" }, 1: { name: " Patriot Course " } },
  },
];
// Phase 3: tracks that carry the line their last session was timed from.
const locSf = { lat: 36.5601, lon: -79.2062, heading: 137.5 };
const locSfOwn = [
  { id: 21, name: "VIR full course", catalog_id: 1, geo: { lat: 36.5618, lon: -79.2046, length_m: 5230, sf: locSf } },
  { id: 22, name: "VIR North", catalog_id: 2, geo: { lat: 36.5655, lon: -79.2055, length_m: 3600, sf: { lat: 36.5661, lon: -79.2049, heading: 0 } } },
  { id: 23, name: "VIR, no line read", catalog_id: null, geo: { lat: 36.5617, lon: -79.2047, length_m: 1500, sf: null } },
  { id: 24, name: "The Farm", catalog_id: null, geo: { lat: 40.5, lon: -90.5, length_m: 1800, sf: { lat: 40.5003, lon: -90.5004, heading: 271.3 } } },
  { id: 25, name: "Unanchored", catalog_id: null, geo: null },
];
const locateFixture = {
  description:
    "NS-57: which track a recording was driven at and which event it joins. Generated from " +
    "public/js/import/locate.js; ports assert equality (distances and length ratios to 1e-6).",
  constants: {
    OWN_RADIUS_M,
    VENUE_RADIUS_M,
    LENGTH_TOLERANCE,
    CATALOG_SHORT_TOLERANCE,
    CATALOG_LONG_TOLERANCE,
    DATE_SLACK_DAYS,
    GATE_HALF_WIDTH_M,
  },
  catalog: locCatalog,
  ownTracks: locOwn,
  distanceM: [
    [LOC_VIR, LOC_SP],
    [LOC_VIR, locCatalog[1]],
    [{ lat: -33.8, lon: 150.87 }, { lat: -33.81, lon: 150.9 }],
  ].map(([a, b]) => ({ a: { lat: a.lat, lon: a.lon }, b: { lat: b.lat, lon: b.lon }, expected: distanceM(a, b) })),
  traceLengthM: [locCircle(3219), locCircle(500, 4), [[0, 0, 1]], []].map((trace) => ({ trace, expected: traceLengthM(trace) })),
  recordingPlace: locParsed.map((c) => ({ ...c, expected: recordingPlace(c.parsed) })),
  locateTrack: locPlaces.map((c) => ({ ...c, expected: locateTrack(c.place, c.own, locCatalog) })),
  eventForDate: [
    [13, "2026-03-14"], [13, "2026-03-16"], [13, "2026-03-17"], [13, "2026-03-13"], [13, "2026-03-12"], [11, "2026-05-01"], [14, "2026-05-02"],
  ].map(([trackId, date]) => ({ trackId, date, expected: eventForDate(locEvents, trackId, date)?.id ?? null })),
  events: locEvents,
  groupImports: locBatches.map((b) => {
    const groups = groupImports(b.items, b.events, { choices: b.choices, ownTracks: b.own, today: "2026-08-09" });
    return {
      ...b,
      today: "2026-08-09",
      expected: groups,
      eventBodies: groups.map((g) => (g.track && g.eventId == null ? eventBodyFor(g, "Corvette") : null)),
    };
  }),
  otherTrackHere: [
    { place: { ...LOC_VIR, lengthM: 5200 }, own: locOwn, track: locOwn[2] },
    { place: { ...LOC_VIR, lengthM: 5200 }, own: locOwn, track: locOwn[1] },
    { place: { ...LOC_VIR, lengthM: 5200 }, own: [], track: { id: 50, name: "VIR", catalog_id: 1 } },
    { place: { ...LOC_VIR, lengthM: 5200 }, own: [], track: { id: 50, name: "Somewhere", catalog_id: null } },
    { place: { ...LOC_VIR, lengthM: null }, own: [], track: { id: 50, name: "Somewhere", catalog_id: null } },
  ].map((c) => ({ ...c, expected: otherTrackHere(locateTrack(c.place, c.own, locCatalog), c.track) })),
  // Phase 3. gateFromSf: a known line in another trace's projected frame
  // (coordinates to 1e-6); null for a line or an origin that isn't there.
  gateFromSf: [
    { sf: locSf, origin: LOC_VIR },
    { sf: locSf, origin: { lat: 36.57, lon: -79.19 } },
    { sf: { lat: 36.5601, lon: -79.2062, heading: 0 }, origin: locSf },
    { sf: { lat: 36.5601, lon: -79.2062, heading: 90 }, origin: LOC_VIR },
    { sf: { lat: 36.5601, lon: -79.2062, heading: 359.9 }, origin: LOC_VIR },
    { sf: { lat: -33.8035, lon: 150.8707, heading: 221 }, origin: { lat: -33.8, lon: 150.87 } },
    { sf: null, origin: LOC_VIR },
    { sf: locSf, origin: null },
    { sf: { lat: 0, lon: 0, heading: 10 }, origin: LOC_VIR },
    { sf: { lat: 36.56, lon: -79.2, heading: null }, origin: LOC_VIR },
  ].map((c) => ({ ...c, expected: gateFromSf(c.sf, c.origin) })),
  sfOwnTracks: locSfOwn,
  knownLines: [
    { place: { ...LOC_VIR, lengthM: null } },
    { place: { lat: 36.5655, lon: -79.2055, lengthM: null } },
    { place: { lat: 40.5, lon: -90.5, lengthM: 1800 } },
    { place: { ...LOC_SP, lengthM: null } },
    { place: null },
    { place: { lat: 0, lon: 0, lengthM: null } },
  ].map((c) => ({ ...c, expected: knownLines(c.place, locSfOwn) })),
  // lineFits: places are each file's recordingPlace after the line timed it
  // (null for a file it cut no laps from), against sfOwnTracks and catalog.
  lineFits: [
    { trackId: 21, places: [{ ...LOC_VIR, lengthM: 5235 }] },
    { trackId: 21, places: [{ ...LOC_VIR, lengthM: 5235 }, null, { ...LOC_VIR, lengthM: 5220 }] },
    { trackId: 22, places: [{ ...LOC_VIR, lengthM: 5235 }] },
    { trackId: 21, places: [{ ...LOC_VIR, lengthM: 3600 }] },
    { trackId: 21, places: [{ ...LOC_VIR, lengthM: 5235 }, { ...LOC_VIR, lengthM: 3600 }] },
    { trackId: 21, places: [null] },
    { trackId: 21, places: [] },
    { trackId: 21, places: [{ ...LOC_VIR, lengthM: null }] },
    { trackId: 24, places: [{ lat: 40.5001, lon: -90.5, lengthM: 1790 }] },
  ].map((c) => ({ ...c, expected: lineFits(c.trackId, c.places, locSfOwn, locCatalog) })),
};

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(path.join(OUT_DIR, "geo-anchor.json"), JSON.stringify(geoAnchorFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "track-locate.json"), JSON.stringify(locateFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "trackmap.json"), JSON.stringify(trackmapFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "entitlement.json"), JSON.stringify(entitlementFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "checklist.json"), JSON.stringify(checklistFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "consistency.json"), JSON.stringify(consistencyFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "setups.json"), JSON.stringify(setupsFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "costs.json"), JSON.stringify(costsFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "wrapped.json"), JSON.stringify(wrappedFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "event-form.json"), JSON.stringify(eventFormFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "video-parsers.json"), JSON.stringify(videoFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "lap-clips.json"), JSON.stringify(lapClipsFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "clip-upload.json"), JSON.stringify(clipUploadFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "vbo-parsers.json"), JSON.stringify(vboFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "csv-parsers.json"), JSON.stringify(csvFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "smartycam-parsers.json"), JSON.stringify(smartyCamFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "geo-laps.json"), JSON.stringify(fixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "recorder.json"), JSON.stringify(recorderFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "channels.json"), JSON.stringify(channelsFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "lap-delta.json"), JSON.stringify(lapDeltaFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "compare-laps.json"), JSON.stringify(compareLapsFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "sectors.json"), JSON.stringify(sectorsFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "gears.json"), JSON.stringify(gearsFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "limits.json"), JSON.stringify(limitsFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "grip.json"), JSON.stringify(gripFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "corners.json"), JSON.stringify(cornersFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "balance.json"), JSON.stringify(balanceFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "health.json"), JSON.stringify(healthFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "conditions.json"), JSON.stringify(conditionsFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "live-timing.json"), JSON.stringify(liveTimingFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "garage-status.json"), JSON.stringify(garageFixture, null, 2) + "\n");

// ---- car catalog picker (#222): matching, labels and the pre-fill rule -----------
//
// The vehicle form's one searchable field over GET /api/car-catalog. All three
// clients rank the same query the same way, name a pick the same way, and make
// the same per-field decision about the two numbers already on the form — so the
// rows here are synthetic and chosen for the ways a port goes wrong: a
// punctuated model name ("MX-5"), a make with no generation, a null ratio, a
// year that falls inside several spans, and a token that is a whole word on one
// row and a substring on the others.
const catalogRows = [
  { id: 1, make: "BMW", model: "M3", generation: "E46", year_from: 2000, year_to: 2006, wheelbase_mm: 2731, steering_ratio: 15.4, source: "fixture" },
  { id: 2, make: "Chevrolet", model: "Corvette", generation: "C5", year_from: 1997, year_to: 2004, wheelbase_mm: 2656, steering_ratio: 16.1, source: "fixture" },
  { id: 3, make: "Chevrolet", model: "Corvette", generation: "C6", year_from: 2005, year_to: 2013, wheelbase_mm: 2686, steering_ratio: 16.1, source: "fixture" },
  { id: 4, make: "Chevrolet", model: "Corvette", generation: "C7", year_from: 2014, year_to: 2019, wheelbase_mm: 2710, steering_ratio: 16.25, source: "fixture" },
  { id: 5, make: "Chevrolet", model: "Corvette", generation: "C8", year_from: 2020, year_to: null, wheelbase_mm: 2722, steering_ratio: 15.7, source: "fixture" },
  { id: 6, make: "Mazda", model: "MX-5", generation: "NA", year_from: 1989, year_to: 1997, wheelbase_mm: 2265, steering_ratio: 15, source: "fixture" },
  { id: 7, make: "Mazda", model: "MX-5", generation: "ND", year_from: 2015, year_to: null, wheelbase_mm: 2310, steering_ratio: 15.5, source: "fixture" },
  { id: 8, make: "Porsche", model: "718 Cayman", generation: "982", year_from: 2016, year_to: null, wheelbase_mm: 2475, steering_ratio: null, source: "fixture" },
  { id: 9, make: "Toyota", model: "GR86", generation: null, year_from: 2022, year_to: null, wheelbase_mm: 2575, steering_ratio: 13.5, source: "fixture" },
];
const catalogQueries = [
  "", "   ", "c7", "C7", "corvette", "chevrolet corvette", "Corvette C", "corvette c8",
  "corvette miata", "mx5", "mx-5", "718", "cayman 982", "2017", "corvette 2017", "corvette 2010",
  "gr86", "toyota", "m3 e46", "e", "c", "  chev   ",
];
const catalogById = (id) => catalogRows.find((r) => r.id === id);
// [name, row id, current numbers, previous pick id | null]
const prefillCases = [
  ["empty car picks the C7", 4, { wheelbase_mm: null, steering_ratio: null }, null],
  ["hand-typed numbers, first pick", 4, { wheelbase_mm: 2700, steering_ratio: 15 }, null],
  ["re-pick over the previous pick's numbers", 5, { wheelbase_mm: 2710, steering_ratio: 16.25 }, 4],
  ["re-pick over a corrected ratio", 5, { wheelbase_mm: 2710, steering_ratio: 15 }, 4],
  ["hand-typed numbers pick a car with no ratio", 8, { wheelbase_mm: 2700, steering_ratio: 15 }, null],
  ["previous pick's numbers pick a car with no ratio", 8, { wheelbase_mm: 2710, steering_ratio: 16.25 }, 4],
  ["numbers already match the pick", 4, { wheelbase_mm: 2710, steering_ratio: 16.25 }, null],
  ["only the wheelbase typed", 4, { wheelbase_mm: 2710, steering_ratio: null }, null],
  ["ratio typed, previous pick had none", 5, { wheelbase_mm: 2475, steering_ratio: 14 }, 8],
];
const catalogFixture = {
  description:
    "The car-catalog picker (#222) captured from public/js/garage.js: matchCatalogCars ranks a " +
    "query over the catalog, catalogCarName / catalogCarLabel name a row, and catalogPrefill " +
    "decides per field whether a pick fills, asks or keeps the numbers already on the form. " +
    "Regenerate with `npm run contracts:logic`.",
  source: "public/js/garage.js",
  rows: catalogRows,
  labels: catalogRows.map((row) => ({ id: row.id, name: catalogCarName(row), label: catalogCarLabel(row) })),
  queries: catalogQueries.map((query) => ({ query, ids: matchCatalogCars(query, catalogRows).map((r) => r.id) })),
  prefill: prefillCases.map(([name, rowId, current, previousId]) => ({
    name,
    row: rowId,
    current,
    previous: previousId,
    plan: catalogPrefill(catalogById(rowId), current, previousId == null ? null : catalogById(previousId)),
  })),
};
writeFileSync(path.join(OUT_DIR, "car-catalog-match.json"), JSON.stringify(catalogFixture, null, 2) + "\n");

// ---- a car's logbook (NS-37): the Garage tab's free half ------------------------
//
// vehicleLogbook over one event list, for several cars. The rows are chosen for
// the ways a port goes wrong: a multi-day event (track days are days, not
// events), an event dated `today` (past, by the totals' rule), a manual best
// faster than the logged laps (the event's computed best_ms is what counts), an
// event on another car, one with a null vehicle_id whose free-text `car` reads
// the same as the car's name (must not count — the server does that match),
// two tracks whose latest events share a date (ordered by event id), a tie on
// best time (the earlier event keeps it), an event with no time at all, and a
// car whose only event is upcoming.
const LOGBOOK_TODAY = "2026-09-20";
const logbookEvents = [
  { id: 1, vehicle_id: 10, car: "C8", track_id: 100, track_name: "VIR (Full)", start_date: "2026-04-11", days: 2, best_ms: 125500 },
  { id: 2, vehicle_id: 10, car: "C8", track_id: 101, track_name: "Summit Point Main", start_date: "2026-05-02", days: 1, best_ms: 88200 },
  { id: 3, vehicle_id: 10, car: "C8", track_id: 100, track_name: "VIR (Full)", start_date: "2026-06-20", days: 3, best_ms: 124030 },
  { id: 4, vehicle_id: 10, car: "C8", track_id: 102, track_name: "NCM", start_date: "2026-06-20", days: 1, best_ms: 141900 },
  { id: 5, vehicle_id: 10, car: "C8", track_id: 101, track_name: "Summit Point Main", start_date: "2026-08-15", days: 1, best_ms: 88200 },
  { id: 6, vehicle_id: 10, car: "C8", track_id: 103, track_name: "Road Atlanta", start_date: LOGBOOK_TODAY, days: 1, best_ms: null },
  { id: 7, vehicle_id: 10, car: "C8", track_id: 104, track_name: "Watkins Glen", start_date: "2026-10-10", days: 2, best_ms: null },
  { id: 8, vehicle_id: 11, car: "Miata", track_id: 100, track_name: "VIR (Full)", start_date: "2026-07-04", days: 1, best_ms: 139000 },
  { id: 9, vehicle_id: null, car: "C8", track_id: 102, track_name: "NCM", start_date: "2026-07-18", days: 1, best_ms: 100000 },
  { id: 10, vehicle_id: 12, car: "GR86", track_id: 101, track_name: "Summit Point Main", start_date: "2026-11-01", days: 1, best_ms: null },
];
const logbookCases = [
  ["the busy car", 10],
  ["one past event", 11],
  ["only an upcoming event", 12],
  ["no events at all", 13],
].map(([name, vehicleId]) => {
  const logbook = vehicleLogbook(vehicleId, logbookEvents, LOGBOOK_TODAY);
  return { name, vehicle_id: vehicleId, expected: { logbook, tileLine: vehicleTileLine(logbook) } };
});
const logbookFixture = {
  description:
    "A car's logbook (NS-37) captured from public/js/garage.js: vehicleLogbook reduces the event " +
    "list to one car's track days, events, last and next event and best lap per track, and " +
    "vehicleTileLine words it for the car's tile. Ports must match every field. Regenerate with " +
    "`npm run contracts:logic`; never hand-edit.",
  source: "public/js/garage.js",
  today: LOGBOOK_TODAY,
  events: logbookEvents,
  cases: logbookCases,
};
writeFileSync(path.join(OUT_DIR, "garage-logbook.json"), JSON.stringify(logbookFixture, null, 2) + "\n");

// ---- cars the events name that the garage lacks ------------------------------
//
// unmatchedCars over one event list and garage. The rows are chosen for the ways
// a port goes wrong: the same car spelled three ways (case and padding — the
// latest spelling wins, and two of them share a date listed out of id order,
// so a port that keeps input order instead of date-then-id spells it wrong),
// a name that contains another ("NA Miata" is its own car), an event linked to a car (never offered, whatever it says), a
// blank and a missing car, a name the garage has with different case and a
// trailing space, a count tie broken by a code-unit compare (so "BMW" sorts
// before "bmw 2002" and before "alfa"), and an empty list.
const unmatchedEvents = [
  { id: 1, vehicle_id: null, car: "miata", start_date: "2026-03-01" },
  { id: 4, vehicle_id: null, car: " NA Miata", start_date: "2026-04-02" },
  { id: 3, vehicle_id: null, car: "Miata ", start_date: "2026-04-02" },
  { id: 2, vehicle_id: null, car: "MIATA", start_date: "2026-04-02" },
  { id: 5, vehicle_id: 10, car: "Civic Type R", start_date: "2026-05-01" },
  { id: 6, vehicle_id: null, car: "", start_date: "2026-05-02" },
  { id: 7, vehicle_id: null, car: null, start_date: "2026-05-03" },
  { id: 8, vehicle_id: null, car: "c8 corvette", start_date: "2026-05-04" },
  { id: 9, vehicle_id: null, car: "alfa", start_date: "2026-05-05" },
  { id: 10, vehicle_id: null, car: "BMW", start_date: "2026-05-06" },
  { id: 11, vehicle_id: null, car: "bmw 2002", start_date: "2026-05-07" },
];
const unmatchedVehicles = [{ id: 10, name: "C8 Corvette " }, { id: 11, name: "Civic Type R" }];
const unmatchedCases = [
  { name: "the mixed logbook", events: unmatchedEvents, vehicles: unmatchedVehicles },
  { name: "an empty garage", events: unmatchedEvents, vehicles: [] },
  { name: "no events", events: [], vehicles: unmatchedVehicles },
].map((c) => ({ ...c, expected: unmatchedCars(c.events, c.vehicles) }));
writeFileSync(
  path.join(OUT_DIR, "garage-unmatched.json"),
  JSON.stringify(
    {
      description:
        "Cars the logbook names that the garage lacks, captured from public/js/garage.js: unmatchedCars " +
        "groups unlinked events by trimmed, lower-cased car text (the server's matching rule), drops names " +
        "the garage has, spells each group as its latest event does, and orders most events first, then " +
        "by a code-unit name compare. Ports must match every row in order. Regenerate with " +
        "`npm run contracts:logic`; never hand-edit.",
      source: "public/js/garage.js",
      cases: unmatchedCases,
    },
    null,
    2
  ) + "\n"
);

// ---- share with a coach (NS-38): the profile and the grant's wording ----------
//
// The form's field spec (so a port renders the same labels, kinds and caps),
// profileSections over profiles chosen for the ways a port goes wrong — a
// whitespace-only field (dropped), a `false` yes/no (said, as "No"), an unknown
// select value (said as written), a group with nothing left (dropped) — plus
// profileBody over raw form values, and the three wording functions around
// their boundaries. studentLine's dates pass through an identity formatter, so
// the fixture pins the sentence and each port supplies its own dates.
const COACH_NOW = Date.UTC(2026, 8, 29, 12);
const H = 3_600_000;
const D = 24 * H;
const coachProfiles = [
  null,
  {},
  { occupation: "   ", goals: "Trail braking into T1" },
  { helmet_rating: "SA2020", head_neck: "hans", gloves: false, shoes: true },
  { helmet_rating: "SA2010", first_track_year: 2019, experience: "Karting\nAutocross" },
  {
    occupation: "Engineer", first_track_year: 2019, experience: "Autocross since 2015", license: "NASA HPDE4",
    instruction: "Two schools", helmet: "Bell GP3", helmet_rating: "FIA8859", head_neck: "hybrid",
    suit: "SFI 3.2A/5", gloves: true, shoes: true, gear_notes: "Glasses", goals: "Consistency", for_instructor: "Left wrist",
  },
];
const coachFormValues = [
  {},
  { occupation: "  Pilot ", first_track_year: "2019", helmet_rating: "", gloves: "yes", shoes: "no", goals: "" },
  { first_track_year: " ", gloves: "", shoes: true, head_neck: "other" },
];
const coachingFixture = {
  generatedFrom: ["public/js/profile.js", "public/js/coaching.js"],
  now: COACH_NOW,
  groups: PROFILE_GROUPS,
  sections: coachProfiles.map((profile) => ({ profile, sections: profileSections(profile) })),
  bodies: coachFormValues.map((values) => ({ values, body: profileBody(values) })),
  studentLines: [
    { event_count: 0, last_event_date: null },
    { event_count: 1, last_event_date: "2026-04-10" },
    { event_count: 12, last_event_date: "2026-09-27" },
    { event_count: 3, last_event_date: null },
  ].map((student) => ({ student, line: studentLine(student, (d) => d) })),
  lastViewed: [null, COACH_NOW + 5_000, COACH_NOW - 59 * 60_000, COACH_NOW - H, COACH_NOW - 23.9 * H, COACH_NOW - D,
    COACH_NOW - 13.9 * D, COACH_NOW - 14 * D, COACH_NOW - 59.9 * D, COACH_NOW - 60 * D]
    .map((at) => ({ last_viewed_at: at, text: lastViewedText(at, COACH_NOW) })),
  inviteExpiry: [COACH_NOW + 7 * D - 1_000, COACH_NOW + 36 * H, COACH_NOW + 25 * H, COACH_NOW + 24 * H,
    COACH_NOW + 23.5 * H, COACH_NOW + H, COACH_NOW + 59 * 60_000, COACH_NOW, COACH_NOW - D]
    .map((at) => ({ expires_at: at, text: inviteExpiryText(at, COACH_NOW) })),
};
writeFileSync(path.join(OUT_DIR, "coaching.json"), JSON.stringify(coachingFixture, null, 2) + "\n");

// --- coach comments (NS-52) ---------------------------------------------------
// public/js/comments.js: how a thread is grouped and ordered, where a placed
// comment is, and every sentence. Rows are { args, expected }; the ports call
// the same function with the same arguments.
{
  const C = commentsJs;
  const cm = (id, over = {}) => ({
    id, coach_id: 2, session_id: 10, lap_id: null, dist_m: null, body: `c${id}`, created_at: id * 1000, edited_at: null,
    author: { id: 2, name: "Sam Lee", picture: null }, mine: false, seen: false, ...over,
  });
  const session = { id: 10, laps: [{ id: 101, lap_num: 1, time_ms: 95000 }, { id: 102, lap_num: 2, time_ms: 94000 }] };
  // Out of order on purpose: a lap's own are sorted by place (unplaced last)
  // then time, the session's by time; another session's and a deleted lap's
  // are dropped.
  const list = [
    cm(1, { lap_id: 102 }), cm(2, { lap_id: 102, dist_m: 900 }), cm(3), cm(4, { lap_id: 101, mine: true }),
    cm(5, { lap_id: 102, dist_m: 300, seen: true }), cm(6, { session_id: 11 }), cm(7, { lap_id: 999 }),
    cm(8, { coach_id: 7, author: { id: 7, name: "Kim Park", picture: null } }), cm(9, { lap_id: 102, dist_m: 300, created_at: 1 }),
  ];
  const corners = [{ n: 1, k0: 10, k1: 20 }, { n: 2, k0: 55, k1: 70 }];
  const now = 20 * 24 * 3600 * 1000;
  const feedRow = (over = {}) => ({
    ...cm(1), student: null, event_id: 3, track_name: "VIR", start_date: "2026-05-01", session_label: "Session 2", lap_num: 6, ...over,
  });
  const reply = feedRow({ id: 2, author: { id: 9, name: "Alex R.", picture: null }, student: { id: 9, name: "Alex R." }, lap_num: null });
  const rows = (fn, argsList) => argsList.map((args) => ({ args, expected: fn(...args) }));
  const fixture = {
    generatedFrom: ["public/js/comments.js"],
    constants: {
      COMMENT_MAX_CHARS: C.COMMENT_MAX_CHARS,
      COMMENTS_HEADING: C.COMMENTS_HEADING,
      COMMENT_PLACEHOLDER: C.COMMENT_PLACEHOLDER,
      REPLY_PLACEHOLDER: C.REPLY_PLACEHOLDER,
      WHOLE_SESSION: C.WHOLE_SESSION,
      COMMENT_OFFLINE: C.COMMENT_OFFLINE,
      THREAD_CLOSED: C.THREAD_CLOSED,
      REPORT_LABEL: C.REPORT_LABEL,
      REPORT_EMAIL: C.REPORT_EMAIL,
    },
    commentLength: rows(C.commentLength, [["  🏁🏁\r\n ok "], [""], ["x".repeat(1001)], ["a\nb"]]),
    commentThreads: rows(C.commentThreads, [[list], [[]]]),
    groupComments: rows(C.groupComments, [[list, session], [list.filter((c) => c.coach_id === 7), session], [[], session]]),
    commentCounts: rows(C.commentCounts, [[list], [[]]]),
    commentCountText: rows(C.commentCountText, [[{ count: 3, unread: 1 }], [{ count: 1, unread: 0 }], [{ count: 2, unread: 2 }], [null]]),
    commentPlace: rows(C.commentPlace, [
      [1240, 20, corners, "metric"], [1240, 20, corners, "imperial"], [600, 20, corners, "metric"], [100, 20, corners, "metric"],
      [300, 20, corners, "imperial"], [600, 20, [], "metric"], [0, 20, corners, "metric"], [null, 20, corners, "metric"],
    ]),
    placeFromCursor: rows(C.placeFromCursor, [[62.04, 20], [0, 20], [-1, 20], [10.5, 25], [0.025, 20], [3, 0]]),
    commentMarkers: rows(C.commentMarkers, [[list, 102, 1000], [list, 102, 600], [list, 101, 1000], [list, 102, 0]]),
    canReply: rows(C.canReply, [[{ active: true }], [{ active: false }], [null]]),
    threadTitle: rows(C.threadTitle, [
      [{ name: "Sam Lee", active: true }, true], [{ name: "Sam Lee", active: false }, true], [{ name: null, active: true }, true],
      [null, true], [{ name: "Sam Lee", active: true }, false],
    ]),
    coachAudienceNote: rows(C.coachAudienceNote, [["Alex R."], [null]]),
    reportSubject: rows(C.reportSubject, [[42]]),
    reportBody: rows(C.reportBody, [[42]]),
    commentError: rows(C.commentError, [[null, null], [429, "x"], [409, "x"], [404, "not found"], [400, "a comment can't be empty"], [500, null]]),
    commentWhen: rows(C.commentWhen, [
      [now - 5_000, now], [now - 59_999, now], [now - 60_000, now], [now - 59 * 60_000, now], [now - 3_600_000, now],
      [now - 5 * 3_600_000, now], [now - 86_400_000, now], [now - 6 * 86_400_000, now], [now - 7 * 86_400_000, now], [now + 5_000, now],
    ]),
    feedLine: rows(C.feedLine, [
      [feedRow()], [reply], [feedRow({ track_name: null })], [feedRow({ lap_num: null, session_label: null })],
      [feedRow({ author: { id: 2, name: null, picture: null } })], [{ ...reply, author: { id: 9, name: null, picture: null } }],
    ]),
    unreadLine: rows(C.unreadLine, [
      [{ unread: 0, comments: [feedRow({ seen: true })] }], [{ unread: 1, comments: [feedRow()] }],
      [{ unread: 2, comments: [feedRow(), feedRow({ id: 5 })] }], [{ unread: 2, comments: [feedRow(), reply] }],
      [{ unread: 60, comments: [feedRow()] }], [{ unread: 3, comments: [] }], [null],
    ]),
  };
  writeFileSync(path.join(OUT_DIR, "comments.json"), JSON.stringify(fixture, null, 2) + "\n");
  console.log("wrote contracts/logic/comments.json");
}

// ---- swaps between sessions (migration 0030): the picker's pure half ---------
//
// swapSessionEvent over one event list for several (car, date) pairs, and
// swapSessionChoices over a few session lists. The rows are chosen for the ways
// a port goes wrong: a date on a weekend's second day (days cover the start
// plus days − 1), a half day (rounds up to one), a fractional two-and-a-half
// days (three), a date the day after an event ends, another car's event on the
// same date, a null vehicle_id, and two events covering one date on the same
// car (the later start wins, then the higher id); and for the choices, a blank
// and a whitespace label (named by place), one lap (singular) and none.
const swapEvents = [
  { id: 1, vehicle_id: 10, start_date: "2026-05-02", days: 2 },
  { id: 2, vehicle_id: 10, start_date: "2026-06-06", days: 0.5 },
  { id: 3, vehicle_id: 10, start_date: "2026-07-10", days: 2.5 },
  { id: 4, vehicle_id: 11, start_date: "2026-05-02", days: 1 },
  { id: 5, vehicle_id: null, start_date: "2026-08-01", days: 1 },
  { id: 6, vehicle_id: 10, start_date: "2026-09-12", days: 3 },
  { id: 7, vehicle_id: 10, start_date: "2026-09-13", days: 1 },
  { id: 8, vehicle_id: 10, start_date: "2026-09-13", days: 1 },
];
const swapEventCases = [
  [10, "2026-05-02"], [10, "2026-05-03"], [10, "2026-05-04"], [11, "2026-05-02"], [11, "2026-05-03"],
  [10, "2026-06-06"], [10, "2026-06-07"], [10, "2026-07-12"], [10, "2026-07-13"], [10, "2026-08-01"],
  [10, "2026-09-12"], [10, "2026-09-13"], [10, "2026-09-14"], [10, ""],
].map(([vehicle_id, date]) => ({
  vehicle_id,
  date,
  event_id: swapSessionEvent(vehicle_id, date, swapEvents)?.id ?? null,
}));
const swapSessionLists = [
  [
    { id: 21, label: "Morning", laps: [{}, {}, {}, {}, {}] },
    { id: 22, label: null, laps: [{}] },
    { id: 23, label: "   ", laps: [] },
    { id: 24, label: " Session 4 ", laps: [{}, {}] },
  ],
  [],
];
const swapFixture = {
  description:
    "The swap-between-sessions picker (migration 0030) captured from public/js/garage.js: " +
    "swapSessionEvent finds the event on a car whose days cover a swap date (eventLastDay is its " +
    "last day), swapSessionChoices words that event's sessions as picker rows (id null: the " +
    "event's start) and defaultSwapChoice is the row the server picks unasked. Ports must match " +
    "every field. Regenerate with `npm run contracts:logic`; never hand-edit.",
  source: "public/js/garage.js",
  events: swapEvents,
  eventCases: swapEventCases,
  lastDays: swapEvents.map((e) => ({ event_id: e.id, last_day: eventLastDay(e) })),
  choiceCases: swapSessionLists.map((sessions) => ({
    sessions,
    choices: swapSessionChoices(sessions),
    default: defaultSwapChoice(sessions),
  })),
};
writeFileSync(path.join(OUT_DIR, "garage-swap.json"), JSON.stringify(swapFixture, null, 2) + "\n");

// ---- units: the unit-system conversions (public/js/units.js) -----------------
//
// Every display site on every client goes through these, and the inputs are
// chosen for the two places a port goes wrong: JavaScript's Math.round (ties
// toward +infinity, so -2.5 → -2) and Number.prototype.toFixed, which rounds
// the double's *exact* value — (0.15).toFixed(1) is "0.1", not "0.2". The
// units-independent inputs (a stored km/h, °F, or metre) are run through both
// systems so a port that forgets to branch differs on half the rows.
const unitIds = UNIT_SYSTEMS.map(([id]) => id);
const both = (inputs, run) => unitIds.flatMap((units) => inputs.map((input) => run(input, units)));
const unitsFixture = {
  description:
    "Unit-system conversions captured from public/js/units.js (and the tread-depth helpers in " +
    "public/js/garage.js). Storage never changes with the preference — temperatures whole °F, " +
    "speeds km/h, distances metres — so these pin only how a number is shown and read back. " +
    "Regenerate with `npm run contracts:logic`.",
  source: "public/js/units.js",
  systems: unitIds,
  default: DEFAULT_UNITS,
  speedKph: both(
    [
      [194.5, 0], [150.1, 0], [100, 0], [0, 0], [120.5, 0], [2.5, 0],
      // toFixed on the exact binary value: 0.15 is 0.1499999…
      [100, 1], [0.15, 1], [194.5, 2],
    ],
    ([kph, dp], units) => ({ kph, dp, units, output: fmtSpeedKph(kph, units, dp) })
  ),
  // The recorder's read-out path (m/s), as a number: the caller rounds.
  speedMps: both([30, 0, 44.7, 0.5], (mps, units) => ({ mps, units, output: convSpeedMps(mps, units) })),
  dist: both(
    [0, 12.5, 100, 402.336, 800, 804.672, 940, 1234.5, 1500, 1609.344, 2000, 2400, 4000],
    (m, units) => ({ m, units, output: fmtDist(m, units) })
  ),
  accuracy: both([0.4, 4.2, 4.5, 13.7, 20], (m, units) => ({ m, units, output: fmtAccuracy(m, units) })),
  // The car's odometer (#192), whole units with hand-grouped thousands. 999.5
  // km is the half that rounds up into a new group, 804.672 km is exactly
  // 500 mi, and 0.4 rounds to zero.
  odometer: both([0, 0.4, 999.5, 804.672, 71130, 1234567], (km, units) => ({ km, units, output: fmtOdometer(km, units) })),
  temp: both([-40, -1, 0, 31, 32, 33, 72, 100, 150], (f, units) => ({
    f,
    units,
    display: tempToDisplay(f, units),
    text: fmtTemp(f, units),
  })),
  tempToStored: both(
    [-40, -0.5, 0, 0.5, 22, 22.5, 36.6, 65, 72, 72.4, 72.5, 150],
    (v, units) => ({ v, units, output: tempToStored(v, units) })
  ),
  tempInputSpec: Object.fromEntries(unitIds.map((units) => [units, tempInputSpec(units)])),
  wearLimitHint: both(PART_KINDS.map(([kind]) => kind), (kind, units) => ({
    kind,
    units,
    output: wearLimitHint(kind, units),
  })),
  defaultMeasurementUnit: both(PART_KINDS.map(([kind]) => kind), (kind, units) => ({
    kind,
    units,
    output: defaultMeasurementUnit(kind, units),
  })),
};
writeFileSync(path.join(OUT_DIR, "units.json"), JSON.stringify(unitsFixture, null, 2) + "\n");
writeFileSync(path.join(OUT_DIR, "remote-attach.json"), JSON.stringify(remoteFixture, null, 2) + "\n");
console.log(
  `wrote contracts/logic/geo-laps.json (${points.length} points, ${fixture.expected.laps.length} laps)`
);
console.log(
  `wrote contracts/logic/recorder.json (${rec.fixes.length} fixes, ${recorderFixture.expected.laps.length} laps)`
);
console.log(`wrote contracts/logic/channels.json (${channelsFixture.expected.chIdx.length} laps)`);
console.log(`wrote contracts/logic/lap-delta.json (${lapDeltaFixture.expected.slowVsRef.length} grid points)`);
console.log(`wrote contracts/logic/compare-laps.json (${cmpRows.length} pickable laps)`);
console.log(`wrote contracts/logic/sectors.json (${sectorsFixture.expected.session.laps.length} laps split)`);
console.log(`wrote contracts/logic/gears.json (${gearsFixture.expected.shiftPoints.gears.length} gears with upshifts)`);
console.log(`wrote contracts/logic/limits.json (${limitsFixture.expected.markers.length} markers placed)`);
console.log(
  `wrote contracts/logic/grip.json (peak ${gripFixture.expected.peak.toFixed(3)} G over ` +
    `${gripFixture.expected.session.all.samples} samples)`
);
console.log(`wrote contracts/logic/corners.json (${cornersFixture.expected.session.length} corners in the session)`);
console.log(
  `wrote contracts/logic/balance.json (reference gain ${balanceFixture.expected.refGain.toFixed(5)}/m, ` +
    `"${balanceFixture.expected.summary}")`
);
console.log(
  `wrote contracts/logic/health.json (${healthFixture.expected.session.columns.length} columns, ` +
    `"${healthFixture.expected.summaryUs}")`
);
console.log(
  `wrote contracts/logic/live-timing.json (${ltFixes.length} fixes, ${liveTimingFixture.expected.lapCount} laps)`
);
console.log(`wrote contracts/logic/garage-status.json (${garageFixture.cases.length} wear cases)`);
console.log(`wrote contracts/logic/garage-logbook.json (${logbookCases.length} cars)`);
console.log(`wrote contracts/logic/garage-unmatched.json (${unmatchedCases.length} cases)`);
console.log(`wrote contracts/logic/coaching.json (${coachingFixture.sections.length} profiles)`);
console.log(`wrote contracts/logic/garage-swap.json (${swapEventCases.length} dates)`);
console.log(`wrote contracts/logic/car-catalog-match.json (${catalogQueries.length} queries, ${prefillCases.length} pre-fill cases)`);
console.log(`wrote contracts/logic/units.json (${unitsFixture.dist.length} distances, ${unitsFixture.temp.length} temperatures)`);
console.log(`wrote contracts/logic/remote-attach.json (${attachCases.length} cases)`);
console.log(`wrote contracts/logic/checklist.json (${DEFAULT_CHECKLIST.length} items)`);
console.log(`wrote contracts/logic/consistency.json (${consistencyCases.length} cases)`);
console.log(`wrote contracts/logic/setups.json (${setupsFixture.fields.length} field/unit rows)`);
console.log(`wrote contracts/logic/costs.json (${costsFixture.dollarsToCents.length} dollar inputs)`);
console.log(`wrote contracts/logic/wrapped.json (${wrappedSeasons.length} seasons)`);
console.log(`wrote contracts/logic/event-form.json (${eventFormCases.length} cases)`);
console.log(`wrote contracts/logic/entitlement.json (${entitlementCases.length} cases)`);
console.log(`wrote contracts/logic/lap-clips.json (${clipCases.length} inputs, ${clipOfferCases.length} reviews)`);
console.log(
  `wrote contracts/logic/video-parsers.json (${videoCases.length} clips) and contracts/logic/video/*.mp4`
);
console.log(`wrote contracts/logic/vbo-parsers.json (${vboCases.length} files) and contracts/logic/vbo/*.vbo`);
console.log(`wrote contracts/logic/csv-parsers.json (${csvCases.length} files) and contracts/logic/csv/*.csv`);
console.log(
  `wrote contracts/logic/smartycam-parsers.json (${smartyCamCases.length} files) and contracts/logic/smartycam/*.mov`
);

// ---- YouTube (NS-46): which control a lap's video panel offers --------------
//
// youtubeOffer over clip × entitlement × me × read-only, youtubeStatusLine over
// the GET /api/clips/:id/youtube shape, and every sentence the feature says.
// The rows are chosen for the ways a port goes wrong: 99.6% reads 99 (floored,
// and never 100 before done), a revoked connection reads `connect` rather than
// `upload`, a lapsed owner with a `done` upload reads `done` (the link isn't
// Pro) and with one on its way reads `pending`, a coach reads `none` whatever
// the upload's state, and a waiting note wins over the percentage.
const ytPro = { tier: "pro", source: "apple", expires_at: FIXED_EXPIRY, auto_renew: true };
const ytFree = { tier: "free", source: null, expires_at: null, auto_renew: null };
const ytLapsed = { tier: "free", source: "apple", expires_at: 1_700_000_000_000, auto_renew: false };
const ytMe = (o = {}) => ({ youtube: { available: true, connected: true, account: "me@example.com", channel_title: null, ...o } });
const ytClip = (status, o = {}) => ({
  id: 7,
  duration_ms: 108_000,
  lap_offset_ms: 3_317,
  youtube: status ? { status, video_id: status === "done" ? "abc" : null, url: status === "done" ? "https://youtu.be/abc" : null, privacy: "unlisted", ...o } : null,
});
const offerCases = [
  ["pro, connected, no upload", ytClip(null), ytPro, ytMe(), false],
  ["pro, never connected", ytClip(null), ytPro, ytMe({ connected: false, account: null }), false],
  ["pro, revoked connection", ytClip(null), ytPro, ytMe({ connected: false }), false],
  ["pro, revoked connection, failed upload", ytClip("failed"), ytPro, ytMe({ connected: false }), false],
  ["pro, queued", ytClip("queued"), ytPro, ytMe(), false],
  ["pro, uploading", ytClip("uploading"), ytPro, ytMe(), false],
  ["pro, done", ytClip("done"), ytPro, ytMe(), false],
  ["pro, failed", ytClip("failed"), ytPro, ytMe(), false],
  ["free, no upload", ytClip(null), ytFree, ytMe(), false],
  ["free, not connected", ytClip(null), ytFree, ytMe({ connected: false, account: null }), false],
  ["lapsed, done", ytClip("done"), ytLapsed, ytMe(), false],
  ["lapsed, uploading", ytClip("uploading"), ytLapsed, ytMe(), false],
  ["lapsed, failed", ytClip("failed"), ytLapsed, ytMe(), false],
  ["feature unavailable", ytClip("done"), ytPro, ytMe({ available: false }), false],
  ["no /me cached", ytClip(null), ytPro, null, false],
  ["no clip", null, ytPro, ytMe(), false],
  ["coach, done", ytClip("done"), ytPro, ytMe(), true],
  ["coach, uploading", ytClip("uploading"), ytPro, ytMe(), true],
  ["coach, nothing", ytClip(null), ytPro, ytMe(), true],
].map(([name, clip, entitlement, me, readOnly]) => ({
  name,
  clip,
  entitlement,
  me,
  readOnly,
  offer: youtubeOffer(clip, entitlement, me, readOnly),
}));
const statusCases = [
  { status: "queued", progress: 0, privacy: "unlisted", url: null, error: null },
  { status: "queued", progress: 0, privacy: "unlisted", url: null, error: "Waiting for YouTube — uploads continue tomorrow." },
  { status: "uploading", progress: 0.4, privacy: "unlisted", url: null, error: null },
  { status: "uploading", progress: 0.996, privacy: "public", url: null, error: null },
  { status: "uploading", progress: 1, privacy: "public", url: null, error: null },
  { status: "uploading", progress: 0.0049, privacy: "private", url: null, error: null },
  { status: "uploading", progress: 0.5, privacy: "private", url: null, error: "Waiting for YouTube — uploads continue tomorrow." },
  { status: "done", progress: 1, privacy: "unlisted", url: "https://youtu.be/abc", error: null },
  { status: "done", progress: 1, privacy: "public", url: "https://youtu.be/abc", error: null },
  { status: "done", progress: 1, privacy: "private", url: "https://youtu.be/abc", error: null },
  { status: "failed", progress: 0.2, privacy: "unlisted", url: null, error: "YouTube was disconnected." },
  { status: "failed", progress: 0, privacy: "unlisted", url: null, error: null },
  // The event detail's shape: no progress.
  { status: "uploading", video_id: null, url: null, privacy: "unlisted" },
].map((upload) => ({ upload, line: youtubeStatusLine(upload), pending: youtubeIsPending(upload) }));
const youtubeFixture = {
  description:
    "NS-46 (public/js/youtube.js): which control a lap's video panel offers (youtubeOffer), the status " +
    "line under it (youtubeStatusLine, youtubeIsPending), the request refusals and Settings' account line " +
    "in words, and every fixed sentence. Ports (YouTubeUpload in the iOS Kit and Android :core) must match " +
    "each value exactly. Regenerate with `npm run contracts:logic`; never hand-edit.",
  source: "public/js/youtube.js",
  privacy: YOUTUBE_PRIVACY,
  defaultPrivacy: YOUTUBE_DEFAULT_PRIVACY,
  connectText: YOUTUBE_CONNECT_TEXT,
  links: YOUTUBE_LINKS,
  permissionsUrl: GOOGLE_PERMISSIONS_URL,
  kidsText: YOUTUBE_KIDS_TEXT,
  deleteNote: YOUTUBE_DELETE_NOTE,
  disconnectNote: YOUTUBE_DISCONNECT_NOTE,
  offline: YOUTUBE_OFFLINE,
  resultText: YOUTUBE_RESULT_TEXT,
  offers: offerCases,
  statusLines: statusCases,
  requestErrors: [
    "youtube upload limit", "youtube not connected", "already on youtube", "youtube upload in progress",
    "clip not ready", "pro required", "title must be at most 100 characters", "",
  ].map((message) => ({ message, text: youtubeRequestError(message) })),
  accountLines: [
    { available: false, connected: false, account: null, channel_title: null },
    { available: true, connected: false, account: null, channel_title: null },
    { available: true, connected: false, account: "me@example.com", channel_title: "Fast Laps" },
    { available: true, connected: true, account: "me@example.com", channel_title: null },
    { available: true, connected: true, account: "me@example.com", channel_title: "Fast Laps" },
    { available: true, connected: true, account: null, channel_title: null },
  ].map((youtube) => ({ youtube, line: youtubeAccountLine(youtube) })),
};
writeFileSync(path.join(OUT_DIR, "youtube.json"), JSON.stringify(youtubeFixture, null, 2) + "\n");
console.log(`wrote contracts/logic/youtube.json (${offerCases.length} offers, ${statusCases.length} status lines)`);

// ---------------------------------------------------------------------------
// Video-synced lap analysis (NS-51): public/js/video-sync.js. The playhead is
// a fractional grid index derived from each lap's lapTimeSeries curve and its
// clip's lap_offset_ms. What is worth pinning: the binary search's clamping at
// and past both ends and its exact landing on a grid point; the clip-time round
// trips, including the run-up and roll-out outside the lap; both sync modes for
// a fast and a slow lap, with the gap's sign (B ahead is positive) and a master
// swap that still reports A's delta; the length-mismatch switch to matching by
// fraction; followRate clamped at both ends and needsResync's strict bound; and
// every word — the corner placement rule and both unit systems. A port that
// rounds a negative tie the other way, or spells `>` as `>=`, fails one row.
const vsN = 30;
const vsLatG = Array.from({ length: vsN }, (_, k) => (k >= 10 && k <= 14 ? 1.1 : k >= 22 && k <= 25 ? 0.8 : 0.05));
const vsSpeedA = Array.from({ length: vsN }, (_, k) => round1(k >= 10 && k <= 14 ? 90 + 3 * Math.sin(k) : 160 + 6 * Math.sin(k / 3)));
const vsSpeedB = vsSpeedA.map((v, k) => round1(k >= 10 && k <= 14 ? v - 20 : v - 4));
const vsEntryA = {
  n: 3,
  timeMs: 15000,
  speed: vsSpeedA,
  latG: vsLatG,
  throttle: vsSpeedA.map((v) => (v > 100 ? 100 : 20)),
  brake: vsSpeedA.map((_, k) => (k === 9 ? 70 : k === 21 ? 9.5 : 0)),
  gear: vsSpeedA.map((v) => (v > 100 ? 4 : 3)),
};
const vsEntryB = { n: 5, timeMs: 16200, speed: vsSpeedB, latG: vsLatG };
// A lap a fifth shorter: past LENGTH_MISMATCH_WARN, so matched by fraction.
const vsEntryShort = { n: 7, timeMs: 12600, speed: vsSpeedB.slice(0, 24) };
const vsClipA = { lapOffsetMs: 3000, durationMs: 22000 };
const vsClipB = { lapOffsetMs: 3317, durationMs: 23600 };
// A cut that started late and stopped early: the side is on replay outside it.
const vsClipLate = { lapOffsetMs: 500, durationMs: 9000 };
const vsA = makeSide("A", vsEntryA, 20, vsClipA);
const vsB = makeSide("B", vsEntryB, 20, vsClipB);
const vsShort = makeSide("B", vsEntryShort, 20, null);
const vsLate = makeSide("A", vsEntryA, 20, vsClipLate);
const vsCorners = sessionCorners({ v: 1, dStepM: 20, laps: [vsEntryA, vsEntryB] });
const vsT = [0, 1, 3, 6];
const vsPlayheads = [
  ["place, fast master", { a: vsA, b: vsB }, "A", 8.25, "place"],
  ["time, fast master", { a: vsA, b: vsB }, "A", 8.25, "time"],
  ["place, slow master (swapped)", { a: vsA, b: vsB }, "B", 8.25, "place"],
  ["time, slow master (swapped)", { a: vsA, b: vsB }, "B", 8.25, "time"],
  ["place, at the line", { a: vsA, b: vsB }, "A", 0, "place"],
  ["place, in the run-up", { a: vsA, b: vsB }, "A", -1.5, "place"],
  ["place, rolling out", { a: vsA, b: vsB }, "A", 15.5, "place"],
  ["time, rolling out", { a: vsA, b: vsB }, "A", 15.5, "time"],
  ["place, by fraction", { a: vsA, b: vsShort }, "A", 7, "place"],
  ["time, by fraction", { a: vsA, b: vsShort }, "A", 7, "time"],
  ["one-sided", { a: vsA, b: null }, "A", 4, "place"],
  ["late clip, before it", { a: vsLate, b: null }, "A", -1, "place"],
  ["late clip, past its end", { a: vsLate, b: null }, "A", 10, "place"],
].map(([name, sides, masterKey, eMaster, mode]) => ({
  name,
  sides: sides.b === vsB ? "AB" : sides.b === vsShort ? "AShort" : sides.a === vsLate ? "Late" : "A",
  masterKey,
  eMaster,
  mode,
  state: playheadAt(sides, masterKey, eMaster, mode),
}));
const vsTextAt = (sides, e, mode) => playheadAt(sides, "A", e, mode);
const vsTexts = [
  ["in a corner", { a: vsA, b: vsB }, valueAt(vsA.t, 12), "place"],
  ["a straight after a corner", { a: vsA, b: vsB }, valueAt(vsA.t, 18.5), "place"],
  ["before T1, braking", { a: vsA, b: null }, valueAt(vsA.t, 9), "place"],
  ["brake under the word threshold", { a: vsA, b: null }, valueAt(vsA.t, 21), "place"],
  ["the gap in time mode", { a: vsA, b: vsB }, 12, "time"],
  ["before the line", { a: vsA, b: vsB }, -1, "place"],
  ["after the line", { a: vsA, b: vsB }, 16, "place"],
].flatMap(([name, sides, e, mode]) =>
  ["imperial", "metric"].map((units) => ({
    name,
    units,
    sides: sides.b ? "AB" : "A",
    eMaster: e,
    mode,
    text: playheadText(vsTextAt(sides, e, mode), vsCorners, units),
  })),
);
const vsRefLaps = [
  { lap_num: 1, time_ms: 95000 },
  { lap_num: 2, time_ms: 91000 },
  { lap_num: 3, time_ms: 92000 },
  { lap_num: 4, time_ms: 90500 }, // typed in: no channel entry
];
const vsRefCh = [{ timeMs: 95000 }, { timeMs: 91000 }, { timeMs: 92000 }];
const vsMatched = matchLapsToChannels(vsRefLaps, vsRefCh);
const vsCrawl = makeSide("B", { ...vsEntryB, speed: vsSpeedB.map(() => 10) }, 20, null);
const videoSyncFixture = {
  description:
    "NS-51 (public/js/video-sync.js): the lap stage's playhead — grid index from a clip time and back, " +
    "both sync modes, the follower's rate, the re-seek bound, the words, the reference lap and the stage's " +
    "sides. Ports (VideoSync in the iOS Kit and Android :core) must reproduce numbers to 1e-9 and strings " +
    "exactly. Sides are rebuilt from `input` with makeSide. Regenerate with `npm run contracts:logic`; never hand-edit.",
  source: "public/js/video-sync.js",
  constants: {
    syncModes: SYNC_MODES,
    defaultSyncMode: DEFAULT_SYNC_MODE,
    resyncMs: RESYNC_MS,
    followRateMin: FOLLOW_RATE_MIN,
    followRateMax: FOLLOW_RATE_MAX,
    brakingWordPct: BRAKING_WORD_PCT,
  },
  input: {
    dStepM: 20,
    entryA: vsEntryA,
    entryB: vsEntryB,
    entryShort: vsEntryShort,
    clipA: vsClipA,
    clipB: vsClipB,
    clipLate: vsClipLate,
    // What each row's `sides` names, every side built by makeSide(key, entry, dStepM, clip).
    sidesLegend: {
      AB: "a: entryA + clipA, b: entryB + clipB",
      AShort: "a: entryA + clipA, b: entryShort, no clip",
      A: "a: entryA + clipA, no b",
      Late: "a: entryA + clipLate, no b",
      ACrawl: "a: entryA + clipA, b: entryB with every speed 10 km/h, no clip",
    },
  },
  expected: {
    timeCurveA: vsA.t,
    timeCurveB: vsB.t,
    corners: vsCorners,
    gridAtElapsed: [-1, 0, 0.5, 1, 2, 3, 4.5, 6, 9].map((e) => ({ t: vsT, e, k: gridAtElapsed(vsT, e) })),
    valueAt: [
      { series: [1, 3], k: 0.5 },
      { series: [1, 3], k: -4 },
      { series: [1, 3], k: 9 },
      { series: [], k: 1 },
    ].map((r) => ({ ...r, value: valueAt(r.series, r.k) })),
    sideAtClipTime: [1000, 3000, 9000, 18000, 20000].map((clipMs) => ({ clipMs, at: sideAtClipTime(vsA, clipMs) })),
    clipTimeAtGrid: [0, 0.5, 12.25, vsN - 1, 40].map((k) => ({ k, clipMs: clipTimeAtGrid(vsA, k) })),
    scrubRange: scrubRange(vsA),
    matchByFraction: { ab: matchByFraction(vsA, vsB), aShort: matchByFraction(vsA, vsShort) },
    playheadAt: vsPlayheads,
    followRate: [
      { sides: "AB", masterKey: "A", k: 12, rate: followRate({ a: vsA, b: vsB }, "A", 12) },
      { sides: "AB", masterKey: "B", k: 3.5, rate: followRate({ a: vsA, b: vsB }, "B", 3.5) },
      { sides: "ACrawl", masterKey: "A", k: 2, rate: followRate({ a: vsA, b: vsCrawl }, "A", 2) },
      { sides: "ACrawl", masterKey: "B", k: 2, rate: followRate({ a: vsA, b: vsCrawl }, "B", 2) },
      { sides: "A", masterKey: "A", k: 2, rate: followRate({ a: vsA, b: null }, "A", 2) },
    ],
    needsResync: [
      [1000, 1149],
      [1000, 1150],
      [1000, 1151],
      [1000, 849],
    ].map(([targetMs, actualMs]) => ({ targetMs, actualMs, resync: needsResync(targetMs, actualMs) })),
    fmtStageTime: [0, 36, 139.84, -1.5, -0.04, 59.96, 600.05].map((s) => ({ s, text: fmtStageTime(s) })),
    fmtDeltaS: [0.314, -0.12, 0.004, -0.005, 0.005, 1.995].map((d) => ({ d, text: fmtDeltaS(d) })),
    fmtGap: [
      [26.2, "metric"],
      [-26.2, "imperial"],
      [0.4, "metric"],
      [0.1, "imperial"],
    ].map(([gapM, units]) => ({ gapM, units, text: fmtGap(gapM, units) })),
    cornerPlace: [3, 10, 12, 14, 18, 22, 28].map((k) => ({ k, text: cornerPlace(vsCorners, k) })),
    playheadText: vsTexts,
    cornerStops: cornerStops(vsCorners, vsA.t),
    referenceLap: [0, 1, 2].map((chIdx) => ({ chIdx, ref: referenceLap(vsMatched, chIdx)?.chIdx ?? null })).concat([
      { chIdx: 0, alone: true, ref: referenceLap(matchLapsToChannels([vsRefLaps[0]], [vsRefCh[0]]), 0)?.chIdx ?? null },
    ]),
    stageSides: [
      [[0, 2, 1], 2],
      [[0, 2], 1],
      [[1], 1],
      [[], 1],
    ].map(([lit, opened]) => ({ lit, opened, sides: stageSides(lit, vsRefCh, opened) })),
  },
};
writeFileSync(path.join(OUT_DIR, "video-sync.json"), JSON.stringify(videoSyncFixture, null, 2) + "\n");
console.log(`wrote contracts/logic/video-sync.json (${vsPlayheads.length} playheads, ${vsTexts.length} texts)`);

// The channel panel's tabs and its x-axis + cursor (public/js/lap-axis.js).
// The panel is three tabs — Traces (delta, speed and the inputs on one axis),
// Grip, Car — and TAB_OF says where each channel's chart goes. The axis is
// distance or each lap's own elapsed time; the cursor is an axis value turned
// into each lit lap's grid index and fraction of its lap (the dot on the
// map). Worth pinning: a lap with no speed has a distance series but no time
// one; both ends of a lap are on it and a hair past is not; the slower lap
// falls behind on time while on distance both laps sit at one index with
// different fractions; the caller's lap order is kept and an off-lap lap is
// dropped; tick steps at both ends of TIME_TICK_STEPS; and the words, where a
// 59.96 s time rounds up into the next minute.
const axA = {
  n: 1,
  timeMs: 10000,
  speed: [100, 120, 140, 140, 120, 100, 110, 130, 150, 160, 160, 150],
  throttle: [50, 80, 100, 100, 60, 20, 60, 90, 100, 100, 100, 90],
};
const axB = {
  n: 2,
  timeMs: 11000,
  speed: [95, 110, 120, 120, 100, 90, 100, 120, 140, 150, 150],
  throttle: [40, 70, 90, 90, 50, 10, 50, 80, 95, 100, 100],
};
// No speed: a distance grid from its other channels, and no time series.
const axNoSpeed = { n: 3, timeMs: 9000, throttle: [10, 20, 30, 40] };
const axLaps = [axA, axB, axNoSpeed];
const axModes = ["distance", "time"];
const lapAxisFixture = {
  description:
    "The channel panel's tabs (TABS / TAB_OF in public/js/channel-graphs.js) and its x-axis and cursor " +
    "(public/js/lap-axis.js): each lap's series on the distance or time axis, the axis extent, the " +
    "interpolating search both ways, where each lit lap is at an axis value (grid index and fraction of " +
    "its lap — the map dot), the time-axis ticks and the cursor's words. Ports (LapAxis in the iOS Kit and " +
    "Android :core, plus each client's tab enum) must reproduce numbers to 1e-9 and strings exactly. " +
    "Regenerate with `npm run contracts:logic`; never hand-edit.",
  source: "public/js/lap-axis.js",
  constants: {
    axisModes: AXIS_MODES,
    defaultAxis: DEFAULT_AXIS,
    timeTickSteps: TIME_TICK_STEPS,
    timeTickTarget: TIME_TICK_TARGET,
    tabs: PANEL_TABS,
    tabOf: PANEL_TAB_OF,
  },
  input: { dStepM: 20, laps: axLaps },
  expected: {
    lapAxisSeries: axLaps.flatMap((_, i) => axModes.map((mode) => ({ lap: i, mode, xs: lapAxisSeries(axLaps[i], 20, mode) }))),
    axisExtent: axModes.map((mode) => ({ mode, x1: axisExtent(axLaps, 20, mode) })),
    gridAtAxis: [
      [0, "distance", -1],
      [0, "distance", 0],
      [0, "distance", 50],
      [0, "distance", 220],
      [0, "distance", 220.5],
      [1, "time", 0],
      [1, "time", 4.25],
      [1, "time", 11],
      [1, "time", 11.01],
      [2, "time", 1],
    ].map(([lap, mode, x]) => ({ lap, mode, x, k: gridAtAxis(lapAxisSeries(axLaps[lap], 20, mode), x) })),
    axisAtGrid: [
      [0, "time", -2],
      [0, "time", 0],
      [0, "time", 3.75],
      [0, "time", 11],
      [0, "time", 40],
      [1, "distance", 2.5],
    ].map(([lap, mode, k]) => ({ lap, mode, k, x: axisAtGrid(lapAxisSeries(axLaps[lap], 20, mode), k) })),
    axisPlaces: [
      ["distance", 100, [0, 1]],
      ["time", 5, [0, 1]],
      ["time", 5, [1, 0]],
      ["distance", 210, [1, 0]],
      ["time", 10.5, [0, 1, 2]],
      ["distance", 40, [2]],
      ["distance", 40, []],
    ].map(([mode, x, lit]) => ({ mode, x, lit, places: axisPlaces(axLaps, 20, mode, x, lit) })),
    timeAxisTicks: [0, 4, 10, 12.4, 61, 125, 400, 3000].map((x1) => ({ x1, ticks: timeAxisTicks(x1) })),
    fmtAxisSeconds: [0, 9.6, 59.5, 65, 600].map((s) => ({ s, text: fmtAxisSeconds(s) })),
    fmtAxisValue: [
      [83.46, "time", "imperial"],
      [59.96, "time", "metric"],
      [0.04, "time", "metric"],
      [1234.4, "distance", "metric"],
      [1234.4, "distance", "imperial"],
      [60.6, "distance", "metric"],
      [60.6, "distance", "imperial"],
      [null, "time", "metric"],
    ].map(([x, mode, units]) => ({ x, mode, units, text: fmtAxisValue(x, mode, units) })),
  },
};
writeFileSync(path.join(OUT_DIR, "lap-axis.json"), JSON.stringify(lapAxisFixture, null, 2) + "\n");
console.log("wrote contracts/logic/lap-axis.json");

// ---- the AI Coach (#320): what the phones port from public/js/ai-coach.js ----
//
// The entry points and their words, the request context, the error sentences,
// the model field, the reply's Markdown subset (as blocks and bold runs — the
// web draws them as HTML, the phones as text), the notes a kept reply makes,
// and the event-stream parser over the ways a stream arrives: CRLF, comments,
// unknown events, data that isn't JSON, a block cut off at the end. The ports
// also parse contracts/streams/ai-coach.sse itself.
{
  const A = await import("../public/js/ai-coach.js");
  const sseEvents = (chunks) => {
    const events = [];
    const p = A.createSseParser((event, data) => events.push({ event, data }));
    for (const c of chunks) p.push(c);
    p.end();
    return events;
  };
  const sseInputs = [
    ["event: text\ndata: {\"delta\":\"a\"}\n\n"],
    ["event: text\r\ndata: {\"delta\":\"crlf\"}\r\n\r\n"],
    ["event: text\r", "\ndata: {\"delta\":\"split cr\"}\r\n\r", "\n"],
    [": keepalive\n\n", "event: tool\ndata: {\"name\":\"x\",\"label\":\"Reading…\"}\n\n"],
    ["event: mystery\ndata: {\"a\":1}\n\nevent: text\ndata: not json\n\n"],
    ["data: {\"delta\":\"no event name\"}\n\n"],
    ["event:text\ndata:{\"delta\":\"no space\"}\n\n"],
    ["event: done\ndata: {\"stop\":\"end\",\"model\":\"m\"}"],
    ["event: text\ndata: {\"delta\":\"ab", "c\"}\n", "\n"],
    ["event: error\ndata: {\"error\":\"Anthropic is unavailable right now — try again shortly\",\"status\":502}\n\n"],
  ];
  const d = (y, m, day) => ({ year: y, month: m, day });
  const dates = [d(2026, 11, 26), d(2026, 1, 1), d(2026, 12, 31)];
  const replies = [
    "**Where the time is.** Your best lap.\n\n- **Brake release**: earlier.\n- Throttle\n\n1. One\n2) Two\n   continued\n\n## Next time\nPick one corner.",
    "Plain line one\nline two\n\n\n\nafter gaps",
    "* star item\n• bullet item\n- dash item\nnot a list",
    "<b>not html</b> and [a link](https://x) and `code`",
    "### **Bold heading**\n**unclosed bold\n1. **a** and **b**",
    "\r\nwindows\r\nlines\r\n",
    "",
  ];
  const models = [
    { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
    { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
    { id: "gpt-6.2-astra", label: "gpt-6.2-astra" },
  ];
  const aiCoachFixture = {
    generatedFrom: ["public/js/ai-coach.js"],
    name: A.COACH_NAME,
    proWhat: A.COACH_PRO_WHAT,
    offline: A.COACH_OFFLINE,
    disclaimer: A.COACH_DISCLAIMER,
    geminiNote: A.COACH_GEMINI_NOTE,
    providers: A.COACH_PROVIDERS,
    providerNames: ["anthropic", "openai", "gemini", "fake", ""].map((id) => ({ id, name: A.providerName(id) })),
    entries: A.COACH_ENTRIES,
    saveLabels: ["session", "compare", "event"].map((entry) => ({ entry, label: A.coachSaveLabel(entry) })),
    contexts: [
      ["session", { eventId: 3, sessionId: 9 }],
      ["session", { eventId: 3, sessionId: "tmp-1" }],
      ["session", { eventId: "12", sessionId: "40" }],
      ["session", { eventId: 3 }],
      ["compare", { lapId: 5, compareLapId: 6, trackId: 2 }],
      ["compare", { lapId: 5, compareLapId: 6 }],
      ["compare", { lapId: 5, compareLapId: 5, trackId: 2 }],
      ["compare", { lapId: 5, compareLapId: "tmp-2", trackId: 2 }],
      ["compare", { lapId: 0, compareLapId: 6 }],
      ["event", { eventId: 3, trackId: 2 }],
      ["event", { eventId: 3, trackId: "tmp-9" }],
      ["event", { eventId: -1, trackId: 2 }],
      ["event", { eventId: 1.5 }],
      ["mystery", { eventId: 3 }],
    ].map(([entry, ids]) => ({ entry, ids, context: A.coachContext(entry, ids) })),
    errorTexts: [
      [424, "provider rejected the key", "anthropic"],
      [424, "provider rejected the key", "openai"],
      [424, "provider rejected the key", "gemini"],
      [400, "no AI provider set up", "anthropic"],
      [502, "", "openai"],
      [429, "rate limited — too many AI Coach requests; wait a minute", "anthropic"],
      [424, "your Anthropic account is out of credit — add some in the Console.", "anthropic"],
      [502, "Anthropic is unavailable right now — try again shortly", "anthropic"],
      [400, "unknown AI provider", "fake"],
    ].map(([status, error, provider]) => ({ status, error, provider, text: A.coachErrorText(status, error, provider) })),
    models,
    modelInputs: ["", "   ", "claude-opus-5-5", "CLAUDE-OPUS-5-5", "Claude Sonnet 5.5", " claude-sonnet-5-5 ", "my-own-model", "gpt-6.2-astra"].map(
      (text) => ({ text, model: A.resolveModelInput(text, models) })
    ),
    placeholders: [null, "claude-sonnet-5-5"].map((defaultModel) => ({ defaultModel, text: A.modelPlaceholder(defaultModel) })),
    markdown: replies.map((text) => ({ text, blocks: A.coachMarkdownBlocks(text) })),
    boldRuns: ["plain", "**all bold**", "a **b** c **d**", "**unclosed", "****", "x ** y ** z", "**a**b**c**"].map((text) => ({
      text,
      runs: A.coachBoldRuns(text),
    })),
    plainText: replies.map((text) => ({ text, plain: A.coachPlainText(text) })),
    // Dates are calendar days ({ year, month 1–12, day }), not instants, so no
    // port has a time zone to get wrong.
    labels: dates.map((date) => ({ date, label: A.coachNotesLabel(new Date(date.year, date.month - 1, date.day)) })),
    notes: [
      [null, replies[0], dates[0]],
      ["", replies[1], dates[1]],
      ["My own note.\n\n", replies[2], dates[2]],
      ["  Earlier words  ", "**Short.**", dates[0]],
    ].map(([existing, reply, date]) => ({
      existing,
      reply,
      date,
      notes: A.appendCoachNote(existing, reply, new Date(date.year, date.month - 1, date.day)),
    })),
    sse: sseInputs.map((chunks) => ({ chunks, events: sseEvents(chunks) })),
  };
  writeFileSync(path.join(OUT_DIR, "ai-coach.json"), JSON.stringify(aiCoachFixture, null, 2) + "\n");
  console.log(`wrote contracts/logic/ai-coach.json (${aiCoachFixture.sse.length} streams, ${aiCoachFixture.markdown.length} replies)`);
}

// ---- heart rate on laps (NS-63) --------------------------------------------------
//
// public/js/heart-rate.js: matching a health store's samples to laps by clock
// time (the phones run it, `HeartRate` in the Kit and :core) and what every
// client shows. Every sample here is made up.
{
  const T0 = 1750000000000;
  // An out-lap, two timed laps, an in-lap that isn't one (a gap), a last lap,
  // and a lap typed in by hand with no crossings.
  const laps = [
    { timeMs: 121240, startT: 130.5, endT: 251.74 },
    { timeMs: 122100, startT: 251.74, endT: 373.84 },
    { timeMs: 123870, startT: 520.25, endT: 644.12 },
    { timeMs: 125000 },
  ];
  const windows = HR.lapWindows(T0, laps);
  const at = (s, bpm, source = "Apple Watch", lengthS = 0) => ({
    startMs: T0 + Math.round(s * 1000),
    endMs: T0 + Math.round((s + lengthS) * 1000),
    bpm,
    source,
  });
  const every = (stepS, fromS, toS, source, bpm = (i) => 140 + ((i * 7) % 31)) => {
    const out = [];
    for (let i = 0, s = fromS; s <= toS; i++, s = fromS + i * stepS) out.push(at(s, bpm(i), source));
    return out;
  };
  const watch = every(5, 100, 700, "Apple Watch");
  const ring = every(60, 90, 700, "Oura");
  const samples = {
    none: [],
    watch,
    ring,
    // Two devices: the one with more readings inside the laps wins, whole.
    both: [...ring, ...watch],
    // As many readings each: the name that sorts first.
    tie: [at(140, 150, "Polar Beat"), at(150, 152, "Garmin"), at(160, 154, "Polar Beat"), at(170, 156, "Garmin")],
    // More readings than the watch, all between the laps: they don't count.
    paddock: [...every(1, 380, 500, "Oura"), at(140, 150), at(200, 160)],
    // On the line, on the last instant before it, off a sensor's range, a
    // fraction of a bpm, two in one tenth, out of order, an interval counted
    // at its middle (it starts in lap 1 and belongs to lap 2).
    edges: [
      at(251.74, 171),
      at(251.739, 165),
      at(130.5, 120.5),
      at(180, 29.9),
      at(181, 241),
      at(300.05, 162),
      at(300.04, 158),
      at(290, 155),
      at(230, 149, "Apple Watch", 60),
    ],
  };
  // A lap's readings by hand, for the summary's rules.
  const spaced = (stepS, n, from = 0, bpm = (i) => 150 + (i % 5)) => Array.from({ length: n }, (_, i) => [from + i * stepS, bpm(i)]);
  const summaries = [
    { name: "no readings", timeMs: 120000, readings: [] },
    { name: "one reading", timeMs: 120000, readings: [[30, 150]] },
    { name: "a reading a minute", timeMs: 121240, readings: [[19.5, 152], [79.5, 158]] },
    { name: "every five seconds", timeMs: 121240, readings: spaced(5, 25) },
    { name: "a 20 s hole", timeMs: 121240, readings: spaced(5, 25).filter(([s]) => s <= 40 || s >= 60) },
    { name: "a gap of exactly 15 s", timeMs: 120000, readings: spaced(15, 8, 5.1) },
    { name: "a gap of 15.1 s", timeMs: 120000, readings: [[14, 150], [29.1, 151], [44, 152], [59, 153], [74, 154], [89, 155], [104, 156], [119, 157]] },
    { name: "nothing for the first 16 s", timeMs: 120000, readings: spaced(5, 21, 16) },
    { name: "nothing for the last 16 s", timeMs: 120000, readings: spaced(5, 21, 4) },
    { name: "four readings close together", timeMs: 40000, readings: spaced(10, 4, 5) },
    { name: "an average that ends in a half", timeMs: 60000, readings: [[10, 150], [40, 151]] },
  ];
  const speed = [0, 40, 80, 120, 150, 160, 140, 90, 60, 80, 110, 130];
  const DAY = 24 * 60 * 60 * 1000;
  const entries = [
    { name: "just saved", entry: { savedAtMs: T0, lookedAtMs: null, sent: 0 }, nowMs: T0 },
    { name: "looked 59 minutes ago", entry: { savedAtMs: T0, lookedAtMs: T0, sent: 0 }, nowMs: T0 + 59 * 60000 },
    { name: "looked an hour ago", entry: { savedAtMs: T0, lookedAtMs: T0, sent: 3 }, nowMs: T0 + 60 * 60000 },
    { name: "the last moment of the window", entry: { savedAtMs: T0, lookedAtMs: T0 + DAY, sent: 3 }, nowMs: T0 + 14 * DAY - 1 },
    { name: "fourteen days on", entry: { savedAtMs: T0, lookedAtMs: null, sent: 0 }, nowMs: T0 + 14 * DAY },
    { name: "a clock set back", entry: { savedAtMs: T0, lookedAtMs: T0 + 5 * DAY, sent: 0 }, nowMs: T0 + DAY },
  ];
  const heartRateFixture = {
    description:
      "Heart rate matched to laps and summarised, from public/js/heart-rate.js. Ports (HeartRate in the iOS Kit and " +
      "Android :core) must reproduce every value; `series` distances to within 1e-9. All samples are made up. " +
      "Regenerate with `npm run contracts:logic`.",
    source: "public/js/heart-rate.js",
    constants: {
      BPM_MIN: HR.BPM_MIN,
      BPM_MAX: HR.BPM_MAX,
      MIN_READINGS: HR.MIN_READINGS,
      TRACE_MIN_READINGS: HR.TRACE_MIN_READINGS,
      TRACE_MAX_GAP_S: HR.TRACE_MAX_GAP_S,
      LOOK_DAYS: HR.LOOK_DAYS,
      LOOK_EVERY_MS: HR.LOOK_EVERY_MS,
    },
    windows: { startedAtMs: T0, laps, expected: windows },
    sessions: Object.entries(samples).map(([name, list]) => {
      const body = HR.sessionHeartRate(list, windows);
      return { name, samples: list, source: HR.pickSource(list, windows), body, count: HR.readingCount(body) };
    }),
    summaries: summaries.map((c) => ({ ...c, summary: HR.heartSummary(c.readings, c.timeMs), text: HR.heartText(c.readings, c.timeMs) })),
    sessionAverages: [[], [[[10, 150]]], [[[10, 150]], [[20, 161]]], summaries.map((c) => c.readings)].map((list) => ({
      laps: list,
      avg: HR.sessionHeartAvg(list),
    })),
    series: {
      dStepM: 20,
      timeMs: 9000,
      speed,
      readings: [[0, 120], [2.5, 131], [8.9, 144], [9, 145]],
      expected: HR.heartSeries([[0, 120], [2.5, 131], [8.9, 144], [9, 145]], speed, 20, 9000),
      withoutSpeed: HR.heartSeries([[0, 120]], null, 20, 9000),
    },
    // `lap_starts` in POST /events/:id/sessions: none, all, and a lap with no
    // place in the file among ones that have it.
    starts: [[], laps.slice(3), laps.slice(0, 3), laps, [{ timeMs: 90000, startT: 0.0004, endT: 90 }]].map((list) => ({
      laps: list,
      expected: HR.lapStarts(list),
    })),
    // The date and time in a recording's file name; every name is made up.
    clocks: [
      "260502_091500_00001_.mp4", "recording-2026-06-06-09-53-45.vbo", "20260606_095345.mp4", "Lap 2026-06-06 09.53.45.mov",
      "2026.06.06T09:53:45.csv", "GX010042.MP4", "", "260231_091500_00001_.mp4", "261302_091500_00001_.mp4",
      "260502_251500_00001_.mp4", "260502_096000_00001_.mp4", "1260502_091500.mp4", "260502_0915001.mp4",
      "copy 260502_091500.mp4", "2026-06-06.vbo", "2026-02-31_09-15-00.mp4", "2026-0606_095345.mp4",
    ].map((name) => ({ name, expected: HR.recordingClock(name) })),
    pending: entries.map((c) => ({ ...c, state: HR.pendingState(c.entry, c.nowMs) })),
  };
  writeFileSync(path.join(OUT_DIR, "heart-rate.json"), JSON.stringify(heartRateFixture, null, 2) + "\n");
  console.log(`wrote contracts/logic/heart-rate.json (${heartRateFixture.sessions.length} sessions, ${summaries.length} summaries)`);
}
