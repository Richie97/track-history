import Foundation

/// Corner trends across events (NS-59): `GET /api/tracks/:id/corners`. One lap
/// per telemetry event at a track for one car, cut into one corner list, with
/// each corner's minimum speed and time on every visit — computed by the
/// server on read (`public/js/corner-trends.js`), so there is no port of the
/// analysis here, only this shape. Stored units throughout (km/h, metres,
/// milliseconds); convert at render. Pro: a free account gets a 402, and
/// `Entitlement.canViewCornerTrends` decides whether to call at all.
///
/// Decoded against the `track-corners` golden. The track page's Corners card
/// draws it, through `CornerTrendCard`.
public struct CornerTrends: Codable, Hashable, Sendable {
    public var trackId: Int
    /// The car this trend is for; nil is the "no car linked" group.
    public var vehicleId: Int?
    /// Every car with a telemetry event here, most recent visit first.
    public var vehicles: [TrendVehicle]
    /// The reference lap's grid spacing and driven length; nil with no usable event.
    public var stepM: Double?
    public var lengthM: Double?
    /// The events in the trend, oldest first. Each corner's `visits` is in this order.
    public var events: [TrendEvent]
    public var excluded: [Excluded]
    /// Empty under two usable events: the card's empty state.
    public var corners: [Corner]
    public var headline: Headline
    /// The reference lap's racing line, with each point's distance on the
    /// corners' axis; nil when its session stored none.
    public var line: Line?

    public enum CodingKeys: String, CodingKey {
        case vehicles, events, excluded, corners, headline, line
        case trackId = "track_id"
        case vehicleId = "vehicle_id"
        case stepM = "step_m"
        case lengthM = "length_m"
    }

    public struct TrendVehicle: Codable, Hashable, Sendable {
        public var vehicleId: Int?
        /// nil for the "no car linked" group.
        public var name: String?
        /// How many events with telemetry this car has at the track.
        public var events: Int

        public enum CodingKeys: String, CodingKey {
            case name, events
            case vehicleId = "vehicle_id"
        }
    }

    /// One event's place in the trend: the event and the lap that stands for
    /// it, its fastest with telemetry.
    public struct TrendEvent: Codable, Hashable, Sendable, Identifiable {
        public var eventId: Int
        /// ISO `YYYY-MM-DD`.
        public var startDate: String
        /// nil and "dry" are dry; anything else is marked and stays out of the figures.
        public var conditions: String?
        public var tempF: Double?
        public var sessionId: Int
        public var lapId: Int
        public var timeMs: Int

        public enum CodingKeys: String, CodingKey {
            case conditions
            case eventId = "event_id"
            case startDate = "start_date"
            case tempF = "temp_f"
            case sessionId = "session_id"
            case lapId = "lap_id"
            case timeMs = "time_ms"
        }

        public var id: Int { eventId }
    }

    /// An event left out, and why: `length`, `no_direction`, `alignment` or
    /// `no_data`. A string, so a reason added later still decodes.
    public struct Excluded: Codable, Hashable, Sendable, Identifiable {
        public var eventId: Int
        public var startDate: String
        public var reason: String

        public enum CodingKeys: String, CodingKey {
            case reason
            case eventId = "event_id"
            case startDate = "start_date"
        }

        public var id: Int { eventId }
    }

    /// One corner. `n` is this view's own number for this track and car, not
    /// the circuit's and not necessarily a session's.
    public struct Corner: Codable, Hashable, Sendable, Identifiable {
        public var n: Int
        public var startM: Double
        public var endM: Double
        public var peakG: Double
        /// One per entry of `events`, same order; nil where that lap does not
        /// cover the corner.
        public var visits: [Visit?]
        /// Over dry events only; nil without one.
        public var bestTimeMs: Int?
        public var bestEventId: Int?
        /// First dry visit − latest dry visit (positive: time found), and
        /// latest dry visit − best (positive: time already shown). nil with
        /// fewer than two dry visits.
        public var gainedMs: Int?
        public var leftMs: Int?

        public enum CodingKeys: String, CodingKey {
            case n, visits
            case startM = "start_m"
            case endM = "end_m"
            case peakG = "peak_g"
            case bestTimeMs = "best_time_ms"
            case bestEventId = "best_event_id"
            case gainedMs = "gained_ms"
            case leftMs = "left_ms"
        }

        public var id: Int { n }
    }

    public struct Visit: Codable, Hashable, Sendable {
        public var minSpeedKph: Double
        public var timeMs: Int

        public enum CodingKeys: String, CodingKey {
            case minSpeedKph = "min_speed_kph"
            case timeMs = "time_ms"
        }
    }

    /// Which car's trend to ask for: `?vehicle_id=` on the route.
    public enum VehicleChoice: Hashable, Sendable {
        /// The server's default: the car of the most recent usable event.
        case latest
        /// The "no car linked" group.
        case unlinked
        case vehicle(Int)

        /// The query's value; nil sends no `vehicle_id` at all.
        public var queryValue: String? {
            switch self {
            case .latest: nil
            case .unlinked: "none"
            case .vehicle(let id): String(id)
            }
        }

        /// The choice that asks for a group the response listed.
        public init(_ vehicle: TrendVehicle) {
            self = vehicle.vehicleId.map(VehicleChoice.vehicle) ?? .unlinked
        }
    }

    /// Corner numbers, each nil when no corner has a positive figure.
    public struct Headline: Codable, Hashable, Sendable {
        public var mostGained: Int?
        public var mostLeft: Int?

        public enum CodingKeys: String, CodingKey {
            case mostGained = "most_gained"
            case mostLeft = "most_left"
        }
    }

    /// `points` are `[x, y]` in the session trace's local metres;
    /// `distanceM[i]` is how far along the lap `points[i]` is.
    public struct Line: Codable, Hashable, Sendable {
        public var points: [[Double]]
        public var distanceM: [Double]

        public enum CodingKeys: String, CodingKey {
            case points
            case distanceM = "distance_m"
        }
    }
}
