import Foundation

/// Best-lap video clips (NS-45): which lap of an imported video gets saved, the
/// window cut around it, and what the import review's *Save best-lap video* row
/// and Settings' storage line say. Since NS-50 a PDR import can save every full
/// lap instead: the row then carries a Best lap / Every lap choice, the `Scope`.
///
/// The port of `public/js/import/clip.js` under the **same names**, pinned to
/// `contracts/logic/lap-clips.json` by `LapClipsTests`. Times are seconds on the
/// telemetry clock (a lap's `startT`/`endT`), which the spec takes to be — and
/// ticket 1 verified on PDR and PDR 2.5 footage to be — the file's media
/// timeline. The window is the *requested* cut: a passthrough cut starts at the
/// keyframe before it, so `ClipCutter` in the app reports the lap's real offset
/// inside the clip it made (an encoded cut, #430, starts on the window).
public enum LapClips {
    /// Seconds kept before the lap starts and after it ends, clamped to the file.
    /// The tail is the longer: a lap's `endT` can sit a beat early of the car
    /// crossing the line on video, and a clip that stops on the line looks cut off.
    public static let PRE_ROLL_S: Double = 3
    public static let POST_ROLL_S: Double = 4
    /// Seconds of run-up a player shows before the line: it opens this far ahead
    /// of `lapOffsetMs`, so the crossing is seen.
    public static let PLAYBACK_LEAD_S: Double = 2

    /// Where a player opens a clip, in ms: `PLAYBACK_LEAD_S` ahead of the lap's
    /// start inside it, never before the clip's own start.
    public static func playbackStartMs(_ lapOffsetMs: Int) -> Int {
        max(0, lapOffsetMs - Int(PLAYBACK_LEAD_S * 1000))
    }
    /// A lap longer than this gets no clip (inclusive: exactly 600 s still does).
    public static let MAX_CLIP_S: Double = 600

    /// The parsers whose source is a video file. A phone recording (`live`), a
    /// `.vbo` and a Track Precision `.csv` have no video to cut.
    public static let VIDEO_KINDS: [ParsedTelemetry.Kind] = [.pdr, .gopro]
    /// The sources whose every lap can be saved (NS-50). A PDR lap runs from one
    /// start/finish crossing to the next, so every lap is a full lap; any other
    /// video in the same review keeps its best lap whichever scope is picked.
    public static let EVERY_LAP_KINDS: [ParsedTelemetry.Kind] = [.pdr]

    /// The review's two choices (NS-50). `best` is NS-45's one clip per session.
    public enum Scope: String, CaseIterable, Hashable, Sendable {
        case best
        case every
    }

    /// `CLIP_SCOPES` in the JS, in its order.
    public static let CLIP_SCOPES: [Scope] = Scope.allCases

    /// The padded window around one lap.
    public struct Window: Hashable, Sendable {
        public var startS: Double
        public var endS: Double
        /// Where the lap starts inside the window.
        public var lapOffsetS: Double

        public init(startS: Double, endS: Double, lapOffsetS: Double) {
            self.startS = startS
            self.endS = endS
            self.lapOffsetS = lapOffsetS
        }
    }

    /// A lap to save from one parsed video, its index into `parsed.laps`, and
    /// its `lapNum` — its place in the posted session, `index + 1`, since every
    /// client posts `parsed.laps` in order — which `POST /sessions/:id/clip`
    /// takes as `lap_num` beside the time.
    public struct Candidate: Hashable, Sendable {
        public var lap: ParsedLap
        public var index: Int
        public var lapNum: Int

        public init(lap: ParsedLap, index: Int) {
            self.lap = lap
            self.index = index
            self.lapNum = index + 1
        }
    }

    /// One review item as the offer reads it — the native `ReviewItem`'s names
    /// plus the source file's size, `{ parsed, include, fileBytes }` in the JS.
    public struct Item: Sendable {
        public var parsed: ParsedTelemetry?
        public var include: Bool
        public var fileBytes: Int?

