# NS-64 — The first ten minutes: a sample logbook, and past track days from a spreadsheet

**Phase:** post-rewrite · **Platform:** Server + web + iOS + Android (the spreadsheet import is web only at first) · **Depends on:** the welcome card (#344), the read-only logbook (NS-38), the promo's demo logbook, NS-32 (tier), NS-33 (typed times never rank), NS-57 (track matching) · **Estimate:** five PRs · **Issue:** not opened yet · **Status:** tickets 1 and 2 (the sample on the server and the web, the import's server half and its reading) built; the rest is not

## Goal

Someone who signs up today with an empty logbook can do one of two things in
their first sitting, whatever they have with them:

- **Look around a sample logbook.** A made-up driver's two seasons, opened
  from the welcome card on all three clients, with real charts to press. It
  answers "what will this look like once I use it?" before any typing.
- **Bring in the track days they already have.** Paste a list from a
  spreadsheet, or drop its CSV, on the web. Check it on one screen, press
  *Add 42 events*, and the logbook opens with years in it.

```
Welcome to Track Evolution
Add a track day, past or coming up. The track and the date are enough to start.

[ Add your first event ]  [ Bring in past track days ]  [ See a sample logbook ]

Have files from a lap timer or camera? Import laps
New to track days? Start here ↗
```

## Why

- **The welcome card asks for work before it shows anything.** Its buttons all
  need the driver to have something ready: an event to type, a file, a car on
  track. A driver who signs up in the off season has none of them to hand.
- **An event a visit is slow for someone with history.** Drivers who have kept
  a list for years have it in a spreadsheet. Today each line is a form.
- **One event shows little.** A track's progress chart waits for two timed
  events, so the first entry is met with *The chart starts once two events
  here have a lap time.* A list of past days fills that chart at once.

This spec adds no tour, checklist, pop-up or email. Both doors sit on a card
the driver is already looking at.

---

# Part 1 — The sample logbook

## Fixed decisions

| | |
|---|---|
| **It is never in the driver's logbook** | The sample is read through its own address, like a coach reading a student (NS-38). No row is written for the driver, and there is no "delete the sample data" step. |
| **It has no account** | It is a set of files the Worker serves, not a seeded user. So it can't be signed in to, counted as an account, ranked, or changed. |
| **Read-only** | Every page is the driver's own page in the read-only mode a coach gets. There is nothing to edit and nothing to save. |
| **It says what it is** | A bar on every page: *Sample logbook. This driver is made up.* with one button, *Add your first event*, or *Back to your logbook* for a driver who has events. |
| **It shows Pro, and says so** | The sample's driver has Pro, so every chart opens. A viewer who isn't Pro reads one line above the channel charts: *This sample shows Pro. On the free plan you keep the speed, throttle and brake traces.* No price, no button. |
| **It stays recent** | Dates move with the calendar, in whole weeks, so weekends stay weekends. The last event is always one to two weeks ago and one is always coming up. |
| **It is invented** | The driver, the club, the notes and the laps are made up. The circuit with telemetry is an invented one, *Sample Raceway*: see *Where the laps come from*. |
| Where it opens | The welcome card, and *Settings → Sample logbook* once the driver has events. Nowhere else. |
| Tier | Free. |

## Why files and not a seeded account

A seeded demo user looks simpler, and would be a real row in every query that
has no user in it: account counts, the leaderboard's opted-in drivers, the
public track pages, the daily jobs. Copying sample events into each new
account is worse. Totals, bests, *Year in review*, Season Wrapped, the share
page, the export and the AI tools would each need to leave them out, and one
that forgot would publish them.

With files there is nothing to leave out:

| Surface | Why the sample can't reach it |
|---|---|
| The driver's totals, tracks, bests, charts, garage | No row carries their `user_id` |
| Leaderboards and the public track pages | They read opted-in users' laps; the sample has no user |
| Share pages, shared items, coach views | They read a real user's rows, and the sample's pages offer no *Share* |
| Year in review and Season Wrapped | Same, and neither is offered inside the sample |
| The CSV and JSON exports | Same |
| AI assistants (MCP) and the AI Coach | They run as the signed-in user; the AI Coach is never drawn in a read-only view |
| The offline queue | A write is refused before it is sent, as in a student's logbook |

## Server

A router of its own, `src/routes/sample.ts`, mounted at **`/api/sample`**
beside `/api/share`, before the authed `/api` router. It needs no session,
because it holds nobody's data. It is outside `apiApp`, so it exists neither
under the coach mount nor in the MCP tools' copy.

| Route | Answers |
|---|---|
| `GET /api/sample/me/profile` | `{ id: 0, name, picture: null, pro: true, profile: null }` |
| `GET /api/sample/tracks`, `/events`, `/events/:id`, `/vehicles` | The same shapes a coach gets (`COACH_ROUTES`), plus the notes on events and sessions, which are part of what a logbook is. Costs, the checklist and setups stay empty, as a coach sees them. |
| `GET /api/sample/events?track_id=` | The list, filtered |
| Anything else, and any other method | 404 |

The files are `public/sample/*.json`, read through the `ASSETS` binding as
the share pages read `index.html`. A route picks its file by a fixed map and
never by the path it was sent. `src/lib/sample.ts` holds the one piece of logic,
and is pure:

- `sampleShiftDays(baseDate, today)` → a multiple of 7, chosen so the newest
  past event started 8 to 14 days ago.
- `shiftSample(body, days)` → moves every `start_date` and `last_date`, and
  every `updated_at` by the same amount, so a cached copy goes stale when the
  dates move.

The upcoming event sits three weeks after the newest past one in the files, so
it is always 7 to 13 days ahead. Responses carry `Cache-Control: public,
max-age=3600`.

## What is in it

| | |
|---|---|
| Driver | *Jordan Reyes*, the promo video's made-up driver |
| Cars | Two, with modifications listed. No catalog link, so no page asks for the catalog. |
| Events | About ten past, over two seasons, at three tracks, and one upcoming |
| Typed days | Most of them: a best lap, conditions, a short note. This is what a new driver's own logbook will look like first. |
| Telemetry | Two events, two sessions of six laps each, with every channel |
| The story | Five visits to Sample Raceway, each a little quicker, one of them wet, so the progress chart and *Dry only* both have something to say |

Notes name no real club, person or incident, and no season or month, because
the dates move.

**Size.** The promo's simulator writes 84 KB for a six-lap session with every
channel, 27 KB compressed (measured). Two sessions keep the largest event under
180 KB, and the whole sample under 500 KB.

### Where the laps come from

`promo/demo/` already builds a demo logbook: `sim.mjs` drives a car round a
racing line and derives every channel from one speed trace, and `seed.mjs`
loads it through the real API. This spec reuses both, with one change. The
promo's circuit is Circuit of the Americas, whose shape comes from an open
database under LGPL and ODbL terms. `track.mjs` downloads it at build time
and does not commit it. Committing laps made from it would. So the sample drives
**an invented circuit**, a list of points drawn for this purpose and committed
beside the script. `trace_geo` is null, and the sample offers no satellite map.

`tools/sample/generate.mjs` (`npm run sample:generate`) builds the logbook on a
scratch database, reads it back through a real coach grant, puts the notes back
and writes `public/sample/`. The files are therefore whatever the API answers.
They join the never-hand-edited list in `AGENTS.md`.

## Clients

**Web.** `#/sample`, `#/sample/event/:id`, `#/sample/track/:id`,
`#/sample/track/:id/lap-compare`, `#/sample/vehicle/:id`. All of it is the
student view's three seams. `viewing` carries its two prefixes (`/sample` for
both, or `/students/<id>` for reads and `#/student/<id>` for links), and `api()`
and `L()` use those in place of building them from the id. The front page is its
own small view, because a student's opens with a driver profile a new driver has
no use for:

