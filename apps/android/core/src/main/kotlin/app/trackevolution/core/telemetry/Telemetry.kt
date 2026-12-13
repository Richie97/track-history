package app.trackevolution.core.telemetry

import app.trackevolution.core.Gate
import app.trackevolution.core.GeoTrace
import app.trackevolution.core.GpsPoint
import app.trackevolution.core.JsMath
import app.trackevolution.core.Units
import app.trackevolution.core.model.UnitSystem
import app.trackevolution.core.TracePoint
import java.text.NumberFormat
import java.util.Locale

/**
 * File-type dispatch for telemetry imports, plus the review flow's pure parts.
 *
 * A port of `public/js/import/parse.js` and the non-DOM half of
 * `public/js/import/ui.js` ([applyGate], [metricsSummary], [estimatedNote],
 * [defaultLabel]), so the phone builds the same session — laps, trace,
 * channels, notes — the browser would from the same file.
 *
 * `.vbo` is here too ([VBO]), and Track Precision's CSV ([TrackPrecisionCsv]):
 * Porsche's Track Precision app exports both on the phone itself, so neither is
 * a file that only ever reaches a laptop.
 * The rest of the logger long tail stays on the web.
 */
public object Telemetry {

    /** `SUPPORTED_EXT` in the JS — what [defaultLabel] strips from a file name. */
    public val SUPPORTED_EXT: Regex = Regex("\\.(mp4|mov|vbo|csv)$", RegexOption.IGNORE_CASE)

    /**
     * `DLAP_EXT` / `DLAP_MESSAGE` in the JS. Dragy Lap's own package is
     * undocumented and encrypted, so it is answered with where to go instead:
     * the same app exports a session as `.vbo`.
     */
    public val DLAP_EXT: Regex = Regex("\\.dlap$", RegexOption.IGNORE_CASE)
    public const val DLAP_MESSAGE: String =
        "Dragy .dlap files can't be read. In the Dragy Lap app, export the session as .vbo and import that instead."

    /**
     * Parse one picked file. A name ending `.vbo` is read whole as text and goes
     * to [VBO.parseVboText], one ending `.csv` to
     * [TrackPrecisionCsv.parseTrackPrecisionCsv] — the dispatch is by name, as
     * `parse.js`'s is, because a `.vbo` has no registered MIME type and a
     * `.csv` could be anything, and each arrives as whatever the provider
     * guesses. Anything else — `.mp4` and `.mov` alike — is a video: Corvette
     * PDR first, then the newer AliveDrive PDR 2.5 (2025-on GM cars), then an
     * AiM SmartyCam ([SmartyCam]), then GoPro GPMF.
     *
     * Every video parser reports "no track of mine here" distinctly from "this
     * file is mine and it's broken", so a GoPro clip isn't reported as a broken
     * PDR one and vice versa.
     */
    public fun parseTelemetryFile(source: TelemetryByteSource, fileName: String? = null): ParsedTelemetry {
        val name = fileName?.lowercase()
        if (name != null && DLAP_EXT.containsMatchIn(name)) throw TelemetryParseException(DLAP_MESSAGE)
        if (fileName != null && name != null && name.endsWith(".vbo")) {
            return TelemetryChannels.attachLapChannels(VBO.parseVboText(readText(source), fileName))
        }
        // Porsche Track Precision's CSV export — the only CSV layout read.
        if (fileName != null && name != null && name.endsWith(".csv")) {
            return TelemetryChannels.attachLapChannels(
                TrackPrecisionCsv.parseTrackPrecisionCsv(readText(source), fileName),
            )
        }
        val pdrErr: TelemetryParseException = try {
            return parsePdr(source)
        } catch (e: TelemetryParseException) {
            e
        }
        // A camera that lost power mid-recording leaves a file with no index
        // (and a .FOF beside it on the card). No parser can read it; say which
        // it is.
        if (pdrErr.message.contains("No moov box") && name != null && name.endsWith(".mov")) {
            throw TelemetryParseException("This recording wasn't finished by the camera and can't be read.")
        }
        // The laps are the logger's own, so a SmartyCam file never needs a line.
        val aimErr: TelemetryParseException = try {
            return TelemetryChannels.attachLapChannels(SmartyCam.parseSmartyCamFile(source))
        } catch (e: TelemetryParseException) {
            e
        }
        try {
            return TelemetryChannels.attachLapChannels(GPMF.parseGpmfFile(source))
        } catch (gpErr: TelemetryParseException) {
            throw listOf(pdrErr, aimErr, gpErr).firstOrNull { !it.isNoTrack }
                ?: TelemetryParseException("No PDR, SmartyCam or GoPro telemetry in this video")
        }
    }

