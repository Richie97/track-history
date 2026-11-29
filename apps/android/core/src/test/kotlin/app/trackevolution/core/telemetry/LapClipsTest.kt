package app.trackevolution.core.telemetry

import app.trackevolution.core.RepoRoot
import app.trackevolution.core.model.ClipStorage
import app.trackevolution.core.model.Entitlement
import app.trackevolution.core.telemetry.LapClips.ClipOffer
import app.trackevolution.core.telemetry.LapClips.ClipScope
import app.trackevolution.core.telemetry.LapClips.MAX_CLIP_S
import app.trackevolution.core.telemetry.LapClips.OfferItem
import app.trackevolution.core.telemetry.LapClips.POST_ROLL_S
import app.trackevolution.core.telemetry.LapClips.PRE_ROLL_S
import app.trackevolution.core.telemetry.LapClips.CLIP_AUDIO_BPS
import app.trackevolution.core.telemetry.LapClips.CLIP_MAX_LONG
import app.trackevolution.core.telemetry.LapClips.CLIP_MAX_SHORT
import app.trackevolution.core.telemetry.LapClips.CLIP_VIDEO_BPS
import app.trackevolution.core.telemetry.LapClips.ClipSize
import app.trackevolution.core.telemetry.LapClips.clipCandidate
import app.trackevolution.core.telemetry.LapClips.clipEncodeSize
import app.trackevolution.core.telemetry.LapClips.clipNeedsEncode
import app.trackevolution.core.telemetry.LapClips.clipCandidates
import app.trackevolution.core.telemetry.LapClips.clipRowTitle
import app.trackevolution.core.telemetry.LapClips.everyLapFullText
import app.trackevolution.core.telemetry.LapClips.everyLapOfferText
import app.trackevolution.core.telemetry.LapClips.offersEveryLap
import app.trackevolution.core.telemetry.LapClips.reviewClipBytes
import app.trackevolution.core.telemetry.LapClips.reviewClipCount
import app.trackevolution.core.telemetry.LapClips.clipFullText
import app.trackevolution.core.telemetry.LapClips.clipOffer
import app.trackevolution.core.telemetry.LapClips.clipOfferNote
import app.trackevolution.core.telemetry.LapClips.clipOfferText
import app.trackevolution.core.telemetry.LapClips.clipStorageLine
import app.trackevolution.core.telemetry.LapClips.clipWindow
import app.trackevolution.core.telemetry.LapClips.estimateClipBytes
import app.trackevolution.core.telemetry.LapClips.fmtClipBytes
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.int
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Nested
import org.junit.jupiter.api.Test
import kotlin.math.abs
import kotlin.math.roundToLong

/**
 * The best-lap clip rule (NS-45) against `contracts/logic/lap-clips.json` —
 * `public/js/import/clip.js` run over the committed video fixtures and the
 * synthetic rows chosen for the ways a port goes wrong — plus the JS unit
 * tests from `test/unit/clip.test.js`, ported case for case.
 */
class LapClipsTest {

    private val fixture = Json.parseToJsonElement(RepoRoot.path("contracts/logic/lap-clips.json").readText()).jsonObject

    private val strict = Json { ignoreUnknownKeys = false }

    private fun kind(raw: String) = ParsedTelemetry.Kind.entries.first { it.rawValue == raw }

    private fun JsonElement?.dbl(): Double? = if (this == null || this is JsonNull) null else jsonPrimitive.doubleOrNull

    private fun parsedOf(input: JsonObject) = ParsedTelemetry(
        kind = kind(input["kind"]!!.jsonPrimitive.content),
        durationS = input["durationS"]!!.jsonPrimitive.content.toDouble(),
        laps = input["laps"]!!.jsonArray.map { l ->
            val o = l.jsonObject
            ParsedLap(
                timeMs = o["timeMs"]!!.jsonPrimitive.content.toInt(),
                estimated = o["estimated"]!!.jsonPrimitive.content.toBooleanStrict(),
                startT = o["startT"].dbl(),
                endT = o["endT"].dbl(),
            )
        },
    )

