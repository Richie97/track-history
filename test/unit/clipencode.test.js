// The browser's encoded lap clip (#430), driven with fake WebCodecs: the
// decoder hands back frames in presentation order, the encoder hands back
// chunks that carry their own timestamp, and the test reads the muxed clip
// back through the same table expander the cutter uses.
import { describe, expect, it } from "vitest";
import {
  EncodeUnavailable,
  KEYFRAME_S,
  avcCodecString,
  cutOrEncodeClip,
  decodeTimes,
  encodeClip,
  encoderCodecs,
  hevcCodecString,
  isIdrSample,
} from "../../public/js/import/clipencode.js";
import { child, children, fourcc, readMoov } from "../../public/js/import/mp4.js";
import { ClipCutError, cutClip, sampleTable } from "../../public/js/import/mp4cut.js";
import { buildCutSourceMp4 } from "../fixtures/build.mjs";

const WINDOW = { startS: 4, endS: 9, lapOffsetS: 3 };
const LAP_START_S = 7;
const AVCC = new Uint8Array([1, 0x64, 0, 0x28, 0xff, 0xe1, 0, 0]);

// Fake WebCodecs. `reorder` makes the encoder emit I P B B, as one with
// B-frames does; `failAt` makes it error on that frame.
function fakeCodecs({ reorder = false, failAt = null, decodable = true, encodable = true } = {}) {
  const log = { decoded: 0, encoded: [], configs: [], chunks: [] };
  class VideoFrame {
    constructor(src, init = {}) {
      this.timestamp = init.timestamp ?? src.timestamp;
      this.duration = init.duration ?? src.duration;
    }
    close() {}
  }
  class EncodedVideoChunk {
    constructor(init) {
      Object.assign(this, init);
    }
  }
  class VideoDecoder {
    static async isConfigSupported(config) {
      return { supported: decodable && config.codec.startsWith("avc1"), config };
    }
    constructor({ output, error }) {
      this.output = output;
      this.error = error;
      this.pending = [];
      this.state = "unconfigured";
      this.decodeQueueSize = 0;
    }
    configure() {
      this.state = "configured";
    }
    decode(chunk) {
      // Chrome's rule: a key chunk first, and a key chunk must be an IDR.
      if (!log.chunks.length && chunk.type !== "key") throw new Error("A key frame is required after configure()");
      if (chunk.type === "key" && (chunk.data[4] & 0x1f) !== 5) throw new Error("marked key but wasn't a key frame");
      log.chunks.push({ type: chunk.type, timestamp: chunk.timestamp });
      log.decoded++;
      this.pending.push(chunk.timestamp);
      // A small reorder buffer, as a real decoder holds for B-frames.
      if (this.pending.length > 4) this.emit();
    }
    emit() {
      this.pending.sort((a, b) => a - b);
      this.output(new VideoFrame({ timestamp: this.pending.shift() }));
    }
    async flush() {
      while (this.pending.length) this.emit();
    }
    close() {
      this.state = "closed";
    }
  }
  class VideoEncoder {
    static async isConfigSupported(config) {
      return { supported: encodable && config.codec.startsWith("avc1.6400"), config };
    }
    constructor({ output, error }) {
      this.output = output;
      this.error = error;
      this.state = "unconfigured";
      this.encodeQueueSize = 0;
      this.held = [];
      this.sent = 0;
    }
    configure(config) {
      log.configs.push(config);
      this.state = "configured";
    }
    encode(frame, { keyFrame }) {
      if (failAt != null && log.encoded.length === failAt) {
        this.error(new Error("encoder broke"));
        return;
      }
      log.encoded.push({ timestamp: frame.timestamp, keyFrame });
      const chunk = { timestamp: frame.timestamp, keyFrame };
      if (!reorder) return this.send(chunk);
      // Hold a P until the two Bs before it have arrived, then send P, B, B.
      if (keyFrame) {
        this.flushHeld();
        return this.send(chunk);
      }
      this.held.push(chunk);
      if (this.held.length === 3) this.flushHeld();
    }
    flushHeld() {
      if (this.held.length === 3) {
        const [b1, b2, p] = this.held;
        this.send(p);
        this.send(b1);
        this.send(b2);
      } else this.held.forEach((c) => this.send(c));
      this.held = [];
    }
    send({ timestamp, keyFrame }) {
      const data = new Uint8Array(12);
      new DataView(data.buffer).setFloat64(0, timestamp);
      data[8] = keyFrame ? 1 : 0;
      const chunk = { byteLength: data.length, copyTo: (d) => d.set(data), timestamp, type: keyFrame ? "key" : "delta" };
      this.output(chunk, this.sent++ === 0 ? { decoderConfig: { description: AVCC } } : undefined);
    }
    async flush() {
      this.flushHeld();
    }
    close() {
      this.state = "closed";
    }
  }
  return { codecs: { VideoDecoder, VideoEncoder, VideoFrame, EncodedVideoChunk }, log };
}