    /**
     * `Blob.text()`: the whole file, decoded as UTF-8. A `.vbo` is ASCII and a
     * few MB for an hour at 10 Hz, so reading it whole is the JS's own shape —
     * but it is refused past [MAX_TEXT_BYTES], since a mis-named multi-GB video
     * must fail as a message rather than as an out-of-memory crash.
     */
    internal fun readText(source: TelemetryByteSource): String {
        val size = source.size
        if (size > MAX_TEXT_BYTES) throw TelemetryParseException("This file is too large to read")
        val out = java.io.ByteArrayOutputStream(size.toInt().coerceAtLeast(0))
        var offset = 0L
        while (offset < size) {
            val chunk = source.read(offset, READ_CHUNK)
            if (chunk.isEmpty()) break
            out.write(chunk)
            offset += chunk.size
        }
        return out.toString(Charsets.UTF_8.name())
    }

    private const val READ_CHUNK = 1 shl 20
    internal const val MAX_TEXT_BYTES: Long = 256L shl 20

    /**
     * Both PDR generations resolve to the same shape and `kind`; the newer one is
     * tried only when the file has no Marlin track, and its own "no track" error
     * stands for both. `parsePdrAnyFile` in `parse.js`.
     */
    internal fun parsePdrAnyFile(source: TelemetryByteSource): ParsedTelemetry =
        try {
            PDR.parsePdrFile(source)
        } catch (e: TelemetryParseException) {
            if (!e.isNoTrack) throw e
            PDR25.parsePdr25File(source)
        }

    /** The PDR branch of [parseTelemetryFile]: parse, then the post-parse steps `parse.js` adds. */
    private fun parsePdr(source: TelemetryByteSource): ParsedTelemetry {
        var pdr = parsePdrAnyFile(source)
        // Beacon-timed laps share the telemetry clock with the GPS trace, so
        // the fastest lap's window cuts straight out of it. Without laps, the
        // trace goes to the start/finish line picker instead.
        val gps = pdr.gps
        if (gps != null && pdr.laps.isNotEmpty()) {
            val best = pdr.laps.reduce { a, b -> if (b.timeMs < a.timeMs) b else a }
            val startT = best.startT
            val endT = best.endT
            if (startT != null && endT != null) {
                val trace = GeoTrace.lapTrace(GeoTrace.projectTrace(gps), startT, endT)
                pdr = pdr.copy(bestLapTrace = trace, traceGeo = if (trace != null) GeoTrace.traceOrigin(gps) else null)
            }
        }
        // No beacons and no decodable GPS trace: recover laps from latitude +
        // odometer. Boundaries start as rolling laps; PDRLaps.anchorPdrBatch
        // aligns them to the start/finish when the batch has a beacon-timed
        // session of the same track.
        if (pdr.laps.isEmpty() && pdr.gps == null) {
            val recovery = PDRLaps.recoverPdrLaps(pdr.channels)
            if (recovery != null) pdr = pdr.copy(lapRecovery = recovery, laps = recovery.laps)
        }
        pdr = pdr.copy(needsLine = pdr.laps.isEmpty() && pdr.gps != null)
        return TelemetryChannels.attachLapChannels(pdr)
    }

    // -----------------------------------------------------------------------
    // The review flow's shared maths
    // -----------------------------------------------------------------------

    /**
     * Re-derive laps for a source that needs a picked start/finish line.
     *
     * [origin] is the shared projection frame — one picked line applies to every
     * trace in the batch, which is only meaningful if they're all projected the
     * same way. A null gate clears the derived laps rather than leaving stale
     * ones. Anything that doesn't need a line is returned unchanged.
     */
    public fun applyGate(parsed: ParsedTelemetry, origin: GpsPoint?, gate: Gate?): ParsedTelemetry {
        if (!parsed.needsLine) return parsed
        val gps = parsed.gps ?: return parsed
        if (gate == null) return parsed.copy(laps = emptyList(), bestLapTrace = null, traceGeo = null, lapChannels = null)
        var trace = GeoTrace.projectTrace(gps, origin)
        var effective = gate
        var mirrored = false
        if (traceDistanceTo(trace, gate) > 1000) {
            // This file's longitude sign convention differs from the displayed
            // trace (Racelogic VBO is west-positive, GPS sources east-positive).
            // Mirror the longitude; handedness flips with it, so drop the gate's
            // direction filter.
            trace = GeoTrace.projectTrace(gps.map { it.copy(lon = -it.lon) }, origin)
            if (traceDistanceTo(trace, gate) > 1000) {
                return parsed.copy(laps = emptyList(), bestLapTrace = null, traceGeo = null, lapChannels = null)
            }
            effective = gate.copy(hx = null, hy = null)
            mirrored = true
        }
        val laps = GeoTrace.deriveLaps(trace, effective).map { ParsedLap.of(it) }
        val best = if (laps.isEmpty()) null else GeoTrace.bestLapTrace(trace, effective)
        return TelemetryChannels.attachLapChannels(
            parsed.copy(
                laps = laps,
                bestLapTrace = best,
                // Where the trace lies (NS-53): the batch's shared origin. A file
                // that only fitted the line mirrored was projected from negated
                // longitudes, and no origin describes that truthfully.
                traceGeo = if (best != null && !mirrored) GeoTrace.traceOrigin(gps, origin) else null,
            ),
        )
    }

