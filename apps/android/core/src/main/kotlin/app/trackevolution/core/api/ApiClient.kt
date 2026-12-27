package app.trackevolution.core.api

import app.trackevolution.core.AICoach
import app.trackevolution.core.model.AICoachMessage
import app.trackevolution.core.model.AICoachOutcome
import app.trackevolution.core.model.AICoachVerify
import app.trackevolution.core.model.BillingResponse
import app.trackevolution.core.model.Wrapped
import app.trackevolution.core.model.CatalogCar
import app.trackevolution.core.model.CatalogTrack
import app.trackevolution.core.model.CoachInvite
import app.trackevolution.core.model.Coaching
import app.trackevolution.core.model.CommentFeed
import app.trackevolution.core.model.CornerTrends
import app.trackevolution.core.model.CommentSaved
import app.trackevolution.core.model.CommentsSeen
import app.trackevolution.core.model.EventComments
import app.trackevolution.core.model.DriverProfile
import app.trackevolution.core.model.InviteAccepted
import app.trackevolution.core.model.InvitePreview
import app.trackevolution.core.model.ProfileResponse
import app.trackevolution.core.model.ProfileSaved
import app.trackevolution.core.model.ClipCreate
import app.trackevolution.core.model.ClipUpload
import app.trackevolution.core.model.ClipUrl
import app.trackevolution.core.model.CreatedId
import app.trackevolution.core.model.LapClip
import app.trackevolution.core.model.Event
import app.trackevolution.core.model.EventDetail
import app.trackevolution.core.model.EventDraft
import app.trackevolution.core.model.EventHeartRate
import app.trackevolution.core.model.EventPatch
import app.trackevolution.core.model.HeartRateSettings
import app.trackevolution.core.model.HeartRateStored
import app.trackevolution.core.model.SessionHeartRate
import app.trackevolution.core.model.LeaderboardLap
import app.trackevolution.core.model.Me
import app.trackevolution.core.model.OkResponse
import app.trackevolution.core.model.SessionDraft
import app.trackevolution.core.model.SessionPatch
import app.trackevolution.core.model.SetupPrefill
import app.trackevolution.core.model.SetupSheet
import app.trackevolution.core.model.VehicleSetupBody
import app.trackevolution.core.model.ShareData
import app.trackevolution.core.model.ShareSlug
import app.trackevolution.core.model.ItemShareKind
import app.trackevolution.core.model.ItemShareLink
import app.trackevolution.core.model.SharedCompare
import app.trackevolution.core.model.SharedItem
import app.trackevolution.core.model.Track
import app.trackevolution.core.model.TrackLeaderboard
import app.trackevolution.core.model.TrackPatch
import app.trackevolution.core.model.UnitSystem
import app.trackevolution.core.model.Vehicle
import app.trackevolution.core.model.VehicleDraft
import app.trackevolution.core.model.VehiclePatch
import app.trackevolution.core.model.YouTubeConnectLink
import app.trackevolution.core.model.YouTubeDraft
import app.trackevolution.core.model.YouTubeUpload
import app.trackevolution.core.model.GarageVehicle
import app.trackevolution.core.model.SteeringFits
import app.trackevolution.core.model.MeasurementDraft
import app.trackevolution.core.model.PartDraft
import app.trackevolution.core.model.PartEquip
import app.trackevolution.core.model.PartEquipDraft
import app.trackevolution.core.model.PartMountDraft
import app.trackevolution.core.model.PartMountMove
import app.trackevolution.core.model.PartPatch
import app.trackevolution.core.model.PartRefresh
import app.trackevolution.core.model.PartRefreshDraft
import app.trackevolution.core.offline.OfflineJson
import app.trackevolution.core.offline.OfflineStore
import io.ktor.client.HttpClient
import io.ktor.client.engine.HttpClientEngine
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.timeout
import io.ktor.client.request.HttpRequestBuilder
import io.ktor.client.request.header
import io.ktor.client.request.prepareRequest
import io.ktor.client.request.request
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsChannel
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentDisposition
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod
import io.ktor.http.content.ByteArrayContent
import io.ktor.http.content.OutgoingContent
import io.ktor.http.content.TextContent
import io.ktor.http.contentType
import io.ktor.http.takeFrom
import io.ktor.utils.io.ByteWriteChannel
import io.ktor.utils.io.readAvailable
import io.ktor.utils.io.writeFully
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.SerializationException
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.int

/**
 * The HTTP client for the Worker's `/api` surface. One suspend function per
 * endpoint, typed to the models; `public/js/api.js` is the reference for request
 * shaping and error handling.
 *
 * The engine is injected rather than chosen here, which is what keeps `:core` a
 * plain JVM module: `:app` passes OkHttp, tests pass `MockEngine`, and the code
 * under test is the same code that ships.
 *
 * When an [OfflineStore] is supplied this client **is** the offline layer: reads
 * are network-first with a cache fallback and writes on the queueable whitelist
 * are stored and replayed. There is deliberately no second path a screen could
 * take to reach the server, and so none to forget to test.
 *
 * Deliberately not in scope: obtaining a token (NS-09 — this layer only asks
 * [TokenProvider] for one).
 *
 * ## Whose logbook: [owner] (NS-38)
 *
 * A client reads the signed-in account's logbook ([LogbookOwner.Me]) unless it
 * was made by [forOwner] for a student, in which case every `/api` path goes
 * through the coach mount (`/students/<id>/…`) and **every write is refused
 * before it is sent** — never sent, never queued. The prefix is part of the
 * path, so the student's cached responses are keyed apart from the coach's own
 * and none of them can match the offline whitelist, whose patterns are anchored
 * at the owner's paths. A student client shares this one's transport, token and
 * offline store; there is still exactly one of each.
 */