    private fun assertWindow(expected: JsonElement?, actual: LapClips.ClipWindow?, what: String) {
        if (expected == null || expected is JsonNull) {
            assertNull(actual, what)
            return
        }
        val e = expected.jsonObject
        assertNotNull(actual, what)
        for ((key, value) in listOf("startS" to actual!!.startS, "endS" to actual.endS, "lapOffsetS" to actual.lapOffsetS)) {
            assertTrue(abs(e[key].dbl()!! - value) < 1e-9, "$what: $key ${e[key]} vs $value")
        }
    }

    private fun clipsOf(raw: JsonElement?): ClipStorage? =
        if (raw == null || raw is JsonNull) null else strict.decodeFromJsonElement(ClipStorage.serializer(), raw)

    // ---- Cross-language agreement ------------------------------------------

    @Test
    fun `constants match the reference`() {
        assertEquals(fixture["PRE_ROLL_S"]!!.jsonPrimitive.content.toDouble(), PRE_ROLL_S)
        assertEquals(fixture["POST_ROLL_S"]!!.jsonPrimitive.content.toDouble(), POST_ROLL_S)
        assertEquals(fixture["PLAYBACK_LEAD_S"]!!.jsonPrimitive.content.toDouble(), LapClips.PLAYBACK_LEAD_S)
        val rows = fixture["playbackStartMs"]!!.jsonArray
        assertTrue(rows.isNotEmpty())
        for (row in rows) {
            val (offset, start) = row.jsonArray.map { it.jsonPrimitive.content.toInt() }
            assertEquals(start, LapClips.playbackStartMs(offset), "playbackStartMs($offset)")
        }
        assertEquals(fixture["MAX_CLIP_S"]!!.jsonPrimitive.content.toDouble(), MAX_CLIP_S)
        assertEquals(fixture["VIDEO_KINDS"]!!.jsonArray.map { it.jsonPrimitive.content }, LapClips.VIDEO_KINDS)
        assertEquals(fixture["EVERY_LAP_KINDS"]!!.jsonArray.map { it.jsonPrimitive.content }, LapClips.EVERY_LAP_KINDS)
        assertEquals(fixture["CLIP_SCOPES"]!!.jsonArray.map { it.jsonPrimitive.content }, LapClips.CLIP_SCOPES)
        assertEquals(fixture["CLIP_VIDEO_BPS"]!!.jsonPrimitive.int, CLIP_VIDEO_BPS)
        assertEquals(fixture["CLIP_AUDIO_BPS"]!!.jsonPrimitive.int, CLIP_AUDIO_BPS)
        assertEquals(fixture["CLIP_MAX_LONG"]!!.jsonPrimitive.int, CLIP_MAX_LONG)
        assertEquals(fixture["CLIP_MAX_SHORT"]!!.jsonPrimitive.int, CLIP_MAX_SHORT)
    }

    @Test
    fun `clipNeedsEncode and clipEncodeSize match the reference`() {
        for (element in fixture["clipNeedsEncode"]!!.jsonArray) {
            val row = element.jsonArray
            val bytes = row[0].let { if (it is JsonNull) null else it.jsonPrimitive.longOrNull }
            assertEquals(row[2].jsonPrimitive.boolean, clipNeedsEncode(bytes, row[1].dbl()), "clipNeedsEncode $row")
        }
        for (element in fixture["clipEncodeSize"]!!.jsonArray) {
            val row = element.jsonArray
            val want = row[2].let { if (it is JsonNull) null else ClipSize(it.jsonObject["width"]!!.jsonPrimitive.int, it.jsonObject["height"]!!.jsonPrimitive.int) }
            assertEquals(want, clipEncodeSize(row[0].dbl(), row[1].dbl()), "clipEncodeSize $row")
        }
    }

