import Foundation

/// File-type dispatch for telemetry imports, plus the review flow's pure parts.
///
/// A port of `public/js/import/parse.js` and the non-DOM half of
/// `public/js/import/ui.js` (`applyGate`, `metricsSummary`, `estimatedNote`,
/// `defaultLabel`), so the phone builds the same session — laps, trace, channels,
/// notes — the browser would from the same file.
///
/// Three kinds of file: video (`.mp4` / `.mov` — PDR, an AiM SmartyCam or GoPro
/// — read by byte range so a multi-GB clip is never copied), Racelogic `.vbo`
/// logs — VBOX hardware, and the exports of phone lap timers such as Porsche's Track Precision App, which
/// land on the phone before any laptop is opened — and Track Precision's `.csv`
/// export. The logs are dispatched by the file's *name*, exactly as the JS
/// does, so callers pass it.
public enum Telemetry {
    /// File extensions the importer accepts — `SUPPORTED_EXT` in the JS.
    public static let SUPPORTED_EXTENSIONS = ["mp4", "mov", "vbo", "csv"]

    /// `DLAP_MESSAGE` in the JS. Dragy Lap's own package is undocumented and
    /// encrypted, so it is answered with where to go instead: the same app
    /// exports a session as `.vbo`.
    public static let DLAP_MESSAGE =
        "Dragy .dlap files can't be read. In the Dragy Lap app, export the session as .vbo and import that instead."

    /// Whether `name` is a Dragy `.dlap` package — `DLAP_EXT` in the JS.
    public static func isDlap(_ name: String?) -> Bool {
        name?.lowercased().hasSuffix(".dlap") == true
    }

    /// Whether `name` is a `.vbo` log rather than a video.
    public static func isVbo(_ name: String?) -> Bool {
        name?.lowercased().hasSuffix(".vbo") == true
    }

    /// Whether `name` is a Track Precision `.csv` export — the only CSV layout read.
    public static func isCsv(_ name: String?) -> Bool {
        name?.lowercased().hasSuffix(".csv") == true
    }

    /// Whether `name` is a text log (`.vbo` or `.csv`) rather than a video.
    public static func isLog(_ name: String?) -> Bool {
        isVbo(name) || isCsv(name)
    }

    /// Parse a telemetry file: a `.vbo` or `.csv` log by name, otherwise a video
    /// (`.mp4` / `.mov`) — Corvette PDR first, then the newer AliveDrive PDR 2.5
    /// (2025-on GM cars), then an AiM SmartyCam, then GoPro GPMF.
    ///
    /// Every video parser reports "no track of mine here" distinctly from "this
    /// file is mine and it's broken", so a GoPro clip isn't reported as a broken
    /// PDR one and vice versa.
    public static func parseTelemetryFile(
        _ source: some TelemetryByteSource, name: String? = nil
    ) throws -> ParsedTelemetry {
        if isDlap(name) { throw TelemetryParseError(message: DLAP_MESSAGE) }
        if isVbo(name) {
            // A .vbo is a text log of a few MB, so it is read whole — `Blob.text()`.
            var vbo = try VBO.parseVboText(decodeText(try source.read(at: 0, count: source.size)), fileName: name)
            TelemetryChannels.attachLapChannels(&vbo)
            return vbo
        }
        if isCsv(name) {
            var csv = try TrackPrecisionCsv.parseTrackPrecisionCsv(
                decodeText(try source.read(at: 0, count: source.size)), fileName: name
            )
            TelemetryChannels.attachLapChannels(&csv)
            return csv
        }
        var pdrErr: TelemetryParseError?
        do {
            var pdr = try parsePdrAnyFile(source)
            // Beacon-timed laps share the telemetry clock with the GPS trace, so
            // the fastest lap's window cuts straight out of it. Without laps, the
            // trace goes to the start/finish line picker instead.
            if let gps = pdr.gps, !pdr.laps.isEmpty,
               let best = pdr.laps.min(by: { $0.timeMs < $1.timeMs }),
               let startT = best.startT, let endT = best.endT {
                pdr.bestLapTrace = Geo.lapTrace(Geo.projectTrace(gps), from: startT, to: endT)
                pdr.traceGeo = pdr.bestLapTrace != nil ? Geo.traceOrigin(gps) : nil
            }
            // No beacons and no decodable GPS trace: recover laps from latitude +
            // odometer. Boundaries start as rolling laps; `PDRLaps.anchorPdrBatch`
            // aligns them to the start/finish when the batch has a beacon-timed
            // session of the same track.
            if pdr.laps.isEmpty && pdr.gps == nil {
                pdr.lapRecovery = PDRLaps.recoverPdrLaps(pdr.channels)
                if let recovery = pdr.lapRecovery { pdr.laps = recovery.laps }
            }
            pdr.needsLine = pdr.laps.isEmpty && pdr.gps != nil
            TelemetryChannels.attachLapChannels(&pdr)
            return pdr
        } catch let error as TelemetryParseError {
            pdrErr = error
        }
        // A camera that lost power mid-recording leaves a file with no index (and
        // a .FOF beside it on the card). No parser can read it; say which it is.
        // `/No moov box/.test(pdrErr.message) && name.endsWith(".mov")` in the JS.
        if pdrErr?.message.contains("No moov box") == true,
           name?.lowercased().hasSuffix(".mov") == true {
            throw TelemetryParseError(message: "This recording wasn't finished by the camera and can't be read.")
        }
        // The laps are the logger's own, so a SmartyCam file never needs a line.
        var aimErr: TelemetryParseError?
        do {
            var aim = try SmartyCam.parseSmartyCamFile(source)
            TelemetryChannels.attachLapChannels(&aim)
            return aim
        } catch let error as TelemetryParseError {
            aimErr = error
        }
        do {
            var gopro = try GPMF.parseGpmfFile(source)
            TelemetryChannels.attachLapChannels(&gopro)
            return gopro
        } catch let gpErr as TelemetryParseError {
            // The first error that isn't "no track of mine here", in the order the
            // parsers ran; when every one is, the file simply isn't a known source.
            let errs = [pdrErr, aimErr, gpErr].compactMap { $0 }
            guard let real = errs.first(where: { !$0.isNoTrack }) else {
                throw TelemetryParseError(message: "No PDR, SmartyCam or GoPro telemetry in this video")
            }
            throw real
        }
    }

