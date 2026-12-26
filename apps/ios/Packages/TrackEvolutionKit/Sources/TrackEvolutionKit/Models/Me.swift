import Foundation

/// `GET /api/me` — the signed-in user plus their headline totals.
public struct Me: Codable, Hashable, Sendable {
    public var user: User
    public var totals: Totals
    /// The account's tier (NS-32). Optional so a cached response from a server
    /// that predates subscriptions still decodes; absent reads as free.
    public var entitlement: Entitlement?
}

public struct User: Codable, Hashable, Sendable, Identifiable {
    public var id: Int
    public var email: String
    public var name: String?
    /// Avatar URL from the identity provider.
    public var picture: String?
    /// The public share slug, when the user has claimed one.
    public var shareSlug: String?
    /// The user's own prep-checklist template, or nil when they haven't made one
    /// and `EventDates.DEFAULT_CHECKLIST` applies. Strings, not `ChecklistItem`s:
    /// a template is what a checklist starts *from*, so it carries no done flags.
    public var checklistTemplate: [String]?
    /// Whether the user appears on per-track community leaderboards. Optional
    /// so a cached response from an older server still decodes; absent means
    /// false.
    public var leaderboardOptIn: Bool?
    /// Whether the user's *ranked lap itself* — its racing line and telemetry —
    /// is open to other drivers ranked at the same track (NS-35). A second,
    /// separate consent stacked on ``leaderboardOptIn``, never implied by it.
    /// Optional for the same reason: an older cached response has no such key.
    public var leaderboardShareLaps: Bool?
    /// The unit system the user sees the logbook in (`PUT /api/me/units`).
    /// Display-only: the server stores and returns the same numbers either way —
    /// temperatures whole °F, channel speeds km/h, setup pressures psi, fuel
    /// gallons. The server always answers one of the two; optional here only so a
    /// `/me` cached before the field existed still decodes, with nil read as
    /// `.imperial` (what the app always showed) via `effectiveUnits`.
    public var units: UnitSystem?
    /// Best-lap video storage (NS-45): what counts against the quota, the
    /// quota, and how many coaches would see a new clip. Read by the import
    /// review's *Save best-lap video* row and Settings' storage line. Optional
    /// so a `/me` cached before the field still decodes.
    public var clips: ClipStorage?
    /// Publishing a best-lap video to YouTube (NS-46): whether the feature is
    /// on for this account, and the connection. Optional so a `/me` cached
    /// before the field still decodes — read as unavailable.
    public var youtube: YouTubeAccount?
    /// Coach comments (NS-52) waiting to be read, as a student and as a coach
    /// together. Optional so a `/me` cached before the field still decodes.
    public var commentsUnread: Int?
    /// Whether the *web's* map viewer has imagery (NS-53). Decoded because the
    /// server sends it; nothing on this platform reads it — the phone draws
    /// its own maps. Optional so a `/me` cached before the field still decodes.
    public var maps: MapsAvailability?
    /// Whether heart rate on laps is turned on (NS-63). Off, or absent from a
    /// `/me` cached before the field, means the app reads no health data and
    /// asks for none.
    public var heartRate: Bool?

    public enum CodingKeys: String, CodingKey {
        case id, email, name, picture
        case shareSlug = "share_slug"
        case checklistTemplate = "checklist_template"
        case leaderboardOptIn = "leaderboard_opt_in"
        case leaderboardShareLaps = "leaderboard_share_laps"
        case units
        case clips
        case youtube
        case commentsUnread = "comments_unread"
        case maps
        case heartRate = "heart_rate"
    }

    public var effectiveUnits: UnitSystem { units ?? .imperial }

    /// The list "Use my list" actually uses.
    public var effectiveChecklistTemplate: [String] {
        checklistTemplate ?? EventDates.DEFAULT_CHECKLIST
    }
}

/// `user.clips` on `GET /api/me` (NS-45).
public struct ClipStorage: Codable, Hashable, Sendable {
    public var usedBytes: Int
    public var quotaBytes: Int
    public var coachCount: Int

    public enum CodingKeys: String, CodingKey {
        case usedBytes = "used_bytes"
        case quotaBytes = "quota_bytes"
        case coachCount = "coach_count"
    }
}

/// Mirrors `UNIT_SYSTEMS` in `src/lib/validate.ts` and `public/js/units.js`.
public enum UnitSystem: String, Codable, Hashable, Sendable, CaseIterable {
    case imperial
    case metric
}

/// Headline counts shown on the dashboard and the public share page.
public struct Totals: Codable, Hashable, Sendable {
    public var events: Int
    public var trackDays: Int

    public enum CodingKeys: String, CodingKey {
        case events
        case trackDays = "track_days"
    }
}

/// `user.maps` on `GET /api/me` (NS-53).
public struct MapsAvailability: Codable, Hashable, Sendable {
    public var web: Bool

    public init(web: Bool) {
        self.web = web
    }
}