    @Test
    fun `candidate, window and estimate match every fixture case`() {
        val cases = fixture["cases"]!!.jsonArray
        assertTrue(cases.size >= 18, "the committed clips plus the synthetic rows")
        for (element in cases) {
            val case = element.jsonObject
            val input = case["input"]!!.jsonObject
            val name = input["name"]!!.jsonPrimitive.content
            val expected = case["expected"]!!.jsonObject
            val parsed = parsedOf(input)
            val fileBytes = input["fileBytes"]!!.jsonPrimitive.long

            val c = clipCandidate(parsed)
            val wantIndex = expected["candidateIndex"]!!.let { if (it is JsonNull) null else it.jsonPrimitive.content.toInt() }
            assertEquals(wantIndex, c?.index, "$name: candidateIndex")
            val wantLapNum = expected["candidateLapNum"]!!.let { if (it is JsonNull) null else it.jsonPrimitive.content.toInt() }
            assertEquals(wantLapNum, c?.lapNum, "$name: candidateLapNum")
            assertEquals(
                expected["everyLapNums"]!!.jsonArray.map { it.jsonPrimitive.content.toInt() },
                clipCandidates(parsed, ClipScope.EVERY).map { it.lapNum },
                "$name: everyLapNums",
            )
            assertEquals(listOfNotNull(c), clipCandidates(parsed, ClipScope.BEST), "$name: best is clipCandidate's lap")
            assertWindow(expected["window"], c?.let { clipWindow(it.lap, parsed.durationS) }, "$name: window")
            val wantBytes = expected["estimateBytes"]!!.let { if (it is JsonNull) null else it.jsonPrimitive.long }
            assertEquals(wantBytes, c?.let { estimateClipBytes(it.lap, fileBytes, parsed.durationS) }, "$name: estimateBytes")

            val windows = expected["windows"]!!.jsonArray
            assertEquals(parsed.laps.size, windows.size, "$name: one window per lap")
            parsed.laps.forEachIndexed { i, lap -> assertWindow(windows[i], clipWindow(lap, parsed.durationS), "$name: lap $i") }
        }
    }

    @Test
    fun `clipOffer matches every review the fixture holds`() {
        val inputs = fixture["cases"]!!.jsonArray.associate {
            val input = it.jsonObject["input"]!!.jsonObject
            input["name"]!!.jsonPrimitive.content to input
        }
        for (element in fixture["offers"]!!.jsonArray) {
            val case = element.jsonObject
            val name = case["name"]!!.jsonPrimitive.content
            val items = case["items"]!!.jsonArray.map {
                val o = it.jsonObject
                val input = inputs.getValue(o["input"]!!.jsonPrimitive.content)
                OfferItem(
                    parsed = parsedOf(input),
                    include = o["include"]!!.jsonPrimitive.content.toBooleanStrict(),
                    fileBytes = input["fileBytes"]!!.jsonPrimitive.long,
                )
            }
            val rawEnt = case["entitlement"]!!
            val entitlement = if (rawEnt is JsonNull) null else strict.decodeFromJsonElement(Entitlement.serializer(), rawEnt)
            val scope = ClipScope.entries.single { it.rawValue == case["scope"]!!.jsonPrimitive.content }
            assertEquals(
                case["expected"]!!.jsonPrimitive.content,
                clipOffer(items, entitlement, clipsOf(case["clips"]), scope).rawValue,
                name,
            )
            assertEquals(case["offersEveryLap"]!!.jsonPrimitive.content.toBooleanStrict(), offersEveryLap(items), "$name: offersEveryLap")
            val count = case["count"]!!.jsonObject
            val bytes = case["bytes"]!!.jsonObject
            for (s in ClipScope.entries) {
                assertEquals(count[s.rawValue]!!.jsonPrimitive.content.toInt(), reviewClipCount(items, s), "$name: count ${s.rawValue}")
                assertEquals(bytes[s.rawValue]!!.jsonPrimitive.long, reviewClipBytes(items, s), "$name: bytes ${s.rawValue}")
            }
        }
    }

