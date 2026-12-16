import Foundation

/// One item of an event's prep checklist.
public struct ChecklistItem: Codable, Hashable, Sendable {
    public var text: String
    public var done: Bool

    public init(text: String, done: Bool) {
        self.text = text
        self.done = done
    }
}

/// Track conditions for an event. Mirrors `CONDITIONS` in `src/lib/validate.ts`.
///
/// Deliberately a `RawRepresentable` struct rather than a Swift `enum`: a value
/// the server adds later must not fail the decode of a whole event on an app
/// that predates it. Use `Conditions.all` to drive a picker.
public struct Conditions: RawRepresentable, Codable, Hashable, Sendable {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }

    public static let dry = Conditions(rawValue: "dry")
    public static let damp = Conditions(rawValue: "damp")
    public static let wet = Conditions(rawValue: "wet")
    public static let mixed = Conditions(rawValue: "mixed")

    public static let all: [Conditions] = [.dry, .damp, .wet, .mixed]
}

/// A track day. The canonical shape is `ComputedEvent` in `src/lib/stats.ts`
/// (`eventSelect` in `src/db.ts` for the columns).
///
/// Optionality here is load-bearing and mirrors `withComputed`:
/// - `bestMs` is nil when the event has neither a manual best nor any laps.
/// - `consistency` is nil below 3 laps — **not** zero.
/// - `hours` is never nil; the server already rounded it to 1dp.
/// - `checklist` is nil when absent *or* malformed (`parseChecklist` degrades
///   rather than throwing).
/// `lap_avg`/`lap_avg_sq` are stripped by `withComputed` and so are absent here.
public struct Event: Codable, Hashable, Sendable, Identifiable {
    public var id: Int
    public var trackId: Int
    public var trackName: String
    /// ISO `yyyy-mm-dd`, the format every date column stores.
    public var startDate: String
    /// Track days, **fractional**: the column is `days REAL` and the web form's
    /// input steps by 0.5, so a half-day event is 0.5 and a Saturday-plus-Sunday-
    /// morning weekend is 1.5. Modelling this as `Int` fails the decode of the
    /// entire events list for anyone who has ever logged one.
    public var days: Double
    public var club: String?
    public var runGroup: String?
    public var car: String?
    public var vehicleId: Int?
    public var notes: String?
    public var conditions: Conditions?
    /// Ambient temperature in °F — a whole number (`isValidTemp`).
    public var tempF: Int?
    public var checklist: [ChecklistItem]?
    /// Manually entered best lap, independent of logged laps.
    public var bestTimeMs: Int?
    /// Manual override of the on-track hours estimate.
    public var trackHours: Double?
    /// What the day cost (#147): four optional line items in integer cents
    /// (migration 0025). Nil means "not entered", never free. Decoded and
    /// carried through the offline patches so a phone edit never drops them;
    /// entering and rolling them up is web-only for now (see
    /// `docs/specs/native/README.md`).
    public var costEntryCents: Int?
    public var costFuelCents: Int?
    public var costTravelCents: Int?
    public var costMiscCents: Int?
    public var updatedAt: Int
    /// Session conditions (#191), derived from the sessions' channel meta by
    /// migration 0020's triggers: the coolest and hottest ambient any session
    /// of this event recorded (°C, equal when there is one), and the largest
    /// elevation range seen at it (m). Nil when nothing was imported — the
    /// manual ``tempF`` is the fallback, and `SessionConditions.eventAmbient`
    /// is where the two reconcile.
    public var ambientLoC: Double?
    public var ambientHiC: Double?
    public var elevationM: Double?
    public var lapBestMs: Int?
    public var lapCount: Int
    public var sessionCount: Int
    /// `min(bestTimeMs, lapBestMs)` — the number the UI shows as *the* best.
    public var bestMs: Int?
    /// Coefficient of variation of lap times; nil below 3 laps.
    public var consistency: Double?
    /// On-track hours: the override, else the logged lap time with 3+ laps, else `days × 1h15m`.
    public var hours: Double
    /// The sum of the entered cost line items; nil — not zero — when none was
    /// entered (`eventCostCents` in `src/lib/costs.ts`).
    public var costCents: Int?

    public enum CodingKeys: String, CodingKey {
        case id
        case trackId = "track_id"
        case trackName = "track_name"
        case startDate = "start_date"
        case days
        case club
        case runGroup = "run_group"
        case car
        case vehicleId = "vehicle_id"
        case notes
        case conditions
        case tempF = "temp_f"
        case checklist
        case bestTimeMs = "best_time_ms"
        case trackHours = "track_hours"
        case costEntryCents = "cost_entry_cents"
        case costFuelCents = "cost_fuel_cents"
        case costTravelCents = "cost_travel_cents"
        case costMiscCents = "cost_misc_cents"
        case updatedAt = "updated_at"
        case ambientLoC = "ambient_lo_c"
        case ambientHiC = "ambient_hi_c"
        case elevationM = "elevation_m"
        case lapBestMs = "lap_best_ms"
        case lapCount = "lap_count"
        case sessionCount = "session_count"
        case bestMs = "best_ms"
        case consistency
        case hours
        case costCents = "cost_cents"
    }
}

/// `GET /api/events/:id` — an event plus its sessions and per-day setup sheets.
///
/// The event fields are decoded by `Event` from the same container, so the two
/// can never drift apart.
public struct EventDetail: Codable, Hashable, Sendable, Identifiable {
    public var event: Event
    public var sessions: [Session]
    public var setups: [Setup]
    /// The car baseline the days were resolved against (NS-61), or nil — no
    /// garage car, none dated on or before the event, or a coach's view.
    public var setupBaseline: VehicleSetup?

    public var id: Int { event.id }

    public init(event: Event, sessions: [Session], setups: [Setup], setupBaseline: VehicleSetup? = nil) {
        self.event = event
        self.sessions = sessions
        self.setups = setups
        self.setupBaseline = setupBaseline
    }

    public enum CodingKeys: String, CodingKey {
        case sessions, setups
        case setupBaseline = "setup_baseline"
    }

    public init(from decoder: any Decoder) throws {
        event = try Event(from: decoder)
        let c = try decoder.container(keyedBy: CodingKeys.self)
        sessions = try c.decode([Session].self, forKey: .sessions)
        setups = try c.decode([Setup].self, forKey: .setups)
        setupBaseline = try c.decodeIfPresent(VehicleSetup.self, forKey: .setupBaseline)
    }

    public func encode(to encoder: any Encoder) throws {
        try event.encode(to: encoder)
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(sessions, forKey: .sessions)
        try c.encode(setups, forKey: .setups)
        try c.encode(setupBaseline, forKey: .setupBaseline)
    }
}
