import Foundation
import Testing

@testable import TrackEvolutionKit

/// The track page's Corners card (NS-59): what `CornerTrendCard` says for the
/// `track-corners` golden, in both unit systems. The golden is three events in
/// one car — dry, wet, dry — with one more left out for its length, and two
/// corners, the second of which the wet lap does not cover.
struct CornerTrendCardTests {
    private var golden: CornerTrends {
        get throws { try Goldens.decode(CornerTrends.self, "track-corners") }
    }

    private let enUS = Locale(identifier: "en_US")

    @Test func aRowReadsItsFirstAndLatestDryVisitInTheAccountsUnits() throws {
        let trends = try golden
        let imperial = CornerTrendCard.rows(trends, .imperial)
        #expect(imperial.map(\.label) == ["T1", "T2"])
        #expect(imperial.map(\.speed) == ["49 → 54 mph", "60 → 59 mph"])
        #expect(imperial.map(\.time) == ["13.82 → 12.86 s", "12.12 → 12.15 s"])
        #expect(imperial.map(\.verdict) == ["best", "+0.04 s"])
        #expect(imperial.map(\.isBest) == [true, false])
        // The wet visit (15.692 s through T1) is in neither the pair nor the line.
        #expect(imperial.map(\.trend) == [[13817, 12863], [12117, 12153]])

        let metric = CornerTrendCard.rows(trends, .metric)
        #expect(metric.map(\.speed) == ["79 → 87 km/h", "97 → 95 km/h"])
        // Time has one unit.
        #expect(metric.map(\.time) == imperial.map(\.time))
        #expect(metric.map(\.verdict) == imperial.map(\.verdict))
    }

    @Test func theHeadlineNamesTheServersTwoCorners() throws {
        let headline = CornerTrendCard.headline(try golden, locale: enUS)
        #expect(headline.gained == "T1 −0.95 s since Feb 2026")
        #expect(headline.left == "T2 +0.04 s off your own best")
    }

    @Test func aHeadlineTheServerLeftNullSaysNothing() throws {
        var trends = try golden
        trends.headline = .init(mostGained: nil, mostLeft: nil)
        #expect(CornerTrendCard.headline(trends, locale: enUS) == CornerTrendCard.Headline(gained: nil, left: nil))
    }

    @Test func anOpenedRowListsEveryEventAndMarksTheWetOne() throws {
        let trends = try golden
        let first = CornerTrendCard.visits(trends.corners[0], trends, .imperial)
        #expect(first.map(\.conditions) == [nil, "Wet", nil])
        #expect(first.map(\.speed) == ["49 mph", "42 mph", "54 mph"])
        #expect(first.map(\.time) == ["13.82 s", "15.69 s", "12.86 s"])
        #expect(first.map(\.isBest) == [false, false, true])
        #expect(CornerTrendCard.visits(trends.corners[0], trends, .metric).map(\.speed)
            == ["79 km/h", "67 km/h", "87 km/h"])

