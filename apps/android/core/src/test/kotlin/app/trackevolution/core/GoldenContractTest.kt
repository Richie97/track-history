package app.trackevolution.core

import app.trackevolution.core.api.ApiException
import app.trackevolution.core.model.BillingResponse
import app.trackevolution.core.model.CatalogCar
import app.trackevolution.core.model.CatalogTrack
import app.trackevolution.core.model.CoachInvite
import app.trackevolution.core.model.Coaching
import app.trackevolution.core.model.CornerTrends
import app.trackevolution.core.model.CommentFeed
import app.trackevolution.core.model.CommentSaved
import app.trackevolution.core.model.CommentsSeen
import app.trackevolution.core.model.CreatedId
import app.trackevolution.core.model.CreatedTrack
import app.trackevolution.core.model.Event
import app.trackevolution.core.model.EventComments
import app.trackevolution.core.model.EventDetail
import app.trackevolution.core.model.GarageVehicle
import app.trackevolution.core.model.InviteAccepted
import app.trackevolution.core.model.InvitePreview
import app.trackevolution.core.model.SteeringFits
import app.trackevolution.core.model.LeaderboardLap
import app.trackevolution.core.model.Me
import app.trackevolution.core.model.OkResponse
import app.trackevolution.core.model.PartEquip
import app.trackevolution.core.model.PartRefresh
import app.trackevolution.core.model.ProfileResponse
import app.trackevolution.core.model.ProfileSaved
import app.trackevolution.core.model.ServerErrorBody
import app.trackevolution.core.model.SetupPrefill
import app.trackevolution.core.model.ShareData
import app.trackevolution.core.model.ShareSlug
import app.trackevolution.core.model.ItemShareKind
import app.trackevolution.core.model.ItemShareLink
import app.trackevolution.core.model.SharedCompare
import app.trackevolution.core.model.SharedItem
import app.trackevolution.core.model.Track
import app.trackevolution.core.model.TrackLeaderboard
import app.trackevolution.core.model.TrackSetupRow
import app.trackevolution.core.model.Vehicle
import app.trackevolution.core.model.Wrapped
import kotlinx.serialization.KSerializer
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.MethodSource

/**
 * Decodes every entry in `contracts/golden/manifest.json` into its model.
 *
 * This is the drift alarm: if the backend changes a field's name, type or
 * nullability, or adds an endpoint no model covers, these fail. Regenerate the
 * goldens with `npm run contracts:generate` and fix the models — never the other
 * way round. The iOS kit runs the identical suite (`GoldenContractTests`), which
 * is what keeps the two clients modelling the same server.
 */
class GoldenContractTest {