1. Three places to start, as links: *How the times came down at Sample
   Raceway*, *A session with telemetry*, *Two laps compared*.
2. The tiles, the tracks, the latest events, what's coming up, the cars.

**iOS and Android.** `LogbookOwner` gains a case, `.sample` / `Sample`, beside
`.student`: read-only, `apiPrefix` `/sample`, tier Pro. The API client's
scoping takes the prefix rather than a student id. The pages are the existing
ones under a `Route.sample(page:)` that carries the same page type as
`Route.student`, and the front page follows the web's. A `switch` over the
owner no longer compiles until it answers for the sample, which is wanted.

Three things a student's logbook has must be **off** in the sample, on every
client:

- **Coach comments.** They go to `/coaching/students/<id>/…`, which means
  nothing here. The web's `commentsBase()` reads `viewing.id`.
- **The map viewer's button**, since there is no position.
- **The "not shared with you" page.** A 404 in the sample is *Not found*, and
  never clears a student's cache.

A sample page is cached for offline under its own prefix, like a student's,
and `prefetch.js` never warms it. Its analytics paths are `/sample`,
`/sample/event/:id` and so on, in the shape every other page uses.

---

# Part 2 — Past track days from a spreadsheet

## Fixed decisions

| | |
|---|---|
| **One line, one event** | Each line becomes an event with its typed best lap. No sessions and no laps are made. |
| **Paste first, or a file** | Copying cells from Google Sheets, Excel or Numbers and pasting them works with no export step. A `.csv`, `.tsv` or `.txt` file works too. An `.xlsx`, `.numbers` or `.ods` file is met with *Open it, select the cells, copy, and paste them here.* |
| **Read in the browser** | Nothing pasted is sent until the driver presses the button, and then only the events they kept. Lines above the headings, which can hold a name or a membership number, are never sent. |
| **Nothing saves until it is checked** | One review screen, always. |
| **It never guesses quietly** | A date, time or track it isn't sure of is marked and waits for the driver. A column it doesn't use is named. |
| **All or nothing** | The chosen events are added together or not at all. |
| **It can be undone** | One press, from the dashboard right after or from *Settings → Your data* later. |
| **Best laps are typed times** | They fill `best_time_ms`. They count toward the driver's own bests and charts and **never rank on a leaderboard** (NS-33). |
| Where | `#/import/history` on the web, from the welcome card, the *+* menu and *Settings → Your data*. Phones: see *The phones*. |
| Tier | Free, with no Pro note on the page. |
| Not offline | It needs an answer, so it is never queued. |

