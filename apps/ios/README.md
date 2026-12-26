# TrackEvolution — iOS (native)

The first-party SwiftUI client that replaces the Capacitor shell in `mobile/`.
Work is broken down in [`docs/specs/native/`](../../docs/specs/native/); this
directory is the home of every `NS-*` spec marked **iOS**.

## Layout

```
apps/ios/
  project.yml                  XcodeGen source of truth for the project
  Configuration.storekit       local StoreKit products for the TrackEvolution scheme
  generate.sh                  regenerates TrackEvolution.xcodeproj
  Schemes/                     hand-written shared schemes copied in by generate.sh
  TrackEvolution.xcodeproj      generated, but COMMITTED (see below)
  App/                         app target — SwiftUI views, scenes, platform services
    Import/                    video telemetry import: pickers, file byte source
    Billing/                   StoreKit 2: purchase, restore, listener, paywall (NS-32)
    HeartRate/                 Apple Health, the switch and the looking (NS-63)
    Info.plist                 hand-maintained (GENERATE_INFOPLIST_FILE is off)
    TrackEvolution.entitlements
    Assets.xcassets/
  Packages/TrackEvolutionKit/  local SPM package — all pure logic
    Sources/TrackEvolutionKit/
      Models/                  Codable models + LapTime formatting
      API/                     APIClient, APIError, request bodies
      Billing/                 tier predicates and gates (port of public/js/entitlement.js)
      HeartRate/               when to look for heart rate, and what a chart draws of it
      Recorder/                lap geometry, recorder core
      Telemetry/               PDR, SmartyCam + GoPro parsers, per-lap channels, lap recovery
    Tests/TrackEvolutionKitTests/
```

**`TrackEvolutionKit` must not import UIKit or SwiftUI.** It builds for macOS as
well as iOS, which is what lets `swift test` run the whole suite in seconds with
no simulator — the fast loop for the ported logic (models + API client, recorder
core, lap geometry, offline store). Anything that needs a UI framework or a
system service belongs in the app target.

## Build and test

```sh
# fast loop — pure logic, no simulator
cd apps/ios/Packages/TrackEvolutionKit && swift test

# the app
cd apps/ios
xcodebuild -project TrackEvolution.xcodeproj -scheme TrackEvolution \
  -destination 'generic/platform=iOS Simulator' build
xcodebuild test -project TrackEvolution.xcodeproj -scheme TrackEvolutionKit \
  -destination 'platform=iOS Simulator,name=iPhone 17'

# the app target's own unit tests — see below for what belongs in them
xcodebuild test -project TrackEvolution.xcodeproj -scheme TrackEvolution \
  -destination 'platform=iOS Simulator,name=iPhone 17' \
  -only-testing:TrackEvolutionTests

# or just open it
open TrackEvolution.xcodeproj
```

