# Native stack rewrite — specifications

Work breakdown for replacing the Capacitor shells in `mobile/` with first-party
native apps: **SwiftUI (iOS)** and **Jetpack Compose (Android)**.

## Fixed decisions

These are settled. A spec that appears to require changing one of them is a spec
that needs rewriting, not a decision to revisit.

| | |
|---|---|
| Client stack | SwiftUI (iOS) + Jetpack Compose (Android) — two first-party native apps |
| Backend | **Unchanged.** Cloudflare Workers + Hono + D1, same `/api` and `/auth` |
| Web app (`public/`) | **Unchanged.** Stays as-is, maintained in parallel as a third platform |
| `mobile/` (Capacitor) | Retired at the end, replaced by the native projects |
| Priorities | 1. Background GPS + CarPlay reliability  2. Native feel/performance |

**`src/` must not change.** `npm test` and `npm run typecheck` stay green with
zero backend diffs throughout. NS-03 adds test-side output only. If a spec seems
to need a backend change, stop and raise it.

## The product split

The three clients are deliberately **not** at parity:

- **Native apps own the on-track critical path** — recording, the logbook you
  check between sessions, CarPlay. Fast, offline, reliable with the screen off.
  **Android Auto is the one thing this list promised and cannot deliver:** it was
  built (NS-20) and Google Play rejected it, because Android Auto has no category
  a driving task fits and the POI category it was declared under demands POI
  functionality a lap timer has none of. Apple granted the equivalent CarPlay
  entitlement, Google has no equivalent to grant, and that asymmetry is now a
  permanent feature of the split rather than a gap to close.
- **The web app owns the desk-bound long tail** — logger-file import other
  than video and `.vbo`, year in review, the setup-vs-lap-times correlation. Big
  screen, file drag-and-drop, ships instantly. (The setup notebook itself left
  this list with [NS-40](NS-40-paddock-loop.md): a sheet is filled in at the
  car.)
