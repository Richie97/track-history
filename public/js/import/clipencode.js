// Lap clips re-encoded in the browser (#430): H.264 at CLIP_VIDEO_BPS, about
// half a PDR's own bitrate, so a clip costs half the storage and half the
// upload. It sits beside mp4cut.js, which stays the fallback.
//
// WebCodecs decodes the window from the keyframe before it, re-encodes the
// frames inside it at clipEncodeSize, and the result is muxed by hand with
// mp4cut.js's writers. The sound is not re-encoded: its AAC frames are copied
// as File.slice() ranges, as a passthrough cut copies them (Firefox has no AAC
// encoder, and a camera's sound is a small share of its bytes).
//
// Two of NS-47's rules give way here, by decision on #430:
// - **Determinism.** An encoder's output differs run to run, so a second cut
//   declares a different size and the server starts the upload over rather
//   than resuming it. Only a closed tab costs that; within a tab a job holds
//   its blob until it is done.
// - **Zero copy.** The encoded picture is held in memory as it is made (about
//   40 MB for a two-minute lap), and the uploader cuts at most a couple of
//   clips ahead of the one it is sending (createClipUploads' maxReady).
//
// Anything a browser can't do (no WebCodecs, a codec it can't decode, an
// encoder it doesn't have, a frame that won't scale, an error mid-way, a
// pipeline that stalls) falls back to the passthrough cut: a clip that's too
// big beats no clip. A ClipCutError from reading the source is final either
// way, as the cut would fail on it too.

import { CLIP_VIDEO_BPS, clipEncodeSize, clipNeedsEncode } from "./clip.js";
import { boxes } from "./mp4.js";
import {
  CHUNK_S,
  ClipCutError,
  MAX_CLIP_BYTES,
  box,
  concat,
  cutClip,
  fullBox,
  keep,
  mvhdBox,
  openSource,
  presentation,
  sampleTable,
  te,
  trackBoxes,
  trakBox,
  u32,
} from "./mp4cut.js";

// A keyframe at least this often, so a player seeking within a clip (the lap
// page's scrubber) never decodes far.
export const KEYFRAME_S = 2;
// Samples queued in either codec before feeding waits for them to drain.
const QUEUE_LIMIT = 8;
// No frame in or out for this long and the encode is given up as stalled.
const STALL_MS = 20_000;

// Why the encode stood down, which sends the clip to the passthrough cut.
export class EncodeUnavailable extends Error {
  constructor(message) {
    super(message);
    this.name = "EncodeUnavailable";
  }
}

// --- codec strings ------------------------------------------------------------------

const hex2 = (b) => b.toString(16).padStart(2, "0");

// "avc1.PPCCLL" from an avcC record's profile, compatibility and level bytes.
export function avcCodecString(entryType, avcC) {
  if (!avcC || avcC.length < 4) return null;
  return `${entryType === "avc3" ? "avc3" : "avc1"}.${hex2(avcC[1])}${hex2(avcC[2])}${hex2(avcC[3])}`;
}

// "hvc1.1.6.L93.B0" from an hvcC record (ISO/IEC 14496-15 annex E): profile
// space and idc, the compatibility flags bit-reversed, tier and level, then
// the constraint bytes with trailing zero bytes left off.
export function hevcCodecString(entryType, hvcC) {
  if (!hvcC || hvcC.length < 13) return null;
  const space = ["", "A", "B", "C"][hvcC[1] >> 6];
  const tier = (hvcC[1] >> 5) & 1 ? "H" : "L";
  const profile = hvcC[1] & 0x1f;
  let compat = 0;
  const flags = ((hvcC[2] << 24) | (hvcC[3] << 16) | (hvcC[4] << 8) | hvcC[5]) >>> 0;
  for (let i = 0; i < 32; i++) if (flags & (1 << i)) compat |= 1 << (31 - i);
  const constraints = Array.from(hvcC.subarray(6, 12));
  while (constraints.length && constraints[constraints.length - 1] === 0) constraints.pop();
  const tail = constraints.map((b) => `.${b.toString(16).toUpperCase()}`).join("");
  return `${entryType === "hev1" ? "hev1" : "hvc1"}.${space}${profile}.${(compat >>> 0).toString(16).toUpperCase()}.${tier}${hvcC[12]}${tail}`;
}