**Almost nothing belongs in `Tests/`.** Testable logic lives in the Kit, which
is exactly why the Kit builds for macOS: `swift test` runs it in seconds with no
simulator, and this target needs one. It exists for the handful of values that
are facts about a *window* rather than about the domain — the NS-34 layout
breakpoints, which the spec keeps out of the Kit because the class is derived
from UIKit's size class and the window's width, and which Android duplicates for
the same reason. A test on each platform is what stops that duplication becoming
drift, so `LayoutClassTests` and Android's `LayoutClassTest` fail together or not
at all. The second case is `PlatformTests` (epic #230): `Platform.runsOnMac` is a
fact about the *process*, read from `ProcessInfo`, and the recorder doors it
closes on a Mac are decided by pure functions pinned there for both values,
because no CI job runs the app as a Mac. Adding a third should still feel like a
decision.

## Running on a Mac

The iPad build ships on Apple silicon Macs as a *Designed for iPad* app — an App
Store Connect availability toggle, not a target. To run it that way from Xcode
pick the **My Mac (Designed for iPad)** destination, or:

```sh
xcodebuild build -project TrackEvolution.xcodeproj -scheme TrackEvolution \
  -destination 'platform=macOS,variant=Designed for iPad' CODE_SIGNING_ALLOWED=NO
```

What to expect there: no *Record laps* button on the dashboard, the event page's
*Add a session* card offering import and hand entry with a record-on-your-iPhone
note where the recorder was, and the two-pane shell, since a Mac window is
expanded width. Everything else is the iPad app.

## Design system

`public/style.css` is the source of truth. If the app's tokens change, the port is
updated to match — never the other way round.

Colors are **generated**, not transcribed:

```sh
node apps/ios/Tools/generate-tokens.mjs
```

reads the stylesheet's dark and light token blocks and writes
`App/Assets.xcassets/Colors/*.colorset` (Any = light, Dark = dark, since the web
app defaults to dark and follows the device) plus `ColorTokens.generated.swift`.
It fails if a token exists in one theme and not the other. Both outputs are
committed. Use the tokens through the asset symbols Xcode generates —
`Color(.bgPage)`, `Color(.textMuted)` — and never a literal hex.

The light and dark values are genuinely different hues in places, not lightness
flips: `accentInk` is lime on dark and dark olive on light, and the chart series
colors change entirely. Don't collapse them.

Hand-written, in `App/DesignSystem/`:

- `Typography.swift` — the type scale mapped onto Dynamic Type. Every style
  declares the system text style it scales with, and tracking (an `em` value in
  CSS) is applied in points against the *scaled* size. `.teStyle(.h1)` on any
  view. Lap times use `.lapTime`, which is monospaced with tabular figures so a
  column of times aligns on the decimal.
- `Shape.swift` — radii, spacing, the standard animation curve, and `TECard`. The
  app's depth is deliberately flat: hairline border plus one surface step, never
  stacked shadows. `teShadowPop()` is for popovers only.
- `ThemePreference.swift` — the system/light/dark override, persisted, mirroring
  the web app's `data-theme`.
- `BrandMark.swift` — the app mark: the Speedshift double-bar on a lime disc, the
  port of `ssBars`/`appLogoHtml` in `public/app.js` (same viewBox, same two
  rotated rects, and the same rule that the bars are `accentContrast` because dark
  ink is what sits on the lime fill). A `Shape` rather than a bundled image, so it
  scales and follows the tokens in both appearances with no asset to drift from.
- `TokenGallery.swift` — `#if DEBUG` only. Every swatch, the type scale and the
  radii, which is how this port gets reviewed:

```sh
xcrun simctl launch <device> app.trackevolution -tokenGallery
xcrun simctl ui <device> appearance light          # and dark
xcrun simctl ui <device> content_size accessibility-extra-extra-extra-large
```

**Geist is not bundled yet.** The web loads Geist and Geist Mono from Google
Fonts and this repo holds no font binaries, so `Typography` falls back to SF Pro
/ SF Mono and says so in the gallery. Dropping `Geist-*.otf` and `GeistMono-*.otf`
into `App/Fonts/`, adding them to `UIAppFonts` in `Info.plist`, and re-running
`generate.sh` switches it over with no other change.

## The API contract is a test, not a convention

`GoldenContractTests` decodes every entry in `contracts/golden/manifest.json`
into its model, then **re-encodes it and compares the two JSON trees**. That
second half is what makes the test useful: a field the server sends and the model
doesn't have shows up as a missing key rather than a silently dropped value, and
an endpoint with no model at all fails outright.

The goldens are read from the repo (located by walking up from the test file),
never copied into the package — a copy would rot exactly when it mattered. If a
backend change is deliberate, run `npm run contracts:generate` and update the
models in the same change.

Nullability is the part that bites, and it is pinned by `ModelTests`:
`consistency` is nil below 3 laps (never 0), `bestMs` is nil when there's neither
a manual best nor any laps, `hours` is never nil. See `withComputed` in
`src/lib/stats.ts` for the rules.

Numeric *width* bites too, and the goldens can't catch it on their own — they only
contain whole numbers. `Event.days` is a `Double`, because the column is `days REAL`
and the web form's input steps by 0.5: a Saturday plus a Sunday morning is `1.5`.
Modelled as an `Int` it doesn't round, it **throws**, failing the decode of the whole
events list for anyone who has ever logged a half day. `ModelTests` pins it off the
wire rather than through a golden for exactly that reason. When adding a model field,
check the migration's column type, not just the captured sample.

Updates use `Patch<Value>` rather than plain optionals, because the server only
writes columns whose keys are *present* in the body: `.unchanged` omits the key,
`.set(nil)` sends an explicit null and clears the column.

## Sign-in

The flow is the server's, unchanged (`src/routes/auth.ts`): generate a PKCE
verifier, open `/auth/login?client=app&code_challenge=…` **in the system browser**
(Google forbids OAuth in an embedded web view — this is why the flow is shaped
this way), catch the `trackevolution://auth?code=` redirect, and `POST
/auth/exchange` the code plus verifier for a bearer token.

Three server behaviors the client has to respect, each of which produces a
confusing error otherwise:

- The challenge is `base64url(SHA-256(verifier))` **unpadded** — wrong encoding
  gives `401 PKCE verification failed`. `PKCE` is pinned against RFC 7636's
  worked example.
- The one-time code lives **60 seconds**. Exchange it immediately.
- The code is **burned on first use, before verification**, so a failed exchange
  can't be retried — recovery is restarting the flow, and the error message says
  so.

The token lives in the Keychain as `kSecAttrAccessibleAfterFirstUnlock`, not
`WhenUnlocked`: the recorder runs with the phone locked and a saved session has to
reach the server from there. It is deliberately *not* `...ThisDeviceOnly`, so a
restored phone stays signed in — the token is a revocable session, not a password.

The Apple button is drawn only when `GET /auth/providers` advertises it (a
deployment without the `APPLE_*` secrets doesn't), and it's Apple's own
`ASAuthorizationAppleIDButton` — App Review rejects approximations — wired to our
web flow rather than `ASAuthorizationController`.

Its appearance is not a free choice. The guidelines allow three styles (black,
white, white-with-outline) and no custom colors for the mark or the title, so what
the app controls is *which* one:

- **Black on light, white on dark**, picked from `colorScheme`. The same inversion
  `.btn.apple` already does on the web through `--text-strong`/`--surface-card`. It
  was pinned to `.white`, which put a white button on the near-white `bgPage` and
  was near-invisible in light mode. The style is **init-only** — no property
  changes it — so the view carries `.id(colorScheme)` and is rebuilt when the theme
  flips; without that the button keeps its launch-time appearance.
- **Corner radius** is the one dimension they explicitly allow you to match to your
  own buttons ("you can use a corner radius value that matches the other buttons in
  your UI"), hence `TERadius.md`, the same radius `TEButtonStyle` draws.
- **Height scales with Dynamic Type.** The button renders its own label and doesn't
  follow Dynamic Type on its own, so a fixed height leaves it visibly slighter than
  the Google button at large text sizes — and Sign in with Apple must not be the
  less prominent option. Scaling the frame scales the label with it.

Both buttons are capped at 260pt wide, mirroring `.login-buttons` in
`public/style.css`: full-bleed buttons read as a form to fill in rather than a
choice to make. The cap is a `@ScaledMetric`, so it grows rather than clipping
"Continue with Google" at accessibility sizes.

Two things about that fetch are load-bearing, both learned from the button going
missing on a real phone:

- **It is never awaited at launch.** `restore()` used to gate the auth decision on
  it, so a cold start on a weak connection sat on the launch spinner for the full
  URLSession timeout and *then* showed a Google-only sign-in screen. Nothing at
  launch needs the answer — `SignInScreen` asks for itself when it appears, which
  also covers signing out mid-session (`signOut()` doesn't re-ask).
- **The answer is remembered per server** (`AuthProvidersStore`), so a failed fetch
  leaves the last known answer standing instead of silently downgrading to
  Google-only. It only ever stores what a server advertised and never invents a
  provider, so a self-hosted instance without the secrets still draws Google alone,
  and `wrangler dev` doesn't inherit the hosted app's answer.

`SignInUITests.testSignInScreenDoesNotWaitOnTheProvidersFetch` pins the first by
pointing the app at a black-hole address; it needs no dev server, so it runs in CI.

**Heart rate (NS-63) needs the HealthKit capability** on the App ID
(`com.apple.developer.healthkit` in `App/TrackEvolution.entitlements`). A
simulator build runs without it; a signed one is refused by a profile that
doesn't carry it. A simulator's Health app has no heart rate in it, so a debug
build has a made-up watch, a reading every five seconds:

```sh
xcrun simctl launch <device> app.trackevolution -fakeHeartRate
```

Pointing the app at a dev server needs no test hook, because `UserDefaults` reads
launch arguments:

```sh
npm run dev   # at the repo root, with .dev.vars
xcrun simctl launch <device> app.trackevolution -server.url http://localhost:8787
```

The dev bypass signs in as `DEV_USER_EMAIL` from `.dev.vars`, which **must match
`USER_EMAIL` in the seed data** or the app signs into a real but empty account —
the seeded logbook belongs to the other address, and every screen looks broken in
the same way an empty logbook does.

Not done: the tap-through sign-in on a device.

## The screens

`App/Screens/` is the logbook (NS-25). One `@Observable` model per screen owns its
data and its writes; the views are layout. Nothing calls the network directly —
every read and write goes through `APIClient`, which *is* the offline layer, so
there is no separate offline path to forget to test.

| Screen | Web reference |
|---|---|
| `DashboardScreen` | `viewDashboard` |
| `EventScreen` + `EventModel` | `viewEvent` |
| `EventFormScreen` | `viewEventForm` |
| `TrackScreen` | `viewTrack` |
| `SettingsScreen` | `viewSettings` |
| `SharedLogbookScreen` | the public `/share/<slug>` page |

`App/Navigation/Router.swift` holds the typed `NavigationStack` path. Deep links are
parsed by `DeepLink` in the Kit — pure, so the routing table is unit-tested rather
than tapped through. Two things it settles:

- `trackevolution://auth?code=…` is **not** a route. `ASWebAuthenticationSession`
  consumes it, and treating it as navigation would race the sign-in flow for a
  one-time code that is burned on first use.
- `/share/<slug>` — the only pattern the association file advertises
  (`src/routes/wellKnown.ts`) — opens `SharedLogbookScreen`. Without it, tapping
  someone's shared link opens the app showing *your* logbook, which is worse than
  not handling the link.

A link that arrives while signed out is held and applied after sign-in, so tapping
a share link, signing in, and landing on that logbook is one flow.

**The garage** — vehicles, consumables, wear and measurements — is native
(`App/Screens/VehicleScreen.swift`, NS-29). Three things about it are load-bearing:

- **The wear math is not ported.** `GET /api/garage` arrives with each part's
  estimate already computed by `src/lib/wear.ts`, and the Kit only decides how to
  *say* it (`Garage.swift`). The thresholds and phrasing that it does own are
  pinned against the web implementation by `contracts/logic/garage-status.json`.
- **It needs a live server.** Garage writes are deliberately absent from the
  offline queue: retiring a part rewrites the wear of everything around it, and a
  "refresh" is two rows in one request whose successor id the client can't invent.
  Reads still come from the cache, so the garage is *readable* in the paddock.
- The dashboard fetches `/garage` independently of the rest and swallows its
  failure — an empty garage or a failed fetch must not take the logbook down.

**Deliberate absences.** The per-day setup notebook, the setup-vs-lap-times diff,
year in review, the two-event compare, and logger-file import other than video and
`.vbo` are web-only
(`docs/specs/native/README.md`). They are absent, not stubbed.

**Absent for want of an endpoint, not by choice:** editing a lap in place and
reordering sessions. There is no `PUT /laps/:id` and no sort endpoint, and `src/`
is out of scope here — so a mistyped lap is deleted and retyped, which is what the
web app offers too.

Two web behaviors are deliberately *not* ported, because they are workarounds for
things the platform gives away: `pull-refresh.js` (a hand-built approximation of
`.refreshable`) and the per-row Delete buttons the web app needs for want of a
swipe gesture.

## The lap overlay

`App/Charts/LapChannelChart.swift` is the port of `public/js/channel-graphs.js`
(NS-23): every lap of an imported session on one driven-distance axis, up to three
highlighted at once in the `--chart-line` / `-b` / `-c` slots with the rest a dim
envelope, the fastest lap pre-selected, and lap chips that double as the legend so a
lap is never identified by color alone. Tapping a chart parks a read-out on the
nearest grid point — on *every* chart at once, since they share the axis.

The maths lives in the Kit (`ChannelGraphs`): the lap↔channel matching, the highlight
slots, the axis window. `matchLapsToChannels` keeps its JS name and its JS test cases,
and `contracts/logic/channels.json` pins it against the reference implementation.

The data (`sessions.channels`) only ever comes from the **web** telemetry importer, so
the panel has no data source on a phone-recorded session and the event page then
offers no way in. To see it without importing a file first:

```sh
xcrun simctl launch <device> app.trackevolution -channelGraphs   # synthetic data
```

`UITests/ChannelGraphsUITests` covers the real thing. It is the one screen test that
can't create what it asserts on through the UI, so it seeds a session over the dev
API (the same `DEV_MODE` door `DevServerSignIn` uses) and deletes the event again.

The panel also answers a **keyboard and a pointer** on an iPad (NS-34 ticket 5),
and both are additive to touch rather than replacing it:

- `1`–`4` select tabs *by their place in the bar* (an unpopulated tab isn't
  drawn, and skipping a number to honour one nobody can see would be a puzzle),
  `[` / `]` step the newest highlighted lap through the session leaving the
  others pinned, and ⌘F hides the friction circle's dim envelope.
- They are **titled `Button`s carrying `.keyboardShortcut`**, not `onKeyPress`:
  that is what registers them as `UIKeyCommand`s and so lists them, by title, in
  the ⌘-key overlay. The three with no visible control to hang off are
  zero-sized invisible buttons — which does register, and
  `ChannelPanelKeyboardUITests` is what proves it still does.
- With a trackpad, **hovering** does what tapping does — mark the distance
  across the charts, ring the place on the track map — through
  `.onContinuousHover` on the friction circle, the balance corner rows, the
  sector headings and the traces. A tap *parks* a mark; a pointer only
  *borrows* one and hands the parked mark back on its way out, so a mouse
  passing over never throws away a choice somebody made.

And a clip can be **dropped onto an event page** from Files to start an import.
The trap there is worth knowing before touching it:
`loadInPlaceFileRepresentation` gives a URL that is valid **only inside its
callback**. In place, opening the security scope inside that callback is what
extends it; not in place, the provider has already made a copy and deletes it as
soon as you return, so the file has to be moved out first. `DroppedClip` holds
whichever of the two it was, and `Tests/DroppedClipTests` covers both — a real
drag between two apps is not something a simulator can be made to perform, but
everything after the drop lands is ordinary code.

Three things about Swift Charts are load-bearing here, all found by the app wedging
rather than by any assertion failing:

- **Suppress accessibility per mark** (`.accessibilityHidden(true)` on the `LineMark`).
  Charts publishes an element for every mark; a few hundred per lap makes the
  hierarchy so large that any snapshot of it — which VoiceOver and every UI test take
  — never returns. Hiding the *chart* does not prune them. The chart's summary goes on
  the container instead, which is what a chart should say anyway.
- **Keep the builder homogeneous**: one `ForEach` of `LineMark`s and nothing else. A
  `RuleMark` or an `if` beside it makes the content type a nested tuple over those
  same few hundred marks. The read-out's rule is a two-point line in the same data.
- **Not in a `List` row.** A chart this size inside one never settles — the row is
  measured over and over and the app stops idling. Hence the sheet, which also gives
  three stacked charts the height they want on a phone.

## Screens are tested against a real server

`UITests/CoreScreensUITests` walks all five screens against `npm run dev`,
`UITests/GarageUITests` walks a consumable from install to measurement, and
`DevServerSignIn` is the shared way in. `UITests/OfflineWritesUITests` then does the
same CRUD with **no reachable server** — the app is relaunched pointed at a dead port,
which is what a lost connection looks like to `URLSession` — and checks that the
cached logbook still reads, that a queued write is on screen immediately, that the
sync banner says so, and that all of it survives a relaunch. They skip when no dev
server answers, so `xcodebuild test` and CI stay green.

**Every launch declares the account's tier.** `launchSignedIn(tier:)` has no
default on purpose: entitlement is server-owned, so nothing on the client can fake
it, and the suites disagree about what they need — the lap overlay and the garage
are gated (`channels` is stripped, `GET /garage` is 402), the recorder's Start is
gated client-side, and the Settings subscription test asserts the *free* state to
reach the paywall. A default would let one suite inherit whatever the last one left
in the shared dev logbook, which is how the database ends up deciding which tests
pass. It is set over `POST /auth/dev/entitlement`, which answers only under
DEV_MODE on a local dev host.

```sh
npm run dev
xcodebuild test -project apps/ios/TrackEvolution.xcodeproj -scheme TrackEvolution \
  -destination 'platform=iOS Simulator,name=iPhone 17' \
  -only-testing:TrackEvolutionUITests/CoreScreensUITests

# …and on an iPad, which is the only place the large-screen layout exists
xcodebuild test -project apps/ios/TrackEvolution.xcodeproj -scheme TrackEvolution \
  -destination 'platform=iOS Simulator,name=iPad Pro 13-inch (M4)' \
  -only-testing:TrackEvolutionUITests/CoreScreensUITests
```

`UITests/TwoPaneUITests` is the one to run on both: it asserts the dashboard
stays beside the detail at expanded width and goes behind it at compact, taking
its expectation from the **window's own width** rather than from the destination,
so one test states the rule on either device.

The iPad run is still a *manual* one: CI runs none of these suites, because they
need `npm run dev`. Wiring it up is now a question of standing a dev server up in
the workflow rather than of the tests themselves — the browser step that used to
make them fragile is gone (below), and they pass unattended.

One suite needs no server at all and is the cheapest first step if that is ever
wired up: `UITests/ChannelPanelKeyboardUITests` (NS-34 ticket 5) needs **neither
a dev server nor sign-in**, because `-channelGraphs` opens the panel on synthetic
data before the shell is built. What it would need in CI is the hardware keyboard
turned on for the runner's simulator (`defaults write
com.apple.iphonesimulator ConnectHardwareKeyboard -bool true`), since it types.

## The suites sign in without the browser

Every suite that needs real data gets its session from **`-authToken`**, a
DEBUG-only launch argument, rather than by tapping through
`ASWebAuthenticationSession`:

- `devSessionToken()` in `DevServerSignIn` performs the app's *own* PKCE
  exchange over HTTP — `GET /auth/login?client=app&code_challenge=…` answers with
  a redirect to `trackevolution://auth?code=…` under the `DEV_MODE` bypass, and
  `POST /auth/exchange` trades that single-use code for a bearer token.
- `AuthController.restore()` reads `-authToken` and saves it, after `-resetAuth`
  has cleared whatever the Keychain held.

**This is not a way around authentication, it is a way around the browser.** The
token is a real one, minted by the same endpoints the app uses, and the PKCE
check still runs against it. `SignInUITests` still drives the real browser flow,
so that coverage moved rather than vanished.

It exists because `ASWebAuthenticationSession` is a system service these suites
never meant to exercise, and on some machines it takes the app down with an XPC
fault inside Apple's BoardServices — reproducibly, on `main`, before any
assertion runs. That left every screen test unrunnable for a reason that had
nothing to do with the screens, which is how a real regression can sit in `main`
unnoticed (see the garage note below).

Two environment things to know when running them:

- **`DEV_USER_EMAIL` in `.dev.vars` must match the seed data's `USER_EMAIL`**
  (`you@example.com` for `seed/data.example.mjs`). They are the same account: if
  they differ, the dev sign-in creates an empty user and every suite that reads
  the logbook fails for lack of data.
- The dev logbook is **shared between suites and between runs**. `db:seed:local`
  is not idempotent over an existing user row, so a re-seed wants
  `rm -rf .wrangler/state` and a fresh `db:migrate:local` first.

### What the suites say today

The first full run — 24 tests, since they became runnable — was 19 passing and 5
failing. `GarageUITests` has since been fixed; the rest are recorded here rather
than left to be rediscovered, and **none of them is about signing in**:

- `SignInUITests.testSignsInThroughTheSystemBrowser` — the XPC fault above. This
  one is the known-bad path, and the reason the rest no longer take it.
- `GarageUITests` — **fixed**, and it was three separate things, none of them the
  VoiceOver regression it first looked like (see *Identifiers propagate*, below).
  The card's buttons were always reachable and always spoken; only their
  *identifiers* were masked.
- `RecordAndSaveUITests` (both) and `VideoImportUITests.testAGoProClipAsksForThe`
  `StartFinishLine` — not yet diagnosed.

### Identifiers propagate, and it is silent

`.accessibilityIdentifier` on a **container** is inherited by every element
inside it, overwriting identifiers those elements set for themselves. The part
card carried one, so `Measure`, `Refresh`, `Retire` and `Edit` all reported as
`partCard` and `app.buttons["measurePart"]` matched nothing at all.

Nothing about this is visible from the outside: the buttons still exist as
separate elements and VoiceOver still reads their labels, so it is not an
accessibility bug — it breaks *tests*, and only tests, which is why it survived
in `main` while the suites could not run. The fix is
`.accessibilityElement(children: .contain)` above the identifier: it says the
card is a group that keeps its children, so the identifier lands on the card and
stops there. **Any card here that wants an identifier of its own and holds
controls needs that pair.**

Two more things that suite had wrong, both of the same family — a query that
matches nothing and then reports something else:

- `matching(identifier: "Delete")` where the button sets no identifier. SwiftUI
  synthesizes none, so it matched nothing; match a plain `Button("Delete")` by
  **label**.
- `for … where element.isHittable` over a list nobody had scrolled to. Every
  element was off-screen, so the filter skipped all of them and the loop fell
  through to its own failure message. Scroll first, then filter.

The suite also now removes its car in `tearDown` over the API, however the run
ended. It used to leave one behind on failure and add a part to the *same* car
next time, so a few failures in, the page carried a dozen cards and the scrolling
helpers failed for reasons unrelated to the test. A suite whose failures make the
next failure worse is one nobody can debug.

All four are pre-existing: they are what became *visible* when the suites started
running, not what running them broke.

**Connect the simulator's hardware keyboard** (Simulator → I/O → Keyboard →
Connect Hardware Keyboard, or `defaults write com.apple.iphonesimulator
ConnectHardwareKeyboard -bool true`). With the software keyboard, `typeText` can
take the app down through an XPC fault in the keyboard's own service — it surfaces
as "Lost connection to the application", with no crash log and no stack, and it
fails tests that have nothing to do with whatever you just changed.

**Pin the destination by id (`-destination 'id=<udid>'`) when you're chasing a
failure.** `name=iPhone 17` also matches "iPhone 17 Pro", so the device you
prepared and the device the test ran on can be different ones — which reads as
maddening nondeterminism.

**Two checkouts of this repo can't both use port 8787.** The second `wrangler dev`
takes 8788, and by default both apps' UI tests still sign into 8787 — so one
checkout's tests write to the other's logbook. Point them at the right one with
`TEST_RUNNER_TE_DEV_SERVER` in xcodebuild's **environment**:

```sh
TEST_RUNNER_TE_DEV_SERVER=http://localhost:8788 xcodebuild test …
```

Passing it as a trailing `KEY=VALUE` argument does nothing — xcodebuild reads that
as a build-setting override, and the tests quietly keep using the default.

**`CoachingUITests` needs a second account for its coach half.** The `DEV_MODE`
bypass only ever signs in as `DEV_USER_EMAIL`, so the coach's session comes from
`TEST_RUNNER_TE_COACH_TOKEN` in xcodebuild's environment, and that test skips
without it; the header of `UITests/CoachingUITests.swift` has the two statements
that mint one in the local D1. The driver's half needs nothing extra. Run the
suite with `-parallel-testing-enabled NO` if the runner fails to launch with
"Application failed preflight checks" — that is a simulator clone failing to
boot, not the test.

**Don't pass `CODE_SIGNING_ALLOWED=NO` when running UI tests.** It's right for the CI
*build* (no signing secret is a prerequisite for green), but an unsigned build has no
keychain-access-group entitlement, so every Keychain call fails with `-34018`
(`errSecMissingEntitlement`). Sign-in still appears to work — the token is cached in
memory for the life of the process — and then silently doesn't survive a relaunch,
which looks exactly like an auth bug in the app.

Each attaches a screenshot **on success**, not only on failure: the progress chart,
the sparklines and the trackmap are drawn in a `Canvas`, so a render that goes wrong
fails no assertion. That is how the x-axis bug was caught — Swift Charts anchors an
automatic numeric domain at zero, so an axis of Unix timestamps started in *1970*
and squeezed a season's progress into a vertical line. Export them with:

```sh
xcrun xcresulttool export attachments --path <result>.xcresult --output-path <dir>
```

Tests that create data delete it again. The dev logbook is shared between them, and
leftovers silently rewrite the dashboard's totals and which event is next. Two tests
do read the example seed, for history no UI can create in a test: a past event's
progress chart, and an upcoming event for the hero slot.

## The recorder

`App/Recording/` is the reason for the rewrite. Three pieces:

- `LocationService` — `CLLocationManager` configured for a track day. The settings
  are the point: `pausesLocationUpdatesAutomatically = false` above all, because
  left on, iOS pauses updates when it decides you've stopped, which happens in pit
  lane and silently ends a recording. Deliberately *not* iOS 17's
  `CLLocationUpdate.liveUpdates()`, which doesn't expose those knobs.
  `CLLocation` becomes a `RawFix` value before crossing to the main actor, so
  nothing non-`Sendable` does — and the fix's **own** timestamp is used, or a
  batched delivery would collapse to one instant and be rejected as
  non-monotonic.
- `FixJournal` — every accepted fix appended to disk as it arrives, one JSON line
  each, so a force-quit costs nothing. (The web app checkpoints the whole
  recording every ~10 s, driven by fix arrival because `setInterval` throttles
  with the screen off.) **NS-15 asks for SQLite via GRDB shared with NS-21's
  store; this is an append-only journal instead** — no dependency, and a better
  fit for a write-per-fix path whose only query is "read it all back". Swap the
  implementation behind this type if NS-21 wants one database.
- `RecordingController` — the app-global lifecycle, owned by the scene so
  navigating away can't end a recording. Evaluates `shouldAutoStop` per fix,
  recovers an unsaved recording at launch, and can adopt an event-less recording
  into an event after the fact (`attach(eventId:)`), which is what CarPlay needs.
- `RecordingBanner` — a recording is visible from every screen, because navigating
  away deliberately doesn't stop it.
- `LinePickerView` + `ReviewScreen` — stopping leads to review, never straight to a
  save: a GPS recording has no lap markers, so the user taps the trace to place the
  start/finish line and the lap list recomputes on every tap. The fitting and
  hit-testing maths live in the Kit (`TraceMap`) where they're unit-tested; the
  view only draws. **`channels` is sent as nil** — per-lap speed channels would
  need `js/import/channels.js` ported, and a half-formed shape is rejected by
  `sanitizeChannels` with a 400. `trace` *is* sent: the best lap's polyline from
  `Geo.bestLapTrace`.

Nothing is destroyed on the way through. A stopped recording stays checkpointed
until it is saved or explicitly discarded (with a confirmation), and a **failed
save keeps it** — the whole point is a phone in a paddock. Saving now goes through
NS-21's write queue, so a save with no signal is queued rather than merely retryable.

## CarPlay

`App/CarPlay/` is NS-19: start and stop a recording from the head unit, talking
**directly** to the recorder — no bridge, no serialization, no JS.

That directness is the whole point of the rewrite here. The Capacitor app reached
CarPlay through five workarounds — a scene delegate, a `CarPlayBridgePlugin` marshalling
commands into JS, `public/js/record/remote.js`, a `PhoneSceneDelegate` that existed
*only* because declaring a CarPlay scene moved the app onto the scene lifecycle and
broke URL handling, and a rule that every in-app browser must be a popover. A
SwiftUI app is scene-based from birth, so none of them have a counterpart. NS-27
deletes them.

Three pieces:

- **`AppServices`** — the app's long-lived objects as shared references. A
  `CPTemplateApplicationScene` is built by UIKit, outside the SwiftUI view tree, so it
  has no `@Environment` to read; this is how the car screen drives *the same*
  recorder the phone does rather than a copy kept in step. `TrackEvolutionApp` seeds
  its `@State` from here.
- **`RemoteRecorder`** — start/stop for a caller with no screen. The event list fetch
  is **best effort only**: signed out, offline, or no event today must all still
  record, because the GPS trace is the irreplaceable part and an unattached recording
  is adopted later by the first event whose record screen it's opened from. The only
  refusal is `gps`, which reads as "No GPS signal" on the head unit rather than a
  silent no-op.
- **`CarPlaySceneDelegate`** — one `CPInformationTemplate`, one Start/Stop button.
  Deliberately that small: this is a driving-task app and Apple's review bar for
  driver distraction is unforgiving. It re-renders on a 1-second timer rather than via
  `withObservationTracking`, because the elapsed readout needs a tick anyway — so
  polling gives state mirroring (start on the phone, the head unit shows Stop) for
  free instead of two mechanisms each doing half the job.

**The event-attachment rule is the only real judgment in it**, and it lives in the Kit
as `RemoteRecording` — ported from `remote.js`, keeping its names. It attaches to an
event whose day range covers today and **never guesses further**, because the costs are
asymmetric: an unattached recording is offered on the dashboard and adopted at review
time, while a misattached one silently corrupts a logbook entry. Overlaps tie-break to
the most recently started event. Day arithmetic is date-only in UTC so a DST transition
can't skip or repeat a calendar day.

It is pinned twice: unit tests ported from `test/unit/record-remote.test.js` (with the
DST cases), and `contracts/logic/remote-attach.json` — 22 cases of the **web**
implementation's actual output, so a change to `remote.js` fails the Swift suite rather
than letting the phone and the head unit disagree about which event a drive belongs to.

One deliberate divergence: `remote.js` sets `location.hash` on start, to land the phone
UI where the recording is reachable. Natively that's unnecessary — `RecordingBanner` is
a `safeAreaInset` on every screen — and moving someone's screen while they drive is
worse than not doing it.

**Fractional days truncate.** A 1.5-day event covers only its start date, because the
JS passes `days - 1` to `Date.UTC`, which floors it. That is mirrored rather than
improved on, since the two clients must agree; fixing it means changing `remote.js`
first. See `fractionalDaysTruncateJustAsTheyDoOnTheWeb`.

### Testing it in the Simulator

```sh
# the CarPlay display; the app must be signed with the granted entitlement
xcrun simctl io <device> enumerate | grep -A3 CarPlay     # confirm the screen exists
xcrun simctl io <device> screenshot --display CarPlay shot.png
```

Enable the display with Simulator → **I/O → External Displays → CarPlay**, then tap the
app icon on the CarPlay home screen — the template only appears once the app is opened
*there*, so a screenshot before that shows the CarPlay springboard, not a bug. Use
**Features → Location → Freeway Drive** (or `xcrun simctl location … start`) for fixes
fast enough to arm the recorder.

## A chart may not eat the page's scroll

`ProgressChart` reads out a point on **tap**, not on drag, and that is not a style
choice.

Every chart in the app sits inside a vertical scroller — the track page's `ScrollView`,
the event page's `List`. A `DragGesture` on the plot takes the touch that would have
started a scroll, so the page refuses to move whenever a finger lands on the chart. On
the event page the chart is a band across the middle of the screen, so the whole page
reads as frozen. Nothing fails: every button works, every other test passes.

`simultaneousGesture` with a dominant-axis guard, and
`LongPressGesture.sequenced(before:)`, were both tried and neither handed the touch back
to the scroller; removing the gesture entirely restored scrolling instantly, which is
what identified it. A tap doesn't compete with a scroll at all.

The cost is scrubbing along the line, which was nice and is not worth a page you can't
scroll. `GestureUITests` pins both halves — that the page scrolls when the swipe starts
on the chart, and that the edge-swipe back gesture still works over the chart and over
the lap list.

## The offline queue outlives the process

`OfflineStore.status.pending` is in-memory, and everything that moves the queue is
gated on it: `flushQueue` returns early at zero, the sync banner says nothing, and a
fresh queueable write is sent **directly** instead of queueing behind what's already
waiting. So the count is read back from the database in `init` — the queue survives a
relaunch and the count has to survive with it.

Without that read the failure is silent and total: writes made in the paddock sit in
SQLite forever, the app stops mentioning them, and they reach the server — if ever —
out of order. It is pinned by `aQueueSurvivesTheProcessThatMadeIt`, which reopens a
store on the same file, and end to end by `OfflineWritesUITests`.

Driving it from the simulator without tapping:

```sh
xcrun simctl privacy <device> grant location-always app.trackevolution
xcrun simctl location <device> start --speed=25 --interval=0.5 <lat,lon> <lat,lon> …
xcrun simctl launch <device> app.trackevolution -recorder -autoRecord
# the journal, readable from the host:
open "$(xcrun simctl get_app_container <device> app.trackevolution data)/Library/Application Support/Recorder"
```

Or the whole thing end to end — record, pick a line, save — as a UI test
(`RecordAndSaveUITests`, ~100 s because the recording has to exceed a minute of
driving before `toParsed` will time it):

```sh
npm run dev
xcrun simctl location <device> start --speed=25 --interval=0.5 <a closed loop…>
xcodebuild test -project apps/ios/TrackEvolution.xcodeproj -scheme TrackEvolution \
  -destination 'platform=iOS Simulator,name=iPhone 17' \
  -only-testing:TrackEvolutionUITests/RecordAndSaveUITests
```

It attaches a screenshot of the review screen on success, not just on failure: the
trace and gate are drawn in a `Canvas`, so a broken render wouldn't fail any
assertion. Export it with
`xcrun xcresulttool export attachments --path <result>.xcresult --output-path <dir>`.

The `-resetAuth` and `-resetRecording` launch arguments (DEBUG only) exist for
these tests: the Keychain token and an unsaved recording both survive a reinstall
by design, which would otherwise make a recording test pass by starting in the
state it was meant to reach. `-pendingRecording` is the inverse — it seeds a
stopped, unsaved recording so the dashboard's banner (and its Discard button) can
be tested without driving one, and it is checked before `-resetRecording` so it
wins when the shared sign-in helper passes both.

Still outstanding from NS-15: the Live Activity / Dynamic Island (the spec
sequences it after the core recorder), the 60-minute screen-locked device run, and
the 90-minute battery measurement — none of which the simulator can answer.

## Ported logic keeps its JS name — and its JS output

Anything ported from `public/js/` keeps the original's function and constant
names, so the two can be diffed by eye, and it brings that file's test cases with
it. So far: `Geo` ↔ `public/js/import/geo.js`, `Recording`/`RecorderCore` ↔
`public/js/record/core.js` (`SCREAMING_SNAKE` constants included — unusual for
Swift, deliberate here), `LapStats` ↔ `public/js/lap-stats.js`, `EventDates` ↔
the date helpers in `public/app.js` plus `fmtDate` from `public/js/format.js`, and
the whole of `Telemetry/` ↔ the video parsers (`public/pdr.js`,
`js/import/gpmf.js`, `channels.js`, `pdr-laps.js`).

`LapStats.cleanLaps` and `OfflineMirrors.cleanLaps` are different functions with the
same name, from different JS files (`lap-stats.js`'s 107% filter, and `offline.js`'s
mirror of `sanitizeLaps`). Both keep their original's name, which is why they live in
separate namespaces.

`EventDates` keeps the JS's **two different clocks**, and the split is load-bearing:
`todayISO` is UTC because `toISOString()` is, while a date the user picked is
formatted in *their* calendar because `<input type="date">` submits it that way. At
10pm in New York those disagree by a day, which is one evening's events landing on
the wrong date.

Agreement is enforced, not assumed. `npm run contracts:logic` runs the **web**
implementation and commits what it produced, and the Swift tests assert this port
reproduces it:

- `contracts/logic/geo-laps.json` — lap times identical to the millisecond,
  geometry to within 1e-9. Breaking the crossing-time interpolation fails it.
- `contracts/logic/recorder.json` — the literal
  `localStorage["recording.pending"]` string a web recording checkpoints to.
  Swift deserializes it and must agree on the trim window, both auto-stop
  decisions, the parsed duration, and the laps a line pick yields.
- `contracts/logic/video-parsers.json` plus the **binary** MP4s in
  `contracts/logic/video/` — the only fixture here whose input isn't JSON, because
  the question is what a decoder makes of a byte stream. Swift parses the same
  bytes and must reproduce lap times to the millisecond with their `estimated`
  flags, coordinates to 1e-9, the session metrics, and every per-lap channel array
  element for element.

`JSMath` exists for the same reason: the JS rounds with `Math.round(v * f) / f`,
which is half-up **toward +infinity**, while Swift's `rounded()` is
half-away-from-zero. That rounding is part of the checkpoint format, and
latitude, longitude and speed all cross zero. `apps/android/core`'s `JsMath` is
its twin — keep the two in step.

## Video import reads the file where it sits

`App/Import/` and the Kit's `Telemetry/` are NS-30: pick a PDR or GoPro clip and
get lap times out of it, on the device the footage is already on. An AiM
SmartyCam `.MOV` goes the same way since NS-55 (`SmartyCam.swift`, tried after
both PDR parsers and before GoPro): its laps are the logger's own, so it never
reaches the line picker, and no best-lap clip is offered for it yet.

**The video is never copied and never uploaded.** Both parsers read the MP4 index
plus the telemetry track's own samples — a few MB for PDR, tens for a long GoPro
`gpmd` track — against an essence one to two orders of magnitude larger they never
touch. A temp copy of a 4 GB clip takes minutes and may not fit in the sandbox at
all, so anything that materialises the file first is the wrong design here. That
rules out the obvious SwiftUI reach: `PhotosPicker`'s `loadTransferable`
materialises a full temp copy before handing anything back. The two no-copy paths
are

- `.fileImporter` → security-scoped `URL` → `FileHandle` (the primary path, no
  permission needed), and
- `PHPickerConfiguration(photoLibrary: .shared())` → `assetIdentifier` → `PHAsset`
  → `requestAVAsset` → `AVURLAsset.url`, which needs a photo-library read
  authorization and an `NSPhotoLibraryUsageDescription`. That prompt is the price
  of not copying, and it is worth paying.

`requestAVAsset` runs with `isNetworkAccessAllowed = false` on purpose: an
iCloud-only clip would otherwise download in full behind a spinner, which is the
one thing to avoid on track-day cellular. It and the not-`AVURLAsset` case (edited
and slow-motion clips are an `AVComposition`, and carry no telemetry track anyway)
each get a stated outcome rather than a hang.

Everything downstream is shared with the recorder. `ReviewScreen` takes a
`ParsedTelemetry` — the shape every parser and `ParsedRecording` produce — so the
line picker, the lap list and the save are one code path. A side effect worth
knowing: because `TelemetryChannels.buildLapChannels` now exists natively, a
*recorded* session stores per-lap channel data too, which it couldn't before.

**Racelogic `.vbo` logs take the same door.** `VBO.parseVboText` is the port of
`public/js/import/vbo.js` — VBOX hardware files and phone lap timers' exports such
as Porsche Track Precision (one column name per line, car channels, a short
`[laptiming]` line that is widened, recordings started and stopped at the line
whose edge crossings are extrapolated) — pinned by `VBOContractTests` against
`contracts/logic/vbo-parsers.json` over the committed `contracts/logic/vbo/*.vbo`.
`Telemetry.parseTelemetryFile(_:name:)` dispatches on the file *name*, as
`parse.js` does, and reads a `.vbo` whole (a text log of a few MB, so the no-copy
rule has nothing to protect). There is no published UTI for the format, so
`Info.plist` declares `com.racelogic.vbo` as an imported type (plain text, `.vbo`)
and lists it in `CFBundleDocumentTypes`; without the declaration a `.vbo` is
greyed out in the file importer, bounces off the event page's drop target, and
"Open with" never offers the app.

**Track Precision's `.csv` export takes it too.** `TrackPrecisionCsv` is the port
of `public/js/import/csv.js`, pinned by `TrackPrecisionCsvContractTests` against
`contracts/logic/csv-parsers.json` over `contracts/logic/csv/*.csv` — including
`lapsFromLaptime` over the fixture's timer tables, since laps come from the
app's own `laptime` column rather than a line. CSV is a system type
(`public.comma-separated-values-text`), so `Info.plist` only lists it in
`CFBundleDocumentTypes`; a CSV that isn't Track Precision's is refused by the
parser with a message rather than by the picker.

Two testing notes. The parsers take a `TelemetryByteSource` and import no UIKit,
SwiftUI, Photos or AVFoundation, so `swift test` exercises them on macOS against
bytes in memory. And `UITests/VideoImportUITests` reaches the import through the
debug-only `-importFixture <clip>` launch argument rather than the system pickers,
which are separate processes whose automation would make the suite flaky about
something other than this feature — everything after the pick is the production
path.

## One value, two screens: the prep checklist template

The list a new event's checklist starts from is editable in Settings and used on
the event page, and those are different screens. `AuthController` owns it —
`checklistTemplate`, `hasCustomChecklistTemplate`, `setChecklistTemplate` — so
both read one value; a Settings editor holding its own copy would look right on
its own screen while the event page kept offering the built-in default.

`EventDates.DEFAULT_CHECKLIST` is the fallback for a user who has never edited it,
and it is a port of `public/js/checklist.js` pinned to it by
`contracts/logic/checklist.json`. It is only a list of strings, but it is *product
copy carried in two clients*: the phone quietly offering a different default from
the laptop is the kind of drift nobody files a bug about.

Editing the template never rewrites a checklist already on an event. Those are a
copy taken when the list was started, and rewriting one would untick items the
driver had already dealt with — `ChecklistTemplateUITests` asserts exactly that.

## Subscriptions: the phone is a purchase terminal

`App/Billing/` is NS-32 phase B — Track Evolution Pro sold through StoreKit 2,
with the **server** owning the entitlement. `StoreController` loads the two
products (`Entitlement.APPLE_PRODUCT_IDS`), sells them, restores them
(`AppStore.sync()`), opens the system Manage sheet, and listens to
`Transaction.updates` from `TrackEvolutionApp.init` for the life of the process.
`PaywallSheet` is what a free account sees; the Settings screen carries the tier
row. Nothing in the app decides tier: every billing route answers with the fresh
entitlement, `AuthController.applyEntitlement` writes it into `me`, and the Kit's
predicates (`Entitlement.isPro`, `canRecord`, `canImport`, …, the port of
`public/js/entitlement.js`) read it.

Three rules are load-bearing, and each one is the difference between a paying
user and a paying user who reads as free:

- **Finish after 200.** A transaction is `finish()`ed only once
  `POST /api/billing/apple` has accepted it. StoreKit never redelivers a finished
  transaction, so finishing first and posting second makes a failed post the last
  anyone hears of that purchase. Unfinished, it comes back through
  `Transaction.updates` and `Transaction.unfinished` on the next launch — a better
  queue than ours, since it survives a reinstall. A 400 or 409 from the server
  *is* finished (neither changes on retry) and its message is shown.
- **The listener is not a view's.** Renewals, Ask to Buy approvals and purchases
  made on another device arrive with no paywall on screen. Start it from a
  `.task` and it dies with the view that started it.
- **Signed out is held, not dropped.** A transaction with no account to land on
  waits — in memory, and in StoreKit — and posts when someone signs in
  (`withObservationTracking` over `auth.state`), with a retry on every return to
  the foreground.

**Grandfathering** is `AppTransaction.shared` on launch: a paid install posts the
app transaction's JWS to `/api/billing/apple/legacy` once per account per server
(`LegacyClaimRecord`, a `UserDefaults` flag; 409 and 400 also count as done, and
Restore Purchases re-runs it past the flag). The cutoff,
`Entitlement.APPLE_FIRST_SUBSCRIPTION_BUILD`, ships **`nil`** — "the app is still
a paid download, so every install bought it" — and mirrors the Worker's unset
`APPLE_FIRST_SUBSCRIPTION_BUILD`. It can't be set earlier: the build number is
Xcode Cloud's, not `CURRENT_PROJECT_VERSION`'s, so phase D reads it off the first
free archive and sets both. Sandbox reports `originalAppVersion` as `1.0`
regardless, which nil treats as paid, so sandbox testers see the legacy path.

**The gates are off.** `Entitlement.gatesEnabled` is `false` until phase D. The
record screen's Start, `ImportScreen` and CarPlay's `RemoteRecorder` all ask
`ProGate.decide(_:entitlement:)` against the *cached* entitlement — offline, the
last `/api/me` stands, so a driver who was Pro at the last sync records — and
`EntitlementTests` covers both states with the constant injected. A 402 is
`APIError.proRequired`, its own case like 401, so a gated read can show the
paywall instead of the sync banner.

### Testing it locally

The `TrackEvolution` scheme runs against `Configuration.storekit` — one group,
the two products at $1.99 / $19.99 with a 14-day free trial, pinned to the Kit's
ids by `EntitlementTests`. That exercises the **UI**: Settings → Subscribe, the
sheet, the purchase confirmation, Restore, Manage. It does not exercise the
server: Xcode's local store signs the transactions, the Worker rejects them
with `400 invalid receipt`, and the app finishes them and shows that message —
which is the correct behaviour for an unverifiable payload, not a bug. The
legacy claim is skipped outright in that environment (`AppTransaction.environment
== .xcode`). Use Xcode's transaction manager (Debug → StoreKit → Manage
Transactions) to refund, expire or approve an Ask to Buy and watch the listener
react.

The **server round trip** needs the sandbox: a TestFlight build, or a device
signed into a Sandbox Apple ID (Settings → App Store → Sandbox Account), with the
products created in App Store Connect and the `APPLE_IAP_*` secrets on the
Worker. Sandbox renewals run in minutes, which is how the renewal → row path is
checked before the price flips. `UITests/CoreScreensUITests` covers the Settings
row and the sheet's mandatory parts (Restore, both legal links) against the dev
server; it needs no store because none of those depend on a product loading.

## The project file is generated *and* committed

`TrackEvolution.xcodeproj` is produced from `project.yml` by
[XcodeGen](https://github.com/yonaskolb/XcodeGen), and the result is committed so
a clean checkout — and CI — builds with nothing but Xcode installed.

Consequence: **don't change project settings in Xcode's inspector.** Edit
`project.yml` (or `Schemes/*.xcscheme`) and re-run:

```sh
brew install xcodegen   # once
apps/ios/generate.sh
```

**A new Swift file under `App/` needs a regenerate too.** XcodeGen resolves the
file list when it runs, so until `generate.sh` picks a new file up it's invisible
to the app target — the symptom is `cannot find 'X' in scope` for a type that
plainly exists. Files under `Packages/` are the exception: SwiftPM globs its own
sources at build time, so the Kit needs nothing. Adding a target, build setting or
capability always means editing `project.yml` and regenerating.

## Load-bearing details

- **Bundle identifier `app.trackevolution`** — identical to the Capacitor app,
  deliberately: the native build ships as an in-place App Store update that keeps
  ratings, the install base, and the Universal Links association served by
  `src/routes/wellKnown.ts`. Do not change it.
- **Deployment target iOS 17.0**, **Swift 6 language mode with complete
  concurrency checking**. The recorder is concurrent by nature; this is enforced
  from the scaffold up rather than retrofitted.
- **The CarPlay entitlement is present and load-bearing.**
  Apple has granted `com.apple.developer.carplay-driving-task`, so NS-19 checks it
  into `App/TrackEvolution.entitlements`. Removing it doesn't break the build — the
  scene just never attaches and CarPlay silently disappears, which no test catches
  because the phone app is unaffected. CI asserts the key is present, and lints the
  entitlements files, for that reason.
  If a device build fails complaining about this key, the provisioning profile
  predates the grant: Xcode → Settings → Accounts → Download Manual Profiles.
- **`Info.plist` location strings are App Review-approved copy** carried over
  verbatim from `mobile/ios/App/App/Info.plist`. Reword them only with a reason.
- The old Capacitor project stays in `mobile/` until NS-27. Read it for plist
  strings and asset sources, but not for structure: its `ViewController.swift`,
  `PhoneSceneDelegate.swift` and `CarPlayBridgePlugin.swift` exist purely to work
  around Capacitor's scene handling and have no counterpart here. A
  SwiftUI-lifecycle app is scene-based from birth.
