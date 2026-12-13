# NS-59 — Corner trends across events

**Phase:** post-rewrite · **Platform:** Shared (server, web, iOS, Android) · **Depends on:** corner segmentation ([#189](https://github.com/Richie97/track-history/issues/189), `public/js/corners.js`), the two-lap compare ([#165](https://github.com/Richie97/track-history/issues/165), `compare-laps.js`), NS-32 (tier), NS-34 (large screens), the MCP tools (#314) · **Estimate:** 2–3 weeks across four PRs: shared logic + server, then web, iOS and Android in any order · **Issue:** [#515](https://github.com/Richie97/track-history/issues/515) (tickets [#516](https://github.com/Richie97/track-history/issues/516), [#517](https://github.com/Richie97/track-history/issues/517), [#518](https://github.com/Richie97/track-history/issues/518), [#519](https://github.com/Richie97/track-history/issues/519))

## Goal

Follow each corner across every visit to a track. For every event with
telemetry there, show the minimum speed through each corner and the time it
took, so the track page answers *where* the lap time came from:

```
Track page
┌ Corners · 2024 Corvette ▾ ───────────────────────────┐
│ Most gained  T5   −0.42 s since Mar 2025             │
│ Most left    T10  +0.31 s off your own best          │
│                                                      │
│      min speed          time           latest v best │
│ T1   68 → 74 mph  ╱‾    6.21 → 5.98 s   best         │
│ T5   51 → 58 mph  ╱╱    8.90 → 8.48 s   best         │
│ T10  88 → 87 mph  ‾╲    4.02 → 4.11 s   +0.31 s      │
│ …                                                    │
│ 5 events · 1 left out (start/finish line moved)      │
│ Corner numbers are the app's own for this track.     │
└──────────────────────────────────────────────────────┘
```

## Why

The track page charts best laps over time, and the two-lap compare says where
one lap beat another. Nothing connects them. A driver with six events at a
track can see the lap fell four seconds and cannot see that three of them came
from two corners, or that one corner has been getting slower since a setup
change. Answering that today means opening the compare five times and writing
the numbers down.

Everything it needs already exists: sessions store channel data on a distance
grid, `sessionCorners` turns a set of laps into one corner list, and
`compareLapPair` already reads minimum speed and time through each corner for
a pair. This spec runs that over one lap per event instead of two laps.

## Fixed decisions

| | |
|---|---|
| Clients | **All three in the first release.** The season-review precedent (the setup-vs-lap-times table, the two-event overlay) would make this web-only, and that precedent is about cost: those tools need analysis ported. Here the server computes and each client draws a card, and "which corner do I work on this afternoon" is asked in the paddock. |
| Where it is computed | **On the server, on read.** `src/ai/` already imports the pure `public/js/` modules, so the route calls the same code the web would. No Swift or Kotlin port of the analysis, and no `contracts/logic/` fixture for it. The response shape is pinned by a golden. |
| Storage | **No schema change, nothing stored.** A corner list depends on which laps vote, so it moves when an event is added. Compute it each time. |
| Which lap stands for an event | The event's **fastest lap that has a channel entry**, matched to its entry by the rule the `0018` trigger uses. One lap per event, not one per session: an event is one row in the trend. Events with no telemetry lap are absent. |
| One car at a time | Laps are grouped by `events.vehicle_id` (null is its own group, "no car linked"). The default is the car of the most recent usable event. A trend across two cars is a comparison of cars. |
| Corner identity | **One corner list per track and car**, from `sessionCorners` over the chosen laps, each put on the reference lap's grid by `alignTrendLap` (stretched to the reference's length, then shifted; see *The measurement*). The reference is the fastest of them. Not `resampleChannelLap`: it carries no yaw, and the direction would go with it. |
| Numbering | The track's T-numbers are **this view's own**. A kink that clears `CORNER_MIN_G` on one day and not another means the track's T7 can be a session's T6. Session numbering is untouched, and the panel's footnote says the numbers are the app's own for this track. |
| Length mismatch | A lap whose driven length differs from the reference by more than `LENGTH_MISMATCH_WARN` (5%, from `compare-laps.js`) is **excluded** and listed with reason `length`: a different layout, or a lap that left the track. (A start/finish line somewhere else does not change a lap's length; that is `alignment`, below.) |
| Alignment | Every lap inside the 5% is stretched to the reference's driven length and slid by up to ±`SHIFT_MAX_POINTS` to where its \|latG\| best correlates with the reference's. One that still correlates under `ALIGN_MIN_CORR` is **excluded** with reason `alignment`. See *The measurement*. |
| Direction | `sessionDirs` drops direction for every lap when any lap lacks it, which fuses linked corners. So when at least `MIN_TREND_EVENTS` laps have a direction channel, the directionless ones are **excluded** with reason `no_direction`. Otherwise every lap is kept and segmented by magnitude, as a single such session is today. |
| Minimum | `MIN_TREND_EVENTS = 2` usable events for one car. Below it the response has `corners: []` and the clients show the empty state. |
| Cap | The most recent `MAX_TREND_EVENTS = 30` events per car. |
| Conditions | Wet, damp and mixed events **stay in the trend and are marked**. The headline (`most_gained`, `most_left`) and each corner's `best_time_ms` are computed over **dry** events only (`conditions` null or `dry`), so a wet latest visit is not reported as a regression. With fewer than two dry events there is no headline. |
| Tier | **Pro.** `requireEntitlement` on the route; clients read a new `canViewCornerTrends` and show the offer in place (`proPanelHtml`, `ProUpsellCard`, `TEProLocked`) without calling the route. It gets a row in the NS-32 tier table and in `EXPECTED_GATES`. |
| Privacy | Not shared. The route is not on the coach mount, and corner trends join no share, leaderboard or public track page allow-list. Hidden in a coach's read-only view. |
| Units | The response is in stored units (km/h, metres, milliseconds). Clients convert at render. |
| Offline | A plain `GET`, cached like the track page's other reads. No writes. |

## The response

`GET /api/tracks/:id/corners?vehicle_id=<id | none>`

```jsonc
{
  "track_id": 3,
  "vehicle_id": 2,                       // null: the "no car linked" group
  "vehicles": [                          // every group with a telemetry event here
    { "vehicle_id": 2, "name": "2024 Corvette", "events": 5 }
  ],
  "step_m": 20,                          // the reference lap's grid
  "length_m": 5260,
  "events": [                            // usable events, oldest first
    { "event_id": 11, "start_date": "2025-03-08", "conditions": "dry", "temp_f": 61,
      "session_id": 40, "lap_id": 512, "time_ms": 125310 }
  ],
  "excluded": [
    { "event_id": 14, "start_date": "2025-06-21", "reason": "length" }
  ],
  "corners": [
    { "n": 1, "start_m": 240, "end_m": 420, "peak_g": 1.21,
      "visits": [                        // one per entry of `events`, same order
        { "min_speed_kph": 109.4, "time_ms": 6210 }
      ],
      "best_time_ms": 5980, "best_event_id": 19,
      "gained_ms": 230,                  // first dry visit − latest dry visit
      "left_ms": 0 }                     // latest dry visit − best
  ],
  "headline": { "most_gained": 5, "most_left": 10 },   // corner numbers, or null
  "line": { "points": [[0, 0], [4.1, 19.6]], "distance_m": [0, 20] }
}
```

`line` is the reference lap's session trace with its distance axis (the walk
`get_racing_line` does; `points` stay in the trace's own local metres), or null
when that session stored none. `visits[i]` is null when the lap does not cover
the corner's window, which after alignment means a lap whose line sits far
enough from the reference's that the corner slid off one end of the grid.
An unknown track, or another user's, is a 404.

Nullability, as built: `headline` is always an object, and each of its two
numbers is null when no corner has a positive figure. `best_time_ms` and
`best_event_id` are null when the corner has no dry visit; `gained_ms` and
`left_ms` are null with fewer than two. `step_m`, `length_m` and `line` are
null when the car has no usable event. `excluded[].reason` is one of `length`,
`no_direction`, `alignment` and `no_data` (the lap stored no speed or no
lateral G); clients should render an unknown reason generically. `vehicles` is
ordered most recent visit first, so its first entry is the default car.

## Requirements

### 1. Shared pure logic (ticket 1)

`public/js/corner-trends.js`, imported by the route. It must not touch the DOM
at load.

- `MIN_TREND_EVENTS = 2`, `MAX_TREND_EVENTS = 30`, `DRY = [null, "dry"]`,
  `SHIFT_MAX_POINTS = 10`, `ALIGN_MIN_CORR = 0.6`.
- `pickTrendLaps(rows)`: per-event candidate laps in, `{ ref, laps, excluded }`
  out, applying the direction, length and alignment rules above. Every kept
  lap comes back already on the reference's grid.
- `lapShiftPoints(entry, ref)` and `alignTrendLap(entry, stepM, ref,
  refStepM)`: the shift, and the lap stretched and shifted, with its own
  elapsed-time series carried along as `t`.
- `trackCorners(laps, ref)`: `sessionCorners` over the aligned laps.
- `cornerVisit(entry, stepM, corner)`: `{ min_speed_kph, time_ms }` from the
  speed channel and `lapTimeSeries`, as `compareLapPair` reads them for a pair.
- `cornerTrends(laps, corners, stepM)`: the `corners` array, with `best_*`,
  `gained_ms` and `left_ms` over dry events.
- `trendLine(trace, lengthM)` and `buildCornerTrends(rows)`: the line, and the
  whole response for one car's laps in one call — what the route returns
  beside `track_id`, `vehicle_id` and `vehicles`.
- `trendHeadline(corners)`: the two corner numbers. `most_gained` is the
  largest positive `gained_ms`, `most_left` the largest positive `left_ms`;
  null when none is positive.

`test/unit/corner-trends.test.js` covers: three events whose laps improve in
one corner only; a lap 6% long (excluded); one directionless lap among three
directed (excluded) and two directionless laps alone (kept, by magnitude); a
wet latest event (marked, out of the headline); a single event (empty); a lap
that does not cover the last corner's window (null visit); a start/finish line
moved five points on a lap three points longer, the measured case.

`public/js/entitlement.js` gains `canViewCornerTrends`, ported to the Kit and
`:core` and added to `contracts/logic/entitlement.json`. That predicate is the
only ported logic in this spec.

### 2. Server (ticket 1)

- `GET /tracks/:id/corners` in `src/routes/tracks.ts`, behind
  `requireEntitlement`, beside `/tracks/:id/setups`.
- **One batch.** The lap statement joins `events → sessions → laps` to
  `json_each(s.channels, '$.laps')` on the lap's time and returns one channel
  entry per event, chosen in SQL, with `dStepM`, the session's `trace` and the
  event's date, conditions, temperature and vehicle. It never selects a whole
  `channels` blob. Ownership is the statement's `e.user_id = ?`; the track's
  existence is the second statement in the batch.
- `vehicle_id` absent picks the default group; `none` picks the null group; an
  id with no telemetry events at this track returns that car with
  `corners: []`.
- `test/api/corner-trends.test.ts`: the shape over the telemetry fixture, the
  car filter, the 404s, the 402. The route joins `EXPECTED_GATES` in
  `test/api/entitlement-gates.test.ts`.
- **Golden:** `contracts/generate.mjs` captures `track-corners` from three
  events it adds to the rich track and deletes again (`captureCornerTrends`),
  so no other capture moves. *As first written this was a permanent second
  event; see As built.*
- **MCP:** `get_corner_trends(track_id, vehicle_id?)` (`vehicle_id: 0` is the
  "no car linked" group) in `src/ai/tools.ts` and
  `src/ai/output-schemas.ts`, under the tier rule the other analysis tools
  follow, with the corner-numbering note `get_session_insights` carries and
  its copy in `chatgpt-app-submission.json`. The AI Coach's tool list gains it.

### 3. Web (ticket 2)

- A **Corners** panel on `viewTrack`, under the best-lap chart: the headline
  pair, then a row per corner with the first and latest minimum speed, the
  first and latest time, a small trend line of the times, and *best* or the
  gap to the best.
- A car picker when `vehicles` has more than one group; the choice rides the
  route's hash params.
- A row opens its visits (date, conditions, speed, time) and *Compare these
  laps*, which opens the existing two-lap compare on the best visit's lap
  against the latest.
- With a `line`, the selected corner's `start_m`–`end_m` is marked on the
  track map.
- The footer says how many events are in the trend, how many were left out
  and why, and that the corner numbers are the app's own for this track.
- Free: `proPanelHtml` in the panel's place. Under two usable events:
  `emptyHtml` naming what is missing. Hidden under `readOnly()`.
- Every value goes through `esc()`, speeds through `units.js`, times through
  `fmtMs`.

### 4. iOS (ticket 3)

- `CornerTrends` in the Kit, decoded against the golden (**done in ticket 1**,
  which had to: the golden suite fails on a capture no model covers);
  `APIClient.cornerTrends(trackId:vehicleId:)` through the offline cache.
- A **Corners** card on `TrackScreen` in the web's place, with the same rows,
  picker, footer and map mark.
- *Compare these laps* opens `CompareLapsScreen`: pushed at compact width, the
  page's right column at expanded width, as the track page's compare is today.
- `ProUpsellCard` for a free account, `TEEmpty` under two usable events,
  nothing under `owner.isReadOnly`.
- The card is one accessibility element; each row and the compare are named
  accessibility actions (the NS-34 rule).

### 5. Android (ticket 4)

The same card, the Android way: `CornerTrends` in `:core` with a strict
decode (**done in ticket 1**, for the same reason), `ApiClient.cornerTrends`, the card on `TrackScreen` fed by
`TrackModel` with the car choice in `SavedStateHandle`, `TEProLocked` and
`TEEmpty`, `customActions` on the card. The compare opens through
`AppNavHost`'s `Route.Track` destination so the pane rule
`TrackCompareLayoutTest` pins still holds.

## The measurement

*This section was "Open until ticket 1 measures it". Ticket 1 measured it, and
the answer was "larger on some pairs", by more than the question expected.*

Laps are aligned by driven distance from the start/finish line. The question
was whether a line picked a little differently between two imports moves a
corner by more than a grid point or two.

**What was measured.** One logbook's laps at one 5.3 km track: the fastest
telemetry lap of each of seven events in one car between 2021 and 2026, on the
20 m grid. The fastest of them was the reference. For each other lap and each
of the reference session's nineteen corners, the shift (in grid points) at
which the lap's |latG| best matches the reference's around that corner.

| Laps | Driven length | Corner offset, first corner → last | Correlation of \|latG\| with the reference |
|---|---|---|---|
| Three, same recorder as the reference (2023, 2026, 2026) | 5,320–5,340 m | 0 → 0 or 1 | 0.94–0.97 |
| Two with no yaw or steering channel (both 2025) | 5,380 m, 5,400 m | 0 → 3, 0 → 4 | 0.78–0.79 |
| One from 2021 | 5,380 m | 5 or 6 → 9 | 0.37 |

So two things move the distance axis, and neither trips the 5% length rule:

1. **Scale.** The same lap comes out up to 1.5% longer from one source than
   another, and the offset that causes grows along the lap in step with the
   length difference: 60 m longer was three points by the last corner, 80 m
   was four. A lap of a circuit has one length, so the error is the odometer's.
2. **Offset.** The 2021 event's start/finish line sat about 100 m further
   along the road: five or six points at the first corners, on top of its own
   scale error.

**What was built.** Both corrections, in `alignTrendLap`: every lap is
stretched to the reference lap's driven length, then slid by
`lapShiftPoints(entry, ref)` — the shift within ±`SHIFT_MAX_POINTS = 10` at
which the two |latG| traces correlate best (ties to the smaller shift). Run
again over the same seven laps, every lap's best shift was 0 except the 2021
lap's 5, correlations were 0.93–0.97, and every corner of every lap sat within
one grid point of the reference — bar the last corner of the lap, which the
start/finish line cuts through and where the shifted lap runs out of grid.

**The alignment exclusion.** A lap is left out with reason `alignment` when
its best correlation is under `ALIGN_MIN_CORR = 0.6`. The measured values
leave a wide gap either side: aligned laps of the same track read 0.93 or
more, the one misplaced lap read 0.37 before its shift, and the reference laid
against the wrong part of itself (40, 90 and 133 points out) never passed
0.21. Correlation rather than a squared difference, so that a wet lap at two
thirds of the lateral load still lines up.

**Limits of the measurement.** One driver, one car, one track, one recorder
family, and |latG| only: the direction-aware vote was not re-run over real
yaw. The unit tests pin the measured case in synthetic form (a line moved five
points on a lap three points longer), since real telemetry is never committed.
The two 2025 laps stored no yaw and no steering, so under the direction rule a
real logbook's trend drops them as `no_direction` once two other laps have a
direction; that is the rule working as specced, and it is the first thing to
revisit if drivers find events missing from their trend.

## Docs owed

- Ticket 1: `README.md`, `docs/agents/backend.md`, the NS-32 tier table row,
  this file's *As built* notes.
- Ticket 2: `docs/agents/web.md`; on the docs site, the page that covers the
  track page, `data-model.html` (what minimum speed and corner time mean, and
  that the numbers are the app's own), `llms.txt`, and the landing page's Pro
  list if it enumerates analysis features (then `npm run landing:generate`).
- Tickets 3 and 4: `docs/agents/ios.md`, `docs/agents/android.md`,
  `docs/agents/clients.md`.

## As built — ticket 1

Shared logic, the route, the MCP tool, the predicate and both native response
models ([#516](https://github.com/Richie97/track-history/issues/516)). No
screen changed. Where it differs from the text above as first written:

- **Alignment is two steps, not one.** The spec offered `lapShiftPoints`
  alone; the measurement found a scale error as large as the offset, so
  `alignTrendLap` stretches before it shifts. See *The measurement*.
- **`resampleChannelLap` is not used.** Its channel list has no yaw, so a lap
  resampled through it loses its direction unless it also stored steering.
  `corner-trends.js` resamples the four arrays it reads itself.
- **A fourth exclusion reason, `no_data`**, for an entry with no speed or no
  lateral G. Nothing writes such an entry today; the vote cannot read one.
- **The route reads four arrays per event, not an entry.** `json_extract` on
  `speed`, `latG`, `yaw` and `steering` of the one chosen entry, four of the
  dozen arrays an imported lap stores.
- **The golden does not change the fixture.** A permanent second telemetry
  event on the rich track would move every capture that lists that track's
  events, and with them the native tests that count the fixture's events. The generator adds three events,
  captures `track-corners` and deletes them; the ids they took are handed
  back, and no other golden differs by a byte. The capture pins a null visit,
  an `excluded` entry, a wet event and a two-corner headline, and the
  generator fails if it stops doing so.
- **The native models came forward from tickets 3 and 4.** Both golden suites
  fail on a capture with no model, so `CornerTrends` (Kit and `:core`) is
  here, mapped in both `GoldenContract` tests. Nothing calls the route yet.
- **`cornerTrends` takes the grid step** as a third argument, to turn grid
  points into metres.
- **`get_corner_trends` leaves `line` out** (`get_racing_line` has it) and
  labels corners `T1…`; `vehicle_id: 0` asks for the "no car linked" group.

## As built — ticket 2

The web's Corners panel ([#517](https://github.com/Richie97/track-history/issues/517)):
`public/js/corner-trends-view.js`, drawn by `viewTrack`. Where it differs from
*3. Web* above, or decides something that section left open — the two native
cards follow the first two:

- **A row's figures are dry visits only.** First → latest minimum speed and
  time, and the trend line, read the dry visits — the pair `gained_ms` and
  `left_ms` are computed over — so a wet latest event never shows as a
  regression in the row. Wet visits are in the opened row, dimmed. A corner
  with no dry visit at all falls back to every visit and shows no status.
- **Compare these laps is the latest dry lap against the best — or against
  the first dry visit when the latest is the best**, so an improving corner
  still has a compare. The hint beside the button says which. Absent with
  fewer than two dry visits.
- **The compare link names laps by id** (`a=lap:<id>&b=lap:<id>`), which the
  response carries; `viewLapCompare` accepts that beside its own
  `session:lapNum` keys.
- **Corner times are seconds to two decimals** (`6.21 s`, this file's own
  figure), not `fmtMs`'s `0:06.21`; a minute or more keeps `fmtMs`.
- **Rows are an exclusive `<details>` group**, not a route: opening one does
  not re-render the page. The car does ride the hash (`car=<id | none>`).
- **The track page had no map**, so the panel draws the response's `line`
  itself as an SVG outline with the open row's corner marked. No `line`, no
  map.
- **A failed read leaves the panel out** (offline with nothing cached), as
  the setup history beside it does.

## As built — collapsed by default

Added after the three panels shipped, on all three clients at once:

- **The Corners section lands closed.** A dozen rows of figures sat between
  the best-lap chart and the events on every visit; now it is its title and
  one line saying what is inside — `<car> · N corners · N events`, or
  `no trend yet` in place of the counts under two usable events — and opens
  on a click or tap. It is the setup notebook's pattern on each client: a
  `<details>` on the web (the `ga-count` / `ga-caret` summary), a *Show* /
  *Hide* toggle row on iOS and Android.
- **The trend is still fetched on landing**, closed or not, since the summary
  line is read from it.
- **Open is kept for the visit, not stored.** Picking a car re-reads the
  trend and must not shut the panel, so the web remembers open track ids in
  memory for the page session (`cornersPanelOpen`, as `setupNotebookOpen`
  does), iOS holds it on `TrackModel` (`cornersExpanded`) and Android in the
  `SavedStateHandle` beside the car and the open row. Nothing is written to
  the account or the device, so a fresh visit is closed again.
- **The car picker moved into the body.** The closed line names the car on
  show; the picker itself is under it once open. On the web a control inside
  the `<summary>` would fight the toggle for the click.
- **Only the card with an answer collapses.** The Pro offer, the loading line
  and a failed read's message are drawn as before.
- **Accessibility.** The web's `<details>` speaks for itself. The iOS toggle
  is a button named *Corners* whose value is the summary and *shown* /
  *hidden*. The Android card stays one element: closed it reads the title and
  the summary with one action, *Show the corners*; open, *Hide the corners*
  leads its actions.

## As built — ticket 3

The iOS card ([#518](https://github.com/Richie97/track-history/issues/518)):
the Kit's `CornerTrendCard` and the card in `TrackScreen.swift`. It was
written beside the web panel rather than from it, and lands on the same two
rules (dry visits for a row's figures; the compare's two laps). It shares the
web's words for the left-out reasons, the footer, the numbering note and the
empty state. Where it differs:

- **A row is two lines, not five columns.** The label, the trend line and
  *best* or the gap on the first; first → latest minimum speed and time under
  it. The same numbers, laid out for a phone.
- **The map is inside the opened row**, under the visits, so opening a row
  never moves it under the finger.
- **The headline dates by month** (`since Feb 2026`), and gaps carry a space
  before the unit (`+0.31 s`).
- **Corner times are always seconds**; there is no minute-or-more case.
- **The empty state keeps the car picker**, since another car may have a
  trend.
- **A free account never calls the route**; a 402 from a stale tier draws the
  same offer. A failed read shows its message and *Try again* in the card.

## As built — ticket 4 (Android)

The Corners card on the Android track page
([#519](https://github.com/Richie97/track-history/issues/519)). Decisions the
text above left open, made to match the iOS card:

- **A row's two figures are dry visits.** The first and latest *dry* visit,
  and the trend line over the dry visits, since `gained_ms`, `left_ms` and
  `best_time_ms` are dry-only; a corner with no dry visit falls back to every
  visit. The opened row lists every visit, wet ones marked, and says when a
  lap does not cover the corner. A footnote says wet events are out of the
  figures.
- **Which two laps the compare opens.** The best visit's lap against the
  latest; when the latest is the best, the first visit against it. Fewer than
  two dry visits offer no compare, as on the web.
- **The compare takes lap ids.** `Route.CompareLaps` gained optional `lapA` /
  `lapB`; `CompareLapsModel` applies them once, on first load, and keeps the
  default picks when either is not a lap with channel data.
- **The car choice is the route's own spelling** (an id, `none`, or absent for
  the default) in the `SavedStateHandle`, beside the open row's number.
- **The map is `TrackMap` without the speed ramp.** `line` carries no speed,
  so the reference line is drawn as tarmac and the open corner as an accent
  stretch over it.
- **Time format.** Corner times are seconds to the hundredth (`13.82 s`), gaps
  signed (`+0.04 s`, `−0.95 s`); speeds are whole numbers in the account's
  units.
- **The offer is unconditional for a free owner** — it is drawn whether or not
  the track has telemetry, since the client does not call the route to find
  out.
- Compiled and tested in CI only; not run on a device.

## Acceptance criteria

- [ ] A track with three telemetry events in one car shows one corner list and a figure per corner per event, the same on all three clients.
- [ ] A lap more than 5% off the reference length, and a directionless lap among directed ones, are left out and the panel says so.
- [ ] A wet event appears in the rows, marked, and never sets the headline.
- [ ] Changing the car changes the trend; a car with one event shows the empty state.
- [ ] *Compare these laps* opens the existing compare on the row's two laps on every client.
- [ ] A free account sees the offer in place on every client and the route answers 402; another user's track is a 404; a coach sees nothing.
- [ ] `get_corner_trends` returns the same figures as the route.
- [x] The start/finish alignment question is answered in this file with a measurement.
- [ ] `npm test`, `npm run typecheck`, `npm run contracts:check`, `swift test`, `:core:check`, `:app:testDebugUnitTest` pass.