const source = (opts) => new Blob([buildCutSourceMp4({ nal: "idr", ...opts })], { type: "video/mp4" });
// A Blob that says it's as big as a real camera file, so clipNeedsEncode
// says yes; reads still come from the small one.
const bigLooking = (blob) => {
  Object.defineProperty(blob, "size", { value: 500_000_000 });
  return blob;
};

// The clip's tracks read back.
async function readClip(clipBlob) {
  const { moov: dv, size } = await readMoov(clipBlob);
  const top = children(dv, { start: 0, body: 8, size });
  const all = new Uint8Array(await clipBlob.arrayBuffer());
  return top
    .filter((b) => b.type === "trak")
    .map((trak) => {
      const mdia = child(dv, trak, "mdia");
      const mdhd = child(dv, mdia, "mdhd");
      const stbl = child(dv, child(dv, mdia, "minf"), "stbl");
      const stsd = child(dv, stbl, "stsd");
      const elst = child(dv, child(dv, trak, "edts"), "elst");
      const table = sampleTable(dv, stbl);
      const timescale = dv.getUint32(mdhd.body + 12);
      const mediaTime = dv.getInt32(elst.body + 12);
      const entry = fourcc(dv, stsd.body + 12);
      const samples = Array.from({ length: table.count }, (_, k) => all.subarray(table.offset[k], table.offset[k] + table.size[k]));
      const pts = Array.from({ length: table.count }, (_, k) => (table.dts[k] + (table.cto ? table.cto[k] : 0) - mediaTime) / timescale);
      return { entry, table, samples, pts, timescale };
    });
}

const encodedTs = (sample) => new DataView(sample.buffer, sample.byteOffset).getFloat64(0);

describe("codec strings", () => {
  it("names H.264 from its avcC", () => {
    expect(avcCodecString("avc1", new Uint8Array([1, 0x64, 0, 0x28]))).toBe("avc1.640028");
    expect(avcCodecString("avc3", new Uint8Array([1, 0x4d, 0x40, 0x1f]))).toBe("avc3.4d401f");
    expect(avcCodecString("avc1", new Uint8Array([1]))).toBeNull();
  });

  it("names HEVC from its hvcC", () => {
    // Main profile, compatibility flags 0x60000000, level 4.0 (120), progressive source.
    const hvcC = new Uint8Array([1, 0x01, 0x60, 0, 0, 0, 0x90, 0, 0, 0, 0, 0, 120, 0]);
    expect(hevcCodecString("hvc1", hvcC)).toBe("hvc1.1.6.L120.90");
    const main10High = new Uint8Array([1, 0x22, 0x20, 0, 0, 0, 0xb0, 0, 0, 0, 0, 0, 153, 0]);
    expect(hevcCodecString("hev1", main10High)).toBe("hev1.2.4.H153.B0");
    expect(hevcCodecString("hvc1", new Uint8Array(7))).toBeNull();
  });

  it("asks for High first, at a level that holds the picture", () => {
    expect(encoderCodecs(1280, 720, 30)).toEqual(["avc1.64001f", "avc1.4d001f", "avc1.42e01f"]);
    expect(encoderCodecs(1920, 1080, 30)[0]).toBe("avc1.640028");
    expect(encoderCodecs(1920, 1080, 60)[0]).toBe("avc1.64002a");
  });
});