    @Test
    fun `the row's and Settings' words match`() {
        for (row in fixture["offerNote"]!!.jsonArray) {
            val (input, want) = row.jsonArray
            val clips = if (input is JsonNull) null else ClipStorage(0, 0, input.jsonObject["coach_count"]!!.jsonPrimitive.content.toInt())
            assertEquals(want.jsonPrimitive.content, clipOfferNote(clips), "offerNote $input")
        }
        for (row in fixture["offerText"]!!.jsonArray) {
            val (input, want) = row.jsonArray
            assertEquals(want.jsonPrimitive.content, clipOfferText(if (input is JsonNull) null else input.jsonPrimitive.long), "offerText $input")
        }
        for (row in fixture["fullText"]!!.jsonArray) {
            val (input, want) = row.jsonArray
            assertEquals(want.jsonPrimitive.content, clipFullText(clipsOf(input)), "fullText $input")
        }
        for (row in fixture["storageLine"]!!.jsonArray) {
            val (input, want) = row.jsonArray
            assertEquals(if (want is JsonNull) null else want.jsonPrimitive.content, clipStorageLine(clipsOf(input)), "storageLine $input")
        }
        val everyText = fixture["everyLapOfferText"]!!.jsonArray
        assertTrue(everyText.isNotEmpty())
        for (row in everyText) {
            val (count, size, want) = row.jsonArray
            assertEquals(want.jsonPrimitive.content, everyLapOfferText(count.jsonPrimitive.content.toInt(), size.jsonPrimitive.long), "everyLapOfferText $row")
        }
        for (row in fixture["everyLapFullText"]!!.jsonArray) {
            val (input, want) = row.jsonArray
            assertEquals(want.jsonPrimitive.content, everyLapFullText(clipsOf(input)), "everyLapFullText $input")
        }
        for (row in fixture["clipRowTitle"]!!.jsonArray) {
            val (input, want) = row.jsonArray
            assertEquals(want.jsonPrimitive.content, clipRowTitle(input.jsonPrimitive.content.toBooleanStrict()), "clipRowTitle $input")
        }
        val bytes = fixture["fmtClipBytes"]!!.jsonArray
        assertTrue(bytes.size >= 14)
        for (row in bytes) {
            val (input, want) = row.jsonArray
            assertEquals(want.jsonPrimitive.content, fmtClipBytes(input.jsonPrimitive.long), "fmtClipBytes $input")
        }
    }

    // ---- test/unit/clip.test.js, ported -------------------------------------

    private fun lap(timeMs: Int, startT: Double?, endT: Double?, estimated: Boolean = false) =
        ParsedLap(timeMs = timeMs, estimated = estimated, startT = startT, endT = endT)

    private val pro = Entitlement(tier = Entitlement.Tier.PRO, source = Entitlement.Source.APPLE, expiresAt = 1_800_000_000_000, autoRenew = true)
    private val free = Entitlement.FREE
    private val gib = 1024L * 1024 * 1024

    @Nested
    inner class ClipWindowCases {
        @Test
        fun `pads the lap by PRE_ROLL_S and POST_ROLL_S`() {
            assertEquals(
                LapClips.ClipWindow(startS = 50 - PRE_ROLL_S, endS = 150 + POST_ROLL_S, lapOffsetS = PRE_ROLL_S),
                clipWindow(lap(100_000, 50.0, 150.0), 1000.0),
            )
        }

        @Test
        fun `clamps to the file, keeping the lap's offset honest`() {
            assertEquals(LapClips.ClipWindow(0.0, 101.0, 1.0), clipWindow(lap(99_000, 1.0, 100.0), 101.0))
        }

        @Test
        fun `is inclusive at MAX_CLIP_S and null past it`() {
            assertNotNull(clipWindow(lap(600_000, 10.0, 10 + MAX_CLIP_S), 2000.0))
            assertNull(clipWindow(lap(600_001, 10.0, 10 + MAX_CLIP_S + 0.001), 2000.0))
        }

        @Test
        fun `is null without a window inside the file`() {
            assertNull(clipWindow(lap(1, null, 10.0), 100.0))
            assertNull(clipWindow(lap(1, 10.0, 10.0), 100.0))
            assertNull(clipWindow(lap(1, 20.0, 10.0), 100.0))
            assertNull(clipWindow(lap(1, -1.0, 10.0), 100.0))
            assertNull(clipWindow(lap(1, 10.0, 101.0), 100.0))
            assertNull(clipWindow(null, 100.0))
        }
    }