// The H.264 codecs to ask an encoder for, best first: High, then Main, then
// Constrained Baseline, each at a level that holds the size and rate (4.0 to
// 1080p30, 4.2 to 1080p60, 3.1 to 720p30).
export function encoderCodecs(width, height, fps) {
  const mbs = Math.ceil(width / 16) * Math.ceil(height / 16) * Math.max(1, fps);
  const level = mbs <= 108_000 ? "1f" : mbs <= 245_760 ? "28" : "2a";
  return ["6400", "4d00", "42e0"].map((p) => `avc1.${p}${level}`);
}

// Decode times and composition offsets for an encoder's chunks, which arrive in
// decode order carrying presentation times (ticks). Without reordering the
// decode times are the presentation times; with it, they are the presentation
// times sorted, moved earlier by `shift` so no offset is negative — and the
// edit list then starts the media at `shift`.
export function decodeTimes(pts) {
  const sorted = [...pts].sort((a, b) => a - b);
  if (pts.every((p, i) => p === sorted[i])) return { dts: [...pts], cto: null, shift: 0 };
  let shift = 0;
  for (let i = 0; i < pts.length; i++) shift = Math.max(shift, sorted[i] - pts[i]);
  const dts = sorted.map((t) => t - shift);
  return { dts, cto: pts.map((p, i) => p - dts[i]), shift };
}

// Whether a sample (length-prefixed NAL units) holds an IDR picture — an IRAP
// one for HEVC — which is what a decoder takes as a key chunk. A camera's stss
// can say otherwise: a Corvette PDR marks an intra picture every 1.5 s as a
// sync sample, but only the file's first is an IDR, and Chrome refuses the
// rest as key chunks.
export function isIdrSample(bytes, lengthSize, hevc) {
  for (let p = 0; p + lengthSize < bytes.length; ) {
    let len = 0;
    for (let k = 0; k < lengthSize; k++) len = len * 256 + bytes[p + k];
    const head = bytes[p + lengthSize];
    if (hevc ? ((head >> 1) & 0x3f) >= 16 && ((head >> 1) & 0x3f) <= 23 : (head & 0x1f) === 5) return true;
    if (!len) return false;
    p += lengthSize + len;
  }
  return false;
}

// --- the source's sample entry --------------------------------------------------------

// The video track's sample entry: its type, display size and codec record, for
// the decoder's config. A VisualSampleEntry's children start 78 bytes in.
function videoEntry(dv, vt) {
  const entry = boxes(dv, vt.stsd.body + 8, vt.stsd.start + vt.stsd.size)[0];
  if (!entry) return null;
  const width = dv.getUint16(entry.body + 24);
  const height = dv.getUint16(entry.body + 26);
  const kids = boxes(dv, entry.body + 78, entry.start + entry.size);
  const record = (type) => {
    const b = kids.find((k) => k.type === type);
    return b ? new Uint8Array(dv.buffer.slice(dv.byteOffset + b.body, dv.byteOffset + b.start + b.size)) : null;
  };
  const type = entry.type;
  if (type === "avc1" || type === "avc3") {
    const description = record("avcC");
    const lengthSize = description && description.length > 4 ? (description[4] & 3) + 1 : 4;
    return { type, width, height, description, lengthSize, hevc: false, codec: avcCodecString(type, description) };
  }
  if (type === "hvc1" || type === "hev1") {
    const description = record("hvcC");
    const lengthSize = description && description.length > 21 ? (description[21] & 3) + 1 : 4;
    return { type, width, height, description, lengthSize, hevc: true, codec: hevcCodecString(type, description) };
  }
  return { type, width, height, description: null, codec: null };
}

// --- writing the encoded track ----------------------------------------------------------

function u16(...vals) {
  const out = new Uint8Array(vals.length * 2);
  const dv = new DataView(out.buffer);
  vals.forEach((v, i) => dv.setUint16(i * 2, v));
  return out;
}

// An avc1 sample description around the encoder's avcC.
export function avc1Stsd(width, height, avcC) {
  const visual = concat([
    new Uint8Array(6), // reserved
    u16(1), // data_reference_index
    new Uint8Array(16), // pre_defined, reserved, pre_defined[3]
    u16(width, height),
    u32(0x00480000, 0x00480000, 0), // 72 dpi, reserved
    u16(1), // frame_count
    new Uint8Array(32), // compressorname
    u16(0x0018, 0xffff), // depth, pre_defined -1
  ]);
  return fullBox("stsd", 0, 0, u32(1), box("avc1", visual, box("avcC", avcC)));
}

