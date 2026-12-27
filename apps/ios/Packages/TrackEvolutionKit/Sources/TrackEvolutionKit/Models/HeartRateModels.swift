import Foundation

/// Heart rate on laps (NS-63): the shapes `src/routes/heartRate.ts` takes and
/// answers. Only the driver ever reads them, and only live: nothing here goes
/// through the offline cache or its write queue.

/// One reading: seconds into the lap, and a bpm. `[42.5, 163]` on the wire. No
/// time of day, which stays on the phone.
public struct HeartReading: Codable, Hashable, Sendable {
    public var s: Double
    public var bpm: Int

    public init(s: Double, bpm: Int) {
        self.s = s
        self.bpm = bpm
    }

    public init(from decoder: Decoder) throws {
        var row = try decoder.unkeyedContainer()
        s = try row.decode(Double.self)
        bpm = try row.decode(Int.self)
    }

    public func encode(to encoder: Encoder) throws {
        var row = encoder.unkeyedContainer()
        try row.encode(s)
        try row.encode(bpm)
    }
}

/// The body of `PUT /api/sessions/:id/heart-rate`, as
/// ``HeartRate/sessionHeartRate(_:_:)`` builds it.
public struct SessionHeartRate: Codable, Hashable, Sendable {
    public struct Lap: Codable, Hashable, Sendable {
        /// The lap's place in the saved list, and its time: the server matches
        /// on both.
        public var lapNum: Int
        public var timeMs: Int
        public var readings: [HeartReading]

        public init(lapNum: Int, timeMs: Int, readings: [HeartReading]) {
            self.lapNum = lapNum
            self.timeMs = timeMs
            self.readings = readings
        }

        public enum CodingKeys: String, CodingKey {
            case lapNum = "lap_num"
            case timeMs = "time_ms"
            case readings
        }
    }

    public var source: String
    public var laps: [Lap]
    /// True once this session has been sent before: the server then answers 409
    /// rather than bring back readings the driver has since deleted.
    public var again: Bool?
    /// Minutes the driver moved an import's clock by. Nil for a recording, whose
    /// clock is the phone's.
    public var clockShiftMin: Int?

    public init(source: String, laps: [Lap], again: Bool? = nil, clockShiftMin: Int? = nil) {
        self.source = source
        self.laps = laps
        self.again = again
        self.clockShiftMin = clockShiftMin
    }

    public enum CodingKeys: String, CodingKey {
        case source, laps, again
        case clockShiftMin = "clock_shift_min"
    }
}

/// `PUT /api/sessions/:id/heart-rate`'s answer: how many laps matched.
public struct HeartRateStored: Codable, Hashable, Sendable {
    public var ok: Bool
    public var laps: Int
}

/// `GET /api/events/:id/heart-rate` (Pro): the laps that have readings.
public struct EventHeartRate: Codable, Hashable, Sendable {
    public struct Lap: Codable, Hashable, Sendable {
        public var lapId: Int
        public var source: String
        public var avg: Int
        public var max: Int
        public var readings: [HeartReading]

        public init(lapId: Int, source: String, avg: Int, max: Int, readings: [HeartReading]) {
            self.lapId = lapId
            self.source = source
            self.avg = avg
            self.max = max
            self.readings = readings
        }

        public enum CodingKeys: String, CodingKey {
            case lapId = "lap_id"
            case source, avg, max, readings
        }
    }

    public var laps: [Lap]

    public init(laps: [Lap]) {
        self.laps = laps
    }
}

/// `GET /api/me/heart-rate`: what Settings shows.
public struct HeartRateSettings: Codable, Hashable, Sendable {
    /// The latest session with a reading, and what it came from.
    public struct Last: Codable, Hashable, Sendable {
        public var eventId: Int
        public var sessionId: Int
        public var sessionLabel: String?
        public var trackName: String
        public var startDate: String
        public var source: String

        public enum CodingKeys: String, CodingKey {
            case eventId = "event_id"
            case sessionId = "session_id"
            case sessionLabel = "session_label"
            case trackName = "track_name"
            case startDate = "start_date"
            case source
        }
    }

    public var on: Bool
    public var last: Last?
}