    @Nested
    inner class ClipCandidateCases {
        private fun parsed(kind: ParsedTelemetry.Kind, vararg laps: ParsedLap) =
            ParsedTelemetry(kind = kind, durationS = 500.0, laps = laps.toList())

        @Test
        fun `takes the best lap with a window, the lower lap number on a tie`() {
            val p = parsed(ParsedTelemetry.Kind.PDR, lap(101_000, 10.0, 111.0), lap(100_000, 111.0, 211.0), lap(100_000, 211.0, 311.0))
            assertEquals(1, clipCandidate(p)?.index)
        }

        @Test
        fun `skips a faster lap with no window`() {
            val p = parsed(ParsedTelemetry.Kind.GOPRO, lap(90_000, null, null), lap(95_000, 10.0, 105.0))
            assertEquals(1, clipCandidate(p)?.index)
        }

        @Test
        fun `keeps estimated laps`() {
            assertEquals(0, clipCandidate(parsed(ParsedTelemetry.Kind.PDR, lap(99_000, 10.0, 109.0, estimated = true)))?.index)
        }

        @Test
        fun `is null for anything that isn't a video`() {
            for (kind in listOf(ParsedTelemetry.Kind.LIVE, ParsedTelemetry.Kind.VBO, ParsedTelemetry.Kind.TRACK_PRECISION)) {
                assertNull(clipCandidate(parsed(kind, lap(99_000, 10.0, 109.0))), kind.name)
            }
            assertNull(clipCandidate(null))
            assertNull(clipCandidate(parsed(ParsedTelemetry.Kind.GOPRO)))
        }
    }

    @Test
    fun `estimateClipBytes is the window at the target bitrate when the file is above it`() {
        // 1 GB over 1000 s is 8 Mbps, above the 3.096 Mbps target; a 100 s lap
        // plus 7 s padding is 107 s × 387,000 B/s.
        assertEquals(41_409_000L, estimateClipBytes(lap(100_000, 100.0, 200.0), 1_000_000_000, 1000.0))
        assertNull(estimateClipBytes(lap(100_000, 100.0, 200.0), 0, 1000.0))
        assertNull(estimateClipBytes(lap(100_000, null, 200.0), 1_000_000_000, 1000.0))
    }

    @Test
    fun `estimateClipBytes is the file's own bitrate when that is lower (a passthrough cut)`() {
        // 100 MB over 1000 s is 100 kB/s.
        assertEquals(10_700_000L, estimateClipBytes(lap(100_000, 100.0, 200.0), 100_000_000, 1000.0))
    }

    @Nested
    inner class ClipNeedsEncode {
        @Test
        fun `encodes a file above the target and cuts one at or under it passthrough`() {
            assertTrue(clipNeedsEncode(1_000_000_000, 1000.0))
            assertFalse(clipNeedsEncode(387_000_000, 1000.0))
            assertTrue(clipNeedsEncode(387_000_001, 1000.0))
            assertFalse(clipNeedsEncode(100_000_000, 1000.0))
        }

        @Test
        fun `encodes when there is nothing to judge by`() {
            assertTrue(clipNeedsEncode(null, 1000.0))
            assertTrue(clipNeedsEncode(1_000_000_000, 0.0))
        }
    }

    @Nested
    inner class ClipEncodeSize {
        @Test
        fun `keeps a PDR's 720p and 1080p`() {
            assertEquals(ClipSize(1280, 720), clipEncodeSize(1280, 720))
            assertEquals(ClipSize(1920, 1080), clipEncodeSize(1920, 1080))
        }

        @Test
        fun `brings 4K and 5_3K down to fit 1920 x 1080, in either orientation`() {
            assertEquals(ClipSize(1920, 1080), clipEncodeSize(3840, 2160))
            assertEquals(ClipSize(1080, 1920), clipEncodeSize(2160, 3840))
            assertEquals(ClipSize(1920, 1080), clipEncodeSize(5312, 2988))
            // 4:3 is held by its short side.
            assertEquals(ClipSize(1440, 1080), clipEncodeSize(4000, 3000))
        }

        @Test
        fun `rounds to even and never scales up`() {
            assertEquals(ClipSize(854, 482), clipEncodeSize(853, 481))
            assertEquals(ClipSize(640, 360), clipEncodeSize(640, 360))
            assertNull(clipEncodeSize(0, 720))
            assertNull(clipEncodeSize(null as Int?, 720))
        }
    }