    /// Both PDR generations resolve to the same shape and `kind`; the newer one is
    /// tried only when the file has no Marlin track, and its own "no track" error
    /// stands for both. `parsePdrAnyFile` in `parse.js`.
    static func parsePdrAnyFile(_ source: some TelemetryByteSource) throws -> ParsedTelemetry {
        do {
            return try PDR.parsePdrFile(source)
        } catch let error as TelemetryParseError where error.isNoTrack {
            return try PDR25.parsePdr25File(source)
        }
    }

    /// UTF-8 with replacement and the BOM dropped — what `Blob.text()` yields.
    static func decodeText(_ data: Data) -> String {
        var bytes = data[...]
        if bytes.starts(with: [0xEF, 0xBB, 0xBF]) { bytes = bytes.dropFirst(3) }
        return String(decoding: bytes, as: UTF8.self)
    }

    // MARK: - The review flow's shared maths

    /// Re-derive laps for every source that needs a picked start/finish line.
    ///
    /// `origin` is the shared projection frame — one picked line applies to every
    /// trace in the batch, which is only meaningful if they're all projected the
    /// same way. A nil gate clears the derived laps rather than leaving stale ones.
    public static func applyGate(_ parsed: inout ParsedTelemetry, origin: Geo.Point?, gate: Geo.Gate?) {
        guard parsed.needsLine, let gps = parsed.gps else { return }
        guard let gate else {
            parsed.laps = []
            parsed.bestLapTrace = nil
            parsed.traceGeo = nil
            parsed.lapChannels = nil
            return
        }
        let projectionOrigin = origin.map { Geo.Origin(lat: $0.lat, lon: $0.lon) }
        var trace = Geo.projectTrace(gps, origin: projectionOrigin)
        var effective = gate
        var mirrored = false
        if traceDistanceTo(trace, gate) > 1000 {
            // This file's longitude sign convention differs from the displayed
            // trace (Racelogic VBO is west-positive, GPS sources east-positive).
            // Mirror the longitude; handedness flips with it, so drop the gate's
            // direction filter.
            trace = Geo.projectTrace(
                gps.map { Geo.Point(t: $0.t, lat: $0.lat, lon: -$0.lon, v: $0.v) },
                origin: projectionOrigin
            )
            if traceDistanceTo(trace, gate) > 1000 {
                parsed.laps = []
                parsed.bestLapTrace = nil
                parsed.traceGeo = nil
                parsed.lapChannels = nil
                return
            }
            effective.hx = nil
            effective.hy = nil
            mirrored = true
        }
        parsed.laps = Geo.deriveLaps(trace, gate: effective).map(ParsedLap.init)
        parsed.bestLapTrace = parsed.laps.isEmpty ? nil : Geo.bestLapTrace(trace, gate: effective)
        // Where the trace lies (NS-53): the batch's shared origin. A file that
        // only fitted the line mirrored was projected from negated longitudes,
        // and no origin describes that truthfully — it saves without one.
        parsed.traceGeo = parsed.bestLapTrace != nil && !mirrored
            ? Geo.traceOrigin(gps, origin: projectionOrigin) : nil
        TelemetryChannels.attachLapChannels(&parsed)
    }