## Reading the list

`public/js/import/history.js`, pure and unit-tested, with no DOM access. The
Worker can import it later, as it already does `corner-trends.js`.

- `readTable(text)` → rows of cells. Tabs, commas or semicolons, whichever
  splits the lines most evenly; quoted cells with line breaks; a byte-order
  mark; the `'` that our own export puts before a formula.
- `findHeadings(rows)` → the first of the top 20 rows where two or more cells
  are names we know and one of them is a date or a track. Rows above it are
  counted and left out. With no such row, columns are guessed from what is in
  them and all shown as guesses.
- `mapColumns(headings, rows)` → which column is which.
- `parseWhen(text, context)` → `{ start, days }` or a reason to ask.
- `parseBest(text)` → milliseconds, *no time*, or a reason to ask.
- `matchTrack(text, ownTracks, catalog)` → `exact`, `choose` or `none`, in
  `locateTrack`'s words.
- `planImport(table, choices, logbook)` → every line with its state:
  `ready`, `check`, `duplicate` or `skipped`.

### Columns

| Field | Headings it knows (examples) |
|---|---|
| Date, end date, days | date, dates, when, start, end, days, # days |
| Track, layout | track, circuit, venue, layout, configuration |
| Organizer | club, organizer, org, host |
| Run group | group, run group, class, level |
| Car | car, vehicle |
| Best lap | best, best time, best lap, fastest, PB |
| Conditions, temperature | conditions, weather, temp |
| Costs | entry, fuel, travel, hotel, cost |
| Notes | notes, comments, remarks |