        public init(parsed: ParsedTelemetry?, include: Bool, fileBytes: Int?) {
            self.parsed = parsed
            self.include = include
            self.fileBytes = fileBytes
        }
    }

    /// Which state the review row is in.
    public enum Offer: String, Hashable, Sendable {
        /// No included item has a clip candidate — the row isn't drawn.
        case none
        /// A free account: drawn as the Pro offer, never hidden.
        case locked
        /// The candidates' estimates would take storage over the quota.
        case full
        /// Offered (the switch itself starts on, every review).
        case on
    }

    /// The padded window around one lap, clamped to `[0, durationS]`, or nil when
    /// the lap has no usable window: no `startT`/`endT`, one outside the file, or
    /// a lap longer than `MAX_CLIP_S`.
    public static func clipWindow(_ lap: ParsedLap?, _ durationS: Double) -> Window? {
        guard let lap, let startT = lap.startT, let endT = lap.endT,
              startT.isFinite, endT.isFinite, durationS.isFinite
        else { return nil }
        if startT < 0 || endT <= startT || endT > durationS { return nil }
        if endT - startT > MAX_CLIP_S { return nil }
        let startS = max(0, startT - PRE_ROLL_S)
        let endS = min(durationS, endT + POST_ROLL_S)
        return Window(startS: startS, endS: endS, lapOffsetS: startT - startS)
    }

    /// The best lap that has a usable window; a tie on time goes to the lower
    /// lap number (the earlier index). An `estimated` lap still counts: an
    /// estimated boundary is still a boundary, and the padding absorbs the error.
    public static func clipCandidate(_ parsed: ParsedTelemetry?) -> Candidate? {
        guard let parsed, VIDEO_KINDS.contains(parsed.kind) else { return nil }
        var best: Candidate?
        for (index, lap) in parsed.laps.enumerated() {
            guard clipWindow(lap, parsed.durationS) != nil else { continue }
            if best == nil || lap.timeMs < best!.lap.timeMs { best = Candidate(lap: lap, index: index) }
        }
        return best
    }

    /// Every lap to save from one parsed video under `scope`, in lap order.
    /// `best` is `clipCandidate`'s one lap or none; `every` is every windowed lap
    /// of an `EVERY_LAP_KINDS` source, and the best lap of any other video.
    public static func clipCandidates(_ parsed: ParsedTelemetry?, _ scope: Scope = .best) -> [Candidate] {
        if scope == .every, let parsed, EVERY_LAP_KINDS.contains(parsed.kind) {
            return parsed.laps.enumerated().compactMap { index, lap in
                clipWindow(lap, parsed.durationS) != nil ? Candidate(lap: lap, index: index) : nil
            }
        }
        return clipCandidate(parsed).map { [$0] } ?? []
    }

    /// How many clips a review saves under `scope`, over its included items.
    public static func reviewClipCount(_ items: [Item], _ scope: Scope = .best) -> Int {
        items.filter(\.include).reduce(0) { $0 + clipCandidates($1.parsed, scope).count }
    }

    /// Their estimated total size: `estimateClipBytes` summed, a lap with nothing
    /// to estimate from counting 0.
    public static func reviewClipBytes(_ items: [Item], _ scope: Scope = .best) -> Int {
        items.filter(\.include).reduce(0) { sum, item in
            sum + clipCandidates(item.parsed, scope).reduce(0) { s, c in
                s + (estimateClipBytes(c.lap, item.fileBytes, item.parsed?.durationS ?? 0) ?? 0)
            }
        }
    }

    /// Whether the review draws the Best lap / Every lap choice: only when Every
    /// lap would save more clips than Best lap does.
    public static func offersEveryLap(_ items: [Item]) -> Bool {
        reviewClipCount(items, .every) > reviewClipCount(items, .best)
    }