describe("isIdrSample", () => {
  const nal = (len, ...units) => {
    const out = [];
    for (const u of units) {
      const n = u.length;
      out.push(...(len === 4 ? [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255] : [n >> 8, n & 255]), ...u);
    }
    return new Uint8Array(out);
  };
  it("finds an IDR slice behind parameter sets and SEI", () => {
    expect(isIdrSample(nal(4, [0x67, 1, 2], [0x68, 3], [0x65, 9, 9]), 4, false)).toBe(true);
    expect(isIdrSample(nal(4, [0x06, 1], [0x41, 9, 9]), 4, false)).toBe(false);
    expect(isIdrSample(nal(2, [0x65, 9]), 2, false)).toBe(true);
  });
  it("takes any IRAP picture for HEVC", () => {
    // IDR_W_RADL (19) and CRA (21) are IRAP; TRAIL_R (1) is not.
    expect(isIdrSample(nal(4, [19 << 1, 1, 0]), 4, true)).toBe(true);
    expect(isIdrSample(nal(4, [21 << 1, 1, 0]), 4, true)).toBe(true);
    expect(isIdrSample(nal(4, [1 << 1, 1, 0]), 4, true)).toBe(false);
  });
});

describe("decodeTimes", () => {
  it("leaves an encoder without reordering alone", () => {
    expect(decodeTimes([0, 10, 20])).toEqual({ dts: [0, 10, 20], cto: null, shift: 0 });
  });

  it("gives reordered chunks non-negative offsets and the shift for the edit list", () => {
    const { dts, cto, shift } = decodeTimes([0, 30, 10, 20]);
    expect(shift).toBe(10);
    expect(dts).toEqual([-10, 0, 10, 20]);
    expect(cto).toEqual([10, 30, 0, 0]);
    // Decode time plus offset is the presentation time again; in the file the
    // decode times start at 0, so the media starts `shift` in.
    expect(dts.map((d, i) => d + cto[i])).toEqual([0, 30, 10, 20]);
  });
});