        // The wet lap does not cover T2: a dash, not a zero.
        let second = CornerTrendCard.visits(trends.corners[1], trends, .imperial)
        #expect(second.map(\.speed) == ["60 mph", "—", "59 mph"])
        #expect(second.map(\.time) == ["12.12 s", "—", "12.15 s"])
        #expect(second.map(\.isBest) == [true, false, false])
    }

    @Test func theCompareIsTheLatestDryVisitAgainstTheBestOrTheFirst() throws {
        let trends = try golden
        // T1's latest visit is its best, so it is compared with the first —
        // the pair its gain is measured between.
        let first = try #require(CornerTrendCard.comparePick(trends.corners[0], trends))
        #expect(first.latest == 2)
        #expect(first.against == 0)
        // T2's best is the first visit.
        let second = try #require(CornerTrendCard.comparePick(trends.corners[1], trends))
        #expect(second.latest == 2)
        #expect(second.against == 0)
        #expect(second.a == trends.events[2].lapId)
        #expect(second.b == trends.events[0].lapId)
    }

    @Test func aWetLatestEventIsNeverTheLatestVisit() throws {
        var trends = try golden
        // Dry, dry, wet: the row and the compare stop at the second event.
        trends.events[1].conditions = "dry"
        trends.events[2].conditions = "wet"
        let row = try #require(CornerTrendCard.rows(trends, .imperial).first)
        #expect(row.time == "13.82 → 15.69 s")
        #expect(CornerTrendCard.comparePick(trends.corners[0], trends)?.latest == 1)
        #expect(CornerTrendCard.visits(trends.corners[0], trends, .imperial).map(\.conditions) == [nil, nil, "Wet"])
    }

    @Test func oneDryVisitIsAFigureWithoutAPairOrACompare() throws {
        var trends = try golden
        trends.events[0].conditions = "damp"
        trends.corners[0].leftMs = nil
        trends.corners[0].gainedMs = nil
        let row = try #require(CornerTrendCard.rows(trends, .imperial).first)
        #expect(row.speed == "54 mph")
        #expect(row.time == "12.86 s")
        #expect(row.verdict == "—")
        #expect(!row.isBest)
        #expect(CornerTrendCard.comparePick(trends.corners[0], trends) == nil)
    }

    @Test func aCornerWithNoDryVisitFallsBackToEveryVisitAndHasNoVerdict() throws {
        var trends = try golden
        for i in trends.events.indices { trends.events[i].conditions = "wet" }
        trends.corners[0].leftMs = nil
        trends.corners[0].gainedMs = nil
        let row = try #require(CornerTrendCard.rows(trends, .imperial).first)
        #expect(row.time == "13.82 → 12.86 s")
        #expect(row.trend == [13817, 15692, 12863])
        #expect(row.verdict == "—")
        #expect(CornerTrendCard.comparePick(trends.corners[0], trends) == nil)
    }

    @Test func theFooterCountsTheEventsAndSaysWhyOneWasLeftOut() throws {
        var trends = try golden
        #expect(CornerTrendCard.footer(trends) == "3 events · 1 left out (lap length didn't match)")

        trends.excluded.append(.init(eventId: 9, startDate: "2026-05-01", reason: "no_direction"))
        trends.excluded.append(.init(eventId: 10, startDate: "2026-05-02", reason: "length"))
        trends.excluded.append(.init(eventId: 11, startDate: "2026-05-03", reason: "something_new"))
        #expect(CornerTrendCard.footer(trends)
            == "3 events · 4 left out (lap length didn't match; no steering or yaw data; couldn't be lined up)")

        trends.excluded = []
        #expect(CornerTrendCard.footer(trends) == "3 events")
    }

    @Test func underTwoUsableEventsTheCardSaysWhatIsMissing() throws {
        var trends = try golden
        trends.corners = []
        trends.events = Array(trends.events.prefix(1))
        #expect(CornerTrendCard.emptyText(trends)
            == "Only one event here has telemetry that can be used. A trend needs one more: "
            + "import or record a session at another event. 1 was left out (lap length didn't match).")
        trends.events = []
        trends.excluded = []
        trends.vehicles.append(.init(vehicleId: nil, name: nil, events: 1))
        #expect(CornerTrendCard.emptyText(trends)
            == "No event here in this car has telemetry that can be used. A trend needs two: "
            + "import or record a session at another event in the same car.")
        trends.vehicles = []
        #expect(CornerTrendCard.emptyText(trends)
            == "Corner trends compare your events here with each other. No event at this track has "
            + "telemetry yet — import or record a session at two of them.")
    }

    @Test func aCornerIsCutOutOfTheRacingLineByDistance() throws {
        let trends = try golden
        let line = try #require(trends.line)
        // T1 is 160–340 m; the line has points at 107, 215, 322 and 429 m.
        let mark = CornerTrendCard.cornerLine(line, startM: 160, endM: 340)
        #expect(mark.count == 4)
        #expect(mark[1] == line.points[2])
        #expect(mark[2] == line.points[3])
        // 160 m is 53/108 of the way from the point at 107 m to the one at 215 m.
        #expect(abs(mark[0][0] - 135.66) < 0.05)
        #expect(abs(mark[0][1] - 69.11) < 0.05)
        // 340 m is 18/107 of the way from 322 m to 429 m.
        #expect(abs(mark[3][0] - 178.70) < 0.05)
        #expect(abs(mark[3][1] - 231.00) < 0.05)

        // A corner past the end of the line is not drawn; one that overruns it is clipped.
        #expect(CornerTrendCard.cornerLine(line, startM: 1200, endM: 1300).isEmpty)
        #expect(CornerTrendCard.cornerLine(line, startM: 1100, endM: 1300).last == line.points.last)
    }

    @Test func theCardReadsOutAsOneSentencePerLine() throws {
        let spoken = CornerTrendCard.spoken(try golden, .imperial, locale: enUS)
        #expect(spoken
            == "Most gained: T1 −0.95 s since Feb 2026. Most left: T2 +0.04 s off your own best. "
            + "T1: minimum speed 49 to 54 mph, time 13.82 to 12.86 s, best. "
            + "T2: minimum speed 60 to 59 mph, time 12.12 to 12.15 s, +0.04 s. "
            + "3 events · 1 left out (lap length didn't match)")
    }

    @Test func theCarPickerNamesTheUnlinkedGroupAndAsksForIt() {
        let linked = CornerTrends.TrendVehicle(vehicleId: 2, name: "2024 Corvette", events: 5)
        let unlinked = CornerTrends.TrendVehicle(vehicleId: nil, name: nil, events: 2)
        #expect(CornerTrendCard.carName(linked) == "2024 Corvette")
        #expect(CornerTrendCard.carName(unlinked) == "No car linked")
        #expect(CornerTrends.VehicleChoice(linked) == .vehicle(2))
        #expect(CornerTrends.VehicleChoice(unlinked) == .unlinked)
        #expect(CornerTrends.VehicleChoice.latest.queryValue == nil)
        #expect(CornerTrends.VehicleChoice.unlinked.queryValue == "none")
        #expect(CornerTrends.VehicleChoice.vehicle(2).queryValue == "2")
    }
}
