import TrackEvolutionKit
import XCTest

@testable import TrackEvolution

/// The sample logbook's app half (NS-64): how its pages link, how you leave it,
/// and that nothing in it asks for a coach's comments.
@MainActor
final class SampleLogbookTests: XCTestCase {
    private let sample = LogbookOwner.sample

    func testItsLinksStayInsideIt() {
        XCTAssertEqual(sample.link(.event(5)), .sample(page: .event(5)))
        XCTAssertEqual(sample.link(.track(2)), .sample(page: .track(2)))
        XCTAssertEqual(sample.link(.vehicle(1)), .sample(page: .vehicle(1)))
        XCTAssertEqual(
            sample.link(.lap(eventId: 5, sessionId: 6, lapId: 8)),
            .sample(page: .lap(eventId: 5, sessionId: 6, lapId: 8))
        )
        XCTAssertEqual(
            sample.link(.sessionCompare(eventId: 5, sessionId: 6, lapId: nil)),
            .sample(page: .sessionCompare(eventId: 5, sessionId: 6, lapId: nil))
        )
        XCTAssertEqual(sample.link(.sample(page: .event(5))), .sample(page: .event(5)))
    }

    /// No comments, no map and nothing that writes: each lands on its front page.
    func testADoorItHasntGotOpensItsFrontPage() {
        for door: Route in [
            .sessionComment(eventId: 5, sessionId: 6, coachId: 3),
            .trackMap(source: .session(eventId: 5, sessionId: 6)),
            .eventForm(.new(presetTrack: nil)), .leaderboard(trackId: 2), .record(eventId: 5), .settings
        ] {
            XCTAssertEqual(sample.link(door), .sample(page: .home), "\(door)")
        }
    }

    func testLeavingItGoesHomeOrToAFirstEvent() {
        let router = AppRouter(runsOnMac: false)
        router.eventsPath = [.sample(page: .home), .sample(page: .event(5))]
        router.leaveSample()
        XCTAssertEqual(router.eventsPath, [])
        XCTAssertEqual(router.tab, .events)

        // Opened from Settings on the Garage tab: Settings keeps its place.
        router.tab = .garage
        router.garagePath = [.settings, .sample(page: .home), .sample(page: .track(1))]
        router.leaveSample(to: .eventForm(.new(presetTrack: nil)))
        XCTAssertEqual(router.garagePath, [.settings])
        XCTAssertEqual(router.tab, .events)
        XCTAssertEqual(router.eventsPath, [.eventForm(.new(presetTrack: nil))])
    }

    func testItIsAPaneAndItsIdsAreNeverRemapped() {
        let routes: [Route] = [.sample(page: .event(-3)), .spreadsheetHelp]
        for route in routes { XCTAssertFalse(route.ownsTheWindow, "\(route)") }
        let router = AppRouter(runsOnMac: false)
        router.eventsPath = routes
        router.remapTempIds { _ in 42 }
        XCTAssertEqual(router.eventsPath, routes)
    }

    /// Its ids are its own, so asking would answer with the comments on an event
    /// of the viewer's.
    func testItNeverAsksForComments() async {
        let model = CommentsModel(api: APIClient(), owner: .sample, eventId: 5, viewerId: 1)
        await model.load()
        XCTAssertFalse(model.loaded)
        XCTAssertTrue(model.comments.isEmpty)
    }

    /// The spreadsheet page is words: it names the site and links nowhere.
    func testTheSpreadsheetPageHasNoLink() {
        XCTAssertEqual(SpreadsheetHelpScreen.steps.count, 3)
        XCTAssertFalse(SpreadsheetHelpScreen.steps.joined().contains("https://"))
    }
}
