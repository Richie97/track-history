# NS-63 — Heart rate on your laps (opt-in)

**Phase:** post-rewrite · **Platform:** Server + web (shows it) + iOS + Android (read it) · **Depends on:** the recorders (NS-17 / NS-18), the lap charts (NS-23 / NS-24), NS-32 (tier) · **Estimate:** three PRs (server + shared logic + web, then iOS, then Android), after a track test · **Issue:** not opened yet · **Status:** ticket 1 built (server, shared logic, web); tickets 2 and 3 built (iOS, Android), neither seen on a phone yet; ticket 4 built for past imports on iOS (*Sync rates*), not yet seen on a phone; **the track test, ticket 0, has not been run, and nothing here ships to drivers before it**

## Goal

A driver who turns it on sees their heart rate beside each lap they recorded
with the phone: an average and a peak on the lap, and a trace under the speed
chart when the readings are close enough together to draw one.

The heart rate comes from whatever the driver already wears. A watch, ring or
strap writes to **Apple Health** on an iPhone or **Health Connect** on
Android, and the app reads it from there after the session. There is no watch
app and no new hardware.

It is **off until the driver turns it on**. With it off nothing changes: no
permission prompt, nothing new stored on the phone, nothing new sent.

```
Lap 6   2:01.24   ♥ 158 avg · 171 peak        a watch workout, a reading every ~5 s
Lap 7   2:02.10   ♥ ~155 avg (2 readings)     one reading a minute: no peak, no trace
Lap 8   2:03.87                               fewer than two readings: nothing shown
```

## What the sources give (checked 2026-12-24)

