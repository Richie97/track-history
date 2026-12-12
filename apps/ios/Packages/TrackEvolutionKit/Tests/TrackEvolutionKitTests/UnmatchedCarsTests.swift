import Foundation
import Testing

@testable import TrackEvolutionKit

/// The Garage tab's "Cars in your events" offer: the JS cases from
/// `test/unit/garage.test.js` (the `unmatchedCars` block) ported with the code,
/// plus agreement with `contracts/logic/garage-unmatched.json`.
struct UnmatchedCarsTests {
    struct Row: Garage.UnmatchedCarEvent, Decodable {
        var id: Int
        var car: String?
        var vehicleId: Int? = nil
        var startDate: String

        init(_ id: Int, _ car: String?, vehicleId: Int? = nil) {
            self.id = id
            self.car = car
            self.vehicleId = vehicleId
            self.startDate = String(format: "2026-06-%02d", id)
        }

        enum CodingKeys: String, CodingKey {
            case id, car
            case vehicleId = "vehicle_id"
            case startDate = "start_date"
        }
    }

    struct Car: Garage.NamedCar, Decodable {
        var name: String
    }

    @Test func groupsByTrimmedCaseInsensitiveCarSpelledAsTheLatestEvent() {
        let rows = Garage.unmatchedCars([Row(1, "miata"), Row(3, " Miata "), Row(2, "MIATA"), Row(4, "Civic")], [Car]())
        #expect(rows == [.init(name: "Miata", events: 3), .init(name: "Civic", events: 1)])
    }

    @Test func skipsLinkedEventsBlankCarsAndNamesTheGarageHas() {
        let rows = Garage.unmatchedCars(
            [Row(1, "Z06", vehicleId: 7), Row(2, nil), Row(3, "  "), Row(4, "gt3"), Row(5, "Civic")],
            [Car(name: "GT3 ")]
        )
        #expect(rows == [.init(name: "Civic", events: 1)])
    }

    @Test func ordersMostEventsFirstThenByName() {
        let rows = Garage.unmatchedCars([Row(1, "b"), Row(2, "a"), Row(3, "c"), Row(4, "c")], [Car]())
        #expect(rows.map(\.name) == ["c", "a", "b"])
    }

    @Test func isEmptyWithNoEvents() {
        #expect(Garage.unmatchedCars([Row](), [Car]()).isEmpty)
    }

    @Test func matchesTheJavaScriptImplementationOnTheSharedFixture() throws {
        struct Fixture: Decodable {
            struct Case: Decodable {
                let name: String
                let events: [Row]
                let vehicles: [Car]
                let expected: [Garage.UnmatchedCar]
            }
            let cases: [Case]
        }
        let data = try Data(contentsOf: RepoRoot.path("contracts/logic/garage-unmatched.json"))
        let fixture = try JSONDecoder().decode(Fixture.self, from: data)
        for c in fixture.cases {
            #expect(Garage.unmatchedCars(c.events, c.vehicles) == c.expected, Comment(rawValue: c.name))
        }
        #expect(fixture.cases.count >= 3)
    }
}