    /// How far the nearest point of a trace is from a gate's centre — the test for
    /// "is this file even the same track as the displayed trace?".
    static func traceDistanceTo(_ trace: [Geo.Projected], _ gate: Geo.Gate) -> Double {
        var best = Double.infinity
        for p in trace {
            let d = (p.x - gate.x) * (p.x - gate.x) + (p.y - gate.y) * (p.y - gate.y)
            if d < best { best = d }
        }
        return best.squareRoot()
    }

    /// "top speed 121 mph · max 6,703 rpm · 1.43 G lateral" from a PDR file's car
    /// channels; "" when the source has none. The import review's preview line
    /// only: the notes no longer carry it, since the stats strip shows top speed
    /// and max G from the stored channels.
    public static func metricsSummary(_ p: ParsedTelemetry, _ units: UnitSystem) -> String {
        guard let m = p.metrics else { return "" }
        var parts: [String] = []
        if let top = m.topSpeedKph {
            parts.append("top speed \(Units.fmtSpeedKph(top, units))")
        }
        if let rpm = m.maxRpm, let rounded = JSMath.roundToInt(rpm) {
            parts.append("max \(grouped(rounded)) rpm")
        }
        if let g = m.maxLatG {
            parts.append("\(String(format: "%.2f", g)) G lateral")
        }
        return parts.joined(separator: " · ")
    }

    /// What the `~` on a lap time means for this source — stored in the session's
    /// notes so the number is never read as more precise than it is.
    public static func estimatedNote(_ p: ParsedTelemetry, estCount: Int) -> String {
        if estCount == 0 { return "" }
        if p.kind == .pdr, let recovery = p.lapRecovery {
            // No beacons in this recording: laps recovered from latitude + odometer.
            return recovery.anchored
                ? "laps recovered from latitude + odometer, aligned to the beacon session's start/finish (~±0.2s)"
                : "laps recovered from latitude + odometer (~±0.2s); boundaries are a fixed track point, not the official start/finish"
        }
        if p.kind == .pdr, !p.needsLine {
            return "\(estCount) of \(p.laps.count) laps distance-estimated (~), rest beacon-exact"
        }
        // Phone GPS (the live recorder) fixes at ~1 Hz vs a logger's 10–18 Hz.
        if p.kind == .live { return "lap times derived from GPS start/finish crossings (~±0.2–0.5s)" }
        return "lap times derived from GPS start/finish crossings (~±0.1–0.3s)"
    }

    /// "PDR 09:23:26" — the session label an import proposes, from the file's own
    /// clock, falling back to its name.
    public static func defaultLabel(_ p: ParsedTelemetry, file: String) -> String {
        "\(p.kind.label) \(p.time ?? stripExtension(file))"
    }

    /// The notes line the web importer writes, so a session imported on the phone
    /// reads identically to the same file imported at a desk.
    public static func importNotes(_ p: ParsedTelemetry, file: String, units: UnitSystem) -> String {
        let source = p.kind == .live
            ? "Recorded with the in-app lap timer"
            : "Imported from \(file)"
        let note = estimatedNote(p, estCount: p.laps.filter(\.estimated).count)
        return source + (note.isEmpty ? "" : " — \(note)")
    }

    private static func stripExtension(_ file: String) -> String {
        let lower = file.lowercased()
        // `SUPPORTED_EXT` in the JS.
        for ext in [".mp4", ".mov", ".vbo", ".csv"] where lower.hasSuffix(ext) {
            return String(file.dropLast(ext.count))
        }
        return file
    }

    /// `Number.prototype.toLocaleString()` on an integer — grouped for reading, in
    /// the user's locale, exactly as the web app's rpm figure is.
    private static func grouped(_ value: Int) -> String {
        let formatter = NumberFormatter()
        formatter.numberStyle = .decimal
        return formatter.string(from: NSNumber(value: value)) ?? String(value)
    }
}