    @Nested
    inner class ClipOfferCases {
        private fun video(include: Boolean = true) = OfferItem(
            parsed = ParsedTelemetry(kind = ParsedTelemetry.Kind.PDR, durationS = 1000.0, laps = listOf(lap(100_000, 100.0, 200.0))),
            include = include,
            fileBytes = 1_000_000_000,
        )

        private val vbo = OfferItem(
            parsed = ParsedTelemetry(kind = ParsedTelemetry.Kind.VBO, durationS = 1000.0, laps = listOf(lap(100_000, 100.0, 200.0))),
            include = true,
            fileBytes = 10,
        )
        private val room = ClipStorage(usedBytes = 0, quotaBytes = 20 * gib, coachCount = 0)

        @Test
        fun `offers the row on for Pro, locked for free, and not at all without a video`() {
            assertEquals(ClipOffer.ON, clipOffer(listOf(video()), pro, room))
            assertEquals(ClipOffer.LOCKED, clipOffer(listOf(video()), free, room))
            assertEquals(ClipOffer.LOCKED, clipOffer(listOf(video()), null, null))
            assertEquals(ClipOffer.NONE, clipOffer(listOf(vbo), pro, room))
            assertEquals(ClipOffer.NONE, clipOffer(listOf(video(false), vbo), pro, room))
            assertEquals(ClipOffer.NONE, clipOffer(emptyList(), pro, room))
        }

        @Test
        fun `is full once this review's estimates would pass the quota — at it is fine`() {
            assertEquals(ClipOffer.ON, clipOffer(listOf(video()), pro, room.copy(usedBytes = 20 * gib - 41_409_000)))
            assertEquals(ClipOffer.FULL, clipOffer(listOf(video()), pro, room.copy(usedBytes = 20 * gib - 41_408_999)))
            assertEquals(ClipOffer.FULL, clipOffer(listOf(video(), video()), pro, room.copy(usedBytes = 20 * gib - 60_000_000)))
            // A cached /me from before the field knows nothing is full.
            assertEquals(ClipOffer.ON, clipOffer(listOf(video()), pro, null))
        }

        @Test
        fun `agrees with canSaveLapVideo`() {
            assertTrue(Entitlement.canSaveLapVideo(pro))
            assertFalse(Entitlement.canSaveLapVideo(free))
            assertFalse(Entitlement.canSaveLapVideo(null))
        }
    }

    @Nested
    inner class Words {
        @Test
        fun `names coaches in one sentence, whatever the count`() {
            assertEquals("", clipOfferNote(ClipStorage(0, 0, 0)))
            assertEquals("Your coaches can watch it too.", clipOfferNote(ClipStorage(0, 0, 1)))
            assertEquals("Your coaches can watch it too.", clipOfferNote(ClipStorage(0, 0, 4)))
            assertEquals("", clipOfferNote(null))
        }

        @Test
        fun `says the size when it has one`() {
            assertEquals(
                "A clip of each session's fastest lap, about 150 MB each. Uploads on Wi-Fi.",
                clipOfferText(150L * 1024 * 1024),
            )
            assertEquals("A clip of each session's fastest lap. Uploads on Wi-Fi.", clipOfferText(null))
        }

        @Test
        fun `says storage is full, and Settings' line`() {
            val clips = ClipStorage(usedBytes = (3.2 * gib).roundToLong(), quotaBytes = 20 * gib, coachCount = 0)
            assertEquals("Your lap video storage is full (20 GB). Delete old clips from a lap's page.", clipFullText(clips))
            assertEquals("Lap videos: 3.2 GB of 20 GB", clipStorageLine(clips))
            assertNull(clipStorageLine(null))
        }

        @Test
        fun `formats bytes in MB below a gigabyte and GB to one decimal above`() {
            assertEquals("0 MB", fmtClipBytes(0L))
            assertEquals("1 MB", fmtClipBytes(1L))
            assertEquals("143 MB", fmtClipBytes(150_000_000L))
            assertEquals("1 GB", fmtClipBytes(gib - 1))
            assertEquals("3.3 GB", fmtClipBytes(3.25 * gib))
            assertEquals("20 GB", fmtClipBytes(20 * gib))
        }
    }