public class ApiClient private constructor(
    private val shared: Shared,
    /** Whose logbook this client reads. */
    public val owner: LogbookOwner,
) {
    public constructor(
        engine: HttpClientEngine,
        baseUrl: String = DEFAULT_BASE_URL,
        tokens: TokenProvider = NoToken,
        /**
         * The offline cache and write queue (NS-22). Null talks straight to the
         * server, which is what the contract tests want.
         */
        offline: OfflineStore? = null,
        /**
         * Sent on **every** request, `/api` and `/auth` alike. How `:app` adds
         * `X-TE-Client: android/<versionCode>` — the transitional build's
         * identification for the legacy claim (NS-32 requirement 6) — without
         * `:core` learning about `BuildConfig`.
         */
        defaultHeaders: Map<String, String> = emptyMap(),
    ) : this(
        Shared(
            client = HttpClient(engine) {
                // Non-2xx is mapped by hand below, into the server's own message.
                expectSuccess = false
                // No defaults: only a request that asks for its own timeouts
                // (a clip part) gets any but the engine's.
                install(HttpTimeout)
            },
            tokens = tokens,
            offline = offline,
            defaultHeaders = defaultHeaders,
            serverUrl = normalize(baseUrl),
        ),
        LogbookOwner.Me,
    )

    /** What every owner's view of this client shares: one transport, one store. */
    private class Shared(
        val client: HttpClient,
        val tokens: TokenProvider,
        val offline: OfflineStore?,
        val defaultHeaders: Map<String, String>,
        @Volatile var serverUrl: String,
    )

    private val client: HttpClient get() = shared.client
    private val tokens: TokenProvider get() = shared.tokens
    private val offline: OfflineStore? get() = shared.offline
    private val defaultHeaders: Map<String, String> get() = shared.defaultHeaders

    /**
     * The same client reading [owner]'s logbook (NS-38) — this one for
     * [LogbookOwner.Me], a view over the same transport for a student or the
     * sample (NS-64). Cheap:
     * nothing is opened, so a screen can ask for one on every composition.
     */
    public fun forOwner(owner: LogbookOwner): ApiClient =
        if (owner == this.owner) this else ApiClient(shared, owner)

    /**
     * The instance this client talks to. Mutable so a dev build can be pointed
     * at `wrangler dev` on the LAN from a settings screen, the way the Capacitor
     * shell's server panel could. Shared by every owner's view.
     */
    public var serverUrl: String
        get() = shared.serverUrl
        set(value) {
            shared.serverUrl = normalize(value)
        }

    /**
     * Ends the client for good: every later request fails. The app's client is
     * process-wide (`AppServices`) and never closed — an activity closing it on
     * `onDestroy` left every screen model that outlived the rotation holding a
     * dead client.
     */
    public fun close(): Unit = client.close()

    // ---- The offline layer (NS-22) ----------------------------------------

    /**
     * What the sync banner collects: how many writes are waiting, how many the
     * server refused, and whether the last request reached it at all. Emits a
     * quiet, never-changing status when there is no offline store.
     */
    public val syncStatus: StateFlow<OfflineStore.SyncStatus>
        get() = offline?.syncStatus ?: noSync

    /**
     * Replay anything queued. Safe to call often — it no-ops on an empty queue,
     * and a second concurrent call is a no-op rather than a second replay.
     */
    public suspend fun flushQueue(): OfflineStore.SyncStatus? {
        val store = offline ?: return null
        if (store.pendingCount() == 0) return store.syncStatus.value
        return store.flush { method, path, body ->
            val (status, text) = rawSend(method, path, body, emptyList(), true, API_PREFIX)
            OfflineStore.SendResult(status, text)
        }
    }

    /** Acknowledge dropped writes, so the banner stops reporting them. */
    public fun clearSyncFailures() {
        offline?.clearFailed()
    }

    /** Sign-out: drop the cached logbook and any unsent writes. */
    public suspend fun clearOffline() {
        offline?.clear()
    }

    /**
     * The real id a row created offline was given, once its create flushed. A
     * screen parked on a temp id follows it here rather than 404ing against the
     * server.
     */
    public suspend fun resolveTempId(id: Int): Int? = offline?.resolveId(id)

    /**
     * Where a temp id stands in the offline queue, for the clip upload (NS-45):
     * mapped to a real id, still queued, or neither. iOS's `tempIdState`.
     */
    public suspend fun tempIdState(id: Int): OfflineStore.TempIdState =
        offline?.tempIdState(id) ?: OfflineStore.TempIdState(mapped = null, queued = false)

    /**
     * Pull every event's detail into the cache, so an event you never opened still
     * reads in the paddock. The counterpart to `public/js/prefetch.js`, and the
     * difference between "offline works" and "offline works for the two events you
     * happened to tap": signal is gone *before* you need the data.
     *
     * Cheap on repeat visits — a row whose cached copy is already at the server's
     * `updated_at` (migration 0011, trigger-maintained) is skipped without a
     * request. Failures are ignored: this is a warm-up, not a load.
     */
    public suspend fun warmCache(events: List<Event>) {
        // A student's logbook is never warmed (NS-38): the coach reads what they
        // open, and a grant that ends should leave as little behind as possible.
        // Nor is the sample (NS-64), which nobody opens in a paddock.
        if (owner != LogbookOwner.Me) return
        val store = offline ?: return
        for (row in events) {
            if (OfflineStore.isTemp(row.id)) continue
            val cached = store.cachedGet("/events/${row.id}")?.let { raw ->
                runCatching {
                    OfflineJson.decode.decodeFromString(EventDetail.serializer(), raw)
                }.getOrNull()
            }
            if (cached?.event?.updatedAt == row.updatedAt) continue
            runCatching { event(row.id) }
        }
        // Drop cached details for events deleted elsewhere (another device, the
        // web app) — the list is authoritative for what still exists.
        val live = events.map { it.id.toString() }.toSet()
        for (key in store.cachedKeys()) {
            val id = key.removePrefix("/events/").takeIf { key.startsWith("/events/") } ?: continue
            if (id.contains('/') || id.contains('?')) continue
            val numeric = id.toIntOrNull() ?: continue
            if (!OfflineStore.isTemp(numeric) && id !in live) store.removeCached(key)
        }
    }

    /**
     * Drop everything cached from a student's logbook (NS-38) — the answer to a
     * 404 from their `/me/profile`, which is how a revoked grant, or one the
     * coach left, first shows. A coach who has lost access must not go on
     * reading the logbook out of this device's cache when the network is gone.
     * Nothing under the prefix is ever queued, so there is no queue to cancel.
     */
    public suspend fun forgetStudent(studentId: Int) {
        offline?.removeCachedPrefix(LogbookOwner.studentPrefix(studentId) + "/")
        // The coach's own thread on that logbook (NS-52) is read through the
        // coach's routes, not the mount, so it is cached under its own prefix.
        offline?.removeCachedPrefix("/coaching/students/$studentId/")
    }

    // ---- Account ----------------------------------------------------------

    public suspend fun me(): Me = get("/me", Me.serializer())

    /**
     * Replaces the prep-checklist template. An empty list clears it, putting the
     * user back on the client's built-in default rather than leaving them with
     * nothing to start a checklist from — the server treats `[]`, null and an
     * absent key alike (`sanitizeChecklistTemplate`).
     */
    public suspend fun updateChecklistTemplate(items: List<String>) {
        val body = buildJsonObject {
            // Always written, never omitted: the key *is* the request.
            put(
                "checklist_template",
                if (items.isEmpty()) {
                    JsonNull
                } else {
                    buildJsonArray { items.forEach { add(JsonPrimitive(it)) } }
                },
            )
        }
        send("PUT", "/me/checklist-template", body = body, deserializer = OkResponse.serializer())
    }

    /**
     * Chooses the unit system the logbook is shown in (`PUT /api/me/units`).
     * Display-only — nothing stored changes — and, like the checklist template,
     * a live write that is never queued offline: a preference the server refused
     * has to be answered with the server's reason, not silently replayed later.
     * `OfflineStoreTest` pins its absence from the whitelist.
     */
    public suspend fun setUnits(units: UnitSystem) {
        val body = buildJsonObject {
            put("units", JsonPrimitive(if (units == UnitSystem.METRIC) "metric" else "imperial"))
        }
        send("PUT", "/me/units", body = body, deserializer = OkResponse.serializer())
    }

    /**
     * Toggles the per-track leaderboard opt-in, and optionally the lap-sharing
     * consent stacked on it (NS-35). Deliberately a live write, never queued
     * offline: publishing your name — still less your telemetry — is not
     * something to replay silently later.
     *
     * [shareLaps] null omits the key, which the server reads as "leave the
     * stored value alone", so a screen meaning only to toggle the opt-in cannot
     * clear a consent it never asked about.
     */
    public suspend fun setLeaderboardOptIn(optIn: Boolean, shareLaps: Boolean? = null) {
        val body = buildJsonObject {
            put("opt_in", JsonPrimitive(optIn))
            if (shareLaps != null) put("share_laps", JsonPrimitive(shareLaps))
        }
        send("PUT", "/me/leaderboard", body = body, deserializer = OkResponse.serializer())
    }

    // ---- Driver profile and coaching (NS-38) --------------------------------
    //
    // Every write here is **live, never queued**: an invite link is shown once
    // and must come from the server, and accepting, revoking or leaving a grant
    // is not something to replay silently later. None of these paths is on the
    // offline whitelist, and `OfflineStoreTest` pins that.

    /**
     * The driver profile, headed by its owner's name, picture and tier. On a
     * student client this is the **student's** — the one read that says their
     * tier to their coach, and the first read that 404s once the grant is gone.
     */
    public suspend fun profile(): ProfileResponse = get("/me/profile", ProfileResponse.serializer())

    /**
     * Replaces the driver profile; null clears it. Answers the profile as
     * stored — trimmed, unknown keys dropped — or a 400 naming the rule that
     * failed, whose message is what the form shows.
     */
    public suspend fun updateProfile(profile: DriverProfile?): ProfileSaved {
        val body = buildJsonObject {
            // Always written: `{ profile: null }` is how a profile is cleared.
            put("profile", profile?.let { encode(DriverProfile.serializer(), it) } ?: JsonNull)
        }
        return send("PUT", "/me/profile", body, ProfileSaved.serializer())
    }

    /** Both directions of every grant, and the open invites. */
    public suspend fun coaching(): Coaching = get("/coaching", Coaching.serializer())

    /**
     * Mints a single-use, 7-day invite link (Pro — a free account gets
     * [ApiException.PaymentRequired]). The link is in this answer and nowhere
     * else: only its hash is stored, so it cannot be shown again.
     */
    public suspend fun createCoachInvite(): CoachInvite =
        send("POST", "/coaching/invites", buildJsonObject { }, CoachInvite.serializer())

    /** Withdraws an unused invite. */
    public suspend fun withdrawCoachInvite(id: Int) {
        send("DELETE", "/coaching/invites/$id", null, OkResponse.serializer())
    }

    /** The student ends a coach's access. */
    public suspend fun removeCoach(coachId: Int) {
        send("DELETE", "/coaching/coaches/$coachId", null, OkResponse.serializer())
    }

    /** The coach stops coaching a student. The caller also [forgetStudent]s them. */
    public suspend fun leaveStudent(studentId: Int) {
        send("DELETE", "/coaching/students/$studentId", null, OkResponse.serializer())
    }

    /**
     * The accept screen's preview of an invite: whose, until when, and whether
     * it is the caller's own or a student they already coach. 404 when unknown,
     * used or expired. **Read past the offline cache**, as the web does: the
     * path carries the token, and a stale answer about a single-use link would
     * be wrong anyway.
     */
    public suspend fun coachInvite(token: String): InvitePreview =
        send("GET", "/coaching/invites/${token.urlEncoded()}", null, InvitePreview.serializer(), cached = false)

    /**
     * Accepts an invite: this account becomes a read-only coach of the student,
     * and the link is burned. 400 for your own link, 409 when you already coach
     * them or they have no room — none of which burns it.
     */
    public suspend fun acceptCoachInvite(token: String): InviteAccepted = send(
        "POST", "/coaching/invites/${token.urlEncoded()}/accept", buildJsonObject { },
        InviteAccepted.serializer(), cached = false,
    )

    // ---- Coach comments (NS-52) ----------------------------------------------
    //
    // The one exception to a student's logbook being read-only: a coach writes
    // comments on it. Every call here goes through [own] — the signed-in
    // account's client — whatever view it is called on, because a comment is
    // the coach's own data, written and read through the coach's own
    // `/coaching/students/:id/…` routes rather than the GET-only mount. The
    // scoped view still refuses every other write (`CoachingApiTest`).
    //
    // Reads are ordinary cached GETs. Every write is **live, never queued**:
    // "Commenting needs a connection." None of these paths is on the offline
    // whitelist, and `OfflineStoreTest` pins that.

    /**
     * This client for the signed-in account's own logbook — the web's
     * `api(path, { own: true })`. Cheap; see [forOwner].
     */
    public val own: ApiClient get() = forOwner(LogbookOwner.Me)

    /**
     * The comments on one event's sessions, as [logbook]'s owner may read
     * them: every thread with its coaches for [LogbookOwner.Me], the caller's
     * own thread for a [LogbookOwner.Student]. The sample (NS-64) has nobody to
     * comment to, so every route here refuses it unsent: its ids are its own,
     * and an unscoped read would answer about an event of the caller's.
     */
    public suspend fun eventComments(logbook: LogbookOwner, eventId: Int): EventComments = when (logbook) {
        LogbookOwner.Me -> own.get("/events/$eventId/comments", EventComments.serializer())
        is LogbookOwner.Student ->
            own.get("/coaching/students/${logbook.id}/events/$eventId/comments", EventComments.serializer())
        LogbookOwner.Sample -> throw ApiException.ReadOnly()
    }

    /**
     * Writes a comment on a session, a lap of it ([lapId]) or a place on that
     * lap ([distM], whole metres from the line). On the caller's own logbook
     * it is a reply into [coachId]'s thread; on a student's it goes into the
     * caller's own thread and [coachId] is not sent.
     */
    public suspend fun postComment(
        logbook: LogbookOwner,
        sessionId: Int,
        body: String,
        lapId: Int? = null,
        distM: Int? = null,
        coachId: Int? = null,
    ): CommentSaved {
        val json = buildJsonObject {
            put("body", JsonPrimitive(body))
            if (lapId != null) put("lap_id", JsonPrimitive(lapId))
            if (lapId != null && distM != null) put("dist_m", JsonPrimitive(distM))
            if (logbook == LogbookOwner.Me && coachId != null) put("coach_id", JsonPrimitive(coachId))
        }
        val path = when (logbook) {
            LogbookOwner.Me -> "/sessions/$sessionId/comments"
            is LogbookOwner.Student -> "/coaching/students/${logbook.id}/sessions/$sessionId/comments"
            LogbookOwner.Sample -> throw ApiException.ReadOnly()
        }
        return own.send("POST", path, json, CommentSaved.serializer())
    }

    /** Marks what was said to the caller on an event as read. */
    public suspend fun markCommentsSeen(logbook: LogbookOwner, eventId: Int): CommentsSeen {
        val path = when (logbook) {
            LogbookOwner.Me -> "/events/$eventId/comments/seen"
            is LogbookOwner.Student -> "/coaching/students/${logbook.id}/events/$eventId/comments/seen"
            LogbookOwner.Sample -> throw ApiException.ReadOnly()
        }
        return own.send("POST", path, buildJsonObject { }, CommentsSeen.serializer())
    }

    /** The author edits their own comment. */
    public suspend fun editComment(id: Int, body: String): CommentSaved = own.send(
        "PUT", "/comments/$id", buildJsonObject { put("body", JsonPrimitive(body)) }, CommentSaved.serializer(),
    )

    /** The author takes back their own; the owner removes anything in their logbook. */
    public suspend fun deleteComment(id: Int) {
        own.send("DELETE", "/comments/$id", null, OkResponse.serializer())
    }

    /** What was said to the caller in both roles, newest first, with the unread count. */
    public suspend fun commentFeed(): CommentFeed = own.get("/coaching/comments", CommentFeed.serializer())

    // ---- Events -----------------------------------------------------------

    public suspend fun events(trackId: Int? = null): List<Event> = get(
        "/events",
        ListSerializer(Event.serializer()),
        query = trackId?.let { listOf("track_id" to it.toString()) } ?: emptyList(),
    )

    public suspend fun event(id: Int): EventDetail = get("/events/$id", EventDetail.serializer())

    /** Returns the new event's id. */
    public suspend fun createEvent(draft: EventDraft): Int =
        send("POST", "/events", encode(EventDraft.serializer(), draft), CreatedId.serializer()).id

    public suspend fun updateEvent(id: Int, patch: EventPatch) {
        send("PUT", "/events/$id", encode(EventPatch.serializer(), patch), OkResponse.serializer())
    }

    public suspend fun deleteEvent(id: Int) {
        send("DELETE", "/events/$id", null, OkResponse.serializer())
    }

    // ---- Sessions and laps ------------------------------------------------

    /**
     * Returns the new session's id. Laps, trace and channels can all ride along
     * in the same request — this is what the recorder saves (NS-18).
     */
    public suspend fun createSession(eventId: Int, draft: SessionDraft): Int = send(
        "POST",
        "/events/$eventId/sessions",
        encode(SessionDraft.serializer(), draft),
        CreatedId.serializer(),
    ).id

    public suspend fun updateSession(id: Int, patch: SessionPatch) {
        send(
            "PUT",
            "/sessions/$id",
            encode(SessionPatch.serializer(), patch),
            OkResponse.serializer(),
        )
    }

    public suspend fun deleteSession(id: Int) {
        send("DELETE", "/sessions/$id", null, OkResponse.serializer())
    }

    /**
     * Appends laps to an existing session. Lap numbers continue from the last
     * one stored.
     */
    public suspend fun appendLaps(sessionId: Int, laps: List<Int>) {
        val body = buildJsonObject {
            put("laps", buildJsonArray { laps.forEach { add(JsonPrimitive(it)) } })
        }
        send("POST", "/sessions/$sessionId/laps", body, OkResponse.serializer())
    }

    public suspend fun deleteLap(id: Int) {
        send("DELETE", "/laps/$id", null, OkResponse.serializer())
    }

    // ---- Best-lap video clips (NS-45) --------------------------------------
    //
    // Every one of these is **live, never queued**: none of the paths is on the
    // offline whitelist (`ClipApiTest` pins that), and the upload queue that
    // drives the first three ([ClipUploadQueue]) keeps its own durable state
    // and its own retries. A clip is an extra on top of a session that has
    // already saved; nothing here may ever stand in the way of that save.

    /**
     * Starts — or, with the same [ClipCreate.sizeBytes], resumes — the upload
     * of a session's best-lap clip (Pro: a free account gets
     * [ApiException.PaymentRequired]). 409 `clip storage full` and 409 `lap
     * already has a clip` never change on retry.
     */
    public suspend fun createClip(sessionId: Int, body: ClipCreate): ClipUpload =
        send("POST", "/sessions/$sessionId/clip", encode(ClipCreate.serializer(), body), ClipUpload.serializer())

    /**
     * One part of a clip, streamed from [file] — never read whole into memory
     * (a part is 50 MiB). The body is sent with an exact `Content-Length`,
     * which the server requires to equal the part's size: R2 refuses to
     * stitch parts of unequal size, and finding that out at `complete` would
     * cost the whole upload.
     *
     * [onProgress] hears the bytes sent so far as they go. The socket timeout
     * is [CLIP_PART_SOCKET_TIMEOUT_MS] rather than OkHttp's 10 s: on a track's
     * one bar of signal a 10-second hiccup is ordinary, and failing it would
     * throw away up to 50 MiB already sent. A minute of nothing is iOS's
     * request timeout and the runner's stall rule, and no request timeout at
     * all, since a part on a slow uplink takes as long as it takes.
     */
    public suspend fun uploadClipPart(
        clipId: Int,
        partNumber: Int,
        file: java.io.File,
        offset: Long,
        length: Long,
        onProgress: (Long) -> Unit = {},
    ) {
        val path = scoped("PUT", "/clips/$clipId/parts/$partNumber", API_PREFIX)
        val (status, text) = rawSendContent("PUT", path, FileSliceContent(file, offset, length, onProgress)) {
            timeout { socketTimeoutMillis = CLIP_PART_SOCKET_TIMEOUT_MS }
        }
        if (status !in 200..299) throw ApiException.from(status, text)
    }

    /**
     * Stitches the parts; answers the ready clip. A retry on a ready clip
     * answers it again. A 409 that names the parts the server is missing
     * throws [ClipMissingParts], so the upload sends exactly those again —
     * iOS's `completeClip` does the same.
     */
    public suspend fun completeClip(clipId: Int): LapClip {
        val path = scoped("POST", "/clips/$clipId/complete", API_PREFIX)
        val (status, text) = rawSendContent("POST", path, TextContent("{}", ContentType.Application.Json))
        if (status == 409) {
            val missing = runCatching {
                responseJson.parseToJsonElement(text).jsonObject["missing"]?.jsonArray?.map { it.jsonPrimitive.int }
            }.getOrNull()
            if (!missing.isNullOrEmpty()) throw ClipMissingParts(missing)
        }
        if (status !in 200..299) throw ApiException.from(status, text)
        return try {
            responseJson.decodeFromString(LapClip.serializer(), text)
        } catch (e: SerializationException) {
            throw ApiException.Decoding("/clips/$clipId/complete: ${e.message}", e)
        }
    }

    /**
     * A signed URL that plays for an hour (Pro — the **student's** tier on a
     * student client, NS-38). Read past the offline cache: a cached URL is an
     * expired one, and offline the player says it needs a connection rather
     * than handing ExoPlayer a link that will fail.
     */
    public suspend fun clipUrl(clipId: Int): ClipUrl =
        send("GET", "/clips/$clipId/url", null, ClipUrl.serializer(), cached = false)

    /**
     * Downloads a clip through `GET /clips/:id/download` (Pro; not on the coach
     * mount, so a student client is refused before sending). The route is a
     * 302 to the signed file with `Content-Disposition: attachment`, whose
     * filename — `<track>-<date>-lap-<n>.mp4` — is handed to [open] for the
     * stream the bytes are copied into. Answers that filename.
     */
    public suspend fun downloadClip(clipId: Int, open: (fileName: String) -> java.io.OutputStream): String {
        // A coach watches and never downloads: the route isn't on the mount's
        // table, so it is refused here rather than sent for a 404.
        if (owner != LogbookOwner.Me) throw ApiException.ReadOnly()
        val path = "/clips/$clipId/download"
        val token = tokens.currentToken()
        try {
            return client.prepareRequest {
                method = HttpMethod.Get
                url { takeFrom(serverUrl + API_PREFIX + path) }
                defaultHeaders.forEach { (name, value) -> header(name, value) }
                if (token != null) header(HttpHeaders.Authorization, "Bearer $token")
            }.execute { response ->
                if (response.status.value !in 200..299) {
                    throw ApiException.from(response.status.value, response.bodyAsText())
                }
                val name = response.headers[HttpHeaders.ContentDisposition]
                    ?.let { runCatching { ContentDisposition.parse(it).parameter(ContentDisposition.Parameters.FileName) }.getOrNull() }
                    ?.takeIf { it.isNotBlank() }
                    ?: "lap-video-$clipId.mp4"
                val channel = response.bodyAsChannel()
                open(name).use { out ->
                    val buffer = ByteArray(DOWNLOAD_BUFFER)
                    while (true) {
                        val n = channel.readAvailable(buffer, 0, buffer.size)
                        if (n < 0) break
                        if (n > 0) out.write(buffer, 0, n)
                    }
                }
                name
            }
        } catch (e: ApiException) {
            throw e
        } catch (e: CancellationException) {
            throw e
        } catch (e: java.io.IOException) {
            throw ApiException.Transport(e.message ?: "Network unavailable", e)
        }
    }

    /** Deletes a clip — free, always. The lap and its telemetry stay. */
    public suspend fun deleteClip(clipId: Int) {
        send("DELETE", "/clips/$clipId", null, OkResponse.serializer())
    }

    // ---- Publishing a best-lap video to YouTube (NS-46) ---------------------
    //
    // The server does the upload; the phone asks for it and reads how it is
    // going. Every one of these is live — a ticket to open in the browser or an
    // upload's 202 means nothing later — so none is on the offline whitelist
    // (`OfflineStoreTest` pins that) and none answers from the cache. A coach
    // never publishes a student's clip: the routes aren't on the coach mount, so
    // a student's client refuses all of them unsent (`YouTubeApiTest`).

    /**
     * The address to open in a Chrome Custom Tab to connect YouTube: the phone
     * can't hand its bearer token to a browser, so the server mints a
     * single-use, five-minute ticket into the URL. Never opened in a WebView —
     * Google blocks OAuth there. The round trip ends at
     * `trackevolution://youtube?result=…` ([app.trackevolution.core.DeepLink.YouTubeConnect]).
     */
    public suspend fun youTubeConnectUrl(): String {
        ownOnly()
        return send("POST", "/youtube/connect", buildJsonObject { }, YouTubeConnectLink.serializer(), cached = false).url
    }

    /**
     * Disconnects YouTube: the server revokes the grant at Google and fails
     * anything still queued, in words. Never gated. Videos already uploaded stay.
     */
    public suspend fun disconnectYouTube() {
        ownOnly()
        send("DELETE", "/youtube", null, OkResponse.serializer(), cached = false)
    }

    /**
     * The upload form's pre-filled words (Pro — a free account gets
     * [ApiException.PaymentRequired]). Built by the server, so no client ports
     * the title's rules.
     */
    public suspend fun youTubeDraft(clipId: Int): YouTubeDraft {
        ownOnly()
        return send("GET", "/clips/$clipId/youtube/draft", null, YouTubeDraft.serializer(), cached = false)
    }

    /**
     * Queues the upload (Pro; 202). [privacy] is one of
     * `YouTubeUpload.YOUTUBE_PRIVACY`'s values. The refusals — the daily limit
     * (429), not connected / already there / in progress (409), a title or
     * description the rules refuse (400) — arrive as the server's `{ error }`,
     * which `YouTubeUpload.youtubeRequestError` words.
     */
    public suspend fun startYouTubeUpload(
        clipId: Int,
        title: String,
        description: String,
        privacy: String,
    ): YouTubeUpload {
        ownOnly()
        val body = buildJsonObject {
            put("title", JsonPrimitive(title))
            put("description", JsonPrimitive(description))
            put("privacy", JsonPrimitive(privacy))
        }
        return send("POST", "/clips/$clipId/youtube", body, YouTubeUpload.serializer(), cached = false)
    }

    /**
     * How a clip's upload is going — the lap page's status line, polled every
     * 5 s while one is on its way. Free: it is the driver's own link. 404 when
     * the clip has no upload.
     */
    public suspend fun youTubeUpload(clipId: Int): YouTubeUpload {
        ownOnly()
        return send("GET", "/clips/$clipId/youtube", null, YouTubeUpload.serializer(), cached = false)
    }

    /** Refuses a call on a student's client before anything is sent (NS-38). */
    private fun ownOnly() {
        if (owner != LogbookOwner.Me) throw ApiException.ReadOnly()
    }

    // ---- Heart rate on laps (NS-63) -----------------------------------------
    //
    // The driver's own, so a student's client refuses every call here before it
    // is sent, and live only: no answer is cached on the device, and no write
    // waits in the offline queue (a reading not sent is still in the health
    // store next time).

    /** Turns it on or off. Off deletes every reading the server has stored. */
    public suspend fun setHeartRate(on: Boolean) {
        ownOnly()
        val body = buildJsonObject { put("on", JsonPrimitive(on)) }
        send("PUT", "/me/heart-rate", body, OkResponse.serializer(), cached = false)
    }

    /** What Settings shows: the switch, and the latest session with a reading. */
    public suspend fun heartRateSettings(): HeartRateSettings {
        ownOnly()
        return send("GET", "/me/heart-rate", null, HeartRateSettings.serializer(), cached = false)
    }

    /** Deletes every stored reading, leaving the switch as it is. */
    public suspend fun deleteHeartRate() {
        ownOnly()
        send("DELETE", "/me/heart-rate", null, OkResponse.serializer(), cached = false)
    }

    /**
     * Stores a session's readings, replacing what it had. 409 when the switch is
     * off, or when the driver has deleted this session's (`again`); 404 when the
     * session is gone. Either way the phone stops looking.
     */
    public suspend fun putHeartRate(sessionId: Int, body: SessionHeartRate): HeartRateStored {
        ownOnly()
        return send(
            "PUT", "/sessions/$sessionId/heart-rate", encode(SessionHeartRate.serializer(), body),
            HeartRateStored.serializer(), cached = false,
        )
    }

    /** Deletes one session's readings. */
    public suspend fun deleteSessionHeartRate(sessionId: Int) {
        ownOnly()
        send("DELETE", "/sessions/$sessionId/heart-rate", null, OkResponse.serializer(), cached = false)
    }

    /** An event's laps that have readings (Pro). */
    public suspend fun eventHeartRate(eventId: Int): EventHeartRate {
        ownOnly()
        return send("GET", "/events/$eventId/heart-rate", null, EventHeartRate.serializer(), cached = false)
    }

    // ---- Push notifications for coach comments (NS-54) ----------------------

    /**
     * Registers this install's FCM token for coach-comment notifications. The
     * server keys it on the session the bearer token belongs to, so signing out
     * unregisters it. A live write, never queued: a token that waited in the
     * queue could land after the session that registered it was gone.
     */
    public suspend fun registerPushDevice(token: String) {
        val body = buildJsonObject {
            put("platform", JsonPrimitive("android"))
            put("token", JsonPrimitive(token))
        }
        send("PUT", "/push/device", body, OkResponse.serializer(), cached = false)
    }

    /** Stops this install's notifications (Settings' toggle). Idempotent. */
    public suspend fun unregisterPushDevice() {
        send("DELETE", "/push/device", null, OkResponse.serializer(), cached = false)
    }

    // ---- The AI Coach (#320, NS-58) ------------------------------------------
    //
    // Straight to the transport, never through `route`: an AI Coach request is
    // neither cached nor queued (`OfflineStore.isQueueable` refuses `/ai/` and
    // `OfflineStoreTest` pins it), and none of its refusals is an exception a
    // screen could mistake for a sync failure — `aiCoach` answers an
    // [AICoachOutcome] the sheet draws in place. Your own logbook only: a
    // student's client refuses both unsent, and the sheet is never offered
    // there anyway. The key is sent per request and never kept by the server.

    /**
     * `POST /api/ai/coach`, read as it streams: [onText] hears each piece of
     * the reply in order, [onTool] each tool's progress label (`name` may be
     * one this build has never heard of). Answers how it ended; a stream that
     * just stops, with neither `done` nor `error`, was cut off and is an error.
     * Cancelling the caller's coroutine cancels the request.
     */
    public suspend fun aiCoach(
        provider: String,
        key: String?,
        context: AICoach.CoachContext,
        messages: List<AICoachMessage>,
        model: String? = null,
        onText: (String) -> Unit = {},
        onTool: (name: String?, label: String?) -> Unit = { _, _ -> },
    ): AICoachOutcome {
        ownOnly()
        val body = buildJsonObject {
            put("context", requestJson.encodeToJsonElement(AICoach.CoachContext.serializer(), context))
            put("messages", requestJson.encodeToJsonElement(ListSerializer(AICoachMessage.serializer()), messages))
            if (!model.isNullOrBlank()) put("model", JsonPrimitive(model))
        }
        val token = tokens.currentToken()
        var opened = false
        return try {
            client.prepareRequest {
                method = HttpMethod.Post
                url { takeFrom(serverUrl + API_PREFIX + "/ai/coach") }
                aiHeaders(this, token, provider, key)
                contentType(ContentType.Application.Json)
                setBody(body.toString())
            }.execute { response ->
                opened = true
                val status = response.status.value
                when {
                    status == 401 -> AICoachOutcome.Unauthorized
                    status == 402 -> AICoachOutcome.Paywall
                    status !in 200..299 -> AICoachOutcome.Error(status, ApiException.from(status, response.bodyAsText()).message)
                    else -> readCoachStream(response.bodyAsChannel(), onText, onTool)
                }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: ApiException) {
            throw e
        } catch (e: Exception) {
            if (opened) AICoachOutcome.Error(502, COACH_CUT_OFF) else AICoachOutcome.Offline
        }
    }

    private suspend fun readCoachStream(
        channel: io.ktor.utils.io.ByteReadChannel,
        onText: (String) -> Unit,
        onTool: (String?, String?) -> Unit,
    ): AICoachOutcome {
        var outcome: AICoachOutcome? = null
        val parser = AICoach.createSseParser { event, data ->
            if (outcome != null) return@createSseParser
            val obj = data as? kotlinx.serialization.json.JsonObject ?: return@createSseParser
            fun str(k: String) = (obj[k] as? JsonPrimitive)?.takeIf { it.isString }?.content
            when (event) {
                "text" -> str("delta")?.let(onText)
                "tool" -> onTool(str("name"), str("label"))
                "done" -> outcome = AICoachOutcome.Done(str("stop") ?: "end", str("model"), str("message")?.takeIf { it.isNotEmpty() })
                "error" -> outcome = AICoachOutcome.Error(
                    (obj["status"] as? JsonPrimitive)?.content?.toIntOrNull() ?: 502,
                    str("error") ?: "",
                )
            }
        }
        val buffer = ByteArray(8 * 1024)
        while (true) {
            val n = channel.readAvailable(buffer, 0, buffer.size)
            if (n < 0) break
            if (n > 0) parser.pushBytes(buffer, 0, n)
            if (outcome != null) break
        }
        parser.end()
        return outcome ?: AICoachOutcome.Error(502, COACH_CUT_OFF)
    }

    /**
     * `POST /api/ai/coach/verify`: one call to the provider's models API, which
     * proves the key and lists the models the driver's account can use. A
     * rejected key is a 424 [ApiException.Server] whose message
     * `AICoach.coachErrorText` words; never a 401 (that is the app session).
     */
    public suspend fun verifyAICoachKey(provider: String, key: String?): AICoachVerify {
        ownOnly()
        val token = tokens.currentToken()
        val (status, text) = try {
            val response = client.request {
                method = HttpMethod.Post
                url { takeFrom(serverUrl + API_PREFIX + "/ai/coach/verify") }
                aiHeaders(this, token, provider, key)
            }
            response.status.value to response.bodyAsText()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            throw ApiException.Transport(e.message ?: "Network unavailable", e)
        }
        if (status !in 200..299) throw ApiException.from(status, text)
        return try {
            responseJson.decodeFromString(AICoachVerify.serializer(), text)
        } catch (e: SerializationException) {
            throw ApiException.Decoding("/ai/coach/verify: ${e.message}", e)
        }
    }

    private fun aiHeaders(builder: HttpRequestBuilder, token: String?, provider: String, key: String?) {
        defaultHeaders.forEach { (name, value) -> builder.header(name, value) }
        if (token != null) builder.header(HttpHeaders.Authorization, "Bearer $token")
        builder.header(AI_PROVIDER_HEADER, provider)
        if (!key.isNullOrEmpty()) builder.header(AI_KEY_HEADER, key)
    }

    // ---- Setup sheets (NS-40) ---------------------------------------------

    /**
     * The copy-forward prefill for a blank sheet on [day]: the latest earlier
     * day's sheet, else this car's last event's. Null when there is nothing to
     * copy. Pro — a free account gets [ApiException.PaymentRequired]. Offline
     * with nothing cached it throws, and the caller falls back to
     * `Garage.previousSheet` over the cached detail.
     */
    public suspend fun setupPrefill(eventId: Int, day: Int): SetupSheet? = get(
        "/events/$eventId/setups/prefill",
        SetupPrefill.serializer(),
        query = listOf("day" to day.toString()),
    ).data

    /** Upsert a day's sheet. Queueable: it saves offline and replays. */
    public suspend fun putSetup(eventId: Int, day: Int, sheet: SetupSheet) {
        send("PUT", "/events/$eventId/setups/$day", encode(SetupSheet.serializer(), sheet), OkResponse.serializer())
    }

    /** Delete a day's sheet. Queueable. */
    public suspend fun deleteSetup(eventId: Int, day: Int) {
        send("DELETE", "/events/$eventId/setups/$day", null, OkResponse.serializer())
    }

    // ---- The car's setup (NS-61) -------------------------------------------

    /**
     * What a car's first baseline form starts from: its last event's sheet
     * narrowed to the baseline keys — null when it has none. Later entries copy
     * the entry before them, which [garage] already carries. Pro.
     */
    public suspend fun vehicleSetupPrefill(vehicleId: Int): SetupSheet? =
        get("/vehicles/$vehicleId/setups/prefill", SetupPrefill.serializer()).data

    /**
     * Upsert the car's entry for [date] (idempotent: keyed by `effective_on`).
     * Live only, like every garage write — a baseline is set at home, and the
     * server refuses a sheet with no baseline key. Pro.
     */
    public suspend fun putVehicleSetup(vehicleId: Int, date: String, sheet: SetupSheet, note: String?) {
        val body = encode(
            VehicleSetupBody.serializer(),
            VehicleSetupBody(data = sheet, note = note),
        )
        send("PUT", "/vehicles/$vehicleId/setups/$date", body, OkResponse.serializer())
    }

    /** Remove the car's entry for [date]. */
    public suspend fun deleteVehicleSetup(vehicleId: Int, date: String) {
        send("DELETE", "/vehicles/$vehicleId/setups/$date", null, OkResponse.serializer())
    }

    // ---- Tracks -----------------------------------------------------------

    public suspend fun tracks(): List<Track> = get("/tracks", ListSerializer(Track.serializer()))

    /** The seeded canonical catalog behind the event form's name suggestions. */
    public suspend fun catalog(): List<CatalogTrack> =
        get("/catalog", ListSerializer(CatalogTrack.serializer()))

    /**
     * The seeded car catalog (#221): every generation with its wheelbase,
     * steering ratio and provenance, ordered for a picker. Small enough to ship
     * whole, so it reads offline from the response cache.
     */
    public suspend fun carCatalog(): List<CatalogCar> =
        get("/car-catalog", ListSerializer(CatalogCar.serializer()))

    /**
     * The per-track community leaderboard: opted-in users' best laps at the
     * same catalog track. `catalogId` null means the catalog doesn't know this
     * track — no cross-user identity, so no leaderboard.
     */
    public suspend fun trackLeaderboard(id: Int): TrackLeaderboard =
        get("/tracks/$id/leaderboard", TrackLeaderboard.serializer())

    /**
     * Corner trends across events (NS-59): each corner's minimum speed and time
     * on every visit to this track in one car, computed by the server on read.
     * [vehicle] is the car's id as text, [CornerTrends.NO_CAR] for the events
     * with no car linked, or null for the server's default — the car of the
     * most recent usable event. Pro: a free account gets
     * [ApiException.PaymentRequired], and `Entitlement.canViewCornerTrends`
     * says not to ask at all.
     *
     * A plain cached read, keyed per car like the web's (`?vehicle_id=`), so a
     * trend looked at once reads in the paddock. Never shared with a coach: the
     * route is not on the coach mount, so a student's client refuses unsent.
     */
    public suspend fun cornerTrends(trackId: Int, vehicle: String? = null): CornerTrends {
        ownOnly()
        return get(
            "/tracks/$trackId/corners",
            CornerTrends.serializer(),
            query = vehicle?.let { listOf("vehicle_id" to it) } ?: emptyList(),
        )
    }

    /**
     * Season Wrapped (NS-36): one calendar year's numbers, computed by the
     * server. A year with no past events is a 404 — [ApiException.Server] with
     * `status == 404` — which the story shows as "No track days in <year> —
     * yet", not as an error. `pro` is null for a free account.
     */
    public suspend fun wrapped(year: Int): Wrapped =
        get("/wrapped/$year", Wrapped.serializer())

    /**
     * The season's link-preview image (#155): the 1200×630 poster as a JPEG,
     * which the share page then names as its `og:image`. Free, like the share.
     * Straight to the transport, past the offline layer: a picture is not
     * something to queue and replay — the next visit to the story sends it —
     * and never for a coach reading a student, whose share link it isn't.
     */
    public suspend fun putWrappedImage(year: Int, jpeg: ByteArray) {
        ownOnly()
        val (status, text) = rawSendContent("PUT", "/wrapped/$year/image", ByteArrayContent(jpeg, ContentType.Image.JPEG))
        if (status !in 200..299) throw ApiException.from(status, text)
    }

    /**
     * One shared leaderboard lap, opened from a row whose `lapId` is non-null
     * (NS-35). [trackId] is the viewer's own track — a lap is only reachable
     * from a track the viewer actually has — and the server re-checks every
     * condition, answering 404 rather than 403 for anything it will not publish.
     */
    public suspend fun leaderboardLap(trackId: Int, lapId: Int): LeaderboardLap =
        get("/tracks/$trackId/leaderboard/laps/$lapId", LeaderboardLap.serializer())

    public suspend fun updateTrack(id: Int, patch: TrackPatch) {
        send("PUT", "/tracks/$id", encode(TrackPatch.serializer(), patch), OkResponse.serializer())
    }

    public suspend fun deleteTrack(id: Int) {
        send("DELETE", "/tracks/$id", null, OkResponse.serializer())
    }

    // ---- Vehicles ---------------------------------------------------------

    /** The user's vehicles — enough to pre-fill an event's car from the default. */
    public suspend fun vehicles(): List<Vehicle> =
        get("/vehicles", ListSerializer(Vehicle.serializer()))

    public suspend fun createVehicle(draft: VehicleDraft): Vehicle =
        send("POST", "/vehicles", encode(VehicleDraft.serializer(), draft), Vehicle.serializer())

    public suspend fun updateVehicle(id: Int, patch: VehiclePatch) {
        send("PUT", "/vehicles/$id", encode(VehiclePatch.serializer(), patch), OkResponse.serializer())
    }

    /**
     * Deleting a vehicle takes its parts and measurements with it. Events keep
     * the free-text car name they were logged with and simply stop being linked.
     */
    public suspend fun deleteVehicle(id: Int) {
        send("DELETE", "/vehicles/$id", null, OkResponse.serializer())
    }

    // ---- The garage -------------------------------------------------------
    //
    // **The wear math is not ported, and that is deliberate.** `GET /api/garage`
    // arrives with each part's estimate already computed by `src/lib/wear.ts`,
    // so the client only decides how to *say* it. A fifth implementation of a
    // least-squares projection is a fifth thing to keep in step.
    //
    // **These writes stay off the offline queue**, unlike events and laps.
    // Retiring a part rewrites its neighbours' wear, a new part's expected life
    // is defaulted server-side from retired lifecycles, and a refresh is a
    // retire-plus-create whose successor id the client cannot invent. So the
    // garage reads offline from the cache and fails to write, which is the same
    // call iOS and the web app make.

    /** Every vehicle with its accrued hours, parts, measurements and wear. */
    public suspend fun garage(): List<GarageVehicle> =
        get("/garage", ListSerializer(GarageVehicle.serializer()))

    /**
     * The per-session steering fits behind the vehicle form's measured-ratio
     * line (#223). Its own read rather than a field on the garage, because the
     * server fits the car's recent session blobs to answer it — worth doing when
     * the form is open, not on every dashboard load. Pro, like the garage.
     */
    public suspend fun steeringFits(vehicleId: Int): SteeringFits =
        get("/vehicles/$vehicleId/steering-fit", SteeringFits.serializer())

    public suspend fun createPart(vehicleId: Int, draft: PartDraft): Int =
        send(
            "POST", "/vehicles/$vehicleId/parts",
            encode(PartDraft.serializer(), draft), CreatedId.serializer(),
        ).id

    public suspend fun updatePart(id: Int, patch: PartPatch) {
        send("PUT", "/parts/$id", encode(PartPatch.serializer(), patch), OkResponse.serializer())
    }

    /**
     * Deletes the part **and its measurements**. Retiring keeps the history;
     * this does not — which is why the UI offers both.
     */
    public suspend fun deletePart(id: Int) {
        send("DELETE", "/parts/$id", null, OkResponse.serializer())
    }

    /**
     * One-tap replacement: retires this part as of the swap date and installs a
     * same-spec successor, so accrued hours reset without re-entering the part.
     */
    public suspend fun refreshPart(id: Int, draft: PartRefreshDraft = PartRefreshDraft()): PartRefresh =
        send(
            "POST", "/parts/$id/refresh",
            encode(PartRefreshDraft.serializer(), draft), PartRefresh.serializer(),
        )

    /**
     * Puts a spare back on the car (migration 0029), taking off whatever shares
     * its place; answers the ids it took off. Live only, like every garage write.
     */
    public suspend fun equipPart(id: Int, draft: PartEquipDraft = PartEquipDraft()): PartEquip =
        send("POST", "/parts/$id/equip", encode(PartEquipDraft.serializer(), draft), PartEquip.serializer())

    /** Takes a part off the car without retiring it — it goes to the shelf. */
    public suspend fun unequipPart(id: Int, draft: PartEquipDraft = PartEquipDraft()) {
        send("POST", "/parts/$id/unequip", encode(PartEquipDraft.serializer(), draft), OkResponse.serializer())
    }

    /**
     * Moves when a part last went on the car and where in that day (migration
     * 0030); answers the ids of what came off at the old point and moved too.
     */
    public suspend fun editPartMount(id: Int, draft: PartMountDraft): PartMountMove =
        send("PUT", "/parts/$id/mount", encode(PartMountDraft.serializer(), draft), PartMountMove.serializer())

    public suspend fun addMeasurement(partId: Int, draft: MeasurementDraft): Int =
        send(
            "POST", "/parts/$partId/measurements",
            encode(MeasurementDraft.serializer(), draft), CreatedId.serializer(),
        ).id

    public suspend fun deleteMeasurement(partId: Int, id: Int) {
        send("DELETE", "/parts/$partId/measurements/$id", null, OkResponse.serializer())
    }

    // ---- Sharing ----------------------------------------------------------

    public suspend fun shareSlug(slug: String): String {
        val body = buildJsonObject { put("slug", JsonPrimitive(slug)) }
        return send("PUT", "/share", body, ShareSlug.serializer()).slug
    }

    public suspend fun clearShare() {
        send("DELETE", "/share", null, OkResponse.serializer())
    }

    /** The public share page. Unauthenticated on purpose — no token is sent. */
    public suspend fun sharedLogbook(slug: String): ShareData =
        get("/share/$slug", ShareData.serializer(), authenticated = false)

    // ---- Share one event, session, lap or comparison (NS-48, NS-56) -------
    //
    // Live, every one: the link is the server's answer, so none of these is on
    // the offline queue (`OfflineStoreTest` pins that) and none reads the cache
    // — a cached link could be one the owner has since stopped sharing, and a
    // cached token is a secret kept for no reason. Offline they throw
    // Transport, which the dialog words as "Sharing needs a connection."

    /**
     * [id] is the event, session or lap; for [ItemShareKind.COMPARE] it is
     * side A's lap and [otherId] side B's — ordered, B against A is another link.
     */
    private fun itemSharePath(kind: ItemShareKind, id: Int, otherId: Int?): String = when (kind) {
        ItemShareKind.EVENT -> "/events/$id/share"
        ItemShareKind.SESSION -> "/sessions/$id/share"
        ItemShareKind.LAP -> "/laps/$id/share"
        ItemShareKind.COMPARE -> {
            val other = requireNotNull(otherId) { "a comparison is two laps" }
            "/laps/$id/compare/$other/share"
        }
    }

    /** The item's link, minted on first use (201) and answered again after (200). Free. */
    public suspend fun shareItem(kind: ItemShareKind, id: Int, otherId: Int? = null): ItemShareLink = send(
        "POST", itemSharePath(kind, id, otherId), buildJsonObject { }, ItemShareLink.serializer(), cached = false,
    )

    /** The item's link if it has one; a 404 ([ApiException.isNotFound]) when it isn't shared. */
    public suspend fun itemShare(kind: ItemShareKind, id: Int, otherId: Int? = null): ItemShareLink =
        send("GET", itemSharePath(kind, id, otherId), null, ItemShareLink.serializer(), cached = false)

    /** Stops sharing: the link answers 404 from now on, and a later share mints a new one. */
    public suspend fun stopSharingItem(kind: ItemShareKind, id: Int, otherId: Int? = null) {
        send("DELETE", itemSharePath(kind, id, otherId), null, OkResponse.serializer(), cached = false)
    }

    /**
     * A shared event, session or lap, as anyone with the link sees it.
     * Unauthenticated on purpose, like [sharedLogbook]; a token that doesn't
     * resolve — unknown, revoked, or its item deleted — is a 404 that says
     * nothing more. A comparison is another shape: [sharedCompare].
     */
    public suspend fun sharedItem(kind: ItemShareKind, token: String): SharedItem = send(
        "GET", "/share/${kind.prefix}/${token.urlEncoded()}", null, SharedItem.serializer(),
        authenticated = false, cached = false,
    )

    /** Two shared laps compared (NS-56), read the way [sharedItem] is: no token, past the cache. */
    public suspend fun sharedCompare(token: String): SharedCompare = send(
        "GET", "/share/${ItemShareKind.COMPARE.prefix}/${token.urlEncoded()}", null, SharedCompare.serializer(),
        authenticated = false, cached = false,
    )

    /**
     * A signed URL for a best-lap video on a lap the link shows — the owner's
     * tier decides whether there is one (the server nulls every `clip` for a
     * free owner). Read past the cache, as [clipUrl] is.
     */
    public suspend fun sharedClipUrl(kind: ItemShareKind, token: String, clipId: Int): ClipUrl = send(
        "GET", "/share/${kind.prefix}/${token.urlEncoded()}/clips/$clipId/url", null, ClipUrl.serializer(),
        authenticated = false, cached = false,
    )

    // ---- Billing (NS-32) --------------------------------------------------
    //
    // The phone is a purchase terminal for its store; the server is the only
    // thing that decides tier. Both writes answer with the fresh entitlement.
    // Neither is on the offline queue (a purchase token replayed later is the
    // wrong shape of durability — Play keeps the purchase, and every cold start
    // re-posts anything the server doesn't yet know), so offline they fail with
    // a Transport error the caller retries on the next launch.

    /**
     * Posts a Play purchase. **Acknowledge the purchase only after this returns**
     * — Play refunds an unacknowledged subscription after three days, so
     * acknowledging first is how a paying user ends up free, and never
     * acknowledging is how they end up refunded. A 409 means the token is bound
     * to another account and must not be acknowledged from this one.
     */
    public suspend fun postGooglePurchase(purchaseToken: String, productId: String): BillingResponse {
        val body = buildJsonObject {
            put("purchase_token", JsonPrimitive(purchaseToken))
            put("product_id", JsonPrimitive(productId))
        }
        return send("POST", "/billing/google", body, BillingResponse.serializer())
    }

    /**
     * The transitional build's grandfathering claim (requirement 6): no body
     * fields, identified by the `X-TE-Client` header [defaultHeaders] carries.
     * `403 legacy claim window closed` after the server's `LEGACY_CUTOFF`.
     */
    public suspend fun claimGoogleLegacy(): BillingResponse =
        send("POST", "/billing/google/legacy", buildJsonObject { }, BillingResponse.serializer())

    // ---- Sign-in (NS-09) --------------------------------------------------
    //
    // These live under /auth rather than /api and are what the sign-in screen
    // drives; obtaining and storing the token is `:app`'s job, since `:core`
    // must not touch the Android keystore.

    /**
     * The sign-in URL to open **in the system browser** (a Custom Tab, never a
     * WebView — Google forbids OAuth in an embedded web view, which is the whole
     * reason this flow exists).
     */
    public fun signInUrl(provider: AuthProvider, challenge: String): String =
        "$serverUrl${provider.loginPath}?client=app&code_challenge=${challenge.urlEncoded()}"

    /** Which providers this server advertises. Unauthenticated. */
    public suspend fun authProviders(): AuthProviders =
        send(
            "GET", "/providers", null, AuthProviders.serializer(),
            authenticated = false, prefix = AUTH_PREFIX,
        )

    /**
     * Trades the one-time code from the `trackevolution://auth` redirect, plus
     * the PKCE verifier, for a bearer token. Do this immediately: the code lives
     * 60 seconds and is burned on first use, so a retry needs a whole new flow.
     */
    public suspend fun exchange(code: String, verifier: String): String =
        send(
            "POST", "/exchange",
            requestJson.encodeToJsonElement(
                ExchangeBody.serializer(),
                ExchangeBody(code = code, code_verifier = verifier),
            ),
            AuthTokenResponse.serializer(),
            // No token yet; the endpoint ignores the header harmlessly.
            authenticated = false, prefix = AUTH_PREFIX,
        ).token

    /**
     * Revokes the session server-side. The caller still has to clear the token
     * and every cached row locally — a shared device must not keep the previous
     * user's logbook.
     */
    public suspend fun logout() {
        send(
            "POST", "/logout", buildJsonObject { }, OkResponse.serializer(),
            authenticated = true, prefix = AUTH_PREFIX,
        )
    }

    // ---- Plumbing ---------------------------------------------------------

    private suspend fun <T> get(
        path: String,
        deserializer: DeserializationStrategy<T>,
        query: List<Pair<String, String>> = emptyList(),
        authenticated: Boolean = true,
    ): T = send("GET", path, null, deserializer, query, authenticated)

    private fun <T> encode(
        serializer: kotlinx.serialization.SerializationStrategy<T>,
        value: T,
    ): JsonElement = requestJson.encodeToJsonElement(serializer, value)

    private suspend fun <T> send(
        method: String,
        path: String,
        body: JsonElement?,
        deserializer: DeserializationStrategy<T>,
        query: List<Pair<String, String>> = emptyList(),
        authenticated: Boolean = true,
        prefix: String = API_PREFIX,
        /** False goes straight to the server: no cache fallback, never queued. */
        cached: Boolean = true,
    ): T {
        val text = route(method, scoped(method, path, prefix), body?.toString(), query, authenticated, prefix, cached)
        return try {
            responseJson.decodeFromString(deserializer, text)
        } catch (e: SerializationException) {
            throw ApiException.Decoding("$path: ${e.message}", e)
        } catch (e: IllegalArgumentException) {
            // Custom serializers (TracePoint, EventDetail) fault this way.
            throw ApiException.Decoding("$path: ${e.message}", e)
        }
    }

    /**
     * The path as [owner] reads it (NS-38): unchanged for the account's own
     * logbook; under the coach mount for a student's, or `/sample` (NS-64), where anything but a GET
     * is refused here — before the offline layer could queue it and before the
     * network could carry it. `/auth` is never scoped: signing in is the
     * viewer's business, not the student's.
     */
    private fun scoped(method: String, path: String, prefix: String): String {
        if (owner == LogbookOwner.Me || prefix != API_PREFIX) return path
        if (method != "GET") throw ApiException.ReadOnly()
        return owner.pathPrefix + path
    }

    /**
     * One request, with the offline layer in the middle when there is one.
     * Mirrors `api()` in `public/js/api.js`.
     */
    private suspend fun route(
        method: String,
        path: String,
        body: String?,
        query: List<Pair<String, String>>,
        authenticated: Boolean,
        prefix: String,
        cached: Boolean = true,
    ): String {
        // Sign-in never touches the cache: it has no offline meaning, and a token
        // exchange replayed later would be a burned code.
        val store = offline
        if (store == null || prefix != API_PREFIX || !cached) {
            val (status, text) = rawSend(method, path, body, query, authenticated, prefix)
            if (status !in 200..299) throw ApiException.from(status, text)
            return text
        }

        val cacheKey = cacheKey(path, query)
        if (method == "GET") return routeGet(store, path, body, query, authenticated, cacheKey)

        // While writes are queued, a later queueable write has to queue too:
        // sending it directly would reorder it ahead of the queue.
        val queueable = OfflineStore.isQueueable(method, path)
        if (queueable && store.pendingCount() > 0) {
            return synthetic(store.enqueue(method, path, body))
        }

        val (status, text) = try {
            rawSend(method, path, body, query, authenticated, prefix)
        } catch (e: ApiException.Transport) {
            store.noteOffline()
            if (!queueable) throw e
            return synthetic(store.enqueue(method, path, body))
        }
        store.noteOnline()
        if (status !in 200..299) throw ApiException.from(status, text)
        return text
    }

    private suspend fun routeGet(
        store: OfflineStore,
        path: String,
        body: String?,
        query: List<Pair<String, String>>,
        authenticated: Boolean,
        cacheKey: String,
    ): String {
        // A row created offline exists only in the cache: the server would 404 its
        // temp id.
        if (OfflineStore.isTempPath(cacheKey)) {
            store.cachedGet(cacheKey)?.let { return it }
        }

        val (status, text) = try {
            rawSend("GET", path, body, query, authenticated, API_PREFIX)
        } catch (e: ApiException.Transport) {
            // Network gone: a cached copy is better than an error. A *status* from
            // the server is not a network failure and must not fall back.
            store.noteOffline()
            // Nothing saved for this read either: say so, in the words every
            // client uses, rather than the engine's for a dropped connection.
            return store.cachedGet(cacheKey) ?: throw ApiException.Transport(ApiException.OFFLINE_UNCACHED, e)
        }
        store.noteOnline()
        if (status !in 200..299) throw ApiException.from(status, text)

        store.cachePut(cacheKey, text)
        if (store.pendingCount() > 0) {
            // Fresh server state predates the queued writes — re-patch it so they
            // stay visible until the flush lands.
            store.reapplyQueue()
            store.cachedGet(cacheKey)?.let { return it }
        }
        return text
    }

    /** The response a queued write stands in for, in the server's own shape. */
    private fun synthetic(result: OfflineStore.QueuedResult): String = when (result) {
        is OfflineStore.QueuedResult.Created -> """{"id":${result.id}}"""
        OfflineStore.QueuedResult.Ok -> """{"ok":true}"""
    }

    /**
     * The cache is keyed by the path the web app uses, query string included, so
     * `/events?track_id=7` is a distinct entry the store knows how to derive.
     */
    private fun cacheKey(path: String, query: List<Pair<String, String>>): String =
        if (query.isEmpty()) path else path + "?" + query.joinToString("&") { "${it.first}=${it.second}" }

    /**
     * The transport, with no offline behavior and no error mapping: throws only
     * when the network failed, and otherwise hands back whatever the server said.
     */
    private suspend fun rawSend(
        method: String,
        path: String,
        body: String?,
        query: List<Pair<String, String>>,
        authenticated: Boolean,
        prefix: String,
    ): Pair<Int, String> {
        val token = if (authenticated) tokens.currentToken() else null
        val response = try {
            client.request {
                this.method = HttpMethod.parse(method)
                url {
                    takeFrom(serverUrl + prefix + path)
                    query.forEach { (name, value) -> parameters.append(name, value) }
                }
                defaultHeaders.forEach { (name, value) -> header(name, value) }
                if (token != null) header(HttpHeaders.Authorization, "Bearer $token")
                if (body != null) {
                    contentType(ContentType.Application.Json)
                    setBody(body)
                }
            }
        } catch (e: Exception) {
            // Ktor surfaces DNS, connect and timeout failures as IOException
            // subclasses; anything that isn't an ApiException already is one of
            // those, and none of them are the server's fault.
            if (e is ApiException) throw e
            // Cancellation is not a network failure. Wrapped as one it would be
            // shown to the user as an error, and a queueable write would be
            // queued as though the device were offline — which is how a closed
            // client's "Parent job is Completed" reached the garage.
            if (e is CancellationException) throw e
            throw ApiException.Transport(e.message ?: "Network unavailable", e)
        }
        return response.status.value to response.bodyAsText()
    }

    /**
     * [rawSend] for a body that isn't JSON — a clip part. The same transport,
     * auth and error rule: throws only when the network failed.
     */
    private suspend fun rawSendContent(
        method: String,
        path: String,
        content: OutgoingContent,
        configure: HttpRequestBuilder.() -> Unit = {},
    ): Pair<Int, String> {
        val token = tokens.currentToken()
        val response = try {
            client.request {
                this.method = HttpMethod.parse(method)
                url { takeFrom(serverUrl + API_PREFIX + path) }
                defaultHeaders.forEach { (name, value) -> header(name, value) }
                if (token != null) header(HttpHeaders.Authorization, "Bearer $token")
                setBody(content)
                configure()
            }
        } catch (e: Exception) {
            if (e is ApiException) throw e
            if (e is CancellationException) throw e
            throw ApiException.Transport(e.message ?: "Network unavailable", e)
        }
        return response.status.value to response.bodyAsText()
    }

    /**
     * `length` bytes of [file] from [offset], streamed — a 50 MiB part is never
     * held in memory. [contentLength] is what puts the exact `Content-Length`
     * on the request (OkHttp sends a fixed-length body rather than chunking).
     */
    private class FileSliceContent(
        private val file: java.io.File,
        private val offset: Long,
        private val length: Long,
        private val onProgress: (Long) -> Unit = {},
    ) : OutgoingContent.WriteChannelContent() {
        override val contentLength: Long get() = length
        override val contentType: ContentType get() = ContentType.Video.MP4

        override suspend fun writeTo(channel: ByteWriteChannel) {
            java.io.RandomAccessFile(file, "r").use { raf ->
                raf.seek(offset)
                val buffer = ByteArray(DOWNLOAD_BUFFER)
                var left = length
                while (left > 0) {
                    val n = raf.read(buffer, 0, minOf(buffer.size.toLong(), left).toInt())
                    if (n < 0) throw java.io.EOFException("${file.name} ended $left bytes early")
                    channel.writeFully(buffer, 0, n)
                    left -= n
                    onProgress(length - left)
                }
            }
        }
    }

    public companion object {
        /** How long a clip part's socket may sit with nothing read or written. */
        public const val CLIP_PART_SOCKET_TIMEOUT_MS: Long = 60_000

        /** Copy buffer for clip parts and downloads. */
        private const val DOWNLOAD_BUFFER = 64 * 1024

        /** The hosted instance users are pointed to. */
        public const val DEFAULT_BASE_URL: String = "https://trackevolution.app"

        private const val API_PREFIX = "/api"

        /** The AI Coach's credential headers (NS-58). */
        public const val AI_PROVIDER_HEADER: String = "X-TE-AI-Provider"
        public const val AI_KEY_HEADER: String = "X-TE-AI-Key"

        /** The web's words for a stream that ended with neither `done` nor `error`. */
        public const val COACH_CUT_OFF: String = "the connection dropped before the reply finished"

        /** Sign-in lives outside the API surface, and outside the offline layer. */
        private const val AUTH_PREFIX = "/auth"

        /** Percent-encoding for a query value, without dragging in a URL builder. */
        private fun String.urlEncoded(): String =
            java.net.URLEncoder.encode(this, "UTF-8")

        /**
         * Tolerant of fields this build doesn't model. The server deploys ahead
         * of the Play rollout, so every build in users' hands will one day meet
         * a field added after it shipped — and a strict decoder turned #192's
         * `odometer` on `/garage` into a screen-wide error for every installed
         * release that predated it. An old client can't show a field it has no
         * model for, so dropping it is the only sensible reading.
         *
         * Drift is still an error, just in the right place: `GoldenContractTest`
         * decodes every golden with `Goldens.strict` (NS-05 item 7), so a field
         * the server adds and the models miss fails a test, not a user.
         */
        internal val responseJson: Json = Json {
            ignoreUnknownKeys = true
            isLenient = false
        }

        /**
         * Request bodies omit nulls, so a draft's untouched field is simply
         * absent — which is what the server's `?? null` / `"key" in body`
         * handling expects. Patches with a genuine three-state field carry their
         * own serializer (see `Drafts.kt`).
         */
        internal val requestJson: Json = Json {
            explicitNulls = false
            encodeDefaults = false
        }

        /** A never-changing status, for a client with no offline store. */
        private val noSync: StateFlow<OfflineStore.SyncStatus> =
            MutableStateFlow(OfflineStore.SyncStatus())

        /** Trailing slashes would double up when paths are appended. */
        private fun normalize(url: String): String = url.trimEnd('/')
    }
}
