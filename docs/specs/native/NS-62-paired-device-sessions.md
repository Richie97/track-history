# NS-62 — Sessions from a paired device land where they belong

**Phase:** post-rewrite · **Platform:** Server + web (the pairing page and Settings' token list; no phone change) · **Depends on:** device pairing (migration 0045), the token mount (`TOKEN_ROUTERS`, `TOKEN_EXTRA_ROUTES`), raw telemetry over the API (`lib/samples.ts`), NS-57's date slack · **Estimate:** 4–5 days across three PRs · **Issue:** not opened yet · **Status:** built (tickets 0–3: the device's car, placement, duplicates and fill-in)

## Goal

A driver pairs **Reagent on their Garmin Catalyst** (or any in-car logger
that pairs the same way) and drives a weekend. Each session the device sends
lands **in the event the driver already made for that weekend, on the right
garage car**, once, **with its racing line and channels**. Sending the same
session again never makes a second copy, and a session that arrived earlier
with lap times only gets its telemetry filled in.

The device does nothing new for any of this. Every rule here is the server's,
and every rule applies **only to a paired device's token**, so a script with a
token made in Settings writes exactly as it does today.

## Why

Reagent ([tangled.org/vishnurajeevan.com/reagent](https://tangled.org/vishnurajeevan.com/reagent))
already decodes the Catalyst's export on the device, pairs with Track
Evolution by QR code and sends each new session: position, speed and G at
10 Hz with the Catalyst's own lap windows and times. Its README says it makes
"one event per day, track and car" and remembers what it sent, on the device.

The first sessions Reagent sent to a real account show what that does today (checked 2026-12-22):

| Event | Date | What arrived | What's wrong |
|---|---|---|---|
| A, VIR Full | Mar 20 | 1 session, 8 laps, best 2:00.8, notes *Imported from Garmin Catalyst by Reagent* | A new event of its own. `vehicle_id` null: the car text is *2018 Chevrolet Corvette Z06*, the garage car is *2018 Corvette Z06*. No trace, no channels. |
| B, Mid-Ohio | May 9 | 1 session, 5 laps, best 1:37.747 | The same three problems. |

So the device path works, and what it writes needs three fixes on our side:

1. **Placement.** `POST /events` always inserts. A device that makes "one
   event per day, track and car" next to the driver's own event gives the
   weekend two events.
2. **The car.** `vehicleIdForCar` matches the garage by exact name. A device
   spells the car its own way (a make the driver left out, a trim it adds).
   `POST /vehicles/:id/claim` (Dec 18) can fix that, but only if the device
   knows which garage car is meant, and a Catalyst has no way to ask.
3. **Duplicates and missing telemetry.** Reagent's memory of what it sent is
   on the device. A reinstall, a second device or a reset sends everything
   again, and the server has no check. The two sessions above also carry no
   telemetry, most likely because they were sent before
   `POST /events/:id/sessions/telemetry` existed (Dec 10, c34678e7). Re-sending
   them today would make a copy, not fill them in.

## Fixed decisions

| | |
|---|---|
| **Who these rules are for** | Requests whose token has a `client_id`: a paired device (migration 0045). `requireApiToken` sets two new context values, `apiTokenId` and `apiClientId` (null for a Settings token), from the row `apiTokenUser` already reads. Session requests and Settings tokens keep today's behaviour exactly. |
| **The device's car** | New nullable column `api_tokens.vehicle_id REFERENCES vehicles(id) ON DELETE SET NULL` (migration 0047). It is the car this device rides in. |
| Setting it | The `/device` approval page gains *Which car is this device in?*: the garage's cars, the default car (`is_default`) preselected, plus *None*. A garage with no cars shows no picker. Settings' token list (web) shows the car beside a paired device and lets the driver change it: `PUT /api/me/tokens/:id { vehicle_id }`, session only, the car must be the user's (else 404). |
| Using it | On `POST /events` (and `PUT /events/:id` with `car`) from a device: if `vehicleIdForCar` finds a match, that wins, as today. Otherwise, if the token has a `vehicle_id`, the event is linked to it **and its `car` text is rewritten to the garage name**, the rule `/vehicles/:id/claim` already follows (the link is re-derived from the text on every save, so the text must back it). No match and no token car: today's behaviour. |
| **Placement** | `POST /events` from a device first looks for an event of this user, **at the resolved track**, whose days cover `start_date` within `DATE_SLACK_DAYS` (1, from `public/js/import/locate.js`, the slack NS-57 uses): `e.start_date - 1 ≤ start_date ≤ e.start_date + e.days - 1 + 1`. |
| A match | Answers **200** `{ id, existing: true }` and writes nothing. The driver's event keeps its club, run group, notes, costs and car. Several matches: prefer one linked to the device's car, then the nearest start date, then the lowest id. |
| No match | Inserts as today and answers **201** `{ id }`. |
| What the device sees | Only the status and `existing` differ. A device that treats any 2xx `id` as the event needs no change. |
| **Duplicates** | On `POST /events/:id/sessions` (with `laps`) and `POST /events/:id/sessions/telemetry` from a device, the server builds the session's lap-time list first (ms, in lap order: `sanitizeLaps` for the first route, `buildSamplesSession(...).laps` for the second). A session is **already there** when one of this user's sessions, in an event at the **same track** dated within `DATE_SLACK_DAYS` of the target event, has **exactly the same list**. |
| The rule's floor | The list must have **at least 2 laps**. Device times are integer ms, so two different sessions with the same two-plus times effectively never happen; a one-lap session could collide with a typed-in lap, so it never matches. |
| A duplicate | Answers **200** `{ id: <existing session>, duplicate: true }` and inserts nothing. Same 200-not-201 rule as placement. |
| **Filling in telemetry** | A duplicate that arrives through `/sessions/telemetry` while the stored session has **no trace and no channels** writes `trace`, `trace_geo` and `channels` onto the stored session (one `UPDATE`, owner in the `WHERE`), and answers `{ id, duplicate: true, upgraded: true, laps, timing, channels, trace }`. Lap rows are untouched: their times are already equal, and lap ids stay, so comments and clips on them survive. A stored session that has either already is never overwritten. |
| Where a filled-in session lives | Where it already was. Moving it into the driver's event is not this spec's job (see *Open questions*). |
| Rate and size | Unchanged: the per-account token limit, the 16 MiB body cap on the telemetry route. The duplicate check is one indexed read over a few events. |
| Tier | Unchanged. Pairing is free; channels keep NS-32's gates. |
| Clients | **Web** for the token list's car column. The phones don't list tokens. The approval page is server-rendered. |

## Queries

```sql
-- Placement: candidate events (device requests only)
SELECT id, vehicle_id, start_date FROM events
 WHERE user_id = ?1 AND track_id = ?2
   AND date(start_date, '-1 day') <= ?3
   AND ?3 <= date(start_date, '+' || days || ' days')   -- last day + 1
 ORDER BY (vehicle_id = ?4) DESC, abs(julianday(start_date) - julianday(?3)), id
 LIMIT 1;

-- Duplicates: the sessions to compare, with their lap lists
SELECT s.id, s.trace IS NULL AND s.channels IS NULL AS bare,
       group_concat(l.time_ms, ',') AS times          -- ordered by lap_num in a subquery
  FROM sessions s JOIN events e ON e.id = s.event_id JOIN laps l ON l.session_id = s.id
 WHERE e.user_id = ?1 AND e.track_id = ?2
   AND e.start_date BETWEEN date(?3, '-1 day') AND date(?3, '+1 day')
 GROUP BY s.id;
```

The comparison is done in TypeScript on the `times` string, so the order is
explicit (`ORDER BY lap_num` inside a subquery before `group_concat`).

## Modules

- `src/middleware.ts`: `requireApiToken` sets `apiTokenId`, `apiClientId`;
  `AppContext` gains both.
- `src/lib/apiTokens.ts`: `apiTokenUser` also returns `client_id` and
  `vehicle_id`; `deviceVehicleId(db, tokenId)`.
- `src/lib/devicePlacement.ts` (new, pure where it can be):
  `findEventForDevice`, `lapList`, `sameLaps(a, b)` (both ≥ 2 and equal),
  `findDuplicateSession`.
- `src/routes/events.ts`: the device branch of `POST /events` and the car rule
  on `PUT /events/:id`.
- `src/routes/sessions.ts`: the duplicate and fill-in branches of both session
  routes.
- `src/routes/device.ts`: the car picker on the approval page; the chosen car
  is written when the token is minted.
- `src/routes/apiTokens.ts`: `vehicle_id` in the list, `PUT /me/tokens/:id`.
- `public/app.js`: the car column and picker in Settings' token list.
- `migrations/0047_api_token_vehicle.sql`.

## Tests

- `test/unit/devicePlacement.test.ts`: the date window (a 2-day event, the day
  before, the day after, two days after), the tie-breaks, `sameLaps` on equal
  lists, an extra lap, a one-lap list, a reordered list.
- `test/api/device-sessions.test.ts`, with a paired token from the existing
  pairing helpers:
  - `POST /events` inside a driver's weekend → 200 `existing`, the event's
    fields unchanged; outside it → 201.
  - The same with a Settings token → always 201 (scripts unchanged).
  - A car text the garage doesn't know + a token car → linked, text rewritten;
    + no token car → unlinked, as today; a matching car text → that car, even
    with a different token car.
  - `POST /events/:id/sessions` twice with the same laps → one session, the
    second answer 200 `duplicate`.
  - A laps-only session, then the same laps through `/sessions/telemetry` →
    one session, now with a trace and channels, `upgraded: true`, lap ids
    unchanged.
  - A session with a trace, then the same laps by telemetry again → untouched.
  - A one-lap session sent twice → two sessions.
  - Another user's identical session → no match.
  - Approval page: the picker lists the garage, preselects the default car,
    and the minted token carries the choice; `PUT /me/tokens/:id` with another
    user's car → 404.

## Docs owed (in the same PRs)

- `site/docs/api.html`: under pairing and both session routes, what a paired
  device gets: the 200 answers, `existing`, `duplicate`, `upgraded`, and the
  device's car.
- `README.md`: the token section's paired-device paragraph.
- `docs/agents/web.md` (or the server agent doc): the device-only rules and
  why they're device-only.
- This directory's `README.md` row.

## Tickets

0. **Find out how the two Reagent sessions arrived.** Worker logs for that
   account around those events' creation, or a question to Reagent's
   author: which route, which build, and whether Reagent can re-send a session
   it has already sent (its README says re-sending skips what's "already
   there", which may mean its own memory). This decides whether ticket 3's
   fill-in is reachable without a Reagent change.

   **Found (2026-12-22):** both sessions were written on Dec 12, within
   twenty minutes of the device's first pairing and two days after
   `/sessions/telemetry` shipped (Dec 10), so "sent before the route existed"
   doesn't explain the missing telemetry. Each holds lap times and nothing
   else, no trace and no channels; a send through `/sessions/telemetry` with
   10 Hz position and speed would have stored both, so the device most likely
   used `POST /events/:id/sessions` with `laps` only. The device was paired a
   second time on Dec 18, and that token has sent nothing yet. Which route and
   which Reagent build, and whether Reagent can re-send a session it already
   sent, can't be read from the database (it doesn't record which route
   wrote a session) and Worker logs from Dec 12 weren't checked; that needs
   Reagent's author or a fresh send with the current build. Until then,
   ticket 3's fill-in is reachable only if Reagent can re-send through
   `/sessions/telemetry`.
1. **The device's car.** *Built.* Migration 0047, the context values, the approval
   page's picker, the token list's column and `PUT`, the car rule on the event
   routes. ~1.5 days.
2. **Placement.** *Built.* `findEventForDevice` and the `POST /events` branch.
   The window and tie-breaks are pure (`eventCoversDate`,
   `pickEventForDevice` in `src/lib/devicePlacement.ts`); the tie-break's car
   is the event's resolved car (`eventCar`), so a car text the garage knows
   picks that car's event. A `start_date` that isn't a day skips placement.
   ~1 day.
3. **Duplicates and fill-in.** *Built.* `findDuplicateSession`, both session
   routes, the docs. The pure half is `sameLaps`, `lapList` (orders the
   query's `lap_num:time_ms` pairs, so nothing rests on `group_concat`'s
   order) and `pickDuplicate` (prefers a match in the target event, then the
   lowest id). "Dated within `DATE_SLACK_DAYS`" is read as the placement
   window: the stored session's event days, widened by the slack, meet the
   target event's days, so a multi-day weekend matches the day after it. The
   fill-in's `UPDATE of channels` fires the existing triggers, so the filled
   laps become device-timed (leaderboard-eligible), as an import's are.
   ~1.5–2 days.

## Acceptance criteria

- A paired device's session for a weekend the driver already logged lands in
  that event, not a new one.
- With a car chosen at pairing, every event the device makes or finds is on
  that garage car, whatever the device calls it.
- Sending the same session twice from a device stores it once.
- A laps-only session re-sent with telemetry gets its line and channels, keeps
  its lap ids, and stays one session.
- A Settings token's requests behave exactly as before.

## Open questions

- **Moving sessions already in device-made events.** Events A and B stay
  where they are; this spec only stops new ones. Merging them is a one-off,
  in the app or a reviewed statement, not code here.
- **Event A's date.** Its best (2:00.8) sits next to the 2:00.9 typed into
  the account's Mar 16–17 VIR event, three days earlier. If the Catalyst's session date
  is wrong, no server window should paper over it; check the session's date in
  Reagent before ticket 2 merges.
- **Placement by GPS.** NS-57 finds the track from the line itself. A device
  that sends a track name we don't know makes a new track today
  (`resolveTrack`). Placing by the telemetry's `trace_geo` would catch that,
  but only on the telemetry route and after the event already exists, so it's
  left out.
- **Reagent's side.** Nothing here needs a Reagent change. Two would help:
  sending through `/sessions/telemetry` always, and a *re-send everything*
  that ignores its local memory now that the server dedupes. Worth a note to
  its author once this ships.
- **Catalyst 2.** Reagent reads the v1 only; so does NS-60.