| Source | What reaches the phone | On a 2:00 lap |
|---|---|---|
| **Apple Watch, with a workout running** | Apple's [white paper](https://apple.com.cn/health/pdf/Heart_Rate_Calorimetry_Activity_on_Apple_Watch_November_2024.pdf): the workout algorithm "attempts to report one heart rate every five seconds", and every measurement goes to HealthKit with its time. It withholds a reading when motion spoils the signal. | ~24 readings: average, peak and a trace |
| Apple Watch, no workout | One attempt every five minutes, only while the wearer is still (the same paper, 2024). The 2026 watches are [reported](https://blakecrosley.com/blog/five-second-heart-rate-healthkit) to read every five seconds all day; whether all of it reaches HealthKit isn't confirmed. | Usually none on older watches |
| **Oura ring, through Apple Health** | Oura [exports heart rate](https://support.ouraring.com/hc/en-us/articles/360025438734-Apple-Health-Integration) "in one-minute intervals", after the Oura app syncs. | ~2 readings: an average only |
| Oura ring, through Health Connect | Oura [writes heart rate](https://support.ouraring.com/hc/en-us/articles/10786105824531) there too. The page gives no interval. | Unknown: ticket 0 |
| **Bluetooth strap** | Whatever app records the strap and writes it to the health store. | Depends on that app |

Three things to know before building:

- **The ring needs an activity.** Oura's daytime readings come every five
  minutes and can [stop for up to 30](https://support.ouraring.com/hc/en-us/articles/4410656562579)
  when the wearer moves. The higher rate is for
  [Activity Heart Rate](https://support.ouraring.com/hc/en-us/articles/6321008135699),
  which covers activities the ring detects (ten minutes or longer). Oura's
  [Live Activity](https://support.ouraring.com/hc/en-us/articles/42821224955795-Record-a-Workout-with-Oura)
  has replaced its old *Record Workout Heart Rate*. Nothing we found from
  Oura says whether driving is detected.
- **There is an open watchOS 27 report.** Several people say workouts record
  [almost no heart rate](https://developer.apple.com/forums/thread/849181) on
  watchOS 27.0.1, "Other" workouts included. Apple had not replied when the
  thread was last read (a copy from October). If it is still true, the best
  source is broken for some drivers through no fault of ours.
- **We found no accuracy figures for driving.** Apple's paper says finger and wrist
  movement is hard to read through. A gloved hand on a steering wheel is exactly
  that. Ticket 0 measures it.

## The missing piece: the lap's clock time

Heart rate can only be matched to a lap by the time of day, and a saved session
doesn't have one. The recorder does: `startedAtMs` plus each fix's offset. But
`toParsed` keeps only a date and an `HH:MM`, and the session body
(`SessionDraft`) carries lap times with no start. Once a recording is saved
its clock is gone.

So the match has to begin **on the phone that recorded the session, at the
moment it is saved**, and two things follow:

- **A recording made with the phone before this ships can't get heart rate**, nor
  can one saved while the switch is off. There is nothing to match it by. An
  imported file is another matter: its name can carry a date and a time, which is
  what [ticket 4](#past-imports-sync-rates) uses.
- **The clock doesn't have to leave the phone.** The phone that knows the lap's
  clock is the phone with the health data. It matches there, and sends only
  "42 s into lap 6: 163 bpm". The server never learns the time of day.

## Fixed decisions

| | |
|---|---|
| **Opt-in** | One account switch, *Settings → Heart rate*, off by default. Turning it on is done **on a phone**: a page says what is read, where it is stored and who sees it, then the system's own permission sheet appears. The app never raises the subject by itself: no banner, no prompt at record or save. |
| The consent record | `users.heart_rate_on_at` (ms, null = off). The server refuses heart rate for an account whose switch is off, so a phone that missed the change can't write any. |
| A second phone | The switch is the account's; the permission is the phone's. A phone that hasn't been asked shows *Let this phone read heart rate* in Settings and never asks on its own. |
| **Turning it off deletes it** | Off stops the reading on every phone **and deletes every stored reading**, after one confirmation that says so. The originals stay in Apple Health or Health Connect. The web can turn it off; only a phone can turn it on. |
| **Which sessions** | Ones recorded with the phone's lap recorder, saved while the switch is on. Past imports are added by hand, with *Sync rates* (ticket 4). |
| What the app asks to read | Heart rate, and nothing else: `HKQuantityType(.heartRate)` on iOS, `READ_HEART_RATE` on Android. The app writes nothing to either store. |
| When it reads | At save, then each time the app comes to the foreground, for **14 days** after the session. A watch or ring can sync late, so a first empty answer is normal. No background read. |
| Several sources at once | One source per session: the one with the most readings inside its laps. Readings from two devices are never mixed. |
| Where it is stored | Its own table, `lap_heart_rate`, one row per lap. **Never in `sessions.channels`** (see *Why not a channel*). |
| **Who sees it** | **Only the driver.** Not a coach, a share link, a leaderboard, a public track page, Season Wrapped, an AI assistant (MCP) or the AI Coach. |
| Tier | **Pro** to see, like every trace beyond speed, throttle and brake. The write is not gated ("no write route checks entitlement"), a lapse hides it, and deleting and exporting it stay free. Oura's API is not involved, so its no-charge clause isn't either. |
| Sparse data is shown as sparse | A lap needs 2 readings for an average. A peak and a trace need at least 5 readings with no gap over 15 s, the lap's two ends included. Nothing is interpolated to look finer than it is. |
| No advice | The app shows the numbers. It draws no zones and says nothing about fitness, stress or health. |
| Analytics | No event for the switch, and no heart-rate property on any event. |

### Why not a channel

Adding `heartRate` to `CHANNEL_SPECS` looks like the small change, and would
publish it. `publicLapChannels` copies every name in `GRIDDED_CHANNEL_NAMES` to
the leaderboard on purpose, `coachChannels` hands a coach the lap entries
whole, share links start from the coach's view, and the MCP telemetry tools
list the same array. It would also need a value at every 20 m, and a reading
a minute is about two values a lap.

### Why the server at all

Keeping it on the phone would be simpler and more private, but the lap charts
people study are on the web, and a new phone would lose it. The owner can
choose this instead; see *Decisions for the owner*.

## Data

```sql
-- migrations/00NN_heart_rate.sql  (the next free number when ticket 1 starts)
ALTER TABLE users ADD COLUMN heart_rate_on_at INTEGER;   -- ms; NULL = off

CREATE TABLE lap_heart_rate (
  lap_id    INTEGER PRIMARY KEY REFERENCES laps(id) ON DELETE CASCADE,
  source    TEXT NOT NULL,      -- "Apple Watch", "Oura": see Source names
  avg_bpm   INTEGER NOT NULL,   -- derived by the server from readings
  max_bpm   INTEGER NOT NULL,
  readings  TEXT NOT NULL       -- JSON [[seconds into the lap, bpm], …]
);
```

Rows go with their lap, session, event and account through the existing
cascades. Triggers bump the session's and event's `updated_at`, as `laps` does.
A 20-minute watch session is about 240 readings, a few KB.

**Source names** are chosen, not copied. Apple names a watch after its owner
("Sam's Apple Watch"), so an Apple source is stored as its product type. Any
other source is the writing app's name, cut to 40 characters.

## Routes

A new router, `src/routes/heartRate.ts`. It is in `apiApp`'s list and
**not** in `TOKEN_ROUTERS`, so an API token or a paired device can neither read
nor write it. It is **not** in `COACH_ROUTES`, so a coach gets a 404. No
existing response gains heart rate, which is what keeps every share, coach and
MCP path unchanged.

| Route | |
|---|---|
| `PUT /me/heart-rate` | `{ on }`. On stamps `heart_rate_on_at` (kept if already set). Off clears it and deletes the account's rows in the same batch. |
| `PUT /sessions/:id/heart-rate` | `{ source, laps: [{ lap_num, time_ms, readings }] }`. Replaces the session's rows. A lap is matched on `lap_num` **and** `time_ms`; one that matches nothing is skipped. The server computes the average and peak. 409 when the switch is off, 404 for another user's session, 400 for a bad reading (outside 30–240 bpm, or outside the lap). |
| `GET /events/:id/heart-rate` | `{ laps: [{ lap_id, source, avg, max, readings }] }`. Behind `requireEntitlement`. Clients call it only when the switch is on. |
| `DELETE /sessions/:id/heart-rate` | Removes one session's. The phone also stops looking for it. |
| `GET /me` | Gains `heart_rate: boolean`. |

The JSON export gains each lap's `heart_rate`, as it carries everything else
the driver stored.

## Shared logic

`public/js/heart-rate.js`, ported as `HeartRate` to the Kit and `:core` under
the same names and pinned by `contracts/logic/heart-rate.json`:

- `lapWindows(startedAtMs, laps)` → each lap's clock start and end, from the
  gate crossings (`startT`) and never by adding up lap times.
- `pickSource(samples, windows)` → the source with the most readings inside the
  laps; a tie goes to the name that sorts first.
- `lapReadings(samples, window)` → `[[s, bpm]]`, start inclusive and end
  exclusive, so a reading belongs to one lap. A sample that covers an interval
  counts at its middle.
- `heartSummary(readings, timeMs)` → `{ avg, max, detail }`, where `detail` is
  `trace`, `sparse` or `none` by the rules above (`MIN_READINGS = 2`,
  `TRACE_MIN_READINGS = 5`, `TRACE_MAX_GAP_S = 15`).
- `heartSeries(readings, speed, dStepM, timeMs)` → each reading's distance along
  the lap, by inverting `lapTimeSeries`, so the trace shares the charts' axis in
  distance or time.

`toParsed` also returns `startedAtMs`, in the reference `core.js` and both
ports (`contracts/logic/recorder.json` moves with it).

## On the phones

1. **At save**, with the switch on and this phone asked, the app writes a
   *pending* entry: the session id and each lap's number, time and clock window.
   Both save paths do it, the event's own and *Save to a new event*.
   An offline save holds a temp id and waits for the queue to give it a real
   one, as a clip upload does (`tempIdState`).
2. **It reads the store** for the session's span, runs the shared logic, and
   sends the `PUT` if any lap got a reading. The call is live only and never
   joins the offline queue: the readings are still in the store next time.
3. **On each return to the foreground**, at most hourly, it reads again, and
   sends again only when there are more readings than last time.
4. **After 14 days** the entry is deleted, and the lap's clock with it.

The pending file is kept out of device backups, and heart rate is kept out of
the offline cache, because Apple bars
[health data from iCloud](https://developer.apple.com/app-store/review/guidelines/)
(5.1.3(ii)). Offline, a lap shows without its heart rate.

**iOS.** iOS and iPadOS 17 and up; hidden where `isHealthDataAvailable()` is false
(the Mac). Read with `HKQuantitySeriesSampleQuery`, because Apple
[rewrites older workouts](https://developer.apple.com/forums/thread/677861) as
condensed series that a plain sample query reads coarsely. An app
[can't tell a refusal from no data](https://developer.apple.com/documentation/healthkit/protecting-user-privacy),
so the empty state covers both: *No heart rate found for this session. Check
that a workout was running, and that Track Evolution can read Heart Rate in the
Health app.* Needs the HealthKit entitlement in `project.yml` and
`NSHealthShareUsageDescription`.

**Android.** Health Connect needs
[Android 9](https://developer.android.com/health-and-fitness/health-connect/availability),
one step above our `minSdk` 26, so the setting is hidden below it. It is built in
from Android 14 and a Play Store app before that, where the setting offers to
install it. By default it reads back
[30 days before permission was first given](https://developer.android.com/guide/health-and-fitness/health-connect/develop/read-data),
which covers the 14-day window, so the history and background permissions aren't
requested. The permission screen must open our privacy policy.

## What the driver sees

- **The lap list** on the event page: the average, and the peak when there is
  one, after the lap time. A sparse average carries its count.
- **The lap page and the channel panel's Traces tab:** a heart-rate chart under
  the others for laps with a trace, on the same axis and cursor. A sparse lap
  gets no chart.
- **The session line:** the average over all its timed laps, which is the figure
  a once-a-minute source is good for.
- **Settings → Heart rate:** the switch, what it does, the last session that
  got a reading and from which source, and *Delete my heart rate data*.
- **The setup tip**, once, on the page that turns it on: start a workout on the
  watch before going out, or an activity on the ring's app.

Heart rate lags effort by several seconds or more, so the chart's caption says
a rise may belong to the corners before it.

## What the stores require

| Rule | What it means here |
|---|---|
| Apple [5.1.3(i)](https://developer.apple.com/app-store/review/guidelines/), 5.1.2(vi): no advertising, marketing or data mining with health data; disclose what is collected | Nothing goes to Google Analytics; the privacy policy and the switch's page name heart rate |
| Apple, [Protecting user privacy](https://developer.apple.com/documentation/healthkit/protecting-user-privacy): no third party without express permission, and then only one that also provides the user a health or fitness service | Why coach, share and AI access are out of this version. A coach may not qualify at all |
| Apple 5.1.1(ii): paid features must not depend on granting access; consent must be easy to withdraw | No other Pro feature needs heart rate; the switch turns it off and deletes it |
| Apple 2.5.1: say in the app description that the app uses Health | App Store description edit |
| Google Play: a [Health apps declaration](https://developer.android.com/health-and-fitness/health-connect/publish), the Data safety form, a reason per permission, one privacy policy in both places | Owner's steps in Play Console, before ticket 3 ships |

**Steps only the owner can take:** turn on HealthKit for the App ID, add Health
& Fitness to the App Store privacy answers, edit the App Store description, and
complete the two Play Console forms.

## Oura's own API: not in this spec

Reading Oura directly might give finer data than one reading a minute. One
developer's [notes](https://cdn.jsdelivr.net/npm/oura-hr@1.1.0/OURA-API.md)
describe readings about five seconds apart in workouts, with cloud delays that
can run to hours. Oura's documents don't confirm the spacing. Its
[API agreement](https://cloud.ouraring.com/legal/api-agreement) (June 8, 2026)
is the larger problem:

- Users can't be charged for features built on the API without Oura's written
  consent (4(a)(xiii)). Pro would need it.
- Data can be kept no longer than strictly necessary (3(m)), and must be deleted
  within 72 hours of a request (5(f)).
- An app is limited to 10 users until Oura approves it (its API description).

It would also mean holding Oura sign-in tokens for each driver. A watch or a
strap gives finer data through the door this spec already builds. Revisit it
only if ticket 0 shows the ring's average is useful and drivers ask for more.
This is a reading of the agreement, not legal advice.

## Tickets

0. **Track test, before any code ships.** One real session each with an Apple
   Watch (an *Other* workout) and an Oura ring, and a strap alongside if one is
   at hand. From the Health app's export, write down for each: the number of
   readings and the gaps between them per lap, how long after the session they
   appeared, and how far they sit from the strap. **If the watch gives fewer
   than five readings a lap, stop and rethink**: the trace is the reason to
   build past an average.
1. **Server, shared logic, web.** The migration, the router, `heart-rate.js`
   and its fixture, `toParsed`'s `startedAtMs`, the web's lap list, chart and
   Settings switch (off only), the export, the privacy policy.
2. **iOS.** The entitlement, the switch and permission, the pending store, the
   reader, the lap list and chart.
3. **Android.** The same over Health Connect.
4. **Past imports, on iOS** (asked for by the owner, 2026-12-27): *Sync rates*,
   see [below](#past-imports-sync-rates).
5. **Later.** *Sync rates* on Android, where Health Connect reads back only
   [30 days before permission was first given](https://developer.android.com/guide/health-and-fitness/health-connect/develop/read-data)
   without a permission of its own. Exact clocks where the file has one: Track
   Precision's CSV carries epoch time and a GoPro clip GPS time in UTC.

## Tests

- `test/unit/heart-rate.test.js` and the fixture: a reading exactly on the line
  belongs to the next lap; an in-lap between two timed laps belongs to neither;
  5 s data gives a trace; 60 s data gives an average and no peak; one reading
  gives nothing; a 20 s hole drops a trace to sparse; two sources never mix.
- `test/api/heart-rate.test.ts`: 409 with the switch off; off deletes every row
  and leaves another account's; a changed lap time is skipped; another user's
  session is 404; a second `PUT` replaces; a free account's `GET` is 402 while
  its `PUT` and `DELETE` work.
- **The privacy test:** store heart rate, then walk the coach mount, all four
  share kinds, the leaderboard lap, the public track page, every MCP tool and a
  `te_pat_` token, and find no heart rate in any of them.
- `API_ROUTERS` and the guarded set in `entitlement-gates.test.ts`; the `me`
  golden.
- On each phone, against a fake store: a permission that returns nothing, a late
  sync that adds readings, a temp session id, the switch turned off while an
  entry waits, and the 14-day expiry.

## As built — ticket 1

What the server, the shared logic and the web do that the sections above don't
say, or say differently:

- **`again: true` on `PUT /sessions/:id/heart-rate`.** A phone keeps looking for
  14 days, so without it a session's heart rate deleted on the web would come
  back with the next sync. The phone sends `again` on every `PUT` after its
  first; with it, a session that has nothing stored answers **409** and the
  phone drops its pending entry. The same 409 covers *Delete my heart rate data*.
- **`GET /me/heart-rate`** → `{ on, last }`, where `last` is the most recent
  session that has readings (its event, label, track, date and source) or null,
  for Settings' line. **`DELETE /me/heart-rate`** is *Delete my heart rate
  data*: every row goes, the switch stays as it was.
- The order of a `PUT`'s refusals: 404 for a session that isn't the caller's,
  409 with the switch off, 400 for a bad body, then `again`'s 409. Limits: 500
  laps, 3,600 readings a lap, a 1 MiB body.
- **One reading** on a lap is stored, counts toward the session's average, and
  shows nothing on the lap.
- **The web's Settings block shows only while the switch is on.** With it off
  there is nothing to do there: the web can't turn it on.
- Heart rate is **never cached and never queued** on the web either:
  `isHeartRatePath` keeps it out of IndexedDB and the service worker, and the
  two API clients refuse it a cache and refuse it to a scoped owner (a student,
  a share, the sample).
- **A service worker older than the route can't keep it either.** It stores
  every `GET` under `/api`, and it runs the page until the new one takes over,
  so both reads answer `Vary: *`, which Cache Storage refuses. The new `sw.js`
  also deletes any copy it finds as it takes over, and the page does after each
  of the three deletes. A browser test of this pull request found the copy.
- The Kit's and `:core`'s ports, models and API calls came in this ticket, since
  the fixtures and goldens they are pinned by are shared. No screen uses them yet.

## As built — ticket 2

What the iPhone does that the sections above don't say, or say differently:

- **Read as a series.** `HKQuantitySeriesSampleQueryDescriptor` with
  `.includeSample`, since a reading without its sample has no source to keep
  apart from another device's.
- **What a source is called.** Apple names a watch after its owner ("Alex's
  Apple Watch"), so an Apple source is stored as the kind of thing it is, *Apple
  Watch*, and any other as the name of the app that wrote it. The owner's name
  never leaves the phone.
- **Not told apart: off and not answered yet.** An account that hasn't loaded, or
  a phone that hasn't been asked, reads nothing *and deletes nothing*. Only an
  account whose switch is off clears what waits. The 14 days run whatever the
  switch says.
- **A read that failed isn't an answer.** A locked phone can't be read; the entry
  isn't stamped, so the next opening asks again rather than in an hour.
- **Refused for good** (400, 404, 409, 413) drops the entry. No connection, a 401
  or a 5xx keeps it.
- *Save to a new event* hands the laps' clock over with the draft: it waits until
  the New Event form has posted the session.
- **Apple's sheet comes before the account's switch.** A phone that can't show it
  leaves the switch as it was, and the page stays open and says why.
- The empty state has two wordings: for the first hour, that the watch may still be
  syncing; after it, the two things a driver can check.
- **Both** purpose strings are in Info.plist. The app writes nothing to Health,
  but App Store Connect has refused binaries that link HealthKit without the
  update one.
- **Left for the release**, not this pull request: the recorder's page on the docs
  site and `llms.txt`. That site deploys on merge, and it should not describe a
  setting no released app has.

## As built — ticket 3

Android is ticket 2 over Health Connect, rule for rule (`HeartRateSync` in
`:core`, with the iPhone's tests one for one). What differs:

- **Android says whether the app is allowed**, so a refusal is told apart from no
  data. Settings shows *Let this phone read heart rate* until it is, and after a
  second no, when the system's own screen stops appearing, *Open Health Connect*.
  The empty state asks the driver to check that their watch or ring's app shares
  heart rate with Health Connect.
- **Read from 12 hours before the laps.** An app may write a whole workout as one
  record, which counts as being where it *starts*. The samples are cut to the laps
  afterwards.
- **A source is an app and a device**, so two watches that share an app are never
  mixed, and it is named by the app's own label ("Oura", "Samsung Health"). A
  label can be read only for an app this one can see, which is what the manifest's
  `<queries>` are for. Never the device's name.
- **What waits** is in `files/heart-rate/pending.json`, excluded in both backup
  XMLs.
- The permission screen's privacy link opens the policy at `#heart-rate`
  (`HealthPrivacyActivity`, and its alias from Android 14).
- *Delete heart rate* for one session is in the session's *Edit* form.
- **Before it merges:** a merge uploads a signed build to Play's internal track,
  the first that declares a health permission. The Health apps declaration and the
  Data safety form come first.

## Past imports: Sync rates

*Settings → Heart rate → Sync rates* on the iPhone adds heart rate to sessions
that were imported, including ones imported long before this shipped.

**What dates a lap.** Two things, and a saved import had only the first:

| | Where it is | Old sessions |
|---|---|---|
| When the recording began | The file's name, which the importer writes into the session's notes ("Imported from `260502_091500_00001_.mp4`"). A Corvette or Cadillac PDR file is `yymmdd_hhmmss`; a Track Precision log is `recording-yyyy-mm-dd-hh-mm-ss`. A GoPro or SmartyCam name has none. | Have it |
| How far into it each lap began | The importer knew and dropped it. It is now sent as `lap_starts` and kept in `laps.start_ms` (`0050`). | **Don't have it** |

So for an old session the app can say honestly only what the heart rate was **while
the recording ran**: the average over the time its laps add up to, from the
recording's start. That is shown on the page and stored nowhere. Laps are not
guessed: an out-lap takes anything from two to ten minutes, and being wrong by one
puts a whole lap's heart rate on another. To fill in the laps the driver chooses the
video again; the app reads it where it is, as an import does, matches laps on number
and time, and sends only their starts (`PUT /sessions/:id/lap-starts`). A recording
whose laps came from a start/finish line the driver picked can't be placed this
way.

**A video being imported now** needs no second visit (asked for by the owner,
2026-12-27). On the iPhone, with heart rate on, the import's review has an *Add heart
rate* card above *Save*: the same chart, a day at a time, and the same clock control,
one for the batch. It is on when the review opens, since heart rate is, and what was
found is there to see before saving. The laps' clock then goes the way a recorded
session's does, so it works offline and with *Save to a new event*. A file with
nothing found at its times is saved without: the driver hasn't seen that clock against
anything, so nothing is looked for by it later, and the card points to *Sync rates*.
The web and Android can't read Apple Health; a video imported there keeps its lap
starts, so *Sync rates* on the iPhone needs only the clock checked.

**The clock may be wrong.** It is the car's, set by hand, with no time zone. Nothing
is stored until the driver has seen it:

- An event's recordings are drawn as blocks over that day's heart rate. They should
  sit on its raised parts. If they don't, the driver moves them, by hours and by
  minutes, up to twelve hours either way, and the averages follow.
- How far it was moved is kept with the session (`sessions.clock_shift_min`, sent with
  the readings), so opening the event again, or importing another recording onto it,
  starts from there. Without that a second look would put the uncorrected readings
  back. Sessions that have heart rate are left alone by *Add* unless the clock is
  moved or there is nothing else to add.
- Times are read in the phone's zone by its rules on that day. Another zone is a
  move of an hour or more.
- A file dated more than two days outside its event is a car with the wrong date:
  the event's date is used with the file's time, and the page says so. If the event
  ran for more than one day, nothing says which, and the session is left out.
- A clock lined up by eye is good to a minute or so. That does little to an average
  and moves the trace along the lap, and the page says that too.

**What Apple Health can answer.** It reads past samples by date, however old. From iOS
27 a driver can share only the recent part of their history
([`getEarliestAuthorizedSampleDate`](https://developer.apple.com/documentation/healthkit/hkhealthstore/getearliestauthorizedsampledate(for:completion:))),
so an event before that date says the app can't tell, not that there is none. The
sparse-data rules are the same: with no workout running, a watch may have nothing.

**What is read and sent.** Opening an event, or reviewing an import, reads heart rate for thirteen hours on each
side of its recordings, so moving the clock needs no second read. It stays in memory.
Only readings inside laps are sent, by the route a recorded session uses, when the
driver taps *Add*, or saves the import; doing it again replaces them.

| Route | |
|---|---|
| `GET /me/heart-rate/past` | The driver's imports with a date and time in the file name: `{ sessions: [{ id, label, event_id, track_name, start_date, days, file, recorded: { date, time }, has_heart_rate, laps: [{ lap_num, time_ms, start_ms }] }] }` |
| `PUT /sessions/:id/lap-starts` | `{ laps: [{ lap_num, time_ms, start_ms }] }`, matched on number and time |
| `POST /events/:id/sessions` | Takes `lap_starts`, one per lap, from an import. Implausible ones are dropped, not refused. |

No reading is sent with a time of day. But for an imported session the server now
holds what gives one: it always had the file's name, and `start_ms` places the lap in
it. The privacy policy says so, and `start_ms` is in no response but the first of
these and the driver's own export.

## Docs owed (in the same PRs)

- `site/docs/privacy.html` with a new effective date: what is read, that it is
  stored only when turned on, who sees it (nobody else), how to delete it.
- The recorder's page on the docs site, `llms.txt`, `README.md`, NS-32's tier
  table, `docs/agents/` (backend, database, web, iOS, Android, clients), and
  this directory's README.

## Acceptance criteria

- With the switch off, a recorded session makes no health request, writes no
  pending entry and sends the same body as today.
- A session recorded with a watch workout running shows an average and a peak on
  every full lap, and a trace that follows the chart cursor.
- A once-a-minute source shows averages marked with their count, and no peak.
- A ring that syncs the next day fills the laps in when the app is next opened.
- A past PDR session gets heart rate on its laps once its video is chosen again, and
  never on a lap whose place isn't known. A car clock an hour out can be seen and
  corrected before anything is stored.
- Turning it off leaves no heart rate on the server or the phone.
- The privacy test passes.

## Decisions for the owner

1. **Where it lives.** This spec stores it with the account so the web can show
   it. The alternative is the phone only: nothing health-related on our server,
   and nothing on the web.
2. **Free or Pro.** This spec says Pro. The alternative is a free average and
   peak with a Pro trace.
3. **iOS first, or both phones together.** This spec does iOS first, because
   the watch is the best-documented source.

## Open questions

- **A coach's view.** Useful, and the first thing drivers may ask for. It needs
  its own switch and a careful reading of Apple's third-party rule.
- **Live heart rate.** iOS can now
  [run a workout on the iPhone](https://developer.apple.com/videos/play/wwdc2025/322)
  and collect from a paired Bluetooth strap. It would give strap users a trace
  with no second app, at the cost of writing a workout to Health on every
  recording. Not needed for a first version.