// --- the encode ------------------------------------------------------------------------

// Re-encodes `window` of `file` as clipencode's H.264 clip: cutClip's
// { blob, sizeBytes, durationMs, lapOffsetMs, video, audio } plus
// `encoded: true`. Throws EncodeUnavailable when this browser can't (the
// caller then cuts passthrough) and ClipCutError when the source or window is
// at fault. `codecs` is for the tests: { VideoDecoder, VideoEncoder,
// VideoFrame, OffscreenCanvas }, the globals by default.
export async function encodeClip(file, window, lapStartS, { codecs = globalThis, maxBytes = MAX_CLIP_BYTES, src } = {}) {
  if (!window || !(window.endS > window.startS) || !Number.isFinite(lapStartS)) {
    throw new ClipCutError("window-outside", "No window to cut");
  }
  const { VideoDecoder, VideoEncoder, VideoFrame } = codecs;
  if (typeof VideoDecoder !== "function" || typeof VideoEncoder !== "function" || typeof VideoFrame !== "function") {
    throw new EncodeUnavailable("No WebCodecs");
  }
  const { dv, mvhd, movieTs, vt, at } = src ?? (await openSource(file));
  const entry = videoEntry(dv, vt);
  if (!entry?.codec || !entry.description) throw new EncodeUnavailable(`Can't decode ${entry?.type ?? "this video"}`);

  // The samples to decode: from the last keyframe at or before the window to
  // the first one at or after its end, as the passthrough cut keeps — every
  // frame presented inside the window decodes from them.
  const table = sampleTable(dv, vt.stbl);
  if (!table.count) throw new ClipCutError("no-video", "The video track is empty");
  const pts = presentation(table, vt);
  const isSync = (i) => !table.sync || table.sync[i] === 1;
  let i0 = -1;
  for (let i = 0; i < table.count; i++) if (isSync(i) && pts[i] <= window.startS) i0 = i;
  if (i0 < 0) for (let i = 0; i < table.count && i0 < 0; i++) if (isSync(i) && pts[i] < window.endS) i0 = i;
  if (i0 < 0) throw new ClipCutError("no-keyframe", "No keyframe in or before the window");
  // The decoder has to start on an IDR. A sync sample that isn't one is
  // walked back from, a few sync samples at most; failing that, the file's
  // first IDR is fed ahead of the window as a primer (its parameter sets
  // configure the decoder) and the window's intra picture follows as a delta
  // chunk, which decodes on its own.
  const sampleBytes = async (i) => new Uint8Array(await file.slice(table.offset[i], table.offset[i] + table.size[i]).arrayBuffer());
  const idr = async (i) => isIdrSample(await sampleBytes(i), entry.lengthSize, entry.hevc);
  let primer = null;
  if (!(await idr(i0))) {
    let back = null;
    for (let i = i0 - 1, seen = 0; i >= 0 && seen < 8; i--) {
      if (!isSync(i)) continue;
      seen++;
      if (await idr(i)) {
        back = i;
        break;
      }
    }
    if (back != null) i0 = back;
    else {
      for (let i = 0; i < i0 && primer == null; i++) if (isSync(i) && (await idr(i))) primer = i;
      if (primer == null) throw new EncodeUnavailable("No IDR picture to start decoding on");
    }
  }
  let i1 = table.count;
  for (let i = i0 + 1; i < table.count; i++) {
    if (isSync(i) && pts[i] >= window.endS) {
      i1 = i;
      break;
    }
  }

  // The source's frame rate, from its commonest frame duration.
  const counts = new Map();
  for (let i = i0; i < i1; i++) counts.set(table.delta[i], (counts.get(table.delta[i]) ?? 0) + 1);
  const commonDelta = [...counts].sort((a, b) => b[1] - a[1])[0][0];
  const fps = vt.timescale / commonDelta;

  const decoderConfig = { codec: entry.codec, codedWidth: entry.width, codedHeight: entry.height, description: entry.description };
  if (!(await VideoDecoder.isConfigSupported(decoderConfig).catch(() => null))?.supported) {
    throw new EncodeUnavailable(`Can't decode ${entry.codec}`);
  }
  const size = clipEncodeSize(entry.width, entry.height);
  if (!size) throw new EncodeUnavailable("No picture size");
  let encoderConfig = null;
  for (const codec of encoderCodecs(size.width, size.height, fps)) {
    const config = {
      codec,
      width: size.width,
      height: size.height,
      bitrate: CLIP_VIDEO_BPS,
      bitrateMode: "variable",
      framerate: fps,
      latencyMode: "quality",
      avc: { format: "avc" },
    };
    if ((await VideoEncoder.isConfigSupported(config).catch(() => null))?.supported) {
      encoderConfig = config;
      break;
    }
  }
  if (!encoderConfig) throw new EncodeUnavailable("No H.264 encoder");
  const scale = size.width !== entry.width || size.height !== entry.height;
  let canvas = null;
  if (scale) {
    if (typeof codecs.OffscreenCanvas !== "function") throw new EncodeUnavailable("Can't scale the picture");
    canvas = new codecs.OffscreenCanvas(size.width, size.height);
  }

  const startUs = window.startS * 1e6;
  const endUs = window.endS * 1e6;
  const durUs = new Map(); // a fed sample's presentation time (µs) → its duration
  const out = []; // encoded chunks in decode order
  let avcC = null;
  let t0 = null; // the first kept frame's source time, µs
  let lastKeyUs = -Infinity;
  let failure = null;
  let lastProgress = Date.now();

  const encoder = new VideoEncoder({
    output(chunk, metadata) {
      lastProgress = Date.now();
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      if (!avcC && metadata?.decoderConfig?.description) {
        const d = metadata.decoderConfig.description;
        avcC = new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0));
      }
      out.push({ data, ts: chunk.timestamp, key: chunk.type === "key" });
    },
    error(e) {
      failure ??= e;
    },
  });
  encoder.configure(encoderConfig);

  const decoder = new VideoDecoder({
    output(frame) {
      lastProgress = Date.now();
      const ts = frame.timestamp;
      try {
        // The primer, frames before the window and frames after it go.
        if (failure || ts < startUs - 1 || ts >= endUs) return;
        if (t0 == null) t0 = ts;
        const timestamp = ts - t0;
        const duration = durUs.get(ts);
        const next = scale
          ? (canvas.getContext("2d").drawImage(frame, 0, 0, size.width, size.height),
            new VideoFrame(canvas, { timestamp, duration }))
          : new VideoFrame(frame, { timestamp, duration });
        const keyFrame = timestamp - lastKeyUs >= KEYFRAME_S * 1e6;
        if (keyFrame) lastKeyUs = timestamp;
        try {
          encoder.encode(next, { keyFrame });
        } finally {
          next.close();
        }
      } catch (e) {
        failure ??= e;
      } finally {
        frame.close();
      }
    },
    error(e) {
      failure ??= e;
    },
  });
  decoder.configure(decoderConfig);

  const close = () => {
    for (const c of [decoder, encoder]) {
      try {
        if (c.state !== "closed") c.close();
      } catch {}
    }
  };
  const check = () => {
    if (failure) throw new EncodeUnavailable(`Encode failed: ${failure?.message ?? failure}`);
    if (Date.now() - lastProgress > STALL_MS) throw new EncodeUnavailable("Encode stalled");
  };
  const drain = async () => {
    while (decoder.decodeQueueSize > QUEUE_LIMIT || encoder.encodeQueueSize > QUEUE_LIMIT) {
      check();
      await new Promise((r) => setTimeout(r, 4));
    }
  };
  const withStall = (p) =>
    new Promise((resolve, reject) => {
      const timer = setInterval(() => {
        try {
          check();
        } catch (e) {
          clearInterval(timer);
          reject(e);
        }
      }, 250);
      p.then(
        (v) => (clearInterval(timer), resolve(v)),
        (e) => (clearInterval(timer), reject(e))
      );
    });

  try {
    if (primer != null) {
      decoder.decode(
        new codecs.EncodedVideoChunk({ type: "key", timestamp: -1e9, duration: 0, data: await sampleBytes(primer) })
      );
    }
    // Read the samples a batch at a time: one slice covering up to 64 of them,
    // which on disk sit between the other tracks' samples.
    for (let b = i0; b < i1; b += 64) {
      const e = Math.min(i1, b + 64);
      let lo = Infinity;
      let hi = 0;
      for (let i = b; i < e; i++) {
        lo = Math.min(lo, table.offset[i]);
        hi = Math.max(hi, table.offset[i] + table.size[i]);
      }
      const buf = new Uint8Array(await file.slice(lo, hi).arrayBuffer());
      for (let i = b; i < e; i++) {
        await drain();
        const ts = Math.round(pts[i] * 1e6);
        durUs.set(ts, Math.round((table.delta[i] / vt.timescale) * 1e6));
        decoder.decode(
          new codecs.EncodedVideoChunk({
            type: i === i0 && primer == null ? "key" : "delta",
            timestamp: ts,
            duration: durUs.get(ts),
            data: buf.subarray(table.offset[i] - lo, table.offset[i] - lo + table.size[i]),
          })
        );
      }
    }
    lastProgress = Date.now();
    await withStall(decoder.flush());
    check();
    await withStall(encoder.flush());
    check();
  } catch (e) {
    if (e instanceof ClipCutError || e instanceof EncodeUnavailable) throw e;
    throw new EncodeUnavailable(`Encode failed: ${e?.message ?? e}`);
  } finally {
    close();
  }
  if (!out.length || t0 == null || !avcC) throw new EncodeUnavailable("The encoder gave nothing back");

  // The encoded track, in the source's video timescale.
  const ts = vt.timescale;
  const ticks = (us) => Math.round((us * ts) / 1e6);
  const framePts = out.map((c) => ticks(c.ts));
  const { dts, cto, shift } = decodeTimes(framePts);
  // The clip ends where the last presented frame does.
  const lastTs = out.reduce((m, c) => Math.max(m, c.ts), 0);
  const lastDur = Math.max(1, ticks(durUs.get(t0 + lastTs) ?? (commonDelta * 1e6) / ts));
  const delta = dts.map((d, i) => (i + 1 < dts.length ? dts[i + 1] - d : lastDur));
  const endTicks = ticks(lastTs) + lastDur;
  const v0 = t0 / 1e6;
  const vEnd = v0 + endTicks / ts;
  if (lapStartS < v0 - 0.0005 || lapStartS >= vEnd) throw new ClipCutError("window-outside", "The lap isn't in the video");

  const chunks = [];
  out.forEach((c, i) => {
    const last = chunks[chunks.length - 1];
    if (last && dts[i] - last.dts < CHUNK_S * ts) {
      last.count++;
      last.bytes += c.data.length;
      last.parts.push(c.data);
    } else {
      chunks.push({ count: 1, bytes: c.data.length, parts: [c.data], sdi: 1, dts: dts[i], at: v0 + (dts[i] + shift) / ts });
    }
  });
  const video = {
    n: out.length,
    delta,
    size: out.map((c) => c.data.length),
    cto,
    sync: out.every((c) => c.key) ? null : out.flatMap((c, i) => (c.key ? [i + 1] : [])),
    chunks,
    mediaDuration: delta.reduce((s, d) => s + d, 0),
  };
  video.edits = [{ duration: Math.round((vEnd - v0) * movieTs), mediaTime: shift }];
  video.trackDuration = video.edits[0].duration;

  // The sound, copied: the AAC frame holding the clip's first frame to the one
  // holding its end, lined up by the edit list as the passthrough cut does.
  let audio = null;
  if (at) {
    const aTable = sampleTable(dv, at.stbl);
    const aPts = presentation(aTable, at);
    let j0 = 0;
    for (let j = 0; j < aTable.count; j++) if (aPts[j] <= v0) j0 = j;
    let j1 = -1;
    for (let j = j0; j < aTable.count; j++) if (aPts[j] < vEnd) j1 = j;
    if (j1 >= j0) {
      audio = keep(aTable, at, j0, j1 + 1);
      const a0 = aPts[j0];
      const aEnd = Math.min(vEnd, aPts[j1] + aTable.delta[j1] / at.timescale);
      const edits = [];
      if (a0 > v0) {
        edits.push({ duration: Math.round((a0 - v0) * movieTs), mediaTime: -1 });
        edits.push({ duration: Math.round((aEnd - a0) * movieTs), mediaTime: audio.firstCt });
      } else {
        edits.push({ duration: Math.round((aEnd - v0) * movieTs), mediaTime: audio.firstCt + Math.round((v0 - a0) * at.timescale) });
      }
      audio.edits = edits.filter((e) => e.duration > 0);
      audio.trackDuration = audio.edits.reduce((s, e) => s + e.duration, 0);
      if (!audio.edits.length) audio = null;
    }
  }

  // Interleaved by time, video first on a tie, as mp4cut writes them.
  const order = [
    ...video.chunks.map((c) => ({ c, track: 0 })),
    ...(audio ? audio.chunks.map((c) => ({ c, track: 1 })) : []),
  ].sort((a, b) => a.c.at - b.c.at || a.track - b.track);
  let mdatBytes = 0;
  for (const { c } of order) {
    c.rel = mdatBytes;
    mdatBytes += c.bytes;
  }

  // The video track's boxes: the source's tkhd (matrix and all) with the new
  // size, the source's mdhd, and an avc1 description around the encoder's avcC.
  const src0 = trackBoxes(dv, vt);
  const videoBoxes = {
    handler: "vide",
    stsd: avc1Stsd(size.width, size.height, avcC),
    mdhd: src0.mdhd,
    tkhd: (trackId, duration) => {
      // A tkhd ends with its width and height, 16.16 fixed point.
      const bytes = src0.tkhd(trackId, duration);
      const view = new DataView(bytes.buffer);
      const w = view.getUint32(bytes.length - 8);
      const h = view.getUint32(bytes.length - 4);
      view.setUint32(bytes.length - 8, Math.round((w * size.width) / entry.width));
      view.setUint32(bytes.length - 4, Math.round((h * size.height) / entry.height));
      return bytes;
    },
  };
  const ftyp = box("ftyp", te.encode("isom"), u32(0x200), te.encode("isomiso2avc1mp41"));
  const movieDuration = Math.max(video.trackDuration, audio ? audio.trackDuration : 0);
  const buildMoov = (base) =>
    box(
      "moov",
      mvhdBox(dv, mvhd, movieDuration),
      trakBox(videoBoxes, video, 1, video.chunks.map((c) => base + c.rel)),
      ...(audio ? [trakBox(trackBoxes(dv, at), audio, 2, audio.chunks.map((c) => base + c.rel))] : [])
    );
  const moovLen = buildMoov(0).length;
  const base = ftyp.length + moovLen + 8;
  const moov = buildMoov(base);
  const sizeBytes = base + mdatBytes;
  if (8 + mdatBytes > 0xffffffff || sizeBytes > maxBytes) {
    throw new ClipCutError("too-large", "The clip would be over the size limit");
  }
  const parts = [ftyp, moov, concat([u32(8 + mdatBytes), te.encode("mdat")])];
  for (const { c, track } of order) {
    if (track === 0) parts.push(...c.parts);
    else parts.push(file.slice(c.srcStart, c.srcStart + c.bytes));
  }
  return {
    blob: new Blob(parts, { type: "video/mp4" }),
    sizeBytes,
    durationMs: Math.round((vEnd - v0) * 1000),
    lapOffsetMs: Math.round((lapStartS - v0) * 1000),
    video: "avc1",
    audio: audio ? at.entry : null,
    encoded: true,
  };
}

// The cut the uploader runs (app.js wires it in place of cutClip): an encoded
// clip when the source is above the target bitrate and this browser can make
// one, else the passthrough cut. Throws ClipCutError only.
export async function cutOrEncodeClip(file, window, lapStartS, options = {}) {
  let src;
  try {
    src = await openSource(file);
  } catch (e) {
    if (e instanceof ClipCutError) throw e;
    throw new ClipCutError("malformed", e?.message);
  }
  if (clipNeedsEncode(file.size, src.movieDurationS)) {
    try {
      return await encodeClip(file, window, lapStartS, { ...options, src });
    } catch (e) {
      if (!(e instanceof EncodeUnavailable)) throw e instanceof ClipCutError ? e : new ClipCutError("malformed", e?.message);
      console.warn(`Lap clip cut passthrough: ${e.message}`);
    }
  }
  return cutClip(file, window, lapStartS, options.maxBytes ? { maxBytes: options.maxBytes } : {});
}