    /// What a clip is encoded to (#430): H.264 video at `CLIP_VIDEO_BPS` plus AAC
    /// audio at `CLIP_AUDIO_BPS`, no larger than `CLIP_MAX_LONG` × `CLIP_MAX_SHORT`.
    /// A PDR's 720p or 1080p keeps its own size; a 4K GoPro comes down to 1080p.
    /// A source whose average bitrate is already at or under the target is cut
    /// passthrough instead (`clipNeedsEncode`).
    public static let CLIP_VIDEO_BPS = 3_000_000
    public static let CLIP_AUDIO_BPS = 96_000
    public static let CLIP_MAX_LONG = 1920
    public static let CLIP_MAX_SHORT = 1080
    /// The target as bytes per second of clip.
    private static let CLIP_BYTES_PER_S = Double(CLIP_VIDEO_BPS + CLIP_AUDIO_BPS) / 8

    /// The source's average bytes per second, or nil.
    private static func sourceBytesPerS(_ fileBytes: Int?, _ durationS: Double?) -> Double? {
        guard let fileBytes, fileBytes > 0, let durationS, durationS.isFinite, durationS > 0 else { return nil }
        return Double(fileBytes) / durationS
    }

    /// Whether a clip of this file is re-encoded: its average bitrate is above
    /// the target. An unknown size or duration says yes: every camera this
    /// imports records far above 3 Mbps.
    public static func clipNeedsEncode(_ fileBytes: Int?, _ durationS: Double?) -> Bool {
        guard let rate = sourceBytesPerS(fileBytes, durationS) else { return true }
        return rate > CLIP_BYTES_PER_S
    }

    /// The size a clip is encoded at.
    public struct EncodeSize: Hashable, Sendable, Decodable {
        public var width: Int
        public var height: Int

        public init(width: Int, height: Int) {
            self.width = width
            self.height = height
        }
    }

    /// The source's size scaled down to fit inside `CLIP_MAX_LONG` ×
    /// `CLIP_MAX_SHORT` (either orientation) and rounded to even numbers, which
    /// H.264's 4:2:0 needs. Never scaled up. nil without a size.
    public static func clipEncodeSize(_ width: Double?, _ height: Double?) -> EncodeSize? {
        guard let width, let height, width.isFinite, height.isFinite, width > 0, height > 0 else { return nil }
        let long = max(width, height)
        let short = min(width, height)
        let scale = min(1, Double(CLIP_MAX_LONG) / long, Double(CLIP_MAX_SHORT) / short)
        func even(_ v: Double) -> Int { max(2, 2 * (JSMath.roundToInt((v * scale) / 2) ?? 1)) }
        return EncodeSize(width: even(width), height: even(height))
    }

    /// Roughly how big the clip will be: the window at the target bitrate, or at
    /// the file's own average bitrate when that is lower (a passthrough cut).
    /// nil when there's nothing to estimate from.
    public static func estimateClipBytes(_ lap: ParsedLap?, _ fileBytes: Int?, _ durationS: Double) -> Int? {
        guard let w = clipWindow(lap, durationS), let rate = sourceBytesPerS(fileBytes, durationS) else { return nil }
        return JSMath.roundToInt(min(rate, CLIP_BYTES_PER_S) * (w.endS - w.startS))
    }

    /// Which state the review row is in, over the review's items. `clips` is
    /// `user.clips` from `GET /api/me`, nil on a cached `/me` older than the field
    /// — in which case nothing is known to be full. `scope` (NS-50) is the
    /// review's choice: `full` is decided against what that scope would add, so
    /// Every lap can be full while Best lap is not.
    public static func clipOffer(
        _ items: [Item], _ entitlement: Entitlement?, _ clips: ClipStorage?, _ scope: Scope = .best
    ) -> Offer {
        if reviewClipCount(items, scope) == 0 { return .none }
        if !Entitlement.canSaveLapVideo(entitlement) { return .locked }
        if let clips, clips.usedBytes + reviewClipBytes(items, scope) > clips.quotaBytes { return .full }
        return .on
    }