    companion object {
        @JvmStatic
        fun goldens(): List<Goldens.Entry> = Goldens.entries

        /**
         * Encoding for the round-trip half: defaults are written out so a field
         * the model has but the response doesn't shows up, and nulls are then
         * stripped from both trees before comparing.
         */
        private val roundTripJson = Json { encodeDefaults = true }
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("goldens")
    fun goldenDecodesIntoItsModel(entry: Goldens.Entry) {
        // Failures are captured responses too: they map to an ApiException.
        if (entry.status >= 400) {
            val body = Goldens.bodyText(entry.name)
            val error = ApiException.from(entry.status, body)
            val sent = Goldens.decode(entry.name, ServerErrorBody.serializer())
            assertEquals(entry.status, error.status)
            assertEquals(sent.error, error.message, "the server's own message must survive")
            assertFalse(
                error.message.startsWith("Request failed"),
                "fell back instead of reading { error }",
            )
            assertEquals(entry.status == 401, error.isUnauthorized)
            return
        }

        when (entry.name) {
            "me", "me-checklist-template", "me-pro-legacy", "me-units-metric" -> roundTrip(entry.name, Me.serializer())
            "billing-legacy-claim" -> roundTrip(entry.name, BillingResponse.serializer())
            "events-list" -> roundTrip(entry.name, ListSerializer(Event.serializer()))
            "event-detail", "event-detail-no-laps" ->
                roundTrip(entry.name, EventDetail.serializer())
            "event-setups-prefill", "vehicle-setups-prefill" ->
                roundTrip(entry.name, SetupPrefill.serializer())
            "tracks-list" -> roundTrip(entry.name, ListSerializer(Track.serializer()))
            "track-setups" -> roundTrip(entry.name, ListSerializer(TrackSetupRow.serializer()))
            "track-corners" -> roundTrip(entry.name, CornerTrends.serializer())
            "track-leaderboard" -> roundTrip(entry.name, TrackLeaderboard.serializer())
            "leaderboard-lap" -> roundTrip(entry.name, LeaderboardLap.serializer())
            "catalog" -> roundTrip(entry.name, ListSerializer(CatalogTrack.serializer()))
            "car-catalog" -> roundTrip(entry.name, ListSerializer(CatalogCar.serializer()))
            "vehicles-list" -> roundTrip(entry.name, ListSerializer(Vehicle.serializer()))
            "garage" -> roundTrip(entry.name, ListSerializer(GarageVehicle.serializer()))
            "vehicle-steering-fit" -> roundTrip(entry.name, SteeringFits.serializer())
            "share-public" -> roundTrip(entry.name, ShareData.serializer())
            "wrapped", "share-wrapped" -> roundTrip(entry.name, Wrapped.serializer())
            // Share with a coach (NS-38). A coach's reads of a student's logbook
            // decode into the ordinary models — that is the point of the server
            // sending hidden fields as null rather than a second shape.
            "student-events" -> roundTrip(entry.name, ListSerializer(Event.serializer()))
            "student-event-detail" -> roundTrip(entry.name, EventDetail.serializer())
            "student-tracks" -> roundTrip(entry.name, ListSerializer(Track.serializer()))
            "student-vehicles" -> roundTrip(entry.name, ListSerializer(Vehicle.serializer()))
            "me-profile", "student-profile" -> roundTrip(entry.name, ProfileResponse.serializer())
            "me-profile-set" -> roundTrip(entry.name, ProfileSaved.serializer())
            "coaching", "coaching-as-coach" -> roundTrip(entry.name, Coaching.serializer())
            "coaching-invite" -> roundTrip(entry.name, CoachInvite.serializer())
            "coaching-invite-preview" -> roundTrip(entry.name, InvitePreview.serializer())
            "coaching-accept" -> roundTrip(entry.name, InviteAccepted.serializer())
            "comments-event", "comments-student-event" -> roundTrip(entry.name, EventComments.serializer())
            "comment-create", "comment-create-coach", "comment-update" -> roundTrip(entry.name, CommentSaved.serializer())
            "comments-seen", "comments-seen-coach" -> roundTrip(entry.name, CommentsSeen.serializer())
            "comments-feed" -> roundTrip(entry.name, CommentFeed.serializer())
            "track-create" -> roundTrip(entry.name, CreatedTrack.serializer())
            "vehicle-create" -> roundTrip(entry.name, Vehicle.serializer())
            "part-refresh" -> roundTrip(entry.name, PartRefresh.serializer())
            "part-equip" -> roundTrip(entry.name, PartEquip.serializer())
            "part-mount-edit" -> roundTrip(entry.name, app.trackevolution.core.model.PartMountMove.serializer())
            "share-set" -> roundTrip(entry.name, ShareSlug.serializer())
            // Share one event or session (NS-48). The shared item's `event` is the
            // ordinary EventDetail, hidden fields null — the coach mount's rule.
            "item-share-event-create", "item-share-event", "item-share-session-create", "item-share-session",
            // One lap, or two laps compared (NS-56): the same link shape.
            "item-share-lap-create", "item-share-lap", "item-share-compare-create", "item-share-compare",
            -> roundTrip(entry.name, ItemShareLink.serializer())
            "shared-event", "shared-session", "shared-lap" -> roundTrip(entry.name, SharedItem.serializer())
            "shared-compare" -> roundTrip(entry.name, SharedCompare.serializer())
            // Publishing a best-lap video to YouTube (NS-46).
            "youtube-draft" -> roundTrip(entry.name, app.trackevolution.core.model.YouTubeDraft.serializer())
            "youtube-upload" -> roundTrip(entry.name, app.trackevolution.core.model.YouTubeUpload.serializer())
            // The AI Coach (NS-58): Settings' Verify.
            "ai-coach-verify" -> roundTrip(entry.name, app.trackevolution.core.model.AICoachVerify.serializer())
            // Heart rate on laps (NS-63).
            "heart-rate-settings" -> roundTrip(entry.name, app.trackevolution.core.model.HeartRateSettings.serializer())
            "session-heart-rate-set" -> roundTrip(entry.name, app.trackevolution.core.model.HeartRateStored.serializer())
            "event-heart-rate" -> roundTrip(entry.name, app.trackevolution.core.model.EventHeartRate.serializer())
            "heart-rate-past" -> roundTrip(entry.name, app.trackevolution.core.model.HeartRatePastSessions.serializer())
            "session-lap-starts-set" -> roundTrip(entry.name, app.trackevolution.core.model.HeartRateStored.serializer())
            "event-create", "session-create", "part-create", "measurement-create" ->
                roundTrip(entry.name, CreatedId.serializer())
            "event-update", "session-update", "laps-append", "track-update", "vehicle-update",
            "part-update", "setup-upsert", "setup-delete", "vehicle-setup-upsert", "vehicle-setup-delete", "vehicle-claim",
            "lap-delete", "session-delete",
            "measurement-delete", "part-delete", "vehicle-delete", "event-delete", "share-clear",
            "checklist-template-set", "leaderboard-opt-in", "units-set", "part-unequip",
            "heart-rate-set", "heart-rate-delete", "session-heart-rate-delete",
            "coaching-invite-delete", "coaching-coach-delete", "coaching-student-delete",
            "item-share-event-delete", "item-share-session-delete", "item-share-lap-delete",
            "item-share-compare-delete", "comment-delete",
            -> roundTrip(entry.name, OkResponse.serializer())

            else -> throw AssertionError(
                "golden \"${entry.name}\" (${entry.method} ${entry.path}) has no model. " +
                    "Add one and map it here — an endpoint the clients can't decode is drift.",
            )
        }
    }

    /**
     * Decode, re-encode, and require the two JSON trees to match (ignoring
     * nulls, which mean the same as absent on both sides).
     */
    @OptIn(kotlinx.serialization.ExperimentalSerializationApi::class) // descriptor.serialName
    private fun <T> roundTrip(name: String, serializer: KSerializer<T>) {
        val model = Goldens.decode(name, serializer)
        val reencoded = roundTripJson.encodeToJsonElement(serializer, model)
        val difference = JsonShape.difference(
            JsonShape.normalize(Goldens.body(name)),
            JsonShape.normalize(reencoded),
        )
        assertNull(
            difference,
            "$name does not round-trip through ${serializer.descriptor.serialName} — " +
                "the model has drifted from the server: $difference",
        )
    }

    /**
     * The optionality cases NS-05 calls out by name. These are the ones that
     * silently become `0` in a careless port, and a zero consistency reads as a
     * metronome-perfect driver rather than "not enough laps to say".
     */
    @Test
    fun `computed stats are null rather than zero when the server says so`() {
        val detail = Goldens.decode("event-detail-no-laps", EventDetail.serializer())
        assertNull(detail.event.bestMs, "best_ms must be null with no laps and no manual best")
        assertNull(detail.event.consistency, "consistency must be null below 3 laps")
        assertEquals(0, detail.event.lapCount)
        assertTrue(detail.event.hours > 0, "hours is never null and defaults to days × 2h")
    }

    /** `days` is `REAL` in SQLite — a half-day event is 0.5, not 0. */
    @Test
    fun `event days survive as a fraction`() {
        val events = Goldens.decode("events-list", ListSerializer(Event.serializer()))
        assertTrue(events.isNotEmpty())
        assertTrue(events.all { it.days > 0 })
    }

    /** `is_default` is SQLite's 0/1, and must come back as the integer it went out as. */
    @Test
    fun `vehicle is_default round-trips through Boolean`() {
        val vehicles = Goldens.decode("vehicles-list", ListSerializer(Vehicle.serializer()))
        assertTrue(vehicles.any { it.isDefault }, "the fixture has a default vehicle")
        val reencoded = roundTripJson.encodeToJsonElement(
            ListSerializer(Vehicle.serializer()),
            vehicles,
        )
        assertNull(
            JsonShape.difference(
                JsonShape.normalize(Goldens.body("vehicles-list")),
                JsonShape.normalize(reencoded),
            ),
        )
    }

    /**
     * `series` (the retired track-card sparkline) is on its way out of the API:
     * the tracks list and the share page must decode the day the server stops
     * sending it.
     */
    @Test
    fun `tracks and the share page decode without series`() {
        fun strip(e: kotlinx.serialization.json.JsonElement): kotlinx.serialization.json.JsonElement = when (e) {
            is kotlinx.serialization.json.JsonObject ->
                kotlinx.serialization.json.JsonObject(e.filterKeys { it != "series" }.mapValues { strip(it.value) })
            is kotlinx.serialization.json.JsonArray -> kotlinx.serialization.json.JsonArray(e.map(::strip))
            else -> e
        }
        val tracks = Goldens.strict.decodeFromJsonElement(
            ListSerializer(Track.serializer()),
            strip(Goldens.body("tracks-list")),
        )
        assertTrue(tracks.isNotEmpty())
        assertTrue(tracks.all { it.series == null })
        val share = Goldens.strict.decodeFromJsonElement(ShareData.serializer(), strip(Goldens.body("share-public")))
        assertTrue(share.tracks.isNotEmpty())
        assertTrue(share.tracks.all { it.series == null })
    }

    /**
     * Strictness is the whole point of the harness: a field the server starts
     * sending must fail a decode rather than vanish.
     */
    @Test
    fun `an unmodelled field fails the decode`() {
        val body = Goldens.body("me").toString().replaceFirst("{", """{"surprise":1,""")
        val failure = runCatching { Goldens.strict.decodeFromString(Me.serializer(), body) }
        assertTrue(failure.isFailure, "ignoreUnknownKeys must stay off — this is the drift alarm")
    }

    /** A shared item's narrowing (NS-48): the private fields arrive null or empty. */
    @Test
    fun `a shared item carries no notes, costs, setups or garage link`() {
        for (name in listOf("shared-event", "shared-session", "shared-lap")) {
            val item = Goldens.decode(name, SharedItem.serializer())
            assertNull(item.event.event.notes, name)
            assertNull(item.event.event.costCents, name)
            assertNull(item.event.event.vehicleId, name)
            assertTrue(item.event.setups.isEmpty(), name)
            assertTrue(item.event.sessions.all { it.notes == null }, name)
        }
        val session = Goldens.decode("shared-session", SharedItem.serializer())
        assertEquals(1, session.event.sessions.size)
        assertEquals(session.sessionId, session.event.sessions.single().id)
        assertNull(session.lapId)
    }

    /** One lap, and two compared (NS-56): each is the one session with the one lap. */
    @Test
    fun `a shared lap and each side of a comparison carry one lap alone`() {
        val lap = Goldens.decode("shared-lap", SharedItem.serializer())
        assertEquals(ItemShareKind.LAP, lap.kind)
        assertEquals(lap.sessionId, lap.event.sessions.single().id)
        assertEquals(lap.lapId, lap.event.sessions.single().laps.single().id)
        assertEquals(1, lap.event.event.lapCount)

        val compare = Goldens.decode("shared-compare", SharedCompare.serializer())
        assertEquals(ItemShareKind.COMPARE, compare.kind)
        for (side in listOf(compare.a, compare.b)) {
            val session = side.event.sessions.single()
            assertEquals(side.sessionId, session.id)
            assertEquals(side.lapId, session.laps.single().id)
            assertNull(side.event.event.notes)
            assertNull(side.event.event.costCents)
            assertNull(side.event.event.vehicleId)
            assertNull(session.notes)
            assertTrue(side.event.setups.isEmpty())
            assertTrue((session.channels?.laps?.size ?: 1) == 1)
        }
    }
}
