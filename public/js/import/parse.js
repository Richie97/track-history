// File-type dispatch for telemetry imports. Every parser resolves to the same
// shape the review UI consumes:
//   { kind, date, time, durationS, laps: [{timeMs, estimated}],
//     gps: [{t, lat, lon, v?}] | null, needsLine }
// gps + needsLine feed the start/finish line picker for sources without lap
// markers (GoPro, beacon-less PDR, VBO without [laptiming], a Track
// Precision CSV whose lap timer never completed a lap). Every result
// also gets `lapChannels` — per-lap channel arrays on
// a distance grid (js/import/channels.js), stored with the session for the
// channel graphs; null when laps lack telemetry windows. PDR results also
// carry `metrics` (top speed / max rpm / max
// lateral G), `channels` (raw latitude/odometer series) and `lapRecovery` —
// when a PDR file's GPS can't be decoded, beacon-less recordings get their
// laps recovered from lat-vs-distance periodicity instead of the line picker
// (pdr-laps.js).

import { parsePdrFile } from "../../pdr.js";
import { parsePdr25File } from "./pdr25.js";
import { parseGpmfFile } from "./gpmf.js";
import { parseSmartyCamFile } from "./smartycam.js";
import { parseVboFile } from "./vbo.js";
import { parseTrackPrecisionCsvFile } from "./csv.js";
import { lapTrace, projectTrace, traceOrigin } from "./geo.js";
import { recoverPdrLaps } from "./pdr-laps.js";
import { attachLapChannels } from "./channels.js";

export const SUPPORTED_EXT = /\.(mp4|mov|vbo|csv)$/i;

// Dragy Lap's own package: undocumented and encrypted, so it is not read.
// The same app exports a session as .vbo, which is — so a .dlap is let
// through the file filter only to be answered with where to go instead,
// rather than dropped without a word.
export const DLAP_EXT = /\.dlap$/i;
export const DLAP_MESSAGE =
  "Dragy .dlap files can't be read. In the Dragy Lap app, export the session as .vbo and import that instead.";

// "live" is not a file parser: the native apps' GPS lap recorder (whose
// reference implementation is public/js/record/core.js) produces the same
// parsed shape and reuses the review + line-picker flow on those platforms.
export const KIND_LABELS = { pdr: "PDR", gopro: "GoPro", smartycam: "SmartyCam", vbo: "VBO", trackprecision: "Track Precision", live: "Recorded" };

export async function parseTelemetryFile(file) {
  const name = file.name.toLowerCase();
  if (DLAP_EXT.test(name)) throw new Error(DLAP_MESSAGE);
  if (name.endsWith(".vbo")) return attachLapChannels(await parseVboFile(file));
  // Porsche Track Precision's CSV export — the only CSV layout read.
  if (name.endsWith(".csv")) return attachLapChannels(await parseTrackPrecisionCsvFile(file));

  // .mp4 / .mov: Corvette PDR first, then the newer AliveDrive PDR 2.5
  // (2025-on GM cars), then an AiM SmartyCam, then GoPro GPMF. Every parser
  // throws a "No ... telemetry track" error when the file simply isn't theirs.
  let pdrErr;
  try {
    const pdr = await parsePdrAnyFile(file);
    // Beacon-timed laps share the telemetry clock with the GPS trace, so the
    // fastest lap's window cuts straight out of it. Without laps,
    // the trace goes to the start/finish line picker instead.
    let bestLapTrace = null;
    let traceGeo = null;
    if (pdr.gps && pdr.laps.length) {
      const best = pdr.laps.reduce((a, b) => (b.timeMs < a.timeMs ? b : a));
      bestLapTrace = lapTrace(projectTrace(pdr.gps), best.startT, best.endT);
      traceGeo = bestLapTrace ? traceOrigin(pdr.gps) : null;
    }
    // No beacons and no decodable GPS trace: recover laps from latitude +
    // odometer. Boundaries start as rolling laps; anchorPdrBatch (ui.js)
    // aligns them to the start/finish when the batch has a beacon-timed
    // session of the same track.
    let lapRecovery = null;
    if (!pdr.laps.length && !pdr.gps) {
      lapRecovery = recoverPdrLaps(pdr.channels);
      if (lapRecovery) pdr.laps = lapRecovery.laps;
    }
    return attachLapChannels({ kind: "pdr", ...pdr, bestLapTrace, traceGeo, lapRecovery, needsLine: !pdr.laps.length && !!pdr.gps });
  } catch (err) {
    pdrErr = err;
  }
  // A camera that lost power mid-recording leaves a file with no index (and
  // a .FOF beside it on the card). No parser can read it; say which it is.
  if (/No moov box/.test(pdrErr.message) && name.endsWith(".mov")) {
    throw new Error("This recording wasn't finished by the camera and can't be read.");
  }
  // The laps are the logger's own, so a SmartyCam file never needs a line.
  let aimErr;
  try {
    return attachLapChannels(await parseSmartyCamFile(file));
  } catch (err) {
    aimErr = err;
  }
  try {
    return attachLapChannels(await parseGpmfFile(file));
  } catch (gpErr) {
    const errs = [pdrErr, aimErr, gpErr];
    const real = errs.find((e) => !NO_TRACK.test(e.message));
    if (!real) throw new Error("No PDR, SmartyCam or GoPro telemetry in this video");
    throw real;
  }
}

const NO_TRACK = /No .* telemetry track/;

// Both PDR generations resolve to the same shape and `kind`, so everything
// downstream treats them alike; the newer one is tried only when the file has
// no Marlin track, and its own "no track" error stands for both.
async function parsePdrAnyFile(file) {
  try {
    return await parsePdrFile(file);
  } catch (err) {
    if (!NO_TRACK.test(err.message)) throw err;
    return parsePdr25File(file);
  }
}
