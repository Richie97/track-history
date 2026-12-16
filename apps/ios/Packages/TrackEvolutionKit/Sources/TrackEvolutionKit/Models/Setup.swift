import Foundation

/// A per-event-day setup sheet. Mirrors `SetupSheet` / `sanitizeSetup` in
/// `src/lib/validate.ts` field for field — every field optional, because
/// applicability varies by car.
///
/// The phones write sheets since NS-40, so **every key the server accepts must
/// be here**: a key this model lacks is dropped on decode and erased on the
/// next save. The golden `event-detail` carries a sheet with every key, and
/// `OfflinePatchTests` round-trips it.
public struct SetupSheet: Codable, Hashable, Sendable {
    /// Tire pressures, psi.
    public var tpCold: CornerValues?
    public var tpHot: CornerValues?
    /// Degrees.
    public var camber: AxleValues?
    /// The user's unit (degrees or inches).
    public var toe: AxleValues?
    public var caster: AxleValues?
    /// Damper clicks.
    public var rebound: AxleValues?
    public var compression: AxleValues?
    /// Bar position / hole.
    public var sway: AxleValues?
    /// Gallons at session start.
    public var fuel: Double?
    /// `parts.id` references — which consumables were on the car: a full set of
    /// tires, or a front / rear pair (`tires_front` / `tires_rear` parts).
    public var tiresId: Int?
    public var tiresFId: Int?
    public var tiresRId: Int?
    public var padsFId: Int?
    public var padsRId: Int?
    public var notes: String?

    public enum CodingKeys: String, CodingKey {
        case camber, toe, caster, rebound, compression, sway, fuel, notes
        case tpCold = "tp_cold"
        case tpHot = "tp_hot"
        case tiresId = "tires_id"
        case tiresFId = "tires_f_id"
        case tiresRId = "tires_r_id"
        case padsFId = "pads_f_id"
        case padsRId = "pads_r_id"
    }

    public init() {}
}

/// Per-corner values: front-left, front-right, rear-left, rear-right.
public struct CornerValues: Codable, Hashable, Sendable {
    public var fl: Double?
    public var fr: Double?
    public var rl: Double?
    public var rr: Double?

    public init(fl: Double? = nil, fr: Double? = nil, rl: Double? = nil, rr: Double? = nil) {
        self.fl = fl
        self.fr = fr
        self.rl = rl
        self.rr = rr
    }
}

/// Per-axle values: front, rear.
public struct AxleValues: Codable, Hashable, Sendable {
    public var f: Double?
    public var r: Double?

    public init(f: Double? = nil, r: Double? = nil) {
        self.f = f
        self.r = r
    }
}

/// One day's setup sheet as returned inside an event's detail. Since NS-61 it
/// arrives resolved: the car's baseline on the event's date with the day's own
/// changes laid on it.
public struct Setup: Codable, Hashable, Sendable, Identifiable {
    /// 1-based day within the event.
    public var day: Int
    public var data: SetupSheet
    /// True when the day has no sheet of its own and only inherits (NS-61).
    /// Absent from a body cached before the server sent it, which reads false.
    public var inherited: Bool

    public var id: Int { day }

    public init(day: Int, data: SetupSheet, inherited: Bool = false) {
        self.day = day
        self.data = data
        self.inherited = inherited
    }

    public enum CodingKeys: String, CodingKey {
        case day, data, inherited
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        day = try c.decode(Int.self, forKey: .day)
        data = try c.decode(SetupSheet.self, forKey: .data)
        inherited = try c.decodeIfPresent(Bool.self, forKey: .inherited) ?? false
    }
}

/// A car's dated baseline setup (NS-61): one entry of `GarageVehicle.setups`,
/// and an event detail's `setup_baseline` — the entry its days were resolved
/// against. `data` holds only what lives on a car (`BASELINE_KEYS` in
/// `src/lib/setups.ts`): cold pressures, alignment, dampers, sway bars.
public struct VehicleSetup: Codable, Hashable, Sendable, Identifiable {
    /// ISO `yyyy-mm-dd`; applies to events starting on or after it.
    public var effectiveOn: String
    public var note: String?
    public var data: SetupSheet

    public var id: String { effectiveOn }

    public init(effectiveOn: String, note: String? = nil, data: SetupSheet) {
        self.effectiveOn = effectiveOn
        self.note = note
        self.data = data
    }

    public enum CodingKeys: String, CodingKey {
        case note, data
        case effectiveOn = "effective_on"
    }
}

/// `GET /api/events/:id/setups/prefill` — the copy-forward prefill for a blank
/// setup form. `data` is nil when there is nothing to copy forward.
public struct SetupPrefill: Codable, Hashable, Sendable {
    public var data: SetupSheet?
}
