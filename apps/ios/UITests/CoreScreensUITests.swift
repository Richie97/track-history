import XCTest

/// The five screens of NS-25, walked against the local dev logbook.
///
/// These assert on **content and reachability**, not layout: that the dashboard shows
/// the logbook, that an event's sessions and laps render with their per-session stats,
/// that the form creates an event without mangling its track name, and that privacy
/// and terms are reachable from Settings — which is an acceptance criterion, not a
/// nicety, since the native app renders no footer to put them in.
///
/// Navigation goes by accessibility identifier rather than by card title: titles are
/// user data, so a test that taps a track name breaks when the seed data changes.
///
/// Two of these need the **example seed** (`npm run db:seed:local`) because they read
/// history no UI can create in a test: a past event's progress chart, and an upcoming
/// event for the hero slot. The rest create what they assert on and delete it again —
/// the dev logbook is shared between these tests, and an accumulating pile of
/// leftovers silently rewrites the dashboard's totals and which event is next.
///
/// Needs `npm run dev`; skips otherwise, so CI stays green. See `DevServerSignIn`.
final class CoreScreensUITests: XCTestCase {
    /// From `seed/data.example.mjs`. The parenthetical layout name is the part that
    /// matters — it has to survive a round trip through the app untouched.
    private static let seededTrack = "Virginia International Raceway (Full)"

    /// The AI Coach's fixture (#320) — its own track, since the dev logbook is
    /// shared and the test finds it by name.
    private static let aiCoachTrack = "AI Coach Test Circuit (UITest)"
    private var seededEventId: Int?

    override func setUp() {
        continueAfterFailure = false
    }

    override func tearDown() {
        if let id = seededEventId {
            deleteEventBestEffort(id)
            seededEventId = nil
        }
        // The AI Coach test turns a tablet sideways; the next suite starts upright.
        XCUIDevice.shared.orientation = .portrait
    }

    // MARK: - Dashboard

    func testDashboardShowsTheLogbook() throws {
        let app = try launchSignedIn(tier: .free)

        XCTAssertTrue(
            app.buttons["trackCard"].firstMatch.waitForExistence(timeout: 20),
            "the Tracks section should have a card per driven track"
        )
        attach(app, named: "dashboard")
        XCTAssertTrue(app.staticTexts["Track days"].exists, "the totals tiles should be there")
        // Matched among any descendants: the hero is one combined accessibility
        // element, which SwiftUI doesn't necessarily publish as a button. Needs the
        // example seed, whose last event is in the future.
        XCTAssertTrue(
            app.descendants(matching: .any)["heroEvent"].exists,
            "an upcoming event gets the hero slot (needs the example seed)"
        )
        XCTAssertTrue(
            app.staticTexts[Self.seededTrack].firstMatch.exists,
            "a track name should render with its layout suffix intact"
        )

    }

    /// The dashboard's own way into the recorder: one tap from the front page to a
    /// live Start button, without going through an event first.
    ///
    /// Asserts reachability only, and deliberately stops at Start rather than pressing
    /// it — recording end to end needs a simulated drive, which is
    /// `RecordAndSaveUITests`' job. `-resetRecording` matters here: an unsaved
    /// recording left on disk by an earlier test puts the recorder in `.stopped`, and
    /// this button is idle-only, so the dashboard would legitimately not show it.
    func testDashboardStartsARecording() throws {
        let app = try launchSignedIn(tier: .pro)

        XCTAssertTrue(
            pickFromAddMenu(app, "dashboardRecord"),
            "the dashboard's + menu should offer the recorder"
        )

        XCTAssertTrue(
            app.buttons["Start recording"].waitForExistence(timeout: 10),
            "it should land on the record screen, ready to start"
        )
        attach(app, named: "dashboard-record")
    }