A column with a heading we don't know can go into the notes as *Heading:
value* or be left out, and the driver sees which. Columns with no heading,
columns our own figures replace (*consistency*, *total days*) and columns of lap
times start as left out. Our own `events.csv` (NS-44) reads back with nothing to
change.

A list with no car column gets one field above the table, *Car for all of
these*. The car is matched to the garage by name as any event's is, and one the
garage lacks is offered there afterwards by *Cars in your events*, which exists.

### Dates

People write track days as weekends, so ranges matter more than formats:

| Written | Read as |
|---|---|
| `2024-06-08`, `6/8/2024`, `Jun 8, 2024`, `8 June 2024`, `45451` (a spreadsheet's own date number) | One date |
| `June 8-9, 2024`, `Jun 8 - 9 2024`, `6/8-6/9/24`, `Jun 30-Jul 1 2024`, `Dec 31-Jan 1 2025` | A start and a length. A year at the end belongs to the last day, so the last example starts in 2024. |
| `3/4/2024` | Month or day first is decided for the whole column. Any value over 12 settles it; otherwise the page asks once, starting from the browser's language. |
| `Nov 16-17`, no year | **Asks.** If the lines above and below leave only one possible year, it is filled in and marked. A line holding only `2023` sets the year for those under it. |
| `Jun 2023`, no day | **Asks.** One button does all of them: *Use the 1st*. The event's note then says *Date approximate: Jun 2023*. |
| `Sep 3-4 20244`, `Ju 6 2024` | **Asks.** A typo is never repaired silently. |

**Days.** A days column wins when it fits, because a driver can enter a
three-day event and run two. With one date it is the length. More days than the
range holds asks. The limits are the event form's: 0.5 and up, to 14.

### Lap times

`parseTime` first, then what spreadsheets do to a lap time: `0:02:01.24`,
`02:01.24`, and a fraction of a day (`0.00140324`). `2:01:24` reads as 2:01.24
and is marked. *N/A*, *no data*, *none*, *DNF*, a dash or an empty cell mean no
time, which is fine. A time under 20 seconds or over 20 minutes asks.

### Tracks

Each **different** track name is matched once and shown once, at the top of the
review, so forty lines at one circuit are one thing to check:

- **`exact`**: the driver's own track, a catalog name, a venue with one layout
  (*Watkins Glen*), a venue and its layout (*VIR Full*, *Summit Point Main*),
  or a known short name (*COTA*, *CMP*, *NCM*). Filled in and visible.
- **`choose`**: a venue with several layouts and none named (*Summit Point*),
  or a word that fits two places (*Atlanta*). The driver picks from those rows.
  Layouts are separate tracks here, so a wrong one mixes two sets of bests.
- **`none`**: kept as typed, as a track of the driver's own, marked *new*.

Short names live in one table in the same file. A test holds every catalog name
to matching itself, and every venue with several layouts to `choose` when given
bare.

### Shapes the reading must survive

Lists kept by hand for years share habits that a clean export doesn't have. The
tests carry each of these, in invented lists:

- lines above the headings (a name, a car, a membership number), a blank line
  under them, and totals to the right
- one column of ranges beside a days column that doesn't always agree
- *N/A* and *No data* where a time would be
- one missing year in the middle of years that are there, months with no day,
  and typing mistakes
- short names for tracks, and one venue without its layout
- columns of lap times with no heading, filled on some lines only
- no car column, because it was always the same car

## The review screen

```
Bring in past track days
42 ready · 5 to check · 3 already in your logbook

Tracks    VIR Full  → Virginia International Raceway (Full)            ✓
          Summit Pt → Which layout?  [Main] [Shenandoah] [Jefferson]
          Club test → kept as "Club test"                              new
Car       [ 2019 Mazda MX-5 Miata        ]  for all of these
Columns   Instructor → notes · Consistency → left out                  change

To check
  line 14   Jun 2023   VIR Full   2:08.3    no day        [Use the 1st] [Pick a date]
  line 31   Nov 16-17  VIR Full   2:06.0    2024?         [Yes, 2024]   [Pick a date]
Ready …
Already in your logbook …

[ Add 42 events ]      Best laps you typed never rank on leaderboards.
```

- The button counts only what is ready and ticked. Lines still to check are
  left behind, and the page says how many.
- **A duplicate** is a line whose days overlap an event at the same track. It
  starts unticked. Two lines in the list with the same dates and track are
  marked and stay ticked.
- A future date is an upcoming event, and a best lap on one is dropped and said.
- The pasted text and the choices are kept in this tab's `sessionStorage`, so a
  reload doesn't lose the work, and are cleared on import and sign-out.
- At phone width each line is a card rather than a table row.

After the import the dashboard opens, now full, with *42 events added.* and
**Undo**. Nothing celebrates a best lap that is years old.

## Server

```sql
-- migrations/00NN_event_imports.sql  (the next free number when ticket 2 starts)
CREATE TABLE event_imports (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key         TEXT NOT NULL,            -- the client's UUID: a retry is the same import
  event_count INTEGER NOT NULL,
  created_at  INTEGER NOT NULL,
  UNIQUE (user_id, key)
);
ALTER TABLE events ADD COLUMN import_id INTEGER REFERENCES event_imports(id) ON DELETE SET NULL;
ALTER TABLE tracks ADD COLUMN import_id INTEGER REFERENCES event_imports(id) ON DELETE SET NULL;
CREATE INDEX events_import ON events(import_id) WHERE import_id IS NOT NULL;
```

`src/routes/imports.ts`, in `apiApp`'s list and in `API_ROUTERS`. It is not in
`TOKEN_ROUTERS` or `COACH_ROUTES`. No route checks entitlement.

| Route | |
|---|---|
| `POST /imports` | `{ key, events: [{ start_date, days, track_name, club, run_group, car, best_time_ms, conditions, temp_f, notes, cost_*_cents }] }`. 201 `{ id, event_count }`. The same key again answers the first import, 200. |
| `GET /imports` | The driver's imports, newest first, with how many of each one's events remain. |
| `DELETE /imports/:id` | Undo. `{ deleted, kept }`. |

**The write.** At most 500 events and 1 MiB. Every row is checked before
anything is written, more strictly than `POST /events` checks: a real date,
0.5–14 days, a track name, `isValidConditions`, `isValidTemp`,
`isValidCostCents`, a best lap of 20 s to 20 min, and capped text. The first bad row is a
400 naming it (`"line 12: invalid date"`), and nothing is saved. Then one
`batch()`, which D1 runs as a transaction: the import, the tracks the driver
lacks, the events. The rows travel as **one JSON parameter** opened with
`json_each`, because D1 allows [100 bound parameters a
query](https://developers.cloudflare.com/d1/platform/limits/) and 2 MB in one
value. Tracks resolve as `resolveTrack` does (the driver's own by name whatever
its case, else a new one linked to the catalog) and cars as `vehicleIdForCar`
does.

**Undo.** Deletes the import's events, except any that has since gained a
session or a setup sheet, then any track the import made that has no events
left. The confirmation says how many go, that changes typed on them go too, and
how many stay.

No existing response gains `import_id`, so no golden moves and no native model
changes.

### Where imported events count

Everywhere a typed event does: totals, tracks, bests, charts, *Year in review*,
Season Wrapped, exports, the share page, a coach's view, the AI tools. They are the driver's real days. Three consequences to know:

- **Leaderboards**: never, because no lap is device-timed.
- **The share page** gains them at once if the driver already has one. The
  review says so in that case.
- **Part wear**: a past event in a garage car adds hours only to parts mounted
  on that date, by the existing rule.

## The phones

A spreadsheet is desk work, and the README gives desk work to the web first. A
new driver on a phone still has to learn that it exists, so both welcome cards
gain a line under the buttons, *Have past track days in a spreadsheet?*, which
opens a short page: sign in at trackevolution.app on a computer with the same
account, open *Import*, paste. It is words, with no link out of the app, because
the website also sells Pro and NS-49 keeps the apps from pointing there. Adding
a single event is the button above it.

**The phones' own import is ticket 6**, built only if the numbers ask for it. It
would port nothing: the phone sends the text to a preview route, the Worker runs
the same `history.js` and answers the plan, and the phone draws the review.

---

# The welcome cards

| | Web | iPhone and Android |
|---|---|---|
| Buttons | *Add your first event* · *Bring in past track days* · *See a sample logbook* | *Add your first event* · *Record laps* · *See a sample logbook* |
| Lines under them | *Have files from a lap timer or camera? Import laps* · *New to track days?* | *Import laps from a file* · *Have past track days in a spreadsheet?* · *New to track days?* |

On the phones *Import laps* moves from a button to a line, so the card keeps to
three buttons. It is also in the *+* menu. The Mac has no recorder, so there it
keeps *Import laps* as a button. The card still goes once there is an event, and
an account that signed up months ago and never added one sees the new card the
next time it opens the app.

# How to tell whether it worked

The question is whether more new accounts end up with a logbook. Everything
needed is in the database, with no new tracking:

```sql
SELECT strftime('%Y-%m', u.created_at / 1000, 'unixepoch') AS month,
       COUNT(*) AS accounts,
       SUM(EXISTS (SELECT 1 FROM events e WHERE e.user_id = u.id
                    AND e.created_at < u.created_at + 7 * 86400000)) AS logged_in_7_days,
       SUM((SELECT COUNT(DISTINCT date(e.created_at / 1000, 'unixepoch')) FROM events e
             WHERE e.user_id = u.id AND e.created_at < u.created_at + 60 * 86400000) >= 2) AS came_back
  FROM users u GROUP BY month ORDER BY month;
```

| Measure | What it says |
|---|---|
| **Accounts that log an event within 7 days of signing up** | The one that decides. An import counts once, however many events it brings. |
| Accounts that add events on two or more days within 60 | Whether they stayed, or only looked |
| Imports, events per import, and undos (`event_imports`) | Whether the import is used, and trusted. Undos of more than one in five mean the reading is wrong. |
| Views of `/sample` and `/import/history` in Analytics | Which door people try. It covers only visitors who allow analytics, and can't be tied to an account. |

Compare **the first 100 accounts after ticket 5 ships** with the 100 before
ticket 1, each counted once its seven days are up. Fewer than that can't tell a real change from chance at this size. Two
cautions: spring brings drivers with a day coming up, which lifts the figure by
itself, and test accounts should be left out of both sides. The current figures
aren't in this file, because the repository is public.

# Tickets

1. **The sample, on the server and the web.** The invented circuit,
   `sample:generate`, the files, `/api/sample`, `viewing`'s prefixes, the web's
   sample pages, the new card with its first two doors.
2. **The import's server half and its reading.** The migration, `imports.ts`,
   `history.js` and its tests. Nothing visible.
3. **The import on the web.** `#/import/history`, the review, undo, Settings,
   the card's third door, the guide on the docs site.
4. **iOS.** The `.sample` owner, its front page, the card, the spreadsheet page.
5. **Android.** The same.
6. **Import on the phones (later).** Only if, 100 accounts on, the web import is
   well used and most new accounts still start on a phone.

Each ticket ships alone. Ticket 1 must be live before 4 or 5 reaches a store,
because an app asks the server for the sample.

# Tests

- `test/unit/sample.test.js`: `shiftSample` on a leap day, over a year's end and
  on the day itself; every date still falls on its weekday; the newest past
  event is 8–14 days back and the upcoming one ahead for each of 400 consecutive
  days; the files' keys equal the coach goldens' keys; no file is over 200 KB.
- `test/api/sample.test.ts`: every route with no session; 404 for anything else,
  every write, `/garage`, and an unknown event; **after a driver opens all of
  it, their `/me`, `/events`, `/tracks` and exports are byte-identical**.
- Both native suites decode `public/sample/*.json` with the coach-view models.
- `test/unit/history.test.js`: each row of the tables above as a case; the
  catalog's names against themselves; our own `events.csv` read back; the
  invented lists under *Shapes the reading must survive*. **No real driver's list
  is committed.**
- `test/api/imports.test.ts`: the same key twice makes one import; one bad row
  writes nothing; 500 rows pass and 501 don't; another user's import is 404;
  undo keeps an event that gained a session and a track that is still used; an
  imported best is absent from the leaderboard; a free account can do all of it;
  a `te_pat_` token and a coach can't reach it.
- On all three clients: the card's doors, the bar on every sample page, no
  comment, share, map or edit control inside the sample, and *Not found* without
  a cache purge.

# Docs owed (in the same PRs)

- **NS-32's tier table**: *The sample logbook* (Free) and *Importing past track
  days from a spreadsheet* (Free).
- **The docs site**: a guide, *Bring in your past track days*, in every page's
  sidebar, the pager, the sitemap and `llms.txt`; *Getting started* gains both
  doors; the landing page's FAQ on what can be imported. Then
  `npm run landing:generate` and `npm run site:howto`.
- **`privacy.html`**: a pasted list is read in the browser and only the chosen
  events are saved. New effective date.
- `docs/agents/`: `clients.md` (*Empty states and first run*, the third owner),
  `web.md`, `backend.md`, `database.md`, `ios.md`, `android.md`, `site.md`.
- `AGENTS.md` (`sample:generate`, the generated files), `README.md`, and this
  directory's README: the index row, and the split (sample on all three, import
  on the web).

# Acceptance criteria

- [ ] From a new account on each client, the sample opens in one press, and its
  track, telemetry session and two-lap comparison all draw.
- [ ] Every sample page says it is a sample and has one way out.
- [ ] After opening the sample, a new account's logbook is still empty and the
  welcome card is still there.
- [ ] A list of 40 events with weekend ranges, two layouts and one missing year
  goes from paste to dashboard in under three minutes by someone who hasn't seen
  the page (checked by hand, once).
- [ ] Nothing pasted leaves the browser before *Add*, and lines above the
  headings never do (checked in the network panel).
- [ ] No line is dropped without the page naming it.
- [ ] A dropped connection during *Add*, then a second press, makes one import.
- [ ] Undo right after an import leaves the account as it was.
- [ ] `npm test`, `npm run typecheck`, `npm run contracts:check`, `swift test`,
  `:core:check` and `:app:testDebugUnitTest` pass.

# Decisions for the owner

1. **The sample shows Pro, labelled as Pro.** The alternative shows only what a
   free account keeps, which is plainer and sells less.
2. **Made-up laps on an invented circuit.** The alternative is the owner's own
   recording at a real track. It would look more real, and would be public.
3. **The import starts on the web, and the phones point to it.** The
   alternative builds the phones' review at the same time.
4. **Paste or CSV, with no `.xlsx` reading.** The alternative reads Excel files
   directly, which means writing an unzip and an XML reader into an app that
   takes no libraries.

# Follow-ups, deliberately not here

- **The sample without signing in**, from the landing page. The route already
  allows it. The web app's shell doesn't yet.
- **Lap times from the list.** Some lists carry a row of laps per event. They
  are often the best of each session rather than one session's laps, so
  importing them as laps would give a false consistency figure.
- **Restoring a JSON export** (NS-44's follow-up) is a different job, with ids
  and telemetry to map.
- **An email to accounts that never added an event.** It needs consent and is
  its own decision.
