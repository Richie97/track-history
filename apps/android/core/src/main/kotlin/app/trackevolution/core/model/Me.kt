package app.trackevolution.core.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** `GET /api/me` — the signed-in user plus their headline totals. */
@Serializable
public data class Me(
    val user: User,
    val totals: Totals,
    /**
     * The account's tier (NS-32). Defaults to free so a cached response from a
     * server that predates subscriptions still decodes.
     */
    val entitlement: Entitlement = Entitlement.FREE,
)

@Serializable
public data class User(
    val id: Int,
    val email: String,
    val name: String? = null,
    /** Avatar URL from the identity provider. */
    val picture: String? = null,
    /** The public share slug, when the user has claimed one. */
    @SerialName("share_slug") val shareSlug: String? = null,
    /**
     * The user's own prep-checklist template, or null when they haven't made one
     * and the client's built-in default applies. Strings, not [ChecklistItem]s:
     * a template is what a checklist starts *from*, so it carries no done flags.
     */
    @SerialName("checklist_template") val checklistTemplate: List<String>? = null,
    /**
     * Whether the user appears on per-track community leaderboards. Defaults to
     * false so a cached response from an older server still decodes.
     */
    @SerialName("leaderboard_opt_in") val leaderboardOptIn: Boolean = false,
    /**
     * Whether the user's *ranked lap itself* — its racing line and telemetry —
     * is open to other drivers ranked at the same track (NS-35). A second,
     * separate consent stacked on [leaderboardOptIn], never implied by it.
     * Defaulted for the same reason: an older cached response has no such key.
     */
    @SerialName("leaderboard_share_laps") val leaderboardShareLaps: Boolean = false,
    /**
     * The unit system the user sees the logbook in (`PUT /api/me/units`).
     * Display-only: the server stores and returns the same numbers either way —
     * temperatures whole °F, channel speeds km/h, setup pressures psi, fuel
     * gallons. The server always answers one of the two; nullable here only so a
     * `/me` cached before the field existed still decodes, with null read as
     * [UnitSystem.IMPERIAL] (what the app always showed) via [effectiveUnits].
     */
    val units: UnitSystem? = null,
    /**
     * Best-lap video storage (NS-45): what counts against the quota, the quota,
     * and how many coaches would see a new clip. Read by the import review's
     * *Save best-lap video* row and Settings' storage line. Nullable so a `/me`
     * cached before the field still decodes.
     */
    val clips: ClipStorage? = null,
    /**
     * Publishing a best-lap video to YouTube (NS-46): whether the feature is on
     * for this account, and the connection. Nullable so a `/me` cached before
     * the field still decodes — read as unavailable.
     */
    val youtube: YouTubeAccount? = null,
    /**
     * Coach comments (NS-52) waiting to be read, as a student and as a coach
     * together. Defaulted so a `/me` cached before the field still decodes.
     */
    @SerialName("comments_unread") val commentsUnread: Int = 0,
    /**
     * Whether the *web's* map viewer has imagery (NS-53). Decoded because the
     * server sends it; nothing on this platform reads it — the phone draws
     * its own maps. Nullable so a `/me` cached before the field still decodes.
     */
    val maps: MapsAvailability? = null,
    /**
     * Whether heart rate on laps is turned on (NS-63). Off, or absent from a
     * `/me` cached before the field, means the app reads no health data and asks
     * for none.
     */
    @SerialName("heart_rate") val heartRate: Boolean = false,
) {
    val effectiveUnits: UnitSystem get() = units ?: UnitSystem.IMPERIAL
}

/** `user.maps` on `GET /api/me` (NS-53). */
@Serializable
public data class MapsAvailability(val web: Boolean)

/** `user.clips` on `GET /api/me` (NS-45). Bytes are `Long`: the quota is 20 GiB. */
@Serializable
public data class ClipStorage(
    @SerialName("used_bytes") val usedBytes: Long,
    @SerialName("quota_bytes") val quotaBytes: Long,
    @SerialName("coach_count") val coachCount: Int,
)

/** Mirrors `UNIT_SYSTEMS` in `src/lib/validate.ts` and `public/js/units.js`. */
@Serializable
public enum class UnitSystem {
    @SerialName("imperial") IMPERIAL,
    @SerialName("metric") METRIC,
}

/** Headline counts shown on the dashboard and the public share page. */
@Serializable
public data class Totals(
    val events: Int,
    @SerialName("track_days") val trackDays: Int,
)