    /// An unsaved recording you've decided against. The dashboard is the only place
    /// an event-less one can be reached at all, so the discard path is asserted here:
    /// the banner offers it, the confirmation asks, and taking it clears the banner.
    ///
    /// It also covers a SwiftUI hazard no assertion would otherwise notice — a
    /// confirmation dialog that wedges the view hangs the app rather than failing.
    func testDashboardDiscardsAnUnsavedRecording() throws {
        let app = try launchSignedIn(tier: .pro, extraLaunchArguments: ["-pendingRecording"])

        let banner = app.staticTexts["Unsaved track recording"]
        XCTAssertTrue(
            banner.waitForExistence(timeout: 20),
            "a stopped recording should be surfaced on the dashboard"
        )
        attach(app, named: "dashboard-unsaved-recording")

        let discard = app.buttons["dashboardDiscardRecording"]
        XCTAssertTrue(discard.exists, "the banner should offer a way to throw it away")
        discard.tap()

        // The dialog's own Discard, not the banner's — they share a label.
        let confirm = app.sheets.buttons["Discard"].firstMatch
        XCTAssertTrue(confirm.waitForExistence(timeout: 10), "discarding should ask first")
        confirm.tap()

        // The recorder is back to idle: no banner, and the dashboard under it.
        XCTAssertTrue(
            app.buttons["addMenu"].waitForExistence(timeout: 10),
            "discarding should return to the dashboard"
        )
        XCTAssertFalse(banner.exists, "the banner should be gone once the recording is discarded")
    }

    // MARK: - Event: create, log laps, delete

    /// The event page's real content, on data this test owns: create the event, add a
    /// session with lap times, check what the page makes of them, delete it again.
    func testEventLogsLapsAndShowsTheirStats() throws {
        let app = try launchSignedIn(tier: .free)

        try createEvent(app, named: "Summit Point (Shenandoah)")

        // Hand entry is the third option in the event page's "Add a session" card, and
        // it is collapsed until asked for — recording and importing are the two ways
        // laps normally arrive.
        let manual = app.buttons["manualEntry"]
        XCTAssertTrue(scrollTo(manual, in: app), "the Add a session card should offer hand entry")
        manual.tap()

        // The laps are chosen so every line of `LapStats` has something to say: an
        // out-lap outside the 107% cutoff, then a clean improving run.
        let label = app.textFields["Day 1 — Session 2"]
        XCTAssertTrue(label.waitForExistence(timeout: 15), "the add-session form should open")
        label.tap()
        label.typeText("Session 1")

        let laps = app.textFields["2:03.55, 2:01.24, 2:02.61"]
        laps.tap()
        laps.typeText("2:20.0, 2:03.5, 2:02.0, 2:01.5, 2:01.2")

        app.buttons["Add session"].tap()

        // The laps, as rows — each a button since #267, labelled "Lap N · m:ss.fff"
        // as on the web. The separator keeps "LAP TIMES", a field label on this same
        // screen, from matching.
        //
        // The page is a lazy list that stays scrolled to the form it just saved, so
        // the last lap is the one on screen and the first may be above the fold:
        // wait for the last, then scroll up to the first.
        let lap1 = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Lap 1 ·'")).firstMatch
        let lap5 = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Lap 5 ·'")).firstMatch
        XCTAssertTrue(lap5.waitForExistence(timeout: 20), "the saved session's laps should be listed")
        for _ in 0..<4 where !lap1.exists {
            app.collectionViews.firstMatch.swipeDown(velocity: .slow)
        }
        XCTAssertTrue(lap1.exists, "all five of them")
        // The ported `lap-stats.js` analysis, and the event's recomputed aggregates.
        // Both sit above the laps, and the page is a lazy list that has scrolled
        // down to the form it just saved: back up to them, or they aren't drawn.
        let stats = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Best 3 avg'")).firstMatch
        for _ in 0..<8 where !stats.exists {
            app.collectionViews.firstMatch.swipeDown(velocity: .slow)
        }
        XCTAssertTrue(stats.exists, "the per-session stats strip should report the best-3 average")
        for _ in 0..<6 where !(app.staticTexts["1:01.2"].exists || app.staticTexts["2:01.2"].exists) {
            app.collectionViews.firstMatch.swipeDown(velocity: .slow)
        }
        XCTAssertTrue(
            app.staticTexts["1:01.2"].exists || app.staticTexts["2:01.2"].exists,
            "the best lap should reach the Best time tile"
        )
        attach(app, named: "event")

        // NS-17's recorder. The event page is the door that attaches a recording to
        // *this* event; the dashboard's is the one for a session about to be driven.
        XCTAssertTrue(scrollTo(app.buttons["recordEntry"], in: app))

        // A lap opens (#267). For a hand-entered lap the detail is its time and a
        // sentence: no map, no traces and no compare, none of them drawn empty.
        for _ in 0..<8 where !(lap1.exists && lap1.isHittable) {
            app.collectionViews.firstMatch.swipeDown(velocity: .slow)
        }
        XCTAssertTrue(lap1.isHittable)
        lap1.tap()
        let lapDetail = app.descendants(matching: .any).matching(identifier: "lapDetail").firstMatch
        XCTAssertTrue(lapDetail.waitForExistence(timeout: 15), "tapping a lap should open its detail")
        XCTAssertTrue(lapDetail.label.contains("Lap 1 of 5"), "the detail names the lap: \(lapDetail.label)")
        XCTAssertFalse(app.buttons["compareLaps"].exists, "a session without telemetry has nothing to compare")
        attach(app, named: "lap-detail")
        app.navigationBars.buttons.element(boundBy: 0).tap()
        // The page's title rather than a control on it: the list is lazy, and
        // the record door is drawn only while it is scrolled into view.
        XCTAssertTrue(
            app.navigationBars["Summit Point (Shenandoah)"].waitForExistence(timeout: 15), "back on the event page"
        )

        deleteCurrentEvent(app)
    }

