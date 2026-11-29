// Best-lap video clips (NS-45, docs/specs/native/NS-45-best-lap-clips.md):
// which lap of an imported video gets saved, the window cut around it, and what
// the import review's *Save best-lap video* row says. Since NS-50
// (docs/specs/native/NS-50-every-lap-clips.md) a PDR import can save every full
// lap instead: the row then carries a Best lap / Every lap choice, the scope.
//
// The rule the iOS Kit and Android :core ports are pinned to, through
// contracts/logic/lap-clips.json, generated from it — and, since NS-47, the
// web's own: the import review offers the clip from it and mp4cut.js cuts the
// window it names.
//
// Since #430 a clip is re-encoded to H.264 at about 3 Mbps (CLIP_VIDEO_BPS and
// the rest below) wherever the client can, which halves a PDR clip.
//
// Times are seconds on the telemetry clock (a lap's startT/endT), which the
// spec takes to be the file's media timeline: the telemetry track is muxed into
// the same MP4. The window here is the *requested* cut; a passthrough cut
// starts at the keyframe before it, so every cutter reports the lap's real
// offset inside the clip it made (an encoded cut starts on the window).

import { canSaveLapVideo } from "../entitlement.js";

// Seconds kept before the lap starts and after it ends, clamped to the file.
// The tail is the longer of the two: a lap's endT can sit a beat early of the
// car crossing the line on video, and a clip that stops on the line looks cut
// off.
export const PRE_ROLL_S = 3;
export const POST_ROLL_S = 4;
// Seconds of run-up a player shows before the line: it opens this far ahead of
// lap_offset_ms rather than on the lap's first frame, so the crossing is seen.
export const PLAYBACK_LEAD_S = 2;
// A lap longer than this gets no clip (inclusive: exactly 600 s still does).
export const MAX_CLIP_S = 600;

// The parsers whose source is a video file. A phone recording ("live"), a
// .vbo and a Track Precision .csv have no video to cut.
export const VIDEO_KINDS = Object.freeze(["pdr", "gopro"]);
// The sources whose every lap can be saved (NS-50). A PDR lap runs from one
// start/finish crossing to the next, so every lap is a full lap; any other
// video in the same review keeps its best lap whichever scope is picked.
export const EVERY_LAP_KINDS = Object.freeze(["pdr"]);
// The review's two choices. "best" is NS-45's one clip per session.
export const CLIP_SCOPES = Object.freeze(["best", "every"]);

const finite = (v) => typeof v === "number" && Number.isFinite(v);

// The padded window around one lap, clamped to [0, durationS], or null when the
// lap has no usable window: no startT/endT, one outside the file, or a lap
// longer than MAX_CLIP_S. `lapOffsetS` is where the lap starts inside the
// window.
export function clipWindow(lap, durationS) {
  if (!lap || !finite(lap.startT) || !finite(lap.endT) || !finite(durationS)) return null;
  const { startT, endT } = lap;
  if (startT < 0 || endT <= startT || endT > durationS) return null;
  if (endT - startT > MAX_CLIP_S) return null;
  const startS = Math.max(0, startT - PRE_ROLL_S);
  const endS = Math.min(durationS, endT + POST_ROLL_S);
  return { startS, endS, lapOffsetS: startT - startS };
}

// Where a player opens a clip, in ms: PLAYBACK_LEAD_S ahead of the lap's
// start inside it, never before the clip's own start.
export function playbackStartMs(lapOffsetMs) {
  const offset = Number.isFinite(lapOffsetMs) ? Math.round(lapOffsetMs) : 0;
  return Math.max(0, offset - PLAYBACK_LEAD_S * 1000);
}

// Whether one lap of a parsed video can be clipped: a time and a usable window.
const clippable = (lap, parsed) => !!lap && finite(lap.timeMs) && !!clipWindow(lap, parsed.durationS);

// The lap to save from one parsed video, as { lap, index, lapNum } into
// parsed.laps, or null. The best lap that has a usable window; a tie on time
// goes to the lower lap number (the earlier index). `lapNum` is the lap's place
// in the posted session — index + 1, since every client posts parsed.laps in
// order — which POST /sessions/:id/clip takes as `lap_num` beside the time. An
// `estimated` lap — a PDR recording's recovered laps — still counts: an
// estimated boundary is still a boundary, and the padding absorbs the error.
export function clipCandidate(parsed) {
  if (!parsed || !VIDEO_KINDS.includes(parsed.kind) || !Array.isArray(parsed.laps)) return null;
  let best = null;
  parsed.laps.forEach((lap, index) => {
    if (!clippable(lap, parsed)) return;
    if (!best || lap.timeMs < best.lap.timeMs) best = { lap, index, lapNum: index + 1 };
  });
  return best;
}