    // NS-50: every full lap of a PDR import.
    @Nested
    inner class EveryLapClips {
        private fun pdr(laps: List<ParsedLap>) = ParsedTelemetry(kind = ParsedTelemetry.Kind.PDR, durationS = 1000.0, laps = laps)
        private fun gopro(laps: List<ParsedLap>) = ParsedTelemetry(kind = ParsedTelemetry.Kind.GOPRO, durationS = 1000.0, laps = laps)
        private fun item(parsed: ParsedTelemetry, include: Boolean = true, fileBytes: Long = 1000L * 5_000_000) =
            OfferItem(parsed = parsed, include = include, fileBytes = fileBytes)

        private val laps = listOf(lap(101_000, 10.0, 111.0), lap(100_000, 111.0, 211.0), lap(100_000, 211.0, 311.0), lap(102_000, 990.0, 1092.0))

        @Test
        fun `names each lap by its place in the session`() {
            val c = clipCandidate(pdr(laps))!!
            assertEquals(1, c.index)
            assertEquals(2, c.lapNum)
            assertEquals(listOf(2), clipCandidates(pdr(laps), ClipScope.BEST).map { it.lapNum })
            // The last lap runs past the file: no window, no clip.
            assertEquals(listOf(1, 2, 3), clipCandidates(pdr(laps), ClipScope.EVERY).map { it.lapNum })
        }

        @Test
        fun `is PDR only - a GoPro keeps its best lap`() {
            assertEquals(listOf("pdr"), LapClips.EVERY_LAP_KINDS)
            assertEquals(listOf(2), clipCandidates(gopro(laps), ClipScope.EVERY).map { it.lapNum })
            val vbo = ParsedTelemetry(kind = ParsedTelemetry.Kind.VBO, durationS = 1000.0, laps = laps)
            assertEquals(emptyList<LapClips.ClipCandidate>(), clipCandidates(vbo, ClipScope.EVERY))
            assertEquals(emptyList<LapClips.ClipCandidate>(), clipCandidates(null, ClipScope.EVERY))
        }

        @Test
        fun `offers the choice only when it saves more`() {
            assertTrue(offersEveryLap(listOf(item(pdr(laps)))))
            assertFalse(offersEveryLap(listOf(item(pdr(laps), include = false))))
            assertFalse(offersEveryLap(listOf(item(pdr(listOf(lap(100_000, 10.0, 110.0)))))))
            assertFalse(offersEveryLap(listOf(item(gopro(laps)))))
        }

        @Test
        fun `counts and sizes the review per scope`() {
            val items = listOf(item(pdr(laps)), item(gopro(laps)), item(pdr(laps), include = false))
            assertEquals(2, reviewClipCount(items, ClipScope.BEST))
            assertEquals(4, reviewClipCount(items, ClipScope.EVERY))
            // The target's 387,000 B/s (the 5 MB/s source is above it) over
            // 101 + 7, 100 + 7 and 100 + 7 seconds, plus the GoPro's 107.
            assertEquals(387_000L * (108 + 107 + 107 + 107), reviewClipBytes(items, ClipScope.EVERY))
            assertEquals(387_000L * (107 + 107), reviewClipBytes(items, ClipScope.BEST))
        }

        @Test
        fun `decides full against the picked scope`() {
            val items = listOf(item(pdr(laps)))
            val room = ClipStorage(usedBytes = 0, quotaBytes = 387_000L * 200, coachCount = 0)
            assertEquals(ClipOffer.ON, clipOffer(items, pro, room))
            assertEquals(ClipOffer.ON, clipOffer(items, pro, room, ClipScope.BEST))
            assertEquals(ClipOffer.FULL, clipOffer(items, pro, room, ClipScope.EVERY))
            assertEquals(ClipOffer.LOCKED, clipOffer(items, free, room, ClipScope.EVERY))
            assertEquals(ClipOffer.NONE, clipOffer(emptyList(), pro, room, ClipScope.EVERY))
        }

        @Test
        fun `words the choice`() {
            assertEquals(
                "A clip of every full lap in each PDR session — 14 clips, about 1.3 GB in all. Uploads on Wi-Fi.",
                everyLapOfferText(14, (1.3 * gib).roundToLong()),
            )
            assertEquals("A clip of every full lap in each PDR session — 1 clip. Uploads on Wi-Fi.", everyLapOfferText(1, 0))
            assertEquals(
                "Every lap would go over your lap video storage (50 GB).",
                everyLapFullText(ClipStorage(usedBytes = 0, quotaBytes = 50 * gib, coachCount = 0)),
            )
            assertEquals("Every lap would go over your lap video storage.", everyLapFullText(null))
            assertEquals("Save lap videos", clipRowTitle(true))
            assertEquals("Save best-lap video", clipRowTitle(false))
        }
    }
}