    // MARK: - Track page

    func testTrackPageChartsProgressAndCarriesTheGoal() throws {
        let app = try launchSignedIn(tier: .free)

        let card = app.buttons["trackCard"].firstMatch
        XCTAssertTrue(card.waitForExistence(timeout: 20))
        card.tap()

        XCTAssertTrue(
            app.staticTexts["Personal best"].waitForExistence(timeout: 15),
            "the track page leads with the personal best"
        )
        XCTAssertTrue(
            app.staticTexts["GOAL LAP"].exists || app.staticTexts["Goal lap"].exists,
            "the goal control should be on the page"
        )
        XCTAssertTrue(app.buttons["trackEventCard"].firstMatch.exists, "with the event history under it")
        // Corner trends are Pro (NS-59): a free account gets the offer in the
        // card's place — never an error, and never the sync banner.
        XCTAssertTrue(
            app.staticTexts["Corner trends"].waitForExistence(timeout: 10),
            "a free account sees the corner trends offer on the track page"
        )
        XCTAssertFalse(app.descendants(matching: .any)["cornersCard"].exists)
        attach(app, named: "track")
        // Deferred with the rest of the garage feature.
        XCTAssertFalse(app.staticTexts["Setup vs. lap times"].exists)
    }

    /// The Corners card (NS-59) for a Pro account: the trend when the dev
    /// logbook has two telemetry events at this track in one car, and the
    /// sentence saying what is missing when it has not — either way the card,
    /// not the offer and not an error.
    func testTrackPageCarriesTheCornersCardForPro() throws {
        let app = try launchSignedIn(tier: .pro)

        let card = app.buttons["trackCard"].firstMatch
        XCTAssertTrue(card.waitForExistence(timeout: 20))
        card.tap()
        XCTAssertTrue(app.staticTexts["Personal best"].waitForExistence(timeout: 15))

        // The card lands closed (its title and what is inside), and opens on a tap.
        let toggle = app.buttons["cornersToggle"].firstMatch
        XCTAssertTrue(toggle.waitForExistence(timeout: 15), "a Pro account gets the Corners card, closed")
        let trend = app.descendants(matching: .any)["cornersCard"].firstMatch
        let empty = app.descendants(matching: .any)["cornersEmpty"].firstMatch
        XCTAssertFalse(trend.exists || empty.exists, "the Corners card is collapsed on landing")
        XCTAssertFalse(app.staticTexts["Corner trends"].exists, "and is never the Pro offer")
        toggle.tap()
        let deadline = Date().addingTimeInterval(15)
        while !trend.exists, !empty.exists, Date() < deadline {
            RunLoop.current.run(until: Date().addingTimeInterval(0.25))
        }
        XCTAssertTrue(trend.exists || empty.exists, "opened, the Corners card has a trend or its empty state")
        XCTAssertFalse(app.staticTexts["Corner trends"].exists, "and never the Pro offer")
        attach(app, named: "track-corners")
    }