// Every lap to save from one parsed video under `scope`, in lap order, each as
// clipCandidate's { lap, index, lapNum }. "best" is clipCandidate's one lap or
// none; "every" is every clippable lap of an EVERY_LAP_KINDS source, and the
// best lap of any other video.
export function clipCandidates(parsed, scope = "best") {
  if (scope === "every" && parsed && EVERY_LAP_KINDS.includes(parsed.kind) && Array.isArray(parsed.laps)) {
    const out = [];
    parsed.laps.forEach((lap, index) => {
      if (clippable(lap, parsed)) out.push({ lap, index, lapNum: index + 1 });
    });
    return out;
  }
  const c = clipCandidate(parsed);
  return c ? [c] : [];
}

const included = (items) => (items ?? []).filter((it) => it && it.include);

// How many clips a review saves under `scope`, over its included items.
export function reviewClipCount(items, scope = "best") {
  return included(items).reduce((n, it) => n + clipCandidates(it.parsed, scope).length, 0);
}

// Their estimated total size: estimateClipBytes summed, a lap with nothing to
// estimate from counting 0.
export function reviewClipBytes(items, scope = "best") {
  return included(items).reduce(
    (sum, it) =>
      sum +
      clipCandidates(it.parsed, scope).reduce(
        (s, c) => s + (estimateClipBytes(c.lap, it.fileBytes, it.parsed.durationS) ?? 0),
        0
      ),
    0
  );
}

// Whether the review draws the Best lap / Every lap choice: only when Every lap
// would save more clips than Best lap does.
export function offersEveryLap(items) {
  return reviewClipCount(items, "every") > reviewClipCount(items, "best");
}

// What a clip is encoded to (#430): H.264 video at CLIP_VIDEO_BPS plus AAC
// audio at CLIP_AUDIO_BPS, no larger than CLIP_MAX_LONG × CLIP_MAX_SHORT. A
// PDR's 720p or 1080p keeps its own size; a 4K GoPro comes down to 1080p,
// which 3 Mbps can carry and 4K can't. A source whose average bitrate is
// already at or under the target is cut passthrough instead (clipNeedsEncode):
// re-encoding it would cost minutes and win nothing.
export const CLIP_VIDEO_BPS = 3_000_000;
export const CLIP_AUDIO_BPS = 96_000;
export const CLIP_MAX_LONG = 1920;
export const CLIP_MAX_SHORT = 1080;
// The target as bytes per second of clip.
const CLIP_BYTES_PER_S = (CLIP_VIDEO_BPS + CLIP_AUDIO_BPS) / 8;

// The source's average bytes per second, or null.
function sourceBytesPerS(fileBytes, durationS) {
  if (!finite(fileBytes) || fileBytes <= 0 || !finite(durationS) || durationS <= 0) return null;
  return fileBytes / durationS;
}

// Whether a clip of this file is re-encoded: its average bitrate is above the
// target. An unknown size or duration says yes: every camera this imports
// records far above 3 Mbps.
export function clipNeedsEncode(fileBytes, durationS) {
  const rate = sourceBytesPerS(fileBytes, durationS);
  return rate == null || rate > CLIP_BYTES_PER_S;
}

// The size a clip is encoded at: the source's, scaled down to fit inside
// CLIP_MAX_LONG × CLIP_MAX_SHORT (either orientation) and rounded to even
// numbers, which H.264's 4:2:0 needs. Never scaled up. null without a size.
export function clipEncodeSize(width, height) {
  if (!finite(width) || !finite(height) || width <= 0 || height <= 0) return null;
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  const scale = Math.min(1, CLIP_MAX_LONG / long, CLIP_MAX_SHORT / short);
  const even = (v) => Math.max(2, 2 * Math.round((v * scale) / 2));
  return { width: even(width), height: even(height) };
}

// Roughly how big the clip will be: the window at the target bitrate, or at
// the file's own average bitrate when that is lower (a passthrough cut). It is
// what the row's "about N MB" and the quota check use. On the web a browser
// that can't encode cuts passthrough and uploads more than this says; the
// server's quota check at create is the one that counts. null when there's
// nothing to estimate from.
export function estimateClipBytes(lap, fileBytes, durationS) {
  const w = clipWindow(lap, durationS);
  const rate = sourceBytesPerS(fileBytes, durationS);
  if (!w || rate == null) return null;
  return Math.round(Math.min(rate, CLIP_BYTES_PER_S) * (w.endS - w.startS));
}

// Which state the review row is in, over the review's items — each
// `{ parsed, include, fileBytes }`, the shape of a review item on every client
// plus the source file's size:
//   "none"   no included item has a clip candidate — the row isn't drawn
//   "locked" a free account: drawn as the Pro offer, never hidden
//   "full"   the candidates' estimates would take storage over the quota
//   "on"     offered (the switch itself starts on, every review)
// `clips` is user.clips from GET /api/me — { used_bytes, quota_bytes,
// coach_count } — and may be missing from a cached /me older than the field,
// in which case nothing is known to be full. `scope` (NS-50) is the review's
// choice: "full" is decided against what that scope would add, so Every lap can
// be full while Best lap is not.
export function clipOffer(items, entitlement, clips, scope = "best") {
  if (!reviewClipCount(items, scope)) return "none";
  if (!canSaveLapVideo(entitlement)) return "locked";
  if (clips && finite(clips.used_bytes) && finite(clips.quota_bytes)) {
    if (clips.used_bytes + reviewClipBytes(items, scope) > clips.quota_bytes) return "full";
  }
  return "on";
}

