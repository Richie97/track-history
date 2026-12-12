import Foundation

/// The cars the logbook names that the garage doesn't have — the Garage tab's
/// "Cars in your events" offer.
///
/// A port of `unmatchedCars` in `public/js/garage.js`, under the same name and
/// pinned by `contracts/logic/garage-unmatched.json`. An event's garage link is
/// set by the server from its free-text car, so events logged before their car
/// was added sit unlinked; adding the car by the name offered here is a plain
/// `POST /api/vehicles`, which claims every one of them server-side.
public extension Garage {
    /// The fields the offer reads. A protocol, as `LogbookEvent` is, so the
    /// fixture's partial rows and a real `Event` pass the same way.
    protocol UnmatchedCarEvent {
        var id: Int { get }
        var vehicleId: Int? { get }
        var car: String? { get }
        var startDate: String { get }
    }

    /// A garage car's name — all the offer needs to know of the garage.
    protocol NamedCar {
        var name: String { get }
    }

    struct UnmatchedCar: Hashable, Sendable, Decodable, Identifiable {
        /// Spelled as the group's latest event spells it.
        public let name: String
        /// How many unlinked events name it.
        public let events: Int
        public var id: String { name.lowercased() }
    }

    /// `unmatchedCars(events, vehicles)`: unlinked events grouped by trimmed,
    /// lower-cased car text (the server's matching rule), less the names the
    /// garage already has; most events first, then a code-unit name compare.
    static func unmatchedCars<E: UnmatchedCarEvent, V: NamedCar>(_ events: [E], _ vehicles: [V]) -> [UnmatchedCar] {
        let known = Set(vehicles.map { $0.name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() })
        // `eventOrder`: by date, then id, so the last spelling seen is the latest.
        let ascending = events.sorted { a, b in
            a.startDate == b.startDate ? a.id < b.id : a.startDate < b.startDate
        }
        var order: [String] = []
        var groups: [String: (name: String, events: Int)] = [:]
        for e in ascending where e.vehicleId == nil {
            let name = (e.car ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let key = name.lowercased()
            if name.isEmpty || known.contains(key) { continue }
            if groups[key] == nil { order.append(key) }
            groups[key] = (name, (groups[key]?.events ?? 0) + 1)
        }
        return order
            .map { UnmatchedCar(name: groups[$0]!.name, events: groups[$0]!.events) }
            .sorted { a, b in
                // JavaScript compares strings by UTF-16 code unit; so does this.
                a.events != b.events ? a.events > b.events : Array(a.name.utf16).lexicographicallyPrecedes(b.name.utf16)
            }
    }
}

extension Event: Garage.UnmatchedCarEvent {}
extension Vehicle: Garage.NamedCar {}