describe("encodeClip", () => {
  it("re-encodes the window's frames and copies the sound", async () => {
    const { codecs, log } = fakeCodecs();
    const file = source();
    const clip = await encodeClip(file, WINDOW, LAP_START_S, { codecs });
    expect(clip.encoded).toBe(true);
    expect([clip.video, clip.audio]).toEqual(["avc1", "mp4a"]);
    expect(clip.sizeBytes).toBe(clip.blob.size);

    // The encoder was asked for the source's size at the target bitrate.
    expect(log.configs[0]).toMatchObject({ codec: "avc1.64001f", width: 160, height: 120, bitrate: 3_000_000 });

    const [video, audio] = await readClip(clip.blob);
    expect(video.entry).toBe("avc1");
    // 30 fps over 4 s → 9 s: 150 frames, the first on the window's start.
    expect(video.table.count).toBe(150);
    expect(log.encoded[0].timestamp).toBe(0);
    expect(video.pts[0]).toBeCloseTo(0, 6);
    expect(video.pts[149]).toBeCloseTo(149 / 30, 6);
    // Each sample is the encoder's chunk for that frame, in order.
    video.samples.forEach((s, k) => expect(encodedTs(s)).toBeCloseTo((k / 30) * 1e6, -1));
    // A keyframe every KEYFRAME_S.
    const keys = [];
    for (let k = 0; k < video.table.count; k++) if (video.table.sync[k]) keys.push(k);
    expect(keys).toEqual([0, 60, 120]);
    expect(KEYFRAME_S).toBe(2);
    // The lap starts 3 s in, as the window says, since the clip starts on it.
    expect(clip.lapOffsetMs).toBe(3000);
    expect(clip.durationMs).toBe(5000);
    expect(audio.entry).toBe("mp4a");
    expect(audio.table.count).toBeGreaterThan(0);
  });

  it("writes composition offsets for an encoder that reorders", async () => {
    const { codecs } = fakeCodecs({ reorder: true });
    const clip = await encodeClip(source(), WINDOW, LAP_START_S, { codecs });
    const [video] = await readClip(clip.blob);
    expect(video.table.cto).not.toBeNull();
    // Through the edit list every frame lands back on its own time.
    const sorted = [...video.pts].sort((a, b) => a - b);
    sorted.forEach((t, k) => expect(t).toBeCloseTo(k / 30, 6));
    video.samples.forEach((s, k) => expect(encodedTs(s) / 1e6).toBeCloseTo(video.pts[k], 4));
  });

  it("walks back to an IDR a few sync samples before the window", async () => {
    const { codecs, log } = fakeCodecs();
    // Only the file's first picture is an IDR; the window's sync sample at
    // 3.0 s is two sync samples after it, so decoding starts there.
    await encodeClip(source({ nal: "first" }), WINDOW, LAP_START_S, { codecs });
    expect(log.chunks[0]).toEqual({ type: "key", timestamp: 0 });
    expect(log.chunks.slice(1).every((c) => c.type === "delta")).toBe(true);
  });

  it("primes the decoder with the file's IDR when that is too far back", async () => {
    const { codecs, log } = fakeCodecs();
    // 15 s in, ten sync samples after the only IDR: it goes in alone as a
    // primer and the window's intra picture follows as a delta chunk.
    const window = { startS: 15, endS: 18, lapOffsetS: 2 };
    const clip = await encodeClip(source({ nal: "first" }), window, 17, { codecs });
    expect(log.chunks[0]).toEqual({ type: "key", timestamp: -1e9 });
    expect(log.chunks[1]).toEqual({ type: "delta", timestamp: 15_000_000 });
    const [video] = await readClip(clip.blob);
    expect(video.table.count).toBe(90);
    expect(clip.lapOffsetMs).toBe(2000);
  });

  it("stands down without an IDR anywhere before the window", async () => {
    await expect(encodeClip(source({ nal: "none" }), WINDOW, LAP_START_S, { codecs: fakeCodecs().codecs })).rejects.toBeInstanceOf(
      EncodeUnavailable
    );
  });

  it("stands down when this browser can't do it", async () => {
    await expect(encodeClip(source(), WINDOW, LAP_START_S, { codecs: {} })).rejects.toBeInstanceOf(EncodeUnavailable);
    await expect(
      encodeClip(source(), WINDOW, LAP_START_S, { codecs: fakeCodecs({ decodable: false }).codecs })
    ).rejects.toBeInstanceOf(EncodeUnavailable);
    await expect(
      encodeClip(source(), WINDOW, LAP_START_S, { codecs: fakeCodecs({ encodable: false }).codecs })
    ).rejects.toBeInstanceOf(EncodeUnavailable);
    // An hvcC too short to name: nothing to configure a decoder with.
    await expect(
      encodeClip(source({ video: "hvc1" }), WINDOW, LAP_START_S, { codecs: fakeCodecs().codecs })
    ).rejects.toBeInstanceOf(EncodeUnavailable);
    await expect(
      encodeClip(source(), WINDOW, LAP_START_S, { codecs: fakeCodecs({ failAt: 10 }).codecs })
    ).rejects.toBeInstanceOf(EncodeUnavailable);
  });

  it("refuses a window the cut would refuse", async () => {
    const { codecs } = fakeCodecs();
    await expect(encodeClip(source(), null, 0, { codecs })).rejects.toBeInstanceOf(ClipCutError);
    await expect(encodeClip(source(), WINDOW, 30, { codecs })).rejects.toMatchObject({ reason: "window-outside" });
  });
});

describe("cutOrEncodeClip", () => {
  it("encodes a source above the target bitrate", async () => {
    const clip = await cutOrEncodeClip(bigLooking(source()), WINDOW, LAP_START_S, { codecs: fakeCodecs().codecs });
    expect(clip.encoded).toBe(true);
  });

  it("cuts passthrough when the browser can't encode, byte for byte as cutClip", async () => {
    const file = bigLooking(source());
    const clip = await cutOrEncodeClip(file, WINDOW, LAP_START_S, { codecs: fakeCodecs({ failAt: 3 }).codecs });
    expect(clip.encoded).toBeUndefined();
    const plain = await cutClip(file, WINDOW, LAP_START_S);
    expect(new Uint8Array(await clip.blob.arrayBuffer())).toEqual(new Uint8Array(await plain.blob.arrayBuffer()));
  });

  it("cuts passthrough when the source is already at or under the target", async () => {
    // The fixture really is a few hundred kB over 20 s.
    const { codecs, log } = fakeCodecs();
    const clip = await cutOrEncodeClip(source(), WINDOW, LAP_START_S, { codecs });
    expect(clip.encoded).toBeUndefined();
    expect(log.decoded).toBe(0);
  });

  it("passes a source's own fault on as the cut's", async () => {
    await expect(cutOrEncodeClip(new Blob([new Uint8Array(64)]), WINDOW, LAP_START_S)).rejects.toBeInstanceOf(ClipCutError);
  });
});