- **The web app stays the feature frontier.** New ideas land there first and
  graduate to native once proven. **Exporting the logbook**
  ([NS-44](NS-44-web-export.md)) is the latest: Settings → *Your data* on the
  web, through bearer-capable routes, so a phone door later needs no server
  change. **Best-lap video clips ([NS-45](NS-45-best-lap-clips.md)) were the
  one exception and landed native-first**: the cut is a passthrough remux of
  the source video at import time, which the phones get from AVFoundation and
  MediaExtractor/MediaMuxer and the dependency-free web app had to write by
  hand. The web played, downloaded and deleted clips from day one, and
  [NS-47](NS-47-web-clip-upload.md) gave it the remuxer and the upload, so
  the feature is on all three clients now. Saving **every lap** of a PDR
  import ([NS-50](NS-50-every-lap-clips.md)) landed on all three at once, and
  so did compressing clips to H.264 at about 3 Mbps (#430). **Watching** a lap with the charts in step
  ([NS-51](NS-51-video-synced-laps.md)) is for all three too: the web landed
  first (ticket 1, which writes the pure half, `public/js/video-sync.js`, and
  its fixture), and the phones port that half and build their own stages
  (tickets 2 and 3, both landed).
- **The Mac is a fourth *surface*, not a fourth client** (2026-09, epic
  [#230](https://github.com/Richie97/track-history/issues/230)). It runs the
  iPad build as a *Designed for iPad* app — no target, no Catalyst — so it
  inherits the native feature set **minus the recorder**: a Mac has no GPS, and
  `Platform.runsOnMac` closes every door to it. The web-only list above is
  **unchanged** by the Mac: year in review, the two-event
  overlay and the setup-vs-lap-times diff do not come to native because the app is on a
  desk, which is the same rule NS-34 applies to a big screen. A desk-sized
  native client is the standing *argument* for revisiting that list — recorded
  here so the next person does not reopen the debate from scratch — and a
  native macOS target sharing `App/` is the follow-on if the Mac earns one. It
  is not this change.

Consequence: **the telemetry parsers are, with two exceptions, never ported.** That
is the design, not a gap. `js/import/geo.js` *is* ported (NS-13/NS-14) because the
live recorder needs start/finish line crossing to time laps.

The first exception is **video** — `public/pdr.js`, `js/import/gpmf.js`, `channels.js`
and `pdr-laps.js`, ported by NS-30 (iOS) and NS-32 (Android). The split was right about the shape of import
and wrong about that one input: a GoPro clip arrives in Photos over Wi-Fi and a
PDR clip lands in Files off a USB stick, both on the phone and usually before the
laptop is opened. See NS-30 for the argument in full.

The second is **`.vbo`** (`js/import/vbo.js`, 2026-09), for the same reason one
step removed: the assumption that a `.vbo` reaches a laptop on a VBOX's SD card
was true of Racelogic hardware and false of the exporter that actually produces
most of them — Porsche's **Track Precision** app, which records on the phone and
exports its `.vbo` there. Ported as `VBO` to the Kit and `:core` under the same
names, and pinned by `contracts/logic/vbo-parsers.json` over the committed files
in `contracts/logic/vbo/`. Track Precision's other export, its **`.csv`**
(`js/import/csv.js`), followed on the same argument — ported as
`TrackPrecisionCsv`, pinned by `contracts/logic/csv-parsers.json` over
`contracts/logic/csv/`. Everything else on the deferred list stays web-only.

### Post-rewrite feature decisions

Features added after the rewrite shipped, and where they landed:

- **Live lap timing / predictive delta** (2026-08) — **native, both record
  screens.** The recorder is native-only, so its readout is too. The logic is
  `public/js/record/live-timing.js` (a reference module beside `core.js` and
  `remote.js` — the web app doesn't load it), ported as `LiveTiming` to the
  Kit and `:core` and pinned per-fix by `contracts/logic/live-timing.json`.
  The CarPlay and Android Auto templates deliberately do **not** show the
  delta yet: the phone mounted in view is the display, and the car templates
  stay one-glance Start/Stop.
- **Lap delta chart** (2026-08) — **all three.** Rides on the channel-graphs
  panel; the math (`lapTimeSeries`/`deltaSeries` in
  `public/js/channel-graphs.js`) is pinned by `contracts/logic/lap-delta.json`,
  and both chart stacks carry the port (`ChannelGraphs` in the Kit and in
  `:core`, drawn by each platform's `LapChannelChart`) — the delta renders
  above the channels once two laps are highlighted, with the reference lap as
  the zero line.
- **Sector splits + theoretical best lap**
  ([#146](https://github.com/Richie97/track-history/issues/146), 2026-09) —
  **all three.** Rides on the channel-graphs panel like the delta chart: each
  lap is split into thirds of its own driven distance off the same
  elapsed-time series, the highlighted laps' splits are tabulated with the
  session's best per sector marked, and the best sectors sum to a theoretical
  best shown in the session's stats line. The pure half is
  `public/js/sectors.js`, ported as `Sectors` to the Kit and `:core` and
  pinned by `contracts/logic/sectors.json`; the compare-laps screens reuse
  the panel, so the pair's sectors come for free. Built on all three at once
  because the paddock is where "where did the time go" gets asked.
- **Gear ribbon + shift points**
  ([#187](https://github.com/Richie97/track-history/issues/187), 2026-09,
  the first ticket of epic [#193](https://github.com/Richie97/track-history/issues/193))
  — **all three.** Rides on the channel-graphs panel: a stepped band per
  highlighted lap under the RPM trace (gear 0 a gap, runs where the laps
  disagree outlined) and a per-gear upshift-rpm table with factual notes. The pure
  half is `public/js/gears.js`, ported as `Gears` to the Kit
  (`Analysis/Gears.swift`) and `:core` (`Gears.kt`) under the same function
  and constant names and pinned by `contracts/logic/gears.json` — both ports
  assert against the web output, never against each other. The drawing is
  per platform (`gearRibbonSvg` / `GearRibbon.swift` / `GearRibbon.kt`,
  `shiftTableHtml` / `ShiftTable.swift` / `ShiftTable.kt`), and the ribbon is
  hand-rolled on a canvas on both phones: a run of one gear is a filled
  rectangle with a label in it, which is a bar chart of nothing.
- **Panel tabs + limit marks**
  ([#188](https://github.com/Richie97/track-history/issues/188), 2026-09) —
  **all three.** The epic's rule was that the panel gets an information
  architecture before its second chart, so every panel now has one question
  per tab — Time / Inputs / Grip, with Car reserved for the scalars (#190)
  and so not offered yet — and #188 rides on it: `wheelSlip` and the
  ABS/TC/VSC `flags` become marks on the best-lap track map (placed by
  driven-distance fraction, since the stored trace is the best lap only),
  shaded bands on the brake / throttle / steering traces for each
  highlighted lap, a legend under the map, and a places-count line in the
  session stats. Colour is by kind, not severity, with shape and fill as the
  second encoding. The pure half is `public/js/limits.js`, ported as
  `Limits` to the Kit (`Analysis/Limits.swift`) and `:core` (`Limits.kt`),
  pinned by `contracts/logic/limits.json`. One platform note worth keeping:
  on iOS the bands are drawn in `.chartBackground` rather than as
  `RectangleMark`s, because a second mark kind beside the lines breaks the
  one-homogeneous-`ForEach` rule `LapChannelChart` documents.
- **Friction circle**
  ([#186](https://github.com/Richie97/track-history/issues/186), 2026-09,
  epic [#193](https://github.com/Richie97/track-history/issues/193))
  — **all three.** The epic's highest-coaching-value ticket and its first
  genuinely new chart *type*: `latG` against `longG` as a square scatter on
  the panel's Grip tab, over a dim envelope of the session's other laps, with
  a dashed reference arc at the session's own 99th-percentile combined G and
  a quadrant read-out (the share of loaded samples spent braking-while-
  cornering and cornering-while-on-the-power) under it. It does not ride the
  stacked distance-axis multiples — a circle has to look like a circle — so
  it takes its own square container inside the tab, which is what the tab IA
  from #188 exists to allow. The pure half is `public/js/grip.js`, ported as
  `Grip` to the Kit (`Analysis/Grip.swift`) and `:core` (`Grip.kt`) under the
  same function and constant names and pinned by `contracts/logic/grip.json`;
  the drawing is per platform (`frictionCircleSvg` / `FrictionCircle.swift` /
  `FrictionCircle.kt`), hand-rolled on a canvas on both phones for the same
  reason the gear ribbon is: this is a polar picture, and a point mark per
  sample inside the panel is the "chart of this many marks never settles"
  hazard `LapChannelChart` documents.
  Three things carry across the ports. The stored `latG` is a **magnitude**
  (pdr.js stores `abs`), so the side comes from the sign of the `steering`
  trace and a lap without one plots one-sided — a legitimate outcome, not a
  bug to work around. **Braking plots up**, against the sign of the stored
  value, because deceleration is the one axis with a fixed place in a
  driver's head. And the 20 m grid smooths peaks, so the view is the shape of
  grip usage, not peak G.
  Marking a point — showing its distance on the channel charts and ringing
  the place on the best-lap track map — is a **tap** on the phones (NS-34
  ticket 3) and a **hover** wherever there is a pointer: the web, an iPad with
  a trackpad, an Android tablet or Chromebook with a mouse (ticket 5). The two
  are additive, and hover is filtered to a real pointer at the source, so a
  finger dragging across the plot is still just a scroll.
- **Balance — understeer or oversteer**
  ([#189](https://github.com/Richie97/track-history/issues/189), 2026-09,
  epic [#193](https://github.com/Richie97/track-history/issues/193))
  — shipped **web first** for the reason the friction circle was (the `yaw`
  trace is trivially all-three, but the balance scatter and the per-corner
  summary were new surfaces the frontier rule says to prove at a desk
  first), and now **all three**: it is the reading amateurs most often get
  backwards, so it graduated with the next port. `yaw` against `steering` as
  a scatter with the speed dependence divided out (y is yaw rate ÷ speed, so
  a neutral car is one dashed reference line rather than a fan per speed, and
  colour stays lap identity), plus a per-corner table — corners are stretches
  of sustained |latG| from `public/js/corners.js`, the reusable segmentation
  primitive the ticket asked for — reading each corner per highlighted lap
  and pooled, and a *Balance* cell in the session stats strip (one word and
  its corners, `balanceTendency`). The pure half is
  `public/js/balance.js` + `corners.js`, ported as `Balance` and `Corners` to
  the Kit (`Analysis/Balance.swift`, `Analysis/Corners.swift`) and `:core`
  (`Balance.kt`, `Corners.kt`) under the same function and constant names and
  pinned by `contracts/logic/balance.json` and `corners.json`; the drawing is
  per platform (`balanceScatterSvg` + `balanceTableHtml` /
  `BalanceScatter.swift` / `BalanceScatter.kt`), hand-rolled on a canvas on
  both phones for the friction circle's reason. Unlike that chart the plot is
  deliberately **not square** — the axes carry different units — and **more
  rotation is up**, so oversteer sits above the reference line; on the phones
  the corner's place on track and its peak G ride under its label rather than
  in columns of their own, which is what keeps the table inside the width.
  A corner row answers a **tap** on every client and a **hover** wherever
  there is a pointer (NS-34 tickets 3 and 5). The samples themselves stay
  untappable on the phones: a point is one 20 m sample of one lap, and the
  reading it belongs to is the corner's, which is the row.
  The decisions every client inherits: v1 is
  **relative** — the reference is the session's own response at the corner's speed
  (`balanceReference`: the fitted low-speed gain and understeer gradient, or
  the median yaw gain when the session can't be fitted) rather than the
  rigorous bicycle model's `v·δ/L`, so a car that pushes everywhere
  reads neutral everywhere and the view finds the corner that differs; the yaw/steering
  sign alignment is *measured* per session (`yawSign`), never assumed; and
  readings are per corner, never per sample, because yaw lags steering on
  entry and leads it on exit. The two constants the exact version needs are
  on the garage's vehicle record since
  [#208](https://github.com/Richie97/track-history/issues/208) (`wheelbase_mm`
  and `steering_ratio`, pre-filled from the car catalog and measurable from
  the driver's own laps, #221–#223); the absolute reading that would consume
  them is #189's follow-up and is not built on any client yet.
- **Session health strip**
  ([#190](https://github.com/Richie97/track-history/issues/190), 2026-09,
  epic [#193](https://github.com/Richie97/track-history/issues/193))
  — shipped **web first**, and the strip is now on **all three**, and since
  [NS-40](NS-40-paddock-loop.md) so is the setup-sheet loop. The panel's Car tab, finally filled: the
  fourteen per-lap scalars plus per-lap peak boost as small multiples (a card
  per figure with the session's number by that channel's own rule and a
  sparkline across the laps), threshold shading in the garage's wear
  vocabulary rather than alarms, the cross-corner tire spread per lap, fuel
  burn and laps remaining, and a per-lap table. The pure half is
  `public/js/health.js`, ported as `Health` to the Kit
  (`Analysis/Health.swift`) and `:core` (`Health.kt`) under the same names
  (`HEALTH_DEFS`, `lapValue`, `healthStatus`, `sessionHealth`, `tyreSpread`,
  `fuelBurn`, `hotPressures`, `suggestCold`, `healthSummary`) and pinned by
  `contracts/logic/health.json`; the drawing is per platform
  (`healthStripHtml` / `HealthStrip.swift` / `HealthStrip.kt`). `pressureLoop`,
  which takes a setup sheet, ported with the notebook in NS-40 — with
  `nextTimeNote`, `recordHotSheet` and `nextDaySheet` — and is pinned by
  `contracts/logic/setups.json`.
  Two layout decisions differ on a phone and are stated in both ports: the
  web's **per-lap table appears at expanded width only** (fifteen columns is a
  desk layout, so on a phone the sparkline plus the session figure is the same
  question answered in the width available — NS-34 ticket 3 draws the table
  where there is room, in a card of its own so it keeps its own accessibility
  summary), and the cards go two to a row on a phone, auto-filling above it.
  Three decisions a port inherits: the reduction is the importer's
  (`SCALAR_NAMES`), restated only so the view can say "peak" / "min" / "at
  lap end" — the one derivation is boost's per-lap peak off the trace; both
  threshold bounds are inclusive and a floor (`low: true`) shades below its
  lines; and values stay in the stored units (°C, kPa) with display
  conversion a separate step, so the fixture pins numbers rather than a
  locale — the web shows °F and psi, the phones may choose. The
  **tire-pressure loop** — the sheet's cold pressures, the import's hot ones
  and a per-vehicle target (`vehicles.target_hot_psi`, the one schema change)
  becoming the cold pressure to start from next time, recorded onto the day's
  sheet with a *next time* note that copies forward — reached the phones with
  the notebook in [NS-40](NS-40-paddock-loop.md). On the web it sits on the
  Car tab; on both phones it sits **under the notebook on the event page**,
  fed by the latest session that recorded tire pressures, because below
  expanded width the channel panel is a sheet (iOS) or a destination
  (Android) and the last session out is the one the next colds are for.
- **Session conditions**
  ([#191](https://github.com/Richie97/track-history/issues/191), 2026-09,
  epic [#193](https://github.com/Richie97/track-history/issues/193))
  — **all three**, in one change rather than web-first: the pieces are small
  on each client and the question ("was it actually a hot afternoon?") is one
  a driver asks in the paddock as much as at a desk. Three views: the ambient
  a session recorded, in its header; a **faint wash behind the track page's
  best-lap-per-event chart**, one cell per event, deepening with the air
  temperature, with a key under it; and the track's elevation change on its
  summary line. The pure half is `public/js/conditions.js`, ported as
  **`SessionConditions`** to the Kit (`Analysis/SessionConditions.swift`) and
  `:core` (`SessionConditions.kt`) under the same function and constant names
  (`sessionAmbientC`, `eventAmbient`, `ambientMidC`, `trackElevationM`,
  `tempText`, `ambientText`, `elevationText`, `conditionsBand`, `bandAlpha`,
  `bandLabel`, `BAND_MIN_EVENTS`, `BAND_MIN_SPAN_C`) and pinned by
  `contracts/logic/conditions.json`; the *type* name is the one deliberate
  divergence, since `Conditions` is already the dry/damp/wet enum on `Event`
  in both ports. Four decisions a port inherits. **Recorded beats typed, and
  never overwrites it** — `eventAmbient` prefers the sessions' recorded range
  over the manual `temp_f` and nothing writes one from the other. **Per
  session, only what was measured**, because repeating the event's typed
  figure down the page is one number wearing four hats. **A cell with no
  reading draws nothing**, not the coolest shade, and the band is skipped
  entirely under `BAND_MIN_EVENTS` / `BAND_MIN_SPAN_C` — a uniform wash shows
  nothing and implies something. And **ties round toward +infinity**, matching
  JavaScript's `Math.round`: Swift's `rounded()` and Kotlin's `round()` are
  half-away-from-zero and disagree by a degree on every freezing morning,
  which is why the fixture probes -12.5 and -0.5 °C. The band is a wash rather
  than a second series on every client (a line would read as a comparison),
  and the chart speaks `bandLabel` in its accessibility description, since the
  shading is exactly what a screen-reader user cannot see. Two schema notes:
  `sessions.ambient_c` / `elevation_m` (migration 0020) are trigger-maintained
  from the channel blob like `laps.device_timed`, so the event query can
  aggregate them (`ambient_lo_c` / `ambient_hi_c` / `elevation_m`, in the
  golden captures and both `Event` models) — and they are outside the Pro
  strip, so a free account sees the temperature without the traces. Intake air
  temperature is deliberately not part of this: it is a heat-soak signal about
  the car, and belongs with the health strip.
- **Per-track leaderboards** (2026-08) — **all three.** Strictly opt-in
  (`users.leaderboard_opt_in`); `GET /tracks/:id/leaderboard` is in the golden
  contract, and every client renders the board and the Settings opt-in with
  the same privacy copy. Since 2026-09 the board is **its own screen behind a
  *Leaderboard* button on the track page** — `#/track/:id/leaderboard` on the
  web, a pushed `Route.leaderboard` on iOS, a `Route.Leaderboard` destination
  on Android — rather than a section of that page: the page is the driver's
  own history and the board was costing it a screen of space, and a driver who
  does care wants to read it before they are on it. Shown for every catalog
  track, first event or not. The opt-in write stays off
  the offline queue everywhere — publishing your name shouldn't replay
  silently later. Since [NS-33](NS-33-leaderboard-device-timed-laps.md)
  (2026-09) the ranking covers **device-timed laps only** — those with a
  matching entry in the session's `channels` blob, recorded as the
  trigger-maintained `laps.device_timed` — so a typed time or an event's
  manual best never reaches a leaderboard. Server-side and retroactive; the
  response shape didn't change, and every client's leaderboard says
  the rule and explains a row slower than the logbook's own best. Since
  [NS-35](NS-35-leaderboard-lap-detail.md) (2026-09) a row can **open**: the
  ranked lap's racing line and channel traces, with the viewer's own best at
  the track laid over it through the same `alignLapPair` the two-lap compare
  uses. That is a **second, separate consent** — `users.leaderboard_share_laps`
  (migration 0021), default off — because the original opt-in copy promises
  "exactly two things" and a driver who agreed to that has not agreed to
  publish their telemetry; opting out clears both flags in one statement. Only
  the *ranked* lap is reachable, never the session or the rest of the logbook,
  and what it carries is built by allow-list in `src/lib/leaderboard.ts` so a
  per-lap scalar added later stays private without anyone remembering to
  exclude it.
- **Large screens** (2026-09, [NS-34](NS-34-large-screens.md), epic
  [#214](https://github.com/Richie97/track-history/issues/214)) — **native
  only, presentation only.** Both apps ran on iPad and foldables with a phone
  column stretched to the window; NS-34 gives them a shared **layout class**
  (compact / medium / expanded, by window width, never by device), caps and
  centres the phone layout at medium width, and at expanded width goes
  two-pane with the dashboard as the list. The point is not tablet features:
  it is that the phone layouts made width sacrifices the README records —
  the channel panel as a sheet rather than beside the map (which is why the
  friction circle's and balance scatter's hover stayed web-only), the health
  strip's missing per-lap table, the tables' place-and-peak-G-under-the-label
  columns — and a wide window takes every one of them back with no new logic
  and no new fixture. Web-only features **stay web-only** at every width; a
  big screen does not reopen the deferred list. The one foldable feature is
  the tabletop-posture recorder on Android, and the iPad ones are pointer
  hover on the charts and dropping a clip on an event to import it.
  **Ticket 1 has landed** ([#215](https://github.com/Richie97/track-history/issues/215)):
  the layout class exists on both platforms with its breakpoints pinned by a
  unit test each, `PAGE_MAX` and `--page-gutter` are emitted by both token
  generators, and every logbook page is capped, centred and grid-filled above
  phone width. Two things it turned up are worth carrying into ticket 2. The
  iOS app needed its **first unit-test target** (`apps/ios/Tests`) to hold the
  breakpoints, because the Kit cannot — a fact the spec implied and no ticket
  stated. And the two platforms **classify a phone in landscape differently**:
  UIKit's `.compact` horizontal size class keeps an iPhone one-column whatever
  its width, while Android reads width alone and puts a 915dp Pixel window in
  expanded. That is free while medium and expanded are the same layout, and it
  is the two-pane ticket's decision to make.
  **Ticket 2 has landed** ([#216](https://github.com/Richie97/track-history/issues/216)):
  the shell is list-detail at expanded width on both platforms, with the
  dashboard as the list pane, selection marked on the row the detail is
  showing, and an empty state that names the next upcoming event. The design
  that made it cheap is worth remembering: **one path with two roots**. Neither
  platform gained a route, a second navigator or a width-dependent branch in a
  deep link — iOS keeps the single `AppRouter.path` and swaps only the stack's
  root, Android keeps `Route.Dashboard` as the start destination and changes
  only what that destination draws. The recorder and the importer own the whole
  window at every width, which is the one place the two-pane layout is refused
  on purpose. One dependency note: Android's `compileSdk` is now **37**, because
  `androidx.compose.material3.adaptive` 1.3.0 requires it; `targetSdk` stays 36,
  and the two are unrelated knobs.
  **Ticket 3 is complete** ([#217](https://github.com/Richie97/track-history/issues/217)):
  the event page now splits again inside the detail, into the page and an
  analysis column carrying the selected session's track map above its channel
  panel. The session cards' channel control becomes a *selection* at expanded
  width — the iOS sheet and the Android inline panel both stand down — and the
  best lap's channel-carrying session is pre-selected. The sector and shift tables turned out to need no
  wide-column work — neither carries a place or a peak G under a label, so that
  sentence in the spec is about the balance table alone. Sector headings are a
  hit source, the track page's two-lap compare opens as its right column, and
  the vehicle page splits into consumables and the selected part's
  measurements (the track-hours ledger that sat under them was dropped in
  2026-09 on every client — the tile carries the total and each event's own
  form carries its override — and an *Edit car* form joined the page in its
  place). One rule the ticket left behind:
  these chart cards are each a *single* accessibility element, so anything
  tappable added inside one needs a named accessibility action on the card as
  well, or it ships unreachable with VoiceOver and TalkBack.
  The **health per-lap table** and the balance table's **place / peak G
  columns** have landed at expanded width — both the reversal of a sacrifice
  this README records, and both gated on the *column's* width rather than the
  window's class, since the panel is itself a narrow column at expanded width.
  **Tap-to-mark cross-linking has landed** — the thing the column was for.
  Tapping a friction-circle sample marks that driven distance across every
  chart on the shared axis and rings the place on the best-lap track map, which
  is the web's hover behaviour and the entry this README had listed as
  web-only *because* both native panels were sheets. It brought one new port
  with it: `TrackMap.traceIndexAtFraction` (`public/js/trackmap.js`'s pure
  half) in the Kit and `:core`, pinned by `contracts/logic/trackmap.json` —
  and worth knowing, it walks **cumulative chord length rather than sample
  index**, because a trace is denser where the car was slower and indexing is
  wrong by whole corners. The balance corners and the sector headings went
  through the same seam after it.
  **Ticket 5 has landed** ([#219](https://github.com/Richie97/track-history/issues/219)):
  pointer hover on the analysis panel, the panel's keyboard shortcuts, and
  dropping a clip onto an event page to import it. Three things are worth
  carrying. **Hover mirrors tap, and never replaces it** — a tap *parks* a
  mark and a pointer only *borrows* one, so a mouse crossing a plot somebody
  had tapped hands the tapped mark back when it leaves; the rule is one line
  in each language and the wrong way round reads just as well, which is why it
  has a test on both platforms. Hover is offered exactly where a tap already
  points (the friction circle's samples, the balance corners, the sector
  headings, and the traces' read-out on iOS), and is **filtered to a real
  pointer**, so touch behaviour is untouched. **The shortcuts are titled
  buttons** (`1`–`4` tabs, `[` / `]` step the lit lap, ⌘F hides the friction
  circle's envelope) rather than key-press handlers, because that is what puts
  them in the iPad's ⌘-key overlay by name — a shortcut nobody can discover is
  one nobody uses — and the two that no visible control carries are hidden
  zero-sized buttons, which does register. And **the drop is where the
  no-copy rule nearly broke**: `loadInPlaceFileRepresentation` yields a URL
  valid only inside its callback, and a provider that refuses to share the
  original hands back a copy it deletes the moment you return, so the handler
  opens the security scope for the first case and moves the file out for the
  second. A test over a real `NSItemProvider` caught that; a manual drag would
  have caught it later.

  **Ticket 4 has landed, and the epic is complete**
  ([#218](https://github.com/Richie97/track-history/issues/218)): foldable
  postures on Android. Posture is not width and is kept out of `LayoutMetrics`
  for that reason — a half-open Fold is the same dp as a flat one. `androidx.window`
  is confined to four lines that read the window; the decision is a pure function
  over three plain values, so every posture is unit-tested without a foldable.
  Tabletop is the one new feature: the recorder puts its live timing above the
  crease and its controls below, split at the real hinge. Book posture moves the
  two-pane gutter onto the seam.

  The **audit** is the part worth remembering, because the spec asserted the
  opposite. `RecordingFlow` — the held review pick, which NS-34 says sits "above
  the view tree for exactly this reason" — was built in `onCreate` and died with
  the activity on every configuration change, while the flag that *reopens* the
  review is saveable and survived. Folding a device mid-review therefore landed
  you on an empty review screen. Nothing had noticed because nothing had folded
  a device and nothing tested a configuration change. It is a `ViewModel` now.
  Two smaller finds went with it: three vehicle-page confirmations in bare
  `remember`, and a channel panel whose saveable state had never been through a
  restore in a test — `rememberSaveable` fails at runtime, not at compile time,
  so "it is saveable" was an inspection rather than a fact until
  `StateRestorationTester` said so.

- **Season Wrapped** (2026-09, [NS-36](NS-36-season-wrapped.md)) —
  **web-first, server-computed.** Year in review as a story: full-screen cards
  for the season's numbers, the most-driven track, the biggest improvement,
  the fastest lap and the favorite tire, ending on a poster the driver can
  share as an image, with a dashboard hero from 1 November to 31 January. Web
  first by the frontier rule, and portrait-first because the link is opened on
  a phone. The two new stats — **track miles** (`track_catalog.length_m`,
  migration 0026, with the driver's own telemetry as the fallback) and the
  **favorite tire** (the garage's `eventsInWindow` rule) — are computed in
  `src/lib/wrapped.ts` behind `GET /api/wrapped/:year`, not on the client like
  `year-review.js`, because they need the catalog and every session's channel
  blob. That choice is what makes a native Wrapped next year an endpoint plus a
  screen rather than a port. The story and the share are **Free**; the tire
  and top-speed cards are **Pro** and draw locked on a free account. A link-out
  from the phone apps was considered and refused: bearer-authenticated apps
  cannot hand a signed-in session to the phone's browser, so the link would
  land on the web login.
  **The native decision came forward to the first November (2026-09):** both
  apps ship the story rather than waiting a year, which cost what the
  server-side choice promised — an endpoint client (`wrapped(year)`), a screen,
  and the one pure layer ported as `WrappedStory` (the reveal window, the card
  list with its locked/skipped rules, the poster's words), pinned by
  `contracts/logic/wrapped.json`. The public share page stays web: a shared
  season is a URL, and the web is where a URL lands. Its link-preview *image*
  does not (2026-11, #155): the picture is uploaded by the client that opens
  the season, so a driver who only has the phone would share a link with the
  brand card for ever — both apps draw and send it too (`WrappedPreview`, with
  `previewLines` / `previewSignature` in `WrappedStory`, pinned by the same
  fixture).
- **Lap detail** (2026-09, [#267](https://github.com/Richie97/track-history/issues/267)
  iOS, [#268](https://github.com/Richie97/track-history/issues/268) Android) —
  **native only, by design.** On the phones every lap row on the event page
  opens a screen of its own: the time and the gap to the session's best, the
  racing line when this is the lap the session's trace was drawn from (the
  best — the trace is one polyline per session), the lap's own channel traces
  through the existing panel with a one-entry blob (the leaderboard lap's
  trick), a facts card off `CompareLaps.lapMetrics`, and a *Compare laps*
  control that opens the session's multi-lap overlay with this lap lit beside
  the best — a sheet on iOS, a destination (`Route.SessionCompare`) on
  Android, where the session card no longer inlines the panel. Everything
  below the time is optional and a hand-entered lap is a time and a sentence.
  The web keeps its chips-are-the-lap-list layout with the best lap
  pre-selected: at a desk the overlay is already one click away, and a page
  per lap would be a detour there. The rule lives on each platform rather
  than in `contracts/logic/` because there is no web implementation to pin it
  to — the first deliberate exception to the frontier rule, taken because the
  screen is a phone's answer to a phone's problem (a lap list too narrow to
  hold the chips and the charts at once).
- **Track-day costs**
  ([#147](https://github.com/Richie97/track-history/issues/147), 2026-09) —
  **web first**, by the frontier rule. An event carries four optional cost
  line items (entry, fuel, travel & lodging, misc; integer cents, migration
  0025), and the web rolls them up per track, per car (beside the garage's
  parts spend, on `GET /api/garage`) and in year in review — which is
  web-only anyway and is where the headline lives: what a track-year cost per
  second its best lap dropped. The question the feature answers ("what did
  this season cost, and what did it buy?") is an off-season desk question,
  so the entry form and the roll-ups land on the web and graduate once
  proven. **The models are all-three now**, because the change is coordinated
  by construction: both `Event` / `EventDraft` / `EventPatch` decode and
  carry the line items and the computed `cost_cents`, the offline patches
  copy them through, both `OfflineMirrors.recomputeDetail`s compute
  `costCents` (null when nothing was entered — not zero, so an uncosted day
  never reads as free), and both `GarageVehicle`s decode
  `event_cost_cents` / `parts_cost_cents`. A phone edit therefore never
  drops a cost the web entered. Since [NS-40](NS-40-paddock-loop.md) both
  phones **enter and show them** too — the four fields behind a *What it
  cost* disclosure on the event form, a *Cost* tile and breakdown on the event
  page, and the Pro roll-ups (`canViewSpend`) on the track and car pages; the
  form helpers are `Costs` in the Kit and `:core`, pinned by
  `contracts/logic/costs.json`. Year in review, and so the cost-per-second
  headline, stays web-only. Costs are
  private: `GET /api/share/:slug` strips the line items and the total like
  notes.
- **Front / rear tires, part sizes and the Equipped switch** (2026-09,
  migration 0029) — **all three**. The server gained `tires_front` /
  `tires_rear` part kinds, a free-text `parts.size`, and `part_mounts` — the
  stretches a part was on the car, which the wear math now accrues over — with
  `POST /parts/:id/equip | /unequip`, and a refresh on a *retired* part ("buy
  another set of those"). Both `Part`s decode `size`, `equipped` and `mounts`,
  both `PartKind`s carry the two new kinds (and, since 2026-12, `wheels` — a
  plain kind that swaps only with itself, labelled in all three), and both vehicle pages carry what
  the web one does: *On the car* and *Spares* sections in the car's own kind
  order, an Equipped switch per card that **never writes on its own** — it
  opens a confirm (an `EquipSheet` on iOS, one case of the page's single
  `.sheet`; an inline confirm row in the card on Android, as on the web) with the swap date bounded by the
  part's mounts and the parts it takes off named first — a size field, an
  Equipped toggle when adding a part, and a Refresh per retired part. The
  sentences and the swap choice are `Garage.equipSwapKinds` / `equipSwapsOff`
  / `partTitle` / `equipNote` / `addSwapNote` in the Kit and `:core`, the first
  three pinned by `contracts/logic/garage-status.json`. The setup sheet's two
  new tire refs (`tires_f_id` / `tires_r_id`) are in both native `SetupSheet`s
  since NS-40, and both phones' notebooks pick them.
- **Share-page OG meta** (2026-08) — **server-side**, no client work: the
  Worker injects per-slug tags into the SPA shell for `/share/:slug`.
- **AI assistants over MCP** (2026-09, epic
  [#314](https://github.com/Richie97/track-history/issues/314)) —
  **server-side**, and so on every client at once: a Pro user connects Claude,
  ChatGPT or any MCP client to `https://trackevolution.app/mcp`, signs in on
  the Worker's own consent page, and the assistant reads the logbook through
  read-only tools. No client ships code for it. The one client surface is
  Settings' list of connected assistants with *Disconnect*, which is
  **web-only for now** (`GET` / `DELETE /api/me/connections`) — a phone user
  disconnects in the assistant itself or on the web; the native Settings rows
  are a follow-up, not a gap in the feature. The in-app AI Coach (below) is
  the part that needs native work.
- **Events find their car after the fact** (2026-12) — **server plus all
  three clients.** A car added to the garage, or renamed, claims every
  unlinked event whose car text already names it (trimmed,
  case-insensitive — the server's existing match), so no client needs code
  for that half. The other half is an offer on each Garage tab: **Cars in
  your events** lists the car names on unlinked events that the garage
  lacks, each with *Add to garage*. It is the same screen on every client
  for the reason NS-37 gives the garage — the cars are the other half of
  the app — so `unmatchedCars` in `public/js/garage.js` is ported to
  `Garage` in the Kit and `:core` and pinned by
  `contracts/logic/garage-unmatched.json`. A row can also be handed to a car
  the garage already has — *Change to garage car…* — through
  `POST /vehicles/:id/claim`, which links the events and rewrites their car
  text to the garage name. **Web only so far** (2026-12): the route is free
  and takes no new model, so each phone owes only the picker on its row.
- **Personal API tokens** (2026-12) — **server plus web only**: a driver
  mints a `te_pat_` token in the web's Settings and their own scripts add
  events, sessions and laps through the existing logbook routes. Managing
  tokens (`GET` / `POST` / `DELETE /api/me/tokens`) is **web-only**, on
  purpose: a token is for a script on a computer, and the phones already
  write the logbook as themselves. No native client ships code for it.
  **Pairing a device** (RFC 8628) is the same split: the approval page is
  the Worker's own `/device`, which a phone opens in its browser from the
  device's QR code; neither native app needs code for it. **Raw telemetry**
  (`POST /api/events/:id/sessions/telemetry`) is server-only: it is the
  importer run on the server for a device that sends samples, and the apps
  keep importing on the device.
- **The AI Coach** (2026-11, epic
  [#314](https://github.com/Richie97/track-history/issues/314),
  [NS-58](NS-58-ai-coach.md)) — **all three clients** (server and web #318,
  #319; iOS and Android ticket 6, #320): an in-app debrief on
  the driver's own Anthropic, OpenAI or Google Gemini account, Pro, opened from a session,
  the two-lap compare and an event. It is on the list for all three clients
  because a debrief is read in the paddock, between sessions; it is on no car
  surface and never runs during a recording. The phones are thin: all the
  model work is the Worker's. Each ports `canUseAICoach` and the pure half of
  `public/js/ai-coach.js` under the same names (the entry points, the
  context, the SSE parser, the reply's Markdown subset as
  `coachMarkdownBlocks` / `coachBoldRuns`, the notes label), pinned by
  `contracts/logic/ai-coach.json` and the recorded
  `contracts/streams/ai-coach.sse`; what each platform owns is the key store
  (Keychain / encrypted prefs, never backed up), the streaming view (a sheet,
  or the side column at expanded width) and the three entry points.
- **Share with a coach** (2026-09, [NS-38](NS-38-coach-sharing.md)) — **all
  three, both halves** (granting and viewing), server first. On Android
  (ticket 4) the ports are `:core`'s `Coaching` and `Profile`, pinned by
  `contracts/logic/coaching.json`; a student's logbook reuses the owner's
  screens through `LogbookOwner` rather than copying them, and the invite QR
  code is zxing's encoder (`com.google.zxing:core`) drawn on a Compose canvas
  rather than a share-sheet-only v1 — a pure-Java jar with no reflection, so
  R8 needs no keep rules. It is not a third tab: a student opens as a pushed
  destination on the Events tab.
  iOS (ticket 3): the Coaching page from Settings, the profile form,
  the `/coach/<token>` Universal Link's accept screen and a QR code for the
  invite, with the owner's event, track, lap, compare and vehicle screens
  reused under `LogbookOwner.student` rather than copied. The channel
  panel's gates read **the student's** tier on every client.
- **The racing line on a real map** (2026-11, [NS-53](NS-53-track-map-on-maps.md)) — **all
  three**, built: the anchor (ticket 1), iOS (ticket 2), Android (ticket 3)
  and the web (ticket 4). Android ships Line-only until its restricted Maps
  key exists. The best-lap trace opens in a
  full-window viewer over satellite imagery (MapKit on iOS and the web,
  Google Maps on Android) with pan, pinch and rotate. A stored trace has no
  position today, so sessions gain a `trace_geo` anchor first; older ones
  borrow one from a newer session at the same track.
- **Coach comments** (2026-11, [NS-52](NS-52-coach-comments.md)) — **all
  three, both roles**; built on the web, Android and iOS. A coach comments on a
  student's session, lap or a place on a lap, in a thread private to that
  coach and the student; the student replies. It is the one write a coach
  makes, and it goes through the coach's own `/api/coaching/students/:id/…`
  routes, so the coach mount stays GET-only.
- **Subscriptions** (2026-09, [NS-32](NS-32-subscriptions.md)) — **all three,
  server-owned.** The $1 up-front purchase becomes Track Evolution Pro at
  $1.99/month or $19.99/year, sold through StoreKit 2 and Play Billing and
  verified by the Worker, which is the only thing that decides tier. Freemium,
  not a hard paywall: **Free is the logbook, Pro is the analysis** (recorder,
  telemetry import and channel data, garage consumables, setup notebook, year
  in review) — the tier table in NS-32 is where every later feature gets its
  row before merging. Existing buyers are Pro for life. **No write route ever
  checks entitlement**, so a lapse can't make the offline queue drop a
  recording. This is the deliberate exception to the rewrite's *`src/` must not
  change* rule: the rewrite is closed, and this is a product change that lands
  in `src/` first. The gates went live in phase D: `requireEntitlement` on the
  garage consumables and the setups routes, `stripProFields` on the one field
  (`sessions.channels`), and the client gates on the recorder and the importer.
- **Web checkout** (2026-10, [NS-49](NS-49-stripe-web-checkout.md)) — **web
  only, on purpose.** The web, the one client with no store, sells the same
  Pro through Stripe Checkout and the Stripe portal, as a fourth `provider` on
  the same server-owned entitlement. Neither phone app links to it, mentions
  it, or can tell a web subscription from any other: the server reports a
  `stripe` source to a bearer token as `null`, because both apps decode the
  source as a closed enum (a new value would break `/me` on every installed
  build) and because App Review forbids an app pointing at an outside
  purchase. A phone shows a web subscriber *Pro · renews …* and nothing to
  manage. Opening the phones to it would mean an unknown-tolerant decoder in
  both apps, an adoption wait, and only then lifting the mask — a spec of its
  own, since it has a rollout.
  Since 2026-09 ([#264](https://github.com/Richie97/track-history/issues/264))
  the strip keeps the **speed, throttle and brake** traces for a free account
  on all three clients — `FREE_CHANNELS`, the same allow-list in the server,
  `entitlement.js` and both ports — and the delta chart, sector splits and the
  two-lap compare stay Pro through `canViewChannels`; every free channel panel
  ends on a note saying what the rest of the recording would show.
  The web-only Pro features — the two-event overlay, year in review, the
  setup-vs-lap-times diff — gate on the client through `public/js/entitlement.js`, whose
  predicates both ports carry under the same names even where no native screen
  reads them.
- **Corner trends across events** ([NS-59](NS-59-corner-trends.md), specced
  2026-12) — **all three.** A season-review tool by the look of it, and those
  have stayed web-only, but that rule has always been about the cost of
  porting analysis. Here the server computes the trend from one lap per event
  and each client draws a card on its track page, so there is nothing to port
  beyond the `canViewCornerTrends` predicate. Pro.

## Specs

### Phase 0 — Foundations

| ID | Spec | Platform | Depends on |
|---|---|---|---|
| NS-01 | [Monorepo layout + iOS project scaffold](NS-01-ios-scaffold.md) | iOS | — |
| NS-02 | [Android project scaffold](NS-02-android-scaffold.md) | Android | — |
| NS-03 | [Golden-JSON API contract harness](NS-03-contract-harness.md) | Shared | — |
| NS-04 | [Domain models + API client — iOS](NS-04-ios-api-client.md) | iOS | NS-01, NS-03 |
| NS-05 | [Domain models + API client — Android](NS-05-android-api-client.md) | Android | NS-02, NS-03 |
| NS-06 | [Design system tokens — iOS](NS-06-ios-design-system.md) | iOS | NS-01 |
| NS-07 | [Design system tokens — Android](NS-07-android-design-system.md) | Android | NS-02 |
| NS-08 | [Auth — iOS](NS-08-ios-auth.md) | iOS | NS-04 |
| NS-09 | [Auth — Android](NS-09-android-auth.md) | Android | NS-05 |
| NS-10 | [Native CI](NS-10-native-ci.md) | Shared | NS-01, NS-02 |

### Phase 1 — The recorder

| ID | Spec | Platform | Depends on |
|---|---|---|---|
| NS-11 | [RecorderCore port — iOS](NS-11-ios-recorder-core.md) | iOS | NS-01 |
| NS-12 | [RecorderCore port — Android](NS-12-android-recorder-core.md) | Android | NS-02 |
| NS-13 | [Lap geometry port — iOS](NS-13-ios-lap-geometry.md) | iOS | NS-01 |
| NS-14 | [Lap geometry port — Android](NS-14-android-lap-geometry.md) | Android | NS-02 |
| NS-15 | [Background location + durable fix store — iOS](NS-15-ios-location-service.md) | iOS | NS-11 |
| NS-16 | [Foreground location service — Android](NS-16-android-location-service.md) | Android | NS-12 |
| NS-17 | [Recording UI + review/save — iOS](NS-17-ios-recording-ui.md) | iOS | NS-15, NS-13, NS-08 |
| NS-18 | [Recording UI + review/save — Android](NS-18-android-recording-ui.md) | Android | NS-16, NS-14, NS-09 |
| NS-19 | [CarPlay driving-task scene](NS-19-carplay.md) | iOS | NS-15 |
| NS-20 | [Android Auto](NS-20-android-auto.md) — **built, rejected by Play; debug-only** | Android | NS-16 |

### Phase 2 — Logbook + offline

| ID | Spec | Platform | Depends on |
|---|---|---|---|
| NS-21 | [Offline cache + write queue — iOS](NS-21-ios-offline.md) | iOS | NS-04 |
| NS-22 | [Offline cache + write queue — Android](NS-22-android-offline.md) | Android | NS-05 |
| NS-23 | [Charts + trackmap — iOS](NS-23-ios-charts.md) | iOS | NS-06 |
| NS-24 | [Charts + trackmap — Android](NS-24-android-charts.md) | Android | NS-07 |
| NS-25 | [Core screens — iOS](NS-25-ios-screens.md) | iOS | NS-21, NS-23, NS-08 |
| NS-26 | [Core screens — Android](NS-26-android-screens.md) | Android | NS-22, NS-24, NS-09 |

### Phase 3 — Ship

| ID | Spec | Platform | Depends on |
|---|---|---|---|
| NS-27 | [Store rollout + Capacitor retirement](NS-27-rollout.md) | Shared | NS-25, NS-26 |
| NS-28 | [Documentation update](NS-28-docs.md) | Shared | NS-27 |

### Graduated from the deferred list

| ID | Spec | Platform | Depends on |
|---|---|---|---|
| NS-29 | [Garage — iOS](NS-29-ios-garage.md) | iOS | NS-25 |
| NS-30 | [Video telemetry import — iOS](NS-30-ios-video-import.md) | iOS | NS-13, NS-17, NS-23, NS-25 |
| NS-31 | [Garage — Android](NS-31-android-garage.md) | Android | NS-26 |
| NS-32 | [Video telemetry import — Android](NS-32-android-video-import.md) | Android | NS-14, NS-18, NS-24, NS-26, NS-30 |

### Post-rewrite product changes

Not part of the rewrite programme, and the one place the *`src/` must not
change* rule does not apply — see the spec for why.

| ID | Spec | Platform | Depends on |
|---|---|---|---|
| NS-32 | [Subscriptions (Track Evolution Pro)](NS-32-subscriptions.md) | Shared | NS-25, NS-26, NS-27 |
| NS-33 | [Leaderboards rank only device-timed laps](NS-33-leaderboard-device-timed-laps.md) | Shared | Leaderboards, NS-30, NS-32 |
| NS-34 | [Large screens: iPad, foldables and tablets](NS-34-large-screens.md) | iOS + Android | NS-23, NS-24, NS-25, NS-26 |
| NS-35 | [Open a leaderboard lap](NS-35-leaderboard-lap-detail.md) | Shared | Leaderboards, NS-33, #165 |
| NS-36 | [Season Wrapped](NS-36-season-wrapped.md) | Web (server + web app), then iOS + Android | Year in review, share pages, NS-32, the garage |
| NS-37 | [The Garage tab](NS-37-garage-tab.md) | Shared (web, iOS, Android; no server change) | NS-29, NS-31, NS-32, NS-34, #221/#222, #147 |
| NS-38 | [Share with a coach](NS-38-coach-sharing.md) | Shared (server, web, iOS, Android) | NS-32, NS-34, NS-37, the share page, #314 |
| NS-39 | [A native ChatGPT experience](NS-39-chatgpt-apps.md) | Server (MCP widgets; no client change) | #314, NS-32, NS-36 |
| NS-40 | [The paddock loop on the phones](NS-40-paddock-loop.md) — setup notebook, costs, session notes | Shared (one server fix, web, iOS, Android) | NS-29, NS-31, NS-32, #190, #147 |
| NS-41 | [HPDE progression](NS-41-hpde-progression.md) — instructor, sign-offs, run-group timeline | Shared (server, web, iOS, Android) | NS-38, the share page, #314 |
| NS-42 | [Consistency over clean laps](NS-42-clean-lap-consistency.md) | Shared (server + the three offline mirrors; no screen change) | `withComputed`, `cleanLaps` |
| NS-43 | [Calendar feed](NS-43-calendar-feed.md) | Shared (server, web, iOS, Android) | the events list |
| NS-44 | [Export your logbook](NS-44-web-export.md) | Server + web (native door a follow-up) | `eventSelect`, the garage tables |
| NS-45 | [Best-lap video clips](NS-45-best-lap-clips.md) | Server + iOS + Android, web playback (web upload in NS-47) | the video importers, the review flow, `requireEntitlement` |
| NS-46 | [Publish a best-lap video to YouTube](NS-46-youtube-upload.md) | Shared (server-side upload; web, iOS, Android forms) | NS-45, Google OAuth verification + the YouTube API audit |
| NS-47 | [Best-lap video upload from the web](NS-47-web-clip-upload.md) | Web (no server change; phones test-only) | NS-45, the web importer |
| NS-48 | [Share one event or one session](NS-48-share-event-session.md) | Server + web + iOS + Android | the coach allow-lists (NS-38), NS-45 |
| NS-49 | [Stripe: Track Evolution Pro on the web](NS-49-stripe-web-checkout.md) — both phases landed; ships dark until the Stripe secrets are set | Server + web (the phones deliberately untouched) | NS-32 |
| NS-50 | [Every-lap video clips from a PDR import](NS-50-every-lap-clips.md) | Server + web + iOS + Android | NS-45, NS-47 |
| NS-51 | [Video-synced lap analysis (the lap stage)](NS-51-video-synced-laps.md) | Web + iOS + Android (no server change) | NS-45, NS-50, NS-34, #165, NS-35 |
| NS-52 | [Coach comments on sessions and laps](NS-52-coach-comments.md) — specced, not built | Shared (server, web, iOS, Android) | NS-38, NS-51, #189 |
| NS-53 | [The racing line on a real map](NS-53-track-map-on-maps.md) — all four tickets landed (Android Line-only until its Maps key exists) | Shared (server, web, iOS, Android) | the importers and recorders, NS-35, NS-38 |
| NS-54 | [Push notifications for coach comments](NS-54-comment-push.md) — server (#463), iOS (#464) and Android (#465) built | Server + iOS + Android | NS-52, NS-38 |
| NS-55 | [Import laps from an AiM SmartyCam video](NS-55-smartycam-import.md) — tickets 1–3 (the web parser and the iOS and Android ports) built; clips (ticket 4) are not | Web + iOS + Android (no server change) | the video importers (NS-30, NS-32), NS-45, NS-47, NS-50, NS-53 |
| NS-56 | [Share one lap, or two laps compared](NS-56-share-lap-compare.md) | Server + web + iOS + Android | NS-48, #165, #267 / #268 |
| NS-57 | [Import laps anywhere: the track and the event found from GPS](NS-57-auto-place-laps.md) — built on all three clients; the iOS app half is unverified until CI builds it, and the catalog's curated start/finish lines (half of #487) are not built | Shared (server, web, iOS, Android) | the importers and recorders, NS-53, NS-36 |
| NS-58 | [The AI Coach: request, stream and errors](NS-58-ai-coach.md) — server (#318), web (#319), iOS and Android (#320) built; connected accounts (#503) are not | Server + all three clients | #315, NS-32 |
| NS-59 | [Corner trends across events](NS-59-corner-trends.md) — all four tickets built (shared logic, the route, the MCP tool, the web panel, the iOS and Android cards) | Shared (server, web, iOS, Android) | #189, #165, NS-32, NS-34, #314 |
| NS-61 | [The car's setup: a dated baseline in the Garage](NS-61-car-setup-baseline.md) — built on all three | Shared (server, web, iOS, Android) | NS-29, NS-31, NS-37, NS-40, NS-32 |
| NS-60 | [Import sessions from a Garmin Catalyst](NS-60-garmin-catalyst-import.md) — specced, not built; waits on a real export | Web only (no server change, no port) | the web importer, NS-57, NS-32 |
| NS-62 | [Sessions from a paired device land where they belong](NS-62-paired-device-sessions.md) — the driver's event and car, no duplicates, telemetry filled in; built | Server + web (no phone change) | device pairing, the token mount, NS-57 |
| NS-63 | [Heart rate on your laps (opt-in)](NS-63-heart-rate.md) — read from Apple Health and Health Connect; the server, the shared logic, the web and the iPhone are built, *Sync rates* for past imports included; Android and the track test are not | Server + web + iOS + Android | NS-17, NS-18, NS-23, NS-24, NS-32 |
| NS-64 | [The first ten minutes: a sample logbook, and past track days from a spreadsheet](NS-64-first-ten-minutes.md) — built on the server, the web, iOS and Android (tickets 1–5); importing on the phones (ticket 6) is for later | Shared (server, web, iOS, Android); the spreadsheet import web only at first | #344, NS-38, NS-32, NS-33, NS-57 |
| — | iPhone Duo, epic #277 (the epic is the spec) | iOS | NS-34 |

**iPhone Duo (epic #277).** No new layout rules: the Duo's poses fall into
NS-34's width classes (closed = compact, open portrait = medium, open
landscape = expanded), and web-only stays web-only on a 7.6″ iPhone as on a
13″ iPad. Two things are new. Typed state now survives the shell swap across
840pt — which the open Duo crosses on every rotation, as an iPad mini always
did — by living on `AppRouter` (the event form's `eventFormDraft`, other
pages' `heldFields`). And the tabletop recorder is ported from Android behind
`#available(iOS 27.1, *)`; its hinge read compiles only on Xcode 27.1, so
CI and the Xcode Cloud archive have to move to it (ticket 2) before it
ships, and the Device Hub verification pass (ticket 4) waits on the Duo
simulator.

## Deferred — not in this programme

Available on web throughout, ported to native later or never: the
setup-vs-lap-times diff, year in review, and the
**two-event** compare view (`viewCompare`).

Five things were on this list and came off it, all for the reason the split
predicts — the work happens where the web app isn't:

- **The garage** (vehicles, parts, wear, measurements) — NS-29 on iOS, NS-31 on
  Android. Deciding whether the pads will last the weekend is something you do
  *at* the car, and that argument was never iOS-specific — it was simply written
  down while iOS was the client being built. Its **analysis** half — the
  setup-vs-lap-times diff — stays deferred on both platforms, and that division
  is deliberate rather than a stopping point someone ran out of time at. Since [NS-37](NS-37-garage-tab.md) the garage is also the other half
  of the app on every client — a tab on both phones, a top-bar link on the web —
  with a **free** half (the cars, *+ Add car*, each car's logbook and best laps)
  and the consumables and every cost roll-up Pro, shown locked in place.
- **The setup notebook and its tire-pressure loop** —
  [NS-40](NS-40-paddock-loop.md), on both phones (2026-10), on the garage's
  at-the-car argument: a day's sheet is filled in between sessions with a
  gauge in one hand, and the loop's *next time* colds are for the morning.
  The setup-vs-lap-times table stays here — it is a season-review tool.
  Since [NS-61](NS-61-car-setup-baseline.md) a day's sheet starts from **the
  car's setup**, a dated baseline in the Garage, and stores only what was
  changed at the track. The server resolves it, so both phones show and save
  inherited sheets, and both carry the resolver for their offline mirrors and
  edit the car's setup on the vehicle page (a pushed form, never a sheet).
- **Video import** (GoPro and Corvette PDR) — NS-30 on iOS, NS-32 on Android. The
  footage is already on the phone that shot or received it, and the argument was
  never platform-specific. The newer Cadillac PDR ("AliveDrive PDR 2.5",
  `PDR25` in the Kit and `:core`) joined on all three clients at once (2026-10),
  on the same argument and the same fixture.
- **`.vbo` import** — on both phones (2026-09). Porsche Track Precision records
  and exports on the phone, so for the files people actually have the phone is
  where the `.vbo` is; a VBOX's SD card still goes to a laptop, and the browser
  still takes it. Track Precision's **`.csv`** export too, with laps from the
  app's own timer rather than a line.
- **The two-lap telemetry compare**
  ([#165](https://github.com/Richie97/track-history/issues/165)) — pick any two
  laps with stored channels at a track and see the delta and channel overlays.
  Built on all three clients at once: the charts it needs (NS-23/NS-24) already
  exist natively, reviewing yesterday's lap against your best happens in the
  paddock, and the reads come through the offline cache. Its pure half is
  `public/js/compare-laps.js`, ported as `CompareLaps` to the Kit and `:core`
  and pinned by `contracts/logic/compare-laps.json`. The *two-event* overlay
  (`viewCompare`) stays web-only — it is a season-review tool, not a paddock one.
- **The sample logbook** ([NS-64](NS-64-first-ten-minutes.md)) — on all three,
  because most new accounts start on a phone and an empty logbook looks the same
  everywhere. **Bringing in past track days from a spreadsheet** (the same spec)
  is the other way round: a spreadsheet is desk work, so the review is on the
  web and the phones' welcome cards say where to find it.
- **Heart rate** ([NS-63](NS-63-heart-rate.md)) — shown on all three, **read
  only by the phones**, because Apple Health and Health Connect are on them.
  Only a phone can turn it on; the web can turn it off and delete it. *Sync
  rates*, for sessions imported earlier, is on the iPhone only so far.

## Conventions for every spec

- Lap times are integer milliseconds everywhere; format/parse `m:ss.fff`.
- API errors are `{ error: string }` with a meaningful status; surface that string.
- Ported logic keeps the **same function names and constants** as its JS original
  so the two can be diffed by eye.
- Every ported pure function ports its JS test cases with it, same inputs, same
  expectations.
- Per `AGENTS.md`, documentation changes ship in the same change as the code.

## Tracking: every spec has a GitHub issue

Each `NS-*` spec has an issue whose title matches its heading, under the epic
[#63](https://github.com/Richie97/track-history/issues/63). Find one with:

```sh
gh issue list --search "NS-13" --state all
```

**A PR that lands a spec closes its issue, and that is part of finishing the
work** — not a follow-up. Put the keyword in the PR body so merging does it:

```
Closes #76
```

The discipline is in the other half. A PR that implements a spec **partially**
uses `Refs #78` instead, leaves the issue open, and comments on it saying exactly
what is outstanding. Never close an issue whose acceptance criteria aren't all
met — the checklist in each spec is the definition of done, and a ticket closed
early is worse than no ticket, because the gap stops being visible. If a criterion
turns out to be wrong, change the spec deliberately and say so; don't quietly
drop it.

One PR may close several issues (Phase 0 specs are small and land together);
list one `Closes` line per issue.