// The row's second sentence: who else will see the video. One sentence for
// any number of coaches — naming them is the Coaching page's job, and a count
// in a switch's subtitle reads as a warning.
export function clipOfferNote(clips) {
  return clips && clips.coach_count >= 1 ? "Your coaches can watch it too." : "";
}

const MiB = 1024 * 1024;
const GiB = 1024 * MiB;

// "150 MB", "3.2 GB", "50 GB": binary units, as the quota is set, with GB to
// one decimal and a whole number left whole. Pinned for the ports, whose
// fixed-decimal formatting rounds differently from toFixed on a binary tie.
export function fmtClipBytes(bytes) {
  if (!finite(bytes) || bytes <= 0) return "0 MB";
  const mb = Math.max(1, Math.round(bytes / MiB));
  if (mb < 1024) return `${mb} MB`;
  const gb = (bytes / GiB).toFixed(1);
  return `${gb.endsWith(".0") ? gb.slice(0, -2) : gb} GB`;
}

// The row's first sentence, with the size estimate when there is one.
export function clipOfferText(estimateBytes) {
  const size = finite(estimateBytes) && estimateBytes > 0 ? `, about ${fmtClipBytes(estimateBytes)} each` : "";
  return `A clip of each session's fastest lap${size}. Uploads on Wi-Fi.`;
}

// The web's first sentence (NS-47): the same offer, but a browser uploads from
// the open tab rather than on Wi-Fi in the background. Web-only, so it isn't in
// the lap-clips.json fixture.
export function clipOfferTextWeb(estimateBytes) {
  const size = finite(estimateBytes) && estimateBytes > 0 ? `, about ${fmtClipBytes(estimateBytes)} each` : "";
  return `A clip of each session's fastest lap${size}. Uploads from this tab — keep it open until it's done.`;
}

// The row's first sentence with Every lap picked (NS-50): how many clips the
// scope saves — a GoPro's best lap in the same review included — and their
// estimated total.
export function everyLapOfferText(count, bytes) {
  return `${everyLapLead(count, bytes)} Uploads on Wi-Fi.`;
}

// The web's: a browser uploads from the open tab. Web-only, outside the fixture.
export function everyLapOfferTextWeb(count, bytes) {
  return `${everyLapLead(count, bytes)} Uploads from this tab — keep it open until it's done.`;
}

function everyLapLead(count, bytes) {
  const n = finite(count) && count > 0 ? Math.round(count) : 0;
  const clips = `${n} clip${n === 1 ? "" : "s"}`;
  const size = finite(bytes) && bytes > 0 ? `, about ${fmtClipBytes(bytes)} in all` : "";
  return `A clip of every full lap in each PDR session — ${clips}${size}.`;
}

// What the Every lap choice says, disabled, when it alone would go over.
export function everyLapFullText(clips) {
  const quota = clips && finite(clips.quota_bytes) ? ` (${fmtClipBytes(clips.quota_bytes)})` : "";
  return `Every lap would go over your lap video storage${quota}.`;
}

// The row's title: NS-45's when there is no choice to make.
export function clipRowTitle(everyOffered) {
  return everyOffered ? "Save lap videos" : "Save best-lap video";
}

// The web's session player (NS-50): a session's lap videos in lap order, as
// { clipId, lapNum, timeMs, offsetMs, best } — `best` marks the session's
// fastest lap, as the lap list's ★ does — and the lap a step of `dir` (-1 / +1)
// from `clipId` lands on, or null at either end. Web-only (the phones step
// between lap pages), so outside the lap-clips.json fixture.
export function lapVideoList(laps) {
  const all = (laps ?? []).filter((l) => l && finite(l.time_ms));
  const bestMs = all.length ? Math.min(...all.map((l) => l.time_ms)) : null;
  return all
    .filter((l) => l.clip && l.clip.id != null)
    .sort((a, b) => a.lap_num - b.lap_num)
    .map((l) => ({
      clipId: l.clip.id,
      lapNum: l.lap_num,
      timeMs: l.time_ms,
      offsetMs: finite(l.clip.lap_offset_ms) ? l.clip.lap_offset_ms : 0,
      best: l.time_ms === bestMs,
    }));
}

export function lapVideoStep(list, clipId, dir) {
  const i = (list ?? []).findIndex((v) => String(v.clipId) === String(clipId));
  if (i < 0) return null;
  return list[i + dir] ?? null;
}

// What the row says, switched off and disabled, once storage is full.
export function clipFullText(clips) {
  const quota = clips && finite(clips.quota_bytes) ? ` (${fmtClipBytes(clips.quota_bytes)})` : "";
  return `Your lap video storage is full${quota}. Delete old clips from a lap's page.`;
}

// Settings' storage line: "Lap videos: 3.2 GB of 50 GB".
export function clipStorageLine(clips) {
  if (!clips || !finite(clips.quota_bytes)) return null;
  return `Lap videos: ${fmtClipBytes(clips.used_bytes)} of ${fmtClipBytes(clips.quota_bytes)}`;
}