    /**
     * How far the nearest point of a trace is from a gate's centre — the test for
     * "is this file even the same track as the displayed trace?".
     */
    internal fun traceDistanceTo(trace: List<TracePoint>, gate: Gate): Double {
        var best = Double.POSITIVE_INFINITY
        for (p in trace) {
            val d = (p.x - gate.x) * (p.x - gate.x) + (p.y - gate.y) * (p.y - gate.y)
            if (d < best) best = d
        }
        return Math.sqrt(best)
    }

    /**
     * "top speed 121 mph · max 6,703 rpm · 1.43 G lateral" from a PDR file's car
     * channels; "" when the source has none. The import review's preview line
     * only: the notes no longer carry it, since the stats strip shows top speed
     * and max G from the stored channels.
     */
    public fun metricsSummary(p: ParsedTelemetry, units: UnitSystem = Units.DEFAULT_UNITS): String {
        val m = p.metrics ?: return ""
        val parts = ArrayList<String>()
        m.topSpeedKph?.let { parts.add("top speed ${Units.fmtSpeedKph(it, units)}") }
        m.maxRpm?.let { parts.add("max ${grouped(JsMath.roundToInt(it))} rpm") }
        m.maxLatG?.let { parts.add("${String.format(Locale.US, "%.2f", it)} G lateral") }
        return parts.joinToString(" · ")
    }

    /**
     * What the `~` on a lap time means for this source — stored in the session's
     * notes so the number is never read as more precise than it is.
     */
    public fun estimatedNote(p: ParsedTelemetry, estCount: Int): String {
        if (estCount == 0) return ""
        val recovery = p.lapRecovery
        if (p.kind == ParsedTelemetry.Kind.PDR && recovery != null) {
            // No beacons in this recording: laps recovered from latitude + odometer.
            return if (recovery.anchored) {
                "laps recovered from latitude + odometer, aligned to the beacon session's start/finish (~±0.2s)"
            } else {
                "laps recovered from latitude + odometer (~±0.2s); boundaries are a fixed track point, not the official start/finish"
            }
        }
        if (p.kind == ParsedTelemetry.Kind.PDR && !p.needsLine) {
            return "$estCount of ${p.laps.size} laps distance-estimated (~), rest beacon-exact"
        }
        // Phone GPS (the live recorder) fixes at ~1Hz vs a logger's 10–18Hz.
        if (p.kind == ParsedTelemetry.Kind.LIVE) return "lap times derived from GPS start/finish crossings (~±0.2–0.5s)"
        return "lap times derived from GPS start/finish crossings (~±0.1–0.3s)"
    }

    /**
     * "PDR 09:23:26" — the session label an import proposes, from the file's own
     * clock, falling back to its name.
     */
    public fun defaultLabel(p: ParsedTelemetry, file: String): String =
        "${p.kind.label} ${p.time ?: file.replace(SUPPORTED_EXT, "")}"

    /**
     * The notes line the web importer writes, so a session imported on the phone
     * reads identically to the same file imported at a desk.
     */
    public fun importNotes(p: ParsedTelemetry, file: String, units: UnitSystem = Units.DEFAULT_UNITS): String {
        val source = if (p.kind == ParsedTelemetry.Kind.LIVE) "Recorded with the in-app lap timer" else "Imported from $file"
        val note = estimatedNote(p, p.laps.count { it.estimated })
        return source + (if (note.isEmpty()) "" else " — $note")
    }

    /**
     * `Number.prototype.toLocaleString()` on an integer — grouped for reading, in
     * the user's locale, exactly as the web app's rpm figure is.
     */
    private fun grouped(value: Int): String = NumberFormat.getIntegerInstance().format(value.toLong())
}