    // MARK: - Settings

    /// Privacy and terms are required on every platform. The web app carries them in
    /// its footer and in Settings; a native app with no footer has only Settings.
    func testPrivacyAndTermsAreReachableFromSettings() throws {
        let app = try launchSignedIn(tier: .free)

        app.buttons["Account"].tap()

        XCTAssertTrue(
            app.staticTexts["Privacy policy"].waitForExistence(timeout: 15),
            "the privacy policy must be reachable from Settings"
        )
        XCTAssertTrue(app.staticTexts["Terms of use"].exists, "so must the terms of use")
        // The account's own email, read from the server rather than written here:
        // `DEV_USER_EMAIL` is whatever the developer's `.dev.vars` says, and it has
        // to match the seed's `USER_EMAIL` for this logbook to belong to them at
        // all. A literal makes those two settings mutually exclusive — one value
        // passes this assertion, the other owns the data every other test needs.
        let email = (try api("GET", "/api/me")["user"] as? [String: Any])?["email"] as? String
        XCTAssertTrue(
            app.staticTexts[try XCTUnwrap(email)].exists, "with the signed-in account"
        )
        // Cars are the Garage tab's (NS-37); Settings no longer points there.
        XCTAssertFalse(app.buttons["openGarage"].exists, "Settings carries no Garage row")
        XCTAssertTrue(app.buttons["Sign out"].exists)

        // A year is an identifier, not a quantity. `Text` interpolation formats a bare
        // Int for the locale, which rendered the copyright as "© 2,026". Matched by
        // shape rather than against this year's number, so the test doesn't expire.
        XCTAssertTrue(
            app.staticTexts.containing(
                NSPredicate(format: "label MATCHES %@", "© [0-9]{4} Speedshift LLC")
            ).firstMatch.exists,
            "the copyright year must not be group-separated"
        )
        attach(app, named: "settings")
    }

    /// The subscription row (NS-32 phase B) and the paywall behind it.
    ///
    /// This is the one test that needs the account *free*: the paywall is reachable
    /// from Settings only when there is something to sell, and a legacy grant shows
    /// no button at all. Hence `tier: .free` — and hence the tier being a required
    /// argument, since the overlay and garage suites want the opposite.
    ///
    /// A free account means Settings must say so and offer the way in; the
    /// sheet must carry what App Store guideline 3.1.2 checks for regardless of
    /// whether any product loaded — Restore Purchases and both legal links — which
    /// is why this needs no store: the scheme's `.storekit` file may or may not be
    /// in play under `xcodebuild test`, and the assertions don't depend on it.
    func testSettingsOffersTheSubscriptionAndThePaywallCarriesTheLegalLinks() throws {
        let app = try launchSignedIn(tier: .free)

        app.buttons["Account"].tap()

        let summary = app.staticTexts["subscriptionSummary"]
        XCTAssertTrue(summary.waitForExistence(timeout: 15), "Settings should carry the subscription row")
        XCTAssertEqual(summary.label, "Free", "a free account reads Free")

        let subscribe = app.buttons["subscribeButton"]
        XCTAssertTrue(scrollTo(subscribe, in: app), "a free account should be offered Pro")
        subscribe.tap()

        XCTAssertTrue(
            app.navigationBars["Track Evolution Pro"].waitForExistence(timeout: 10),
            "Subscribe should open the paywall sheet"
        )
        XCTAssertTrue(app.buttons["paywallRestore"].waitForExistence(timeout: 10), "Restore Purchases is mandatory")
        XCTAssertTrue(app.links["paywallPrivacy"].exists || app.buttons["paywallPrivacy"].exists, "with the privacy policy")
        XCTAssertTrue(app.links["paywallTerms"].exists || app.buttons["paywallTerms"].exists, "and the terms")
        XCTAssertTrue(
            app.staticTexts["Free is the logbook. Pro is the analysis."].exists,
            "and the tier boundary in one line"
        )
        attach(app, named: "paywall")

        app.buttons["paywallDone"].tap()
        XCTAssertTrue(summary.waitForExistence(timeout: 10), "Done should return to Settings")
    }

