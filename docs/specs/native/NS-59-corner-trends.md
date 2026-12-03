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
| Corner identity | **One corner list per track and car**, from `sessionCorners` over the chosen laps, each resampled onto the reference lap's grid with `resampleChannelLap`. The reference is the fastest of them. |
| Numbering | The track's T-numbers are **this view's own**. A kink that clears `CORNER_MIN_G` on one day and not another means the track's T7 can be a session's T6. Session numbering is untouched, and the panel's footnote says the numbers are the app's own for this track. |
| Length mismatch | A lap whose driven length differs from the reference by more than `LENGTH_MISMATCH_WARN` (5%, from `compare-laps.js`) is **excluded** and listed with reason `length`: a different layout or a start/finish line somewhere else. |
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

`line` is the reference lap's session trace with its distance axis (the one
`get_racing_line` already computes), or null when that session stored none.
`visits[i]` is null when the lap's entry is shorter than the corner's window.
An unknown track, or another user's, is a 404.

## Requirements

### 1. Shared pure logic (ticket 1)

`public/js/corner-trends.js`, imported by the route. It must not touch the DOM
at load.

- `MIN_TREND_EVENTS = 2`, `MAX_TREND_EVENTS = 30`, `DRY = [null, "dry"]`.
- `pickTrendLaps(rows)`: per-event candidate laps in, `{ ref, laps, excluded }`
  out, applying the length and direction rules above.
- `trackCorners(laps, ref)`: resample onto the reference grid, then
  `sessionCorners`.
- `cornerVisit(entry, stepM, corner)`: `{ min_speed_kph, time_ms }` from the
  speed channel and `lapTimeSeries`, as `compareLapPair` reads them for a pair.
- `cornerTrends(laps, corners)`: the `corners` array, with `best_*`,
  `gained_ms` and `left_ms` over dry events.
- `trendHeadline(corners)`: the two corner numbers. `most_gained` is the
  largest positive `gained_ms`, `most_left` the largest positive `left_ms`;
  null when none is positive.

`test/unit/corner-trends.test.js` covers: three events whose laps improve in
one corner only; a lap 6% long (excluded); one directionless lap among three
directed (excluded) and two directionless laps alone (kept, by magnitude); a
wet latest event (marked, out of the headline); a single event (empty); a lap
shorter than the last corner's window (null visit).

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
- **Golden:** `contracts/generate.mjs` gives the rich track a second event
  with telemetry and captures `track-corners`. Check the other captures move
  only by the extra event.
- **MCP:** `get_corner_trends(track_id, vehicle_id?)` in `src/ai/tools.ts` and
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

- `CornerTrends` in the Kit, decoded against the golden;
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
decode, `ApiClient.cornerTrends`, the card on `TrackScreen` fed by
`TrackModel` with the car choice in `SavedStateHandle`, `TEProLocked` and
`TEEmpty`, `customActions` on the card. The compare opens through
`AppNavHost`'s `Route.Track` destination so the pane rule
`TrackCompareLayoutTest` pins still holds.

## Open until ticket 1 measures it

Laps are aligned by driven distance from the start/finish line. A line picked
a little differently between two imports shifts every corner by the same
amount without tripping the 5% length rule, and a shift of more than a grid
point or two puts one event's apex outside the track's corner window.

Ticket 1 starts by running the vote over a real logbook's laps at one track
and recording how far the same corner's peak moves between events. Then one of:

- **Within two grid points everywhere:** nothing more is needed, and this
  section is replaced by the measurement.
- **Larger on some pairs:** add `lapShiftPoints(entry, ref)` to
  `corner-trends.js`, the shift within ±`SHIFT_MAX_POINTS = 10` that best
  lines the lap's |latG| up with the reference's. Apply it before the vote,
  pin it with a test built from the measured case, and exclude a lap that no
  shift lines up (reason `alignment`).

The spec is amended with the outcome in the same PR.

## Docs owed

- Ticket 1: `README.md`, `docs/agents/backend.md`, the NS-32 tier table row,
  this file's *As built* notes.
- Ticket 2: `docs/agents/web.md`; on the docs site, the page that covers the
  track page, `data-model.html` (what minimum speed and corner time mean, and
  that the numbers are the app's own), `llms.txt`, and the landing page's Pro
  list if it enumerates analysis features (then `npm run landing:generate`).
- Tickets 3 and 4: `docs/agents/ios.md`, `docs/agents/android.md`,
  `docs/agents/clients.md`.

## Acceptance criteria

- [ ] A track with three telemetry events in one car shows one corner list and a figure per corner per event, the same on all three clients.
- [ ] A lap more than 5% off the reference length, and a directionless lap among directed ones, are left out and the panel says so.
- [ ] A wet event appears in the rows, marked, and never sets the headline.
- [ ] Changing the car changes the trend; a car with one event shows the empty state.
- [ ] *Compare these laps* opens the existing compare on the row's two laps on every client.
- [ ] A free account sees the offer in place on every client and the route answers 402; another user's track is a 404; a coach sees nothing.
- [ ] `get_corner_trends` returns the same figures as the route.
- [ ] The start/finish alignment question is answered in this file with a measurement.
- [ ] `npm test`, `npm run typecheck`, `npm run contracts:check`, `swift test`, `:core:check`, `:app:testDebugUnitTest` pass.
