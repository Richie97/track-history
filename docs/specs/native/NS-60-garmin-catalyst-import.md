# NS-60 — Import sessions from a Garmin Catalyst

**Phase:** post-rewrite · **Platform:** Web only (no server change, no port) · **Depends on:** the web importer (`js/import/`), [NS-57](NS-57-auto-place-laps.md) (the grouped review), NS-32 (tier) · **Estimate:** 1.5–2 weeks across three PRs, after a real export is in hand (ticket 0) · **Issue:** not opened yet · **Status:** specced, not built

## Goal

A driver with a **Garmin Catalyst (v1)** pulls the SD card, drops the
device's *Collect logs* export into the importer and picks the sessions they
want. Each one arrives as it would from any other logger: the Catalyst's own
lap times, the racing line and the speed / lateral G / longitudinal G / yaw
traces, placed on the right track and event by NS-57. The export is never
uploaded. Only the picked sessions' laps and channels are saved, which is
what every other source saves.

One export holds **every session the device has ever recorded**, not one
session. That is the main difference from the other sources, and it is why
this spec has a session picker and a duplicate check.

This is **telemetry only**. The Catalyst's video stays on the card, and lap
clips are a follow-up (see *Follow-ups*).

## Prior art

The format was reverse-engineered by **exotherm-go**
(<https://github.com/Friss/exotherm-go>, MIT, and the hosted
<https://exotherm.dev>), and extended by **reagent**
(<https://tangled.org/vishnurajeevan.com/reagent>, no licence file), a
sideloaded Catalyst app plus a Mac video renderer that wraps exotherm-go.
exotherm.dev itself is a **server-side** service: drivers sign in and upload
their SupportLogs, which it decrypts and processes remotely (its upload
statuses are *pending / processing / processed*). Its backend is not public.
The only reusable library is exotherm-go.

Neither is a dependency. This spec ports exotherm-go's format logic to the
browser. It is MIT, so a port may follow its code closely, with its
copyright notice kept in the ported files. Nothing is copied from reagent,
which has no licence; its findings (trap 1, the video offset) are facts
about the format, not code. exotherm-go's MIT demo archive
(`testdata/demo/SupportLogs.tar.gz.gpg.aa`, 130 KB, two decimated sessions)
is the one sample checked so far (2026-12-10), with the system's `gpg` and
`sqlite3`.

### Why not run exotherm-go itself

reagent's author suggested using it directly (2026-12-10). It was weighed and
turned down as a runtime dependency for three reasons:

- **In the browser** it means Go compiled to WebAssembly: a multi-megabyte
  `.wasm` plus `wasm_exec.js` in a dependency-free app with no build step,
  and a Go toolchain to regenerate it. Its SQLite driver, `modernc.org/sqlite`,
  is not known to target `js/wasm`. That would need confirming, or swapping
  for a WASM-ready driver, which means forking the library anyway.
- **On the server**, the export would have to be uploaded. That is up to a
  gigabyte, over the Worker's request limits, and full of the device's logs
  and account tables. Every other source is parsed on the device, and this
  one should be too. A Worker cannot run a Go binary either; it would take a
  container.
- **What it would save is small.** Most of exotherm-go is glue around
  `ProtonMail/go-crypto` and `modernc.org/sqlite`, and those are exactly the
  parts the browser has to replace. Its own Catalyst logic (the queries, the
  lap-file layout, salvaging truncated exports) is about 300 lines. This spec
  ports it.

It is used instead as **the reference**: the port follows its structure, and
its CLI is the test oracle (see *Fixtures and tests*).

## How the driver gets the export

On the Catalyst: hold the gear icon for 15 s → *Collect logs* → *YES*. The
device writes `SupportLogs.tar.gz.gpg` to its SD card, split into
`SupportLogs.tar.gz.gpg.aa`, `.ab`, … once it is large. reagent reports
about **1 GB** for a well-used device. The driver moves the card to a
computer and drops **all the parts** (or the folder holding them) on the
importer.

## What the file is

Three layers, outermost first.

**1. OpenPGP, symmetric.** The parts concatenate (sorted `aa`, `ab`, …)
into one OpenPGP message. Every Catalyst uses the same 40-character
passphrase, which is published in exotherm-go. The demo archive, through
`gpg --list-packets`:

| Packet | Content |
|---|---|
| tag 3, SKESK v4 | cipher 9 (**AES-256**), S2K type 3 (**iterated + salted, SHA-256**), 8-byte salt, count byte 255 → **65,011,712 bytes hashed** |
| tag 18, SEIPD v1 | **CFB with an all-zero IV**: an 18-byte random prefix whose last two bytes repeat bytes 15–16 (the passphrase check), the payload, then a 22-byte MDC packet (tag 19, SHA-1) |
| inside: tag 11 | a literal data packet: the gzip stream itself. No compressed-data packet. |

exotherm-go also accepts tag 9 (legacy SED, no MDC) and says Catalyst
messages lack an MDC. The demo does have one, so **both have to be read**.
The demo's packets have definite lengths. A 1 GB export almost certainly
uses **new-format partial body lengths**, which must be read too.

**2. gzip → tar.** The paths are the device's own:

```
./data/user/0/com.garmin.racingcoach/files/catalyst.db
./data/user/0/com.garmin.racingcoach/files/LapData/<session>_<lap>.bin   (and _avg, _opt)
…plus logs, raw sensor files and video manifests in a real export
```

**3. `catalyst.db` (SQLite) and the lap files.** The tables this spec reads:

| Table | Columns read |
|---|---|
| `session_results` | `id`, `guid`, `session_start_time_utc_s`, `data_start_time_utc_ms`, `utc_to_local_time_offset_s`, `session_duration_ms`, `num_laps`, `fastest_lap_time_ms` |
| `session_configuration` | `id`, `track_config_id`, `car_id` |
| `lap_data` | `session_id`, `lap_num`, `lap_type`, `lap_start_time_ms`, `lap_duration_ms`, `interp_lap_data_loc` |
| `track_configurations` → `track_routes` → `facilities` | `facilities.name`, `poi_lat_deg`, `poi_long_deg` |

`lap_type` is 0 for a driven lap, 1 for the device's optimal lap (`lap_num`
0) and 2 for its average lap (`lap_num` −1). It can be NULL on older rows;
reagent infers it from `lap_num` then, and so does this spec.

**A lap file** (`interp_lap_data_loc`, resolved by file name under
`LapData/`) is a 20-byte header with an int32 record count at offset 4,
then fixed **76-byte little-endian records**. The samples are interpolated
onto the track's mean line, so **they are spaced by distance, not time**:

| Offset | Type | Field |
|---|---|---|
| 0, 8 | f64 | latitude, longitude, degrees |
| 16 | f32 | speed, **mph** |
| 20 | f32 | heading, degrees |
| 28 | f32 | track usage, 0–1 |
| 32 | f32 | altitude, m |
| 36, 40, 44 | f32 | acceleration: longitudinal, lateral, vertical, **m/s²** |
| 48, 52, 56 | f32 | gyro x, y, z, rad/s |
| 68 | f32 | progress along the lap |
| 72 | i32 | **elapsed time since the lap started, ms** |
| 24, 60, 64 | f32 | unidentified, **not read** |

## Three traps

1. **The samples are not evenly spaced in time.** exotherm-go spreads a lap's
   samples evenly across its duration. reagent found that offset 72 holds each
   sample's real time, and that the even spread is wrong by up to about 1 s
   mid-lap. Read offset 72.
2. **An export is the device's whole history, every time.** A driver who
   imports in March and again in June gets March's sessions a second time
   unless the importer recognises them.
3. **The export carries far more than laps:** the device's logs, the Garmin
   account sync tables, paired Bluetooth devices, the driver's nickname and
   the coach's recommendations. Reading by allow-list is the only safe way to
   handle it.

## Fixed decisions

| | |
|---|---|
| Kind | **`kind: "catalyst"`**, `KIND_LABELS.catalyst = "Garmin Catalyst"`. |
| File type | The dispatch is by name: `/\.gpg(\.[a-z]{2})?$/i` joins `SUPPORTED_EXT`. `importFiles` first groups the parts of one export by everything before `.gpg`, so the driver's 14 parts become **one** input, not 14. One part missing from the middle is *"Part .ac of this Catalyst export is missing. Add every SupportLogs file from the card."* |
| Where the work runs | In a **module Web Worker** (`js/import/catalyst-worker.js`, `new Worker(url, { type: "module" })`). Decrypting and inflating a gigabyte takes tens of seconds of CPU, and the main thread must not freeze. The worker streams progress in ciphertext bytes, so the review panel shows *Reading the Catalyst export… 38 %*. |
| Streaming | The parts are read through `File.slice()` streams, then decrypted, then `DecompressionStream("gzip")`, then the tar reader. Nothing but the kept members is held in memory; every other member's body is read and discarded. The whole stream is always read, since a member's position in the tar is not known in advance. |
| Kept members | Exactly `…/files/catalyst.db`, `…/files/catalyst.db-wal` if present, and `…/files/LapData/*.bin`. **No other member is kept, named in the UI or logged.** |
| Decryption | **Hand-written, no dependency**, in `js/import/openpgp-sym.js`. S2K: one `crypto.subtle.digest("SHA-256")` over the salt-plus-passphrase pattern repeated to the count (a 65 MB buffer, built once). AES-256 encryption only, since CFB decrypt only ever encrypts, in pure JS (`aes.js`, table-driven). WebCrypto has no CFB mode or raw block cipher. Tag 18 is plain CFB; tag 9 uses OpenPGP's CFB resync. Partial body lengths are read. A wrong passphrase fails the prefix check: *"This isn't a Garmin Catalyst export this importer can read."* That covers a Catalyst 2 too. |
| MDC | **Not verified.** Doing so needs a streaming SHA-1, and WebCrypto's is one-shot. The gzip CRC and the SQLite structure catch corruption. A message whose MDC packet is missing is accepted as tag 9 is. |
| Truncation | As exotherm-go does: a stream that ends mid-member keeps every complete member before the cut. If `catalyst.db` is among them, the import goes ahead and the picker says *"This export was cut short; sessions after <date> may be missing laps."* If it isn't: *"This Catalyst export is incomplete. Collect logs again and copy every part."* |
| SQLite | **A minimal read-only reader, no dependency**, in `js/import/sqlite-read.js`. It handles the header, table b-trees (interior and leaf), the record format, overflow pages, column names from `sqlite_master.sql`, and `INTEGER PRIMARY KEY` as the rowid. It **applies the WAL when one is present**: the newest committed frame per page. Android keeps SQLite in WAL mode, and a database copied without its WAL can be missing recent sessions. No indexes, no SQL: whole-table scans of the five tables above, each a few thousand rows at most. |
| Which sessions | Every `session_results` row with at least one driven lap, newest first. |
| Which laps | `lap_data` rows with `lap_num ≥ 1` and a driven `lap_type`, ordered by `lap_num`. **Lap time is `lap_duration_ms`, the device's own.** The average and optimal laps (`lap_num` −1 and 0) are never imported as laps. |
| The clock | Session time, from the session's data start: a lap's `startT = lap_start_time_ms / 1000`, `endT = startT + lap_duration_ms / 1000`, and each sample's `t = startT + rec[72] / 1000`. `gps` is every driven lap's samples in order. A lap whose offset-72 times are not increasing, or whose last sample is more than `CATALYST_TIME_TOLERANCE_MS` (1000) from the lap's duration, falls back to the even spread, and the review notes it. |
| A lap with no file | It keeps its time and gets no `startT` / `endT`: a timed lap with no channel entry, so not device-timed (NS-33). This can happen on a truncated export. |
| No line picker | `needsLine` is always false. The device timed every lap, and its finish lines are in `track_finish_lines`. |
| Position and speed | Lat/lon as stored. `gps[].v = mph × 0.44704`. |
| Car channels | `carChannels`, in the units `buildLapChannels` documents: `latG` = \|offset 40\| / 9.80665 (stored as a magnitude, like PDR's). `longG` = offset 36 / 9.80665, with the sign checked against the speed trace: positive under acceleration, flipped once for the whole file if it correlates the other way. `yaw` = the gyro axis whose rate agrees with the heading's (offset 20) rate of change, in deg/s; **dropped if no axis agrees**, since the device's mounting decides the axes. No rpm, throttle, brake, steering or gear: the Catalyst v1 does not read the car. |
| Sample rate | The channels become gridded traces only if a real export's laps clear the ~5 Hz bar `channels.js` applies. The demo is decimated and can't say; ticket 0 settles it. |
| Metrics | `metrics.topSpeed` and `metrics.maxLatG`, as PDR's. |
| Session meta | `sessionMeta.elevationM`: the median altitude of the session's samples. |
| Date and time | `session_start_time_utc_s + utc_to_local_time_offset_s`, written as the track's local date and time in the importer's shape. |
| Trace and anchor | `bestLapTrace = lapTrace(projectTrace(gps), best.startT, best.endT)`, `traceGeo = traceOrigin(gps)`, as every other parser does. This is what lets NS-57's `geo.sf` work on the best lap's first point. |
| The facility name | Carried as `placeHint` (the venue's name, never its address). It fills the name field when NS-57 asks the driver to name an unknown place. Matching still uses the GPS alone. |
| Never read | `users`, `garmin_account_sync`, `bluetooth_audio_device`, `coach_recommendations`, `facility_notes`, every `*_sync` table, the `guid`s of cars and users, and every file but the kept members. `cars` is not read in this spec (see *Follow-ups*). |
| One export, many results | The worker returns one parsed result per **picked** session, each labelled `Garmin Catalyst · <facility> · <date time>` as its `file`, so `results` downstream look like that many separate files. `source` is absent: there is no video to cut. |
| Duplicates | A session is **already imported** when an existing session on the same local date has **exactly the same list of lap times**, in ms. Device lap times are integer ms and `sanitizeLaps` keeps them, so equality is exact and two different sessions effectively never match. The check reads `GET /events` and the detail of only those events whose dates cover a candidate session, through `api()`, so it works from the offline cache. **No server change and no stored source id.** |
| The picker | Between parsing and review. It lists the sessions newest first, one row each: date and time, facility, laps, best lap. *Already imported* rows are shown unticked and greyed; every other row is ticked. There are *Select all* and *Select none* controls. Nothing is saved until the review's own save. |
| Entry points | **Import laps** (`#/import`, NS-57): the picked sessions go to `auto.js` and are grouped by track and date as files are. **An event page's import**: the picker lists only sessions within the event's days (plus `DATE_SLACK_DAYS`), and the picked ones go to `reviewResults` for that event. None in range: *"This Catalyst export has no sessions on this event's dates. Use Import laps to add them anywhere."* |
| Notes line | *Imported from Garmin Catalyst*. |
| Clips | None. `VIDEO_KINDS` is untouched. |
| Clients | **Web only.** Logger-file import is the web's per this directory's `README.md`, and the export lives on an SD card. The phones' pickers don't list `.gpg`. A later port is cheap, since both platforms ship AES-CFB, gzip and SQLite, but it isn't planned. |
| Tier | Unchanged, under NS-32's *Telemetry import* row: import is free; speed is a free channel; lateral G, longitudinal G and yaw are Pro, as from any source. No new gate. |
| Server | **No change.** `sanitizeChannels` already accepts every channel sent. |

## Modules

```js
// js/import/openpgp-sym.js: pure, no DOM
export async function s2kKey(passphrase, salt, count)          // → 32-byte key
export function decryptStream(readable, passphrase)            // → ReadableStream of the literal data
export class CatalystDecryptError extends Error {}             // reason: "passphrase" | "packet" | "truncated"

// js/import/aes.js
export function aesEncryptBlock(roundKeys, input, output)      // one 16-byte block
export function expandKey256(key)

// js/import/tar.js
export async function* tarMembers(readable)                    // { name, size, body() | skip() }

// js/import/sqlite-read.js
export function openDb(dbBytes, walBytes = null)               // → { tables(), rows(table) }

// js/import/catalyst.js: the parser and the rules above
export const CATALYST_PASSPHRASE = "…";
export const LAP_HEADER_BYTES = 20, LAP_RECORD_BYTES = 76;
export const CATALYST_TIME_TOLERANCE_MS = 1000;
export function partsOf(files)                                 // group + order an export's parts
export function readLapFile(bytes)                             // → records
export function catalystSessions(db, lapFiles)                 // → [{ id, date, time, facility, laps, best }]
export function parseCatalystSession(db, lapFiles, id)         // → the parsed shape below
export function alreadyImported(session, existingSessions)     // the duplicate rule

// js/import/catalyst-worker.js: stream + keep members, then answers
// { list } and { parse: ids } messages, posting progress as it goes
```

```js
{
  kind: "catalyst", date, time, durationS,
  laps: [{ timeMs, startT, endT, estimated: false }],
  gps: [{ t, lat, lon, v }],
  carChannels: { latG, longG, yaw },     // each [{ t, v }] or absent
  metrics: { topSpeed, maxLatG },
  sessionMeta: { elevationM },
  bestLapTrace, traceGeo, needsLine: false, placeHint,
}
```

`parse.js` stays a per-file dispatch for the other sources. `ui.js`'s
`importFiles` takes the Catalyst parts out of the batch before the loop,
runs the worker and the picker, then appends the picked results to
`results` before anchoring and review, so a Catalyst export and a GoPro file
dropped together both arrive.

## Fixtures and tests

Footage and exports are never committed. Real exports go in the gitignored
`telemetry-samples/catalyst/`.

- **exotherm-go's demo archive** goes in `test/fixtures/catalyst/` with its
  MIT notice beside it. It is the end-to-end case: decrypt, inflate, tar, the
  database, both sessions (VIR and NCCAR), their laps and lap times.
- **exotherm-go is the oracle.** Its `sessions` output and its `export` CSV
  for the demo archive are generated once with its CLI and committed beside
  the archive, with the exotherm-go commit and command recorded. The tests
  assert the parser's sessions, lap times and per-sample lat / lon / speed /
  accelerations against them. Sample times are the one deliberate difference:
  exotherm-go spreads them evenly (trap 1). The same CLI run over the real
  exports in `telemetry-samples/catalyst/` is the hand check in the PR.
  No Go toolchain is needed to run the tests, only to regenerate those files.
- **Synthetic exports** from `test/fixtures/build.mjs`: the database via
  `node:sqlite`, the lap files by hand, and the OpenPGP layer by an encrypt
  helper in the test (CFB encrypt with the same `aes.js`). Cases:
  - partial body lengths;
  - tag 9 without an MDC;
  - three split parts;
  - a stream cut mid-member after `catalyst.db`, and one cut before it;
  - the wrong passphrase;
  - a WAL holding a session the main file lacks;
  - a lap whose offset-72 times go backwards (the even-spread fallback);
  - a lap row whose file is missing;
  - NULL `lap_type`;
  - a gyro whose yaw axis is y rather than z.
- Unit tests, `test/unit/catalyst.test.js` and one per container module:
  - AES against the FIPS-197 vectors;
  - S2K against `gpg`'s key for the demo's salt;
  - the SQLite reader against `node:sqlite` on the same file, including overflow pages;
  - `alreadyImported` on a match, an extra lap, and the same times on another date.
- No `contracts/` fixture: nothing is ported.

Checks by hand against a real export, recorded in the PR:
- every session lists;
- lap times match the Catalyst's own screen for three sessions;
- the import of a 1 GB export finishes and how long it takes on a laptop;
- memory stays flat while it streams;
- re-importing the same export offers nothing new.

## Docs owed (in the same PRs)

- `README.md`: the import sources.
- `site/docs/telemetry-import.html`: the source, the *Collect logs* steps, and what it carries.
- A new `site/docs/garmin-catalyst-lap-times.html` beside the other per-source pages. It goes in every page's sidebar, the pager chain, the sitemap and `llms.txt`. Its steps are an `<ol id="howto-…">`, which owes `npm run site:howto`.
- `site/docs/track-days.html`'s recording table.
- `site/docs/brake-throttle-traces.html`: the Catalyst carries no pedal channels.
- The landing page's telemetry sources and FAQ, then `npm run landing:generate`. The structured data must say the visible words.
- `docs/agents/web.md`: the `catalyst.js` bullet, the worker, and the three traps.
- This directory's `README.md` row.

`privacy.html` needs no change: the export stays on the device and only laps
and channels are saved, as from every source. Check its import wording says
so in general terms before the PR claims it.

## Tickets

0. **A real export.** One full *Collect logs* export from a Catalyst v1 with
   several sessions, in `telemetry-samples/catalyst/`. It settles the open
   questions below: tar order, partial lengths, the WAL, sample rate, and the
   sign and axes of the IMU fields. The spec is corrected before ticket 1 if
   it is wrong.
1. **Container readers.** `aes.js`, `openpgp-sym.js`, `tar.js` and
   `sqlite-read.js`, with their unit tests and the synthetic fixtures. No UI.
2. **The parser and the worker.** `catalyst.js`, `catalyst-worker.js`, the
   demo fixture end to end, and the real-export checks.
3. **The import.** Parts grouping in `importFiles`, the picker, the
   duplicate check, both entry points, `KIND_LABELS`, and the docs.

## Acceptance criteria

- Dropping every part of a Catalyst v1 export on *Import laps* lists every session the device recorded, newest first, without freezing the page.
- A picked session saves with the device's lap times to the ms, its racing line, and speed, lateral G and longitudinal G (plus yaw where an axis agrees), on the track NS-57 finds.
- The average and optimal laps are never saved as laps.
- Importing the same export twice offers no session a second time.
- A truncated export imports what it holds and says so. A missing middle part, a wrong passphrase and a missing database each fail in words.
- Nothing from the never-read list reaches a request body or the page. No file of the export is uploaded.
- Every other source imports exactly as before, alone or in the same drop.

## Open questions

- **Where `catalyst.db` sits in a real tar, and how big a real export is.** Decrypting and inflating 1 GB in pure-JS AES should take around 20 s on a laptop. A phone browser may not manage it, and that is acceptable for a desk-bound import, but it should be measured.
- **Does a real export use partial body lengths, a WAL, tag 9 or tag 18?** The spec reads all of them. Ticket 0 says which matter.
- **The lap files' sample spacing.** It decides whether the traces clear the bar for gridded channels.
- **IMU conventions**: the signs and the yaw axis. The plausibility rules make a wrong guess cost a channel rather than a wrong chart.
- **Shipping Garmin's passphrase in our client.** exotherm.dev already does so publicly, and the data is the driver's own. Still a product call to make before ticket 2 merges.
- **Garmin Connect.** `catalyst.db` has an `unsynced_fit_files` table, so sessions may reach Garmin Connect as FIT files. If Connect lets a driver export those, a FIT importer would be a second door with no card and no decryption. Unchecked.
- **Catalyst 2.** Unseen. It fails as *not an export this importer can read*.
- **An Exotherm integration.** Drivers who already upload to exotherm.dev have
  their sessions decoded there. If it ever offers an API, *Import from
  Exotherm* would skip the card and the decryption entirely. It has no public
  API today; that is a conversation with its author, not a ticket.

## Follow-ups, deliberately not here

- **Lap clips from the Catalyst's video.** `session_results.video_manifest_loc` names the card's video files and their offset from the data clock (`video_t = (data_ms − offset) / 1000`, checked frame by frame by reagent). Cutting a clip means the driver also selects the card's video, and `mp4cut.js` cuts by that offset.
- **The car.** `cars` (year, make, model) could pick or suggest the garage vehicle for each event.
- **The device's optimal lap**, as a note or a reference line.
- **MDC verification**, with a streaming SHA-1.
- **A phone port**, if drivers ask for it.