    // MARK: - The AI Coach

    /// The AI Coach end to end (#320), on the server's scripted provider
    /// (`-aiCoachFake` → `X-TE-AI-Provider: fake`, which the Worker answers only
    /// under DEV_MODE on a dev host — a real key can't live in CI): a session's
    /// *Debrief*, the streamed reply drawn with its bold and its list, a
    /// follow-up, and *Save to session notes* writing the labelled reply into the
    /// session's notes.
    ///
    /// On a phone it is a sheet over the page; at expanded width — the iPad run
    /// of this suite — it is the event page's side column, with the page still
    /// there beside it.
    func testTheAICoachDebriefsASessionAndKeepsTheReply() throws {
        try XCTSkipUnless(devServerIsRunning(), "needs `npm run dev` on :8787")
        seededEventId = try seedImportedSession(track: Self.aiCoachTrack)
        let app = try launchSignedIn(tier: .pro, extraLaunchArguments: ["-aiCoachFake"])

        let card = app.buttons.matching(
            NSPredicate(format: "identifier == %@ AND label CONTAINS %@", "trackCard", "AI Coach Test")
        ).firstMatch
        XCTAssertTrue(card.waitForExistence(timeout: 20), "the seeded track should have a dashboard card")
        scrollTo(card, in: app)
        card.tap()
        let event = app.buttons["trackEventCard"].firstMatch
        XCTAssertTrue(event.waitForExistence(timeout: 15), "the track page should list the seeded event")
        event.tap()
        XCTAssertTrue(app.staticTexts["Best time"].waitForExistence(timeout: 20), "the event page should load")

        // A tablet, turned sideways: the event page is two columns there (in
        // portrait the sidebar leaves the pane too narrow for them, NS-34), so
        // the AI Coach should open as the side column. 600 is `MEDIUM_MIN`.
        let window = app.windows.firstMatch.frame
        let tablet = min(window.width, window.height) >= 600
        if tablet {
            XCUIDevice.shared.orientation = .landscapeLeft
            let deadline = Date().addingTimeInterval(10)
            while Date() < deadline, app.windows.firstMatch.frame.width <= app.windows.firstMatch.frame.height {
                Thread.sleep(forTimeInterval: 0.25)
            }
            Thread.sleep(forTimeInterval: 1)
        }

        // The event's own entry point sits under its stats.
        XCTAssertTrue(app.buttons["aiCoach-event"].waitForExistence(timeout: 10), "the event offers *Next time*")

        let debrief = app.buttons["aiCoach-session"]
        XCTAssertTrue(scrollTo(debrief, in: app), "a session with laps offers *Debrief this session*")
        debrief.tap()

        let panel = app.descendants(matching: .any)["aiCoachPanel"]
        XCTAssertTrue(panel.waitForExistence(timeout: 15), "the AI Coach should open")
        let reply = app.descendants(matching: .any).matching(identifier: "aiCoachReply").firstMatch
        XCTAssertTrue(reply.waitForExistence(timeout: 30), "the streamed reply should arrive")
        let whole = app.descendants(matching: .any).matching(
            NSPredicate(format: "identifier == 'aiCoachReply' AND label CONTAINS %@", "whether the car is ready for it")
        ).firstMatch
        XCTAssertTrue(whole.waitForExistence(timeout: 30), "the whole reply should arrive")
        XCTAssertTrue(whole.label.contains("Brake release into the slow corners"), "with its list: \(whole.label)")
        XCTAssertFalse(whole.label.contains("**"), "bold is drawn, never shown as its markers")
        XCTAssertTrue(
            app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "Runs on your")).firstMatch.exists,
            "the footer says whose account it runs on"
        )

        if tablet {
            let best = app.staticTexts["Best time"]
            if !best.isHittable { app.collectionViews.firstMatch.swipeDown(velocity: .fast) }
            XCTAssertTrue(
                best.isHittable,
                "on a tablet sideways the AI Coach is the side column, with the page still there beside it"
            )
        }
        attach(app, named: tablet ? "ai-coach-column" : "ai-coach-sheet")

        // A follow-up: the conversation is sent whole and the reply joins it.
        let followUp = app.textFields["aiCoachFollowUp"]
        XCTAssertTrue(followUp.waitForExistence(timeout: 5))
        followUp.tap()
        followUp.typeText("Which corner first?")
        app.buttons["aiCoachSend"].tap()
        let followed = app.descendants(matching: .any).matching(
            NSPredicate(format: "identifier == 'aiCoachReply' AND label CONTAINS %@", "Start with the slowest corner")
        ).firstMatch
        XCTAssertTrue(followed.waitForExistence(timeout: 30), "the follow-up should be answered")

        // Keep the first reply: into the session's notes, labelled.
        let save = app.buttons.matching(identifier: "aiCoachSave").firstMatch
        XCTAssertTrue(save.waitForExistence(timeout: 10), "a finished reply can be kept")
        if !save.isHittable { panel.swipeDown(velocity: .slow) }
        save.tap()
        XCTAssertTrue(
            app.descendants(matching: .any)["aiCoachSaved"].waitForExistence(timeout: 15),
            "the reply should save to the session's notes"
        )
        let detail = try api("GET", "/api/events/\(try XCTUnwrap(seededEventId))")
        let notes = ((detail["sessions"] as? [[String: Any]])?.first?["notes"] as? String) ?? ""
        XCTAssertTrue(notes.hasPrefix("AI Coach, "), "the kept reply is labelled: \(notes)")
        XCTAssertTrue(notes.contains("Where the time is."), "as plain text, its bold gone: \(notes)")
        XCTAssertFalse(notes.contains("**"))

        app.buttons["aiCoachClose"].tap()
        XCTAssertFalse(panel.waitForExistence(timeout: 3) && panel.isHittable, "closing it closes it")
    }

    // MARK: - Helpers

    /// Create an event through the form and land on it.
    private func createEvent(_ app: XCUIApplication, named track: String) throws {
        XCTAssertTrue(pickFromAddMenu(app, "addMenuEvent"), "the + menu should offer Add event")

        let trackField = app.textFields[Self.seededTrack]
        XCTAssertTrue(trackField.waitForExistence(timeout: 15), "the form should offer the track field")
        trackField.tap()
        // A layout suffix and mixed case, typed exactly: the server matches names
        // case-insensitively, and normalizing here would merge two real layouts.
        trackField.typeText(track)

        app.buttons["Create event"].tap()

        XCTAssertTrue(
            app.staticTexts["Best time"].waitForExistence(timeout: 20),
            "creating an event should land on the event page"
        )
        XCTAssertTrue(
            app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", track)).firstMatch.exists,
            "the track name must arrive exactly as it was typed"
        )
    }

    /// Delete the event on screen. Also covers the event menu and its confirmation.
    private func deleteCurrentEvent(_ app: XCUIApplication) {
        app.buttons["eventMenu"].tap()
        app.buttons["Delete event"].tap()
        // Again, for the confirmation dialog's destructive button.
        app.buttons["Delete event"].tap()
        XCTAssertTrue(
            app.buttons["addMenu"].waitForExistence(timeout: 20),
            "deleting an event should pop back to the dashboard"
        )
    }
}