    /// The row's second sentence: who else will see the video. One sentence for
    /// any number of coaches.
    public static func clipOfferNote(_ clips: ClipStorage?) -> String {
        if let clips, clips.coachCount >= 1 { return "Your coaches can watch it too." }
        return ""
    }

    private static let MiB = 1024 * 1024
    private static let GiB = 1024 * MiB

    /// "150 MB", "3.2 GB", "50 GB": binary units, GB to one decimal with a whole
    /// number left whole.
    ///
    /// Integer arithmetic rather than `%.1f`: `bytes / GiB` is exact in a double
    /// (a power-of-two divisor), so JavaScript's `toFixed(1)` rounds its *exact*
    /// value half up — 3.25 GiB is "3.3" — and the same rule over the integers is
    /// that answer with no binary representation in the way. The fixture's
    /// 3.25 GiB and 3.35 GiB rows are the two ties a `%.1f` port gets wrong.
    public static func fmtClipBytes(_ bytes: Int?) -> String {
        guard let bytes, bytes > 0 else { return "0 MB" }
        // Math.round(bytes / MiB), ties up — positive, so (b + MiB/2) / MiB.
        let mb = max(1, (bytes + MiB / 2) / MiB)
        if mb < 1024 { return "\(mb) MB" }
        let scaled = bytes * 10
        var tenths = scaled / GiB
        if (scaled % GiB) * 2 >= GiB { tenths += 1 }
        let whole = tenths / 10
        let decimal = tenths % 10
        return decimal == 0 ? "\(whole) GB" : "\(whole).\(decimal) GB"
    }

    /// The row's first sentence, with the size estimate when there is one.
    public static func clipOfferText(_ estimateBytes: Int?) -> String {
        let size = (estimateBytes ?? 0) > 0 ? ", about \(fmtClipBytes(estimateBytes)) each" : ""
        return "A clip of each session's fastest lap\(size). Uploads on Wi-Fi."
    }

    /// The row's first sentence with Every lap picked (NS-50): how many clips the
    /// scope saves — a GoPro's best lap in the same review included — and their
    /// estimated total.
    public static func everyLapOfferText(_ count: Int, _ bytes: Int?) -> String {
        let n = max(0, count)
        let clips = "\(n) clip\(n == 1 ? "" : "s")"
        let size = (bytes ?? 0) > 0 ? ", about \(fmtClipBytes(bytes)) in all" : ""
        return "A clip of every full lap in each PDR session — \(clips)\(size). Uploads on Wi-Fi."
    }

    /// What the Every lap choice says, disabled, when it alone would go over.
    public static func everyLapFullText(_ clips: ClipStorage?) -> String {
        let quota = clips.map { " (\(fmtClipBytes($0.quotaBytes)))" } ?? ""
        return "Every lap would go over your lap video storage\(quota)."
    }

    /// The row's title: NS-45's when there is no choice to make.
    public static func clipRowTitle(_ everyOffered: Bool) -> String {
        everyOffered ? "Save lap videos" : "Save best-lap video"
    }

    /// What the row says, switched off and disabled, once storage is full.
    public static func clipFullText(_ clips: ClipStorage?) -> String {
        let quota = clips.map { " (\(fmtClipBytes($0.quotaBytes)))" } ?? ""
        return "Your lap video storage is full\(quota). Delete old clips from a lap's page."
    }

    /// Settings' storage line: "Lap videos: 3.2 GB of 50 GB".
    public static func clipStorageLine(_ clips: ClipStorage?) -> String? {
        guard let clips else { return nil }
        return "Lap videos: \(fmtClipBytes(clips.usedBytes)) of \(fmtClipBytes(clips.quotaBytes))"
    }
}
