# NS-61 — The car's setup: a dated baseline in the Garage

**Phase:** post-rewrite · **Platform:** Shared (server, web, iOS, Android) · **Depends on:** the garage (NS-29 / NS-31 / NS-37), the setup notebook (NS-40), NS-32 (tier) · **Estimate:** three PRs: server + shared logic + web, then iOS, then Android · **Issue:** [#535](https://github.com/Richie97/track-history/issues/535)

## Goal

A setup sheet is logged per event day, and almost none of it changes between
events. Nobody re-aligns the car for every track day. The setup moves onto the
car:

1. **The car's setup lives in the Garage**, as dated entries. An alignment in
   April is one entry dated April.
2. **Every event starts from the entry in force on its date.** Nothing to log
   when nothing changed.
3. **A day at the track records only what was changed there**: tire pressures,
   a sway-bar click. The rest keeps following the car.

```
Vehicle page                               Event page
┌ Setup ────────────── Update setup ┐      ┌ Setup notebook ──────────────────┐
│ From 12 Apr 2026 · Alignment      │      │ Starts from the car's setup of   │
│  Cold 30/30/28/28  Camber −3.2/−2.1│ ──▶ │ 12 Apr — Alignment.              │
│ From 10 Jan 2026                  │      │ Day 1                    [Edit]  │
│  Cold 30/30/28/28  Camber −2.5/−1.8│     │  Cold 30/30/27*/28  Hot 35*      │
└───────────────────────────────────┘      │ Day 2 · same as the day before   │
                                           └──────────────────────────────────┘
```

## Why

Driver feedback, verbatim in the issue. The notebook's copy-forward (NS-40)
already prefilled a blank form from the car's last event, but a sheet still had
to be opened and saved for every event, the copy came from the last *event*
rather than from the car, and an alignment had no date of its own. The original
design stored each sheet as a full snapshot on purpose, so a diff never chased
an inheritance chain. This spec reverses the storage and keeps the property:
the server resolves, and every consumer still reads a complete sheet.

## Fixed decisions

| | |
|---|---|
| Where the baseline lives | A new table, `vehicle_setups`: one row per car per `effective_on` date, with an optional `note` ("Alignment"). Each row is a **full snapshot** of the baseline (the form copies the previous entry forward), so the baseline in force on a date is one row, never a chain. |
| What a baseline holds | `BASELINE_KEYS`: `tp_cold`, `camber`, `toe`, `caster`, `rebound`, `compression`, `sway`. **Hot pressures, fuel, notes and the part refs are a day's readings and never live on the car.** The server drops them from a baseline write. |
| Which entry an event gets | The latest entry on the event's vehicle with `effective_on <= events.start_date`. The event's start date decides for every day of it. An event with no garage car has no baseline and works as before. |
| Event sheets are overrides | `setups.data` holds only what the day changes. Existing rows are full sheets, which are overrides that cover everything, so **no data is migrated**. |
| A write sends the complete sheet | `PUT /events/:id/setups/:day` takes the sheet the driver saw, as it always did. The **server** stores its difference from what the day inherits (`overrideOf`). Old and new clients send the same body, and a value left equal to the inherited one keeps following the car. A sheet with no difference stores no row. |
| A blank cannot override | A value the sheet leaves out is inherited. There is no way to record "the car has camber but this day has none". |
| Days carry forward | A day starts from the day before, not from the baseline again: `CARRY_KEYS` (the baseline keys and the part refs) carry, and **hot pressures, fuel and notes do not**. A sway-bar click on Saturday is still there on Sunday. |
| The response is resolved | `GET /events/:id` returns `setups: [{ day, data, inherited }]` for every day that has something to show, with `data` complete, plus `setup_baseline: { effective_on, note, data } \| null`. A shipped app build that knows neither new key still shows and edits correct sheets. |
| Removing a day's sheet | `DELETE /events/:id/setups/:day` puts the day back on what it inherits. It succeeds on a day with no sheet of its own: a client showing an inherited sheet cannot tell the two apart. It is a 404 only for an event that is not the caller's. |
| Backdating | An entry dated in the past reaches every event from that date on, for the values those events left alone. That is the point of inheritance, and it means a past event is no longer frozen. A value an event overrode stays. |
| Existing history | Baselines start empty. A car's **first** entry is prefilled from what it ran at its last event with a sheet (`GET /vehicles/:id/setups/prefill`), so nobody retypes an alignment. |
| The setup-vs-lap-times table | `GET /tracks/:id/setups` returns resolved sheets: one row per event day with its own override, and one row for an event that only inherited. A visit on an unchanged car belongs in the table. The row shape does not change. |
| Tier | **Pro**, like the notebook: `requireEntitlement` on the three new routes. The two writes fall under the existing "setup-sheet writes" exception to "no write route checks entitlement"; a baseline is not a recording. |
| Offline | The event day's `PUT` / `DELETE` stay queueable, and the cache mirror re-resolves the days after the edited one (`mirrorSetupWrite`). Baseline writes are **not** queueable on the web, like every other garage write: they are made at home. |
| Staleness | A baseline write bumps `updated_at` on the car and on every event of that car from the entry's date on (trigger), since their detail responses change. |
| Privacy | Baselines are never shared: a coach's event detail has `setups: []` and `setup_baseline: null`, the share pages copy neither, and no MCP tool lists a car's entries. `get_event` and `get_setup_vs_lap_times` return resolved sheets because they read the API. |
| Export | The JSON export writes each event's resolved sheets (`inherited`, and `updated_at` null for a day with no row) and each car's entries under `garage.vehicles[].setups`. |

## Shared pure logic

`src/lib/setups.ts`, mirrored name for name in `public/js/garage.js`, pinned by
the `inherit` block of `contracts/logic/setups.json` (generated from the web
copy; `test/unit/setups.test.ts` holds the server copy to it):

- `BASELINE_KEYS`, `CARRY_KEYS`, `baselineSheet`, `carrySetup`
- `activeBaseline(baselines, date)`
- `mergeSetup(base, over)` and `overrideOf(sheet, carried)`, both value by
  value: overriding the front camber keeps the inherited rear
- `resolveSetups(baseline, rows, days)` → `[{ day, data, inherited }]`
- `carriedInto(baseline, rows, day)`: what a write is diffed against

Web only: `BASELINE_FIELDS`, `comparisonSheet` (day 1 is marked against the
car, later days against the day before) and `mirrorSetupWrite` (the offline
cache holds resolved sheets, so a day's own sheet stands in for its override).

## Routes

| Route | |
|---|---|
| `PUT /vehicles/:id/setups/:date` | Upsert an entry. Body `{ data, note? }`. Keyed by date, so it is idempotent; moving an entry is a `PUT` then a `DELETE`. 400 on a bad date, an invalid sheet, or one with no baseline key. |
| `DELETE /vehicles/:id/setups/:date` | Remove an entry. |
| `GET /vehicles/:id/setups/prefill` | `{ data }`: the car's last event sheet narrowed to `BASELINE_KEYS`, or null. |
| `GET /garage` | Each vehicle gains `setups`, newest first. |
| `GET /events/:id` | `setups` resolved, plus `setup_baseline`. |
| `GET /events/:id/setups/prefill` | The day's inherited sheet when there is one; otherwise, as before, the car's last event. Only the second case is still needed by a current client. |

## Tickets

### 1. Server, shared logic, web (built)

- Migration `0046_vehicle_setups.sql`, the routes above, the resolver and its
  web mirror, the export, the MCP `get_event` schema.
- Web: a **Setup** section on the vehicle page (entries newest first, each
  marked against the one before; *Update setup* copies the newest forward) and
  the event page's notebook showing inherited days (*Adjust*), the baseline
  line, and *Reset to inherited*.
- Both native models decode the new keys (`Setup.inherited`,
  `EventDetail.setupBaseline`, `GarageVehicle.setups`, `VehicleSetup`) so the
  golden round-trips hold. Nothing on the phones draws them yet. Because the
  response is resolved, a phone already shows inherited sheets as ordinary
  ones and saves them correctly.

### 2. iOS and 3. Android (built)

- The resolver is ported to the Kit and `:core` under the same names, against
  the fixture's `inherit` block, and `mirrorSetupWrite`'s rule is used in both
  `OfflinePatch`es, so an offline edit reaches the inherited days after it.
- The car's setup on the vehicle screen: the entries, and a pushed form
  (NS-40's rule: never a sheet or dialog).
- The notebook card: mark an inherited day, name the baseline, and word the
  delete as a reset.
- The pressure loop's *next day* button: pass `nextDaySheet` a null next
  sheet when the next day is inherited, as the web does. An inherited day has
  no notes of its own, and the *next time* line rides in today's.

### As built — tickets 2 and 3

- **Where the entry form lives.** A pushed page on both phones (iOS
  `Route.vehicleSetup`, Android `Route.VehicleSetup` in the Garage graph), as
  NS-40's rule has it. Its draft is the typed text, held like the day form's.
- **Dates.** iOS uses a date picker; Android a `yyyy-mm-dd` text field, as its
  other forms do, validated before the write.
- **Offline.** Baseline writes are live-only on both phones, like every garage
  write. The Setup section is inside the Pro half of the car page, so a free
  account sees the garage's locked panel and not a second one.
- **Return from a pushed form.** Both phones' event and car pages re-read on
  arrival. Android's event page previously loaded only once.
- **Not run.** The UI tests (`CoreScreensUITests`, `GarageUITests`) and a
  device pass were not run for this change; the Kit, `:core`, the iOS app
  target and the Android app target's unit tests were.

## Docs owed

- `README.md`, `docs/agents/` (backend, web, database, clients), NS-32's tier
  table, this directory's README.
- The docs site's setup notebook guide and `llms.txt`.

## Acceptance criteria

- [x] An event on a car with a baseline shows a complete sheet for every day
      with nothing logged.
- [x] Changing one value on a day stores only that value, and the next day
      shows it.
- [x] A later entry on the car changes the values an event left alone, and
      not the ones it overrode.
- [x] An event before the car's first entry, or with no garage car, behaves as
      it did.
- [x] Existing full sheets read back unchanged.
- [x] A free account gets a 402 from the three new routes; another user's car
      is a 404.
- [x] A coach sees no sheet and no baseline.
- [x] iOS: the car's setup on the vehicle screen, inherited days on the card.
- [x] Android: the same.
