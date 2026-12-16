package app.trackevolution.core

import app.trackevolution.core.model.AxleValues
import app.trackevolution.core.model.CatalogCar
import app.trackevolution.core.model.CornerValues
import app.trackevolution.core.model.GarageVehicle
import app.trackevolution.core.model.Part
import app.trackevolution.core.model.PartKind
import app.trackevolution.core.model.PartOdometer
import app.trackevolution.core.model.Setup
import app.trackevolution.core.model.SetupSheet
import app.trackevolution.core.model.UnitSystem
import app.trackevolution.core.model.VehicleOdometer
import app.trackevolution.core.model.VehicleSetup
import app.trackevolution.core.model.WearEstimate

/**
 * Garage logbook presentation logic — pure, unit-tested (NS-31).
 *
 * A port of the consumable half of `public/js/garage.js` plus `garageAlerts`
 * from `public/app.js`, keeping the JS function and constant names so the two
 * diff by eye. Since NS-40 the setup-sheet half of that file is here too
 * (`SETUP_FIELDS` … `diffSetups`, `previousSheet`), pinned by
 * `contracts/logic/setups.json`, because the phones carry the setup notebook.
 *
 * **The wear math is not here either, and must not be added.** `wearEstimate` in
 * `src/lib/wear.ts` runs on the server and arrives pre-computed on every part
 * ([Part.wear]), so there is exactly one implementation of it. Reimplementing it
 * here would make a *fifth* copy — server, web mirror, iOS presentation, offline
 * mirror, this — and it would be wrong in the paddock, where the client has
 * stale events and the server does not. This file only decides how to *say*
 * what the server computed, which is also why garage writes need a live server
 * and never queue offline.
 *
 * Everything below is pinned against the JS by `contracts/logic/garage-status.json`
 * — the same fixture the iOS port asserts against, so the two are checked
 * against the web implementation rather than against each other.
 */
public object Garage {

    /**
     * Rough conversion for the "how many more track days" phrasing — matches
     * `DEFAULT_HOURS_PER_DAY` in `src/lib/wear.ts`.
     */
    public const val HOURS_PER_DAY: Double = 1.25

    /**
     * Traffic-light status for a part's wear estimate. Null means there was no
     * basis for one — no expected life and fewer than two measurements — which
     * reads differently from "fine": the app says so rather than showing green.
     */
    public enum class PartStatus(public val rawValue: String) {
        /** Replace now: over the limit, or past the expected life. */
        DUE("due"),

        /** Roughly two track days or less remaining. */
        LOW("low"),

        /** Plenty left. */
        OK("ok"),
    }

    /** `partStatus` in `public/js/garage.js`. */
    public fun partStatus(wear: WearEstimate?): PartStatus? {
        val remaining = wear?.remainingHours ?: return null
        if (remaining <= 0 || (wear.pctUsed ?: 0.0) >= 1) return PartStatus.DUE
        if (remaining <= 2 * HOURS_PER_DAY) return PartStatus.LOW
        return PartStatus.OK
    }

    /**
     * "4.5 h", "12 h", "—". Rounded to 1dp the JavaScript way, and a whole
     * number keeps no trailing `.0` — `${Math.round(h * 10) / 10} h` stringifies
     * that way.
     */
    public fun fmtHours(hours: Double?): String {
        if (hours == null || !hours.isFinite()) return EM_DASH
        return "${trimmed(JsMath.round(hours, 10.0))} h"
    }

    /**
     * "~4.5 h left (≈2 track days)" — the phrasing for remaining life, or null
     * when there is no projection to phrase.
     */
    public fun fmtRemaining(wear: WearEstimate?): String? {
        val remaining = wear?.remainingHours ?: return null
        if (remaining <= 0) return "replace now"
        val days = remaining / HOURS_PER_DAY
        // Half-day precision below two days, whole days above: "≈1.5 track days"
        // is useful, "≈7.5" is false precision on an estimate this soft.
        val roundedDays = if (days >= 2) JsMath.round(days, 1.0) else JsMath.round(days, 2.0)
        val noun = if (roundedDays == 1.0) "track day" else "track days"
        return "~${fmtHours(remaining)} left (≈${trimmed(roundedDays)} $noun)"
    }

    /** Cents → "$389" / "$389.50". Whole dollars lose the cents, as in the JS. */
    public fun fmtCost(cents: Int?): String? {
        if (cents == null) return null
        val dollars = cents / 100.0
        return if (cents % 100 == 0) {
            "$" + String.format(java.util.Locale.ROOT, "%.0f", dollars)
        } else {
            "$" + String.format(java.util.Locale.ROOT, "%.2f", dollars)
        }
    }

    // ---- the car's own odometer (#192) ------------------------------------------

    /**
     * `vehicleOdometerLine` in `public/js/garage.js`: what the car's own
     * odometer last said, naming the recorded session it came from — only
     * video imports carry a reading, so the line never claims to be current.
     */
    public fun vehicleOdometerLine(odo: VehicleOdometer?, units: UnitSystem): String? {
        if (odo == null) return null
        val line = "Odometer: ${Units.fmtOdometer(odo.km, units)} at the last recorded session (${odo.on})"
        if (odo.otherCar == 0) return line
        val noun = if (odo.otherCar == 1) "reading" else "readings"
        return "$line · ${odo.otherCar} lower $noun skipped as another car's"
    }

    /**
     * `partOdometerLine`: the distance the odometer covered between a part's
     * first and last recorded sessions — a lower bound, and worded as one.
     */
    public fun partOdometerLine(odo: PartOdometer?, units: UnitSystem): String? {
        if (odo == null) return null
        return "Odometer: ${Units.fmtOdometer(odo.km, units)} between its first and last recorded sessions"
    }

    /** A part at or near the end of its life, and the vehicle it is fitted to. */
    public data class Alert(
        val vehicle: GarageVehicle,
        val part: Part,
        val status: PartStatus,
    )

    /**
     * The maintenance items worth shouting about: parts **on the car** that are
     * due or low, worst first. `garageAlerts` in `public/app.js`.
     *
     * Retired parts are excluded on purpose — a worn-out part you already
     * replaced is history, not a reminder — and so are spares on the shelf
     * ([Part.equipped] false, migration 0029), which aren't wearing. The sort is stable, like the JS
     * `sort` on a 0/1 key: due first, and within each group the order the
     * vehicles and their parts already came in.
     */
    public fun garageAlerts(garage: List<GarageVehicle>?): List<Alert> =
        garage.orEmpty()
            .flatMap { vehicle ->
                vehicle.parts.mapNotNull { part ->
                    if (part.retiredOn != null || part.equipped == false) return@mapNotNull null
                    val status = partStatus(part.wear) ?: return@mapNotNull null
                    if (status != PartStatus.DUE && status != PartStatus.LOW) return@mapNotNull null
                    Alert(vehicle = vehicle, part = part, status = status)
                }
            }
            .sortedBy { if (it.status == PartStatus.DUE) 0 else 1 }

    // ---- units ----------------------------------------------------------------

    /**
     * `wearLimitHint(kind, units)` in `public/js/garage.js`: the suggested
     * replace-at level as a form placeholder, in the user's tread-depth idiom.
     * Pads and rotors are specified in millimetres on both sides of the
     * Atlantic; only tread depth changes idiom (32nds of an inch vs. mm). The
     * imperial table is [PartKind.wearLimitHint], the one
     * `contracts/logic/garage-status.json` pins. "" for a kind with no hint.
     */
    public fun wearLimitHint(kind: PartKind, units: UnitSystem): String =
        if (Units.isMetric(units) && isTireKind(kind)) "3 (mm)" else kind.wearLimitHint.orEmpty()

    /**
     * `defaultMeasurementUnit(kind, units)`: the unit a new wear measurement is
     * offered in. A measurement stores its own unit string, so this is only a
     * default — a part's later measurements follow its first one.
     */
    public fun defaultMeasurementUnit(kind: PartKind, units: UnitSystem): String =
        if (isTireKind(kind) && !Units.isMetric(units)) "32nds" else "mm"

    /** `isTireKind` in `public/js/garage.js`: a full set or a front or rear pair. */
    public fun isTireKind(kind: PartKind): Boolean =
        kind == PartKind.TIRES || kind == PartKind.TIRES_FRONT || kind == PartKind.TIRES_REAR

    // ---- on the car, or on the shelf (migration 0029) ---------------------------

    /**
     * `equipSwapKinds` in `public/js/garage.js` (and `src/lib/wear.ts`): which
     * kinds share a place on the car with [kind] — what equipping a part takes
     * off. A full set swaps with either pair and the pairs swap with a full
     * set, but a front pair leaves the rears alone; `other` swaps nothing.
     */
    public fun equipSwapKinds(kind: PartKind): List<PartKind> = when (kind) {
        PartKind.OTHER -> emptyList()
        PartKind.TIRES -> listOf(PartKind.TIRES, PartKind.TIRES_FRONT, PartKind.TIRES_REAR)
        PartKind.TIRES_FRONT, PartKind.TIRES_REAR -> listOf(kind, PartKind.TIRES)
        else -> listOf(kind)
    }

    /**
     * `equipSwapsOff`: the equipped parts that equipping a part of [kind] (with
     * id [partId], null for one not created yet) would take off the car. The
     * server makes the same choice; this is only so the switch can say so
     * first. A part with no `equipped` — cached before 0029 — is never named,
     * as in the JS, where `undefined` is falsy.
     */
    public fun equipSwapsOff(partId: Int?, kind: PartKind, parts: List<Part>): List<Part> {
        val kinds = equipSwapKinds(kind)
        return parts.filter {
            it.id != partId && it.equipped == true && it.retiredOn == null && it.kind in kinds
        }
    }

    /** `partTitle`: the part's name with its size, when it has one — "Hoosier A7 · 285/30R18". */
    public fun partTitle(name: String?, size: String?): String =
        if (!size.isNullOrEmpty()) "${name.orEmpty()} · $size" else name.orEmpty()

    public fun partTitle(part: Part): String = partTitle(part.name, part.size)

    /**
     * On the car right now — `onCarParts` in `public/app.js`. A part with no
     * `equipped` (a response cached before 0029) counts as on the car.
     */
    public fun isOnCar(part: Part): Boolean = part.retiredOn == null && part.equipped != false

    /** On the shelf: off the car but not retired — a spare set, the street pads. */
    public fun isSpare(part: Part): Boolean = part.retiredOn == null && part.equipped == false

    /**
     * Parts in the car's own order — pads, tires full set then front then
     * rear, rotors, fluids — newest first within a kind, as the web page
     * lists them. A kind the client doesn't know sorts first, like the JS's
     * `findIndex` of -1.
     */
    public fun sortedByKind(parts: List<Part>): List<Part> =
        parts.sortedWith(
            compareBy<Part> { PartKind.all.indexOf(it.kind) }.thenByDescending { it.installedOn },
        )

    /**
     * When the part last came off the car (the latest `removed_on`), or null
     * if it never has — a spare with no history is "not fitted yet".
     */
    public fun lastOff(part: Part): String? = part.mounts.mapNotNull { it.removedOn }.maxOrNull()

    /**
     * The earliest date the Equipped switch accepts for its swap: taking a
     * part off can't predate the stretch it is on, and putting one on can't go
     * back inside a stretch it was already on. The server refuses the same.
     */
    public fun earliestSwapDate(part: Part): String =
        if (part.equipped != false) {
            part.mounts.firstOrNull { it.removedOn == null }?.mountedOn ?: part.installedOn
        } else {
            lastOff(part)?.takeIf { it > part.installedOn } ?: part.installedOn
        }

    /**
     * What the Equipped switch says before it writes: taking a part off, or
     * putting it on and what that takes off. The web page's confirm row.
     */
    public fun equipNote(part: Part, parts: List<Part>): String {
        if (part.equipped != false) {
            return "Take it off the car? It moves to Spares with its history, and its wear stops until it goes back on."
        }
        val swaps = equipSwapsOff(part.id, part.kind, parts)
        return if (swaps.isEmpty()) "Put it on the car? Its wear picks up from here."
        else "Put it on the car? This takes off ${swapList(swaps)} — ${movesTo(swaps)} to Spares."
    }

    /**
     * What adding (or refreshing into) a new part of [kind] takes off when it
     * goes on the car; null when nothing does. The add form's hint.
     */
    public fun addSwapNote(kind: PartKind, parts: List<Part>): String? {
        val swaps = equipSwapsOff(null, kind, parts)
        return if (swaps.isEmpty()) null else "Takes off ${swapList(swaps)} — ${movesTo(swaps)} to Spares."
    }

    private fun swapList(swaps: List<Part>) = swaps.joinToString(" and ") { partTitle(it) }
    private fun movesTo(swaps: List<Part>) = if (swaps.size == 1) "it moves" else "they move"

    // ---- car catalog (#222) ---------------------------------------------------
    //
    // The vehicle form's catalog picker: one searchable field over
    // GET /api/car-catalog. Pinned against the JS by
    // contracts/logic/car-catalog-match.json — the same fixture the iOS Kit
    // asserts against — so "c7" ranks the Corvette row the same on every client.

    /** "Chevrolet Corvette C7" — `catalogCarName`: the name a pick writes into an *empty* name field. */
    public fun catalogCarName(car: CatalogCar): String =
        listOfNotNull(car.make, car.model, car.generation).joinToString(" ")

    /** "2014–2019", or "2020–" while still in production — `catalogCarYears`. */
    public fun catalogCarYears(car: CatalogCar): String =
        if (car.yearTo != null) "${car.yearFrom}–${car.yearTo}" else "${car.yearFrom}–"

    /**
     * "Chevrolet Corvette · C7 · 2014–2019" — `catalogCarLabel`: how a picker row
     * reads. The generation and the year span are what disambiguate seven
     * Corvettes, so they are rendered rather than the bare model repeated.
     */
    public fun catalogCarLabel(car: CatalogCar): String =
        listOfNotNull("${car.make} ${car.model}", car.generation, catalogCarYears(car)).joinToString(" · ")

    /**
     * How well one query token fits a row — `tokenScore`: 3 for a whole word
     * ("c7"), 2 for a word prefix ("corv"), 1 for a substring anywhere, 0 for no
     * fit. Words are compared as written and with punctuation stripped, so "mx5"
     * finds "MX-5"; a four-digit token that fits nothing by name is tried as a
     * model year inside the row's span, so "corvette 2017" finds the C7.
     */
    private fun tokenScore(token: String, words: List<String>, row: CatalogCar): Int {
        var best = 0
        for (w in words) {
            val plain = w.filter { it in 'a'..'z' || it in '0'..'9' }
            best = when {
                w == token || plain == token -> maxOf(best, 3)
                w.startsWith(token) || plain.startsWith(token) -> maxOf(best, 2)
                w.contains(token) || plain.contains(token) -> maxOf(best, 1)
                else -> best
            }
        }
        if (best == 0 && token.length == 4 && token.all { it in '0'..'9' }) {
            val year = token.toInt()
            if (year >= row.yearFrom && (row.yearTo == null || year <= row.yearTo)) best = 2
        }
        return best
    }

    /**
     * The catalog rows matching a query, best first — `matchCatalogCars`. Every
     * whitespace-separated token has to fit the row somewhere (make, model,
     * generation or year span), so "chevrolet corvette" narrows rather than
     * widens; ties keep the catalog's own order, and an empty query is the
     * whole list.
     */
    public fun matchCatalogCars(query: String, rows: List<CatalogCar>): List<CatalogCar> {
        val tokens = query.lowercase().split(Regex("\\s+")).filter { it.isNotEmpty() }
        if (tokens.isEmpty()) return rows.toList()
        data class Scored(val row: CatalogCar, val score: Int, val index: Int)
        val scored = ArrayList<Scored>()
        rows.forEachIndexed { i, row ->
            val words = catalogCarName(row).lowercase().split(" ")
            var score = 0
            for (t in tokens) {
                val s = tokenScore(t, words, row)
                if (s == 0) return@forEachIndexed
                score += s
            }
            scored += Scored(row, score, i)
        }
        return scored.sortedWith(compareByDescending<Scored> { it.score }.thenBy { it.index }).map { it.row }
    }

    /** The numbers on a vehicle form that a catalog pick may fill. */
    public data class VehicleGeometry(val wheelbaseMm: Int? = null, val steeringRatio: Double? = null)

    /** What a pick may do to one field — the three outcomes of [catalogPrefill]. */
    public enum class CatalogPrefillAction(public val rawValue: String) {
        /**
         * Write the catalog's value, null included: a car re-picked from a C7 to
         * a car with no single ratio must not keep the C7's.
         */
        FILL("fill"),

        /** The number is the driver's and differs; ask before replacing it. */
        ASK("ask"),

        /**
         * Nothing to do: already equal, or the driver's own number and the
         * catalog has nothing better than "unknown".
         */
        KEEP("keep"),
    }

    public data class CatalogPrefillStep<V>(val value: V?, val action: CatalogPrefillAction)

    public data class CatalogPrefillPlan(
        val wheelbaseMm: CatalogPrefillStep<Int>,
        val steeringRatio: CatalogPrefillStep<Double>,
    )

    /**
     * The "pre-fill, never overwrite" rule, decided per field — `catalogPrefill`.
     *
     * A number is the driver's when it is set and is not what the previous pick
     * ([previous]: the row the form's numbers came from, or null for a car typed
     * by hand) filled in — so a corrected ratio survives a re-pick behind a
     * question, and an untouched one is replaced silently.
     */
    public fun catalogPrefill(row: CatalogCar, current: VehicleGeometry, previous: CatalogCar?): CatalogPrefillPlan {
        fun <V> step(value: V?, cur: V?, prev: V?): CatalogPrefillStep<V> {
            val driverOwned = cur != null && (previous == null || cur != prev)
            val action = when {
                cur == value -> CatalogPrefillAction.KEEP
                !driverOwned -> CatalogPrefillAction.FILL
                value == null -> CatalogPrefillAction.KEEP
                else -> CatalogPrefillAction.ASK
            }
            return CatalogPrefillStep(value, action)
        }
        return CatalogPrefillPlan(
            wheelbaseMm = step(row.wheelbaseMm, current.wheelbaseMm, previous?.wheelbaseMm),
            steeringRatio = step(row.steeringRatio, current.steeringRatio, previous?.steeringRatio),
        )
    }

    // ---- a car's logbook (NS-37) ------------------------------------------------

    /**
     * The fields [vehicleLogbook] reads off an event row.
     * [app.trackevolution.core.model.Event] implements it, so logbook rows pass
     * straight in. `bestMs` is the *computed* best (`withComputed`: a manual
     * best counts).
     */
    public interface LogbookEvent : RemoteRecording.EventCandidate {
        public val id: Int
        public val vehicleId: Int?
        public val trackId: Int
        public val trackName: String
        public val bestMs: Int?
    }

    /** `{ id, track_id, track_name, start_date }` — the last-out / next-up row. */
    public data class LogbookEventRef(
        val id: Int,
        val trackId: Int,
        val trackName: String,
        val startDate: String,
    )

    /** One row of "best in this car": the fastest time at a track, and the day it was set. */
    public data class LogbookBest(
        val trackId: Int,
        val trackName: String,
        val bestMs: Int,
        val eventId: Int,
        val startDate: String,
    )

    /** `vehicleLogbook`'s answer. [trackDays] is fractional because `days` is. */
    public data class VehicleLogbook(
        val trackDays: Double,
        val events: Int,
        val lastEvent: LogbookEventRef?,
        val nextEvent: LogbookEventRef?,
        val bests: List<LogbookBest>,
    )

    private val eventOrder: Comparator<LogbookEvent> =
        compareBy<LogbookEvent> { it.startDate }.thenBy { it.id }

    private fun eventRef(e: LogbookEvent?): LogbookEventRef? =
        e?.let { LogbookEventRef(id = it.id, trackId = it.trackId, trackName = it.trackName, startDate = it.startDate) }

    /**
     * `vehicleLogbook(vehicleId, events, today)` in `public/js/garage.js` — the
     * free half of a car's tile and page, reduced from the cached event list so
     * it costs no request and works offline. Rows belong to the car by
     * `vehicleId`, which the server matched from the car name on save; a row
     * whose `car` text merely reads the same is **not** counted. Past means
     * `startDate <= today` (the totals' rule). Hours are deliberately absent:
     * they are the wear math's, and arrive computed on the Pro `GET /garage`.
     *
     * `bests` is one row per track with a time, ordered by the car's most recent
     * event there (event id breaking a date tie); within a track the fastest
     * wins and a tie keeps the earlier event.
     */
    public fun vehicleLogbook(vehicleId: Int, events: List<LogbookEvent>?, today: String): VehicleLogbook {
        val mine = events.orEmpty().filter { it.vehicleId != null && it.vehicleId == vehicleId }.sortedWith(eventOrder)
        val past = mine.filter { it.startDate <= today }
        val upcoming = mine.filter { it.startDate > today }
        val latest = LinkedHashMap<Int, LogbookEvent>()
        val best = HashMap<Int, LogbookEvent>()
        for (e in past) {
            latest[e.trackId] = e // `past` is ascending, so the last one seen is the latest
            val ms = e.bestMs ?: continue
            val current = best[e.trackId]?.bestMs
            if (current == null || ms < current) best[e.trackId] = e
        }
        val bests = latest.entries
            .filter { best[it.key] != null }
            .sortedWith { a, b -> eventOrder.compare(b.value, a.value) }
            .map { entry ->
                val e = best.getValue(entry.key)
                LogbookBest(
                    trackId = e.trackId,
                    trackName = e.trackName,
                    bestMs = e.bestMs!!,
                    eventId = e.id,
                    startDate = e.startDate,
                )
            }
        return VehicleLogbook(
            trackDays = past.sumOf { it.days },
            events = past.size,
            lastEvent = eventRef(past.lastOrNull()),
            nextEvent = eventRef(upcoming.firstOrNull()),
            bests = bests,
        )
    }

    /**
     * `vehicleTileLine(logbook)`: the one line a car's tile carries — "14 track
     * days · last at VIR (Full)", "Next: Road Atlanta", "No track days yet". No
     * date in it, since a date is locale work; the words are pinned because
     * three clients write them.
     */
    public fun vehicleTileLine(logbook: VehicleLogbook): String {
        val days = logbook.trackDays
        logbook.lastEvent?.let {
            return "${trimmed(days)} track day${if (days == 1.0) "" else "s"} · last at ${it.trackName}"
        }
        logbook.nextEvent?.let { return "Next: ${it.trackName}" }
        return "No track days yet"
    }

    // ---- cars the events name that the garage lacks ----------------------------

    /**
     * The fields [unmatchedCars] reads off an event row.
     * [app.trackevolution.core.model.Event] implements it.
     */
    public interface UnmatchedCarEvent : RemoteRecording.EventCandidate {
        public val id: Int
        public val vehicleId: Int?
        public val car: String?
    }

    /** A garage car's name — all [unmatchedCars] needs to know of the garage. */
    public interface NamedCar {
        public val name: String
    }

    /** One offered car: spelled as its latest event spells it, and how many unlinked events name it. */
    public data class UnmatchedCar(val name: String, val events: Int) {
        /** The matching key — trimmed already, so lower-cased is enough. */
        val key: String get() = name.lowercase()
    }

    /**
     * `unmatchedCars(events, vehicles)` in `public/js/garage.js`, pinned by
     * `contracts/logic/garage-unmatched.json`: the cars the logbook names that
     * the garage doesn't have, behind the Garage tab's "Cars in your events".
     * Unlinked events (`vehicleId` null — the server's name match found no car)
     * grouped by trimmed, lower-cased car text, less the names the garage has;
     * most events first, then a UTF-16 code-unit name compare, as JavaScript's.
     * Adding one by its name is a plain create, which the server answers by
     * linking every one of those events.
     */
    public fun unmatchedCars(events: List<UnmatchedCarEvent>?, vehicles: List<NamedCar>?): List<UnmatchedCar> {
        val known = vehicles.orEmpty().map { it.name.trim().lowercase() }.toSet()
        val ascending = events.orEmpty().sortedWith(compareBy<UnmatchedCarEvent>({ it.startDate }, { it.id }))
        val groups = LinkedHashMap<String, UnmatchedCar>()
        for (e in ascending) {
            if (e.vehicleId != null) continue
            val name = e.car?.trim().orEmpty()
            val key = name.lowercase()
            if (name.isEmpty() || key in known) continue
            // Ascending, so the last spelling seen is the latest event's.
            groups[key] = UnmatchedCar(name, (groups[key]?.events ?: 0) + 1)
        }
        return groups.values.sortedWith(compareByDescending<UnmatchedCar> { it.events }.thenBy { it.name })
    }

    // ---- swaps between sessions (migration 0030) ------------------------------
    //
    // A swap on one of a car's track days sits at a point in that event — after
    // one of its sessions, or at its start — so a mid-day pad or tire change
    // divides the day's hours between the two parts instead of crediting both
    // with all of it. The server picks the point on its own (after the last
    // session logged so far); these are the pure half of the pickers that
    // correct it, pinned by contracts/logic/garage-swap.json.

    /** What [swapSessionEvent] reads of an event: `{ id, vehicle_id, start_date, days }`. */
    public interface SwapEvent : RemoteRecording.EventCandidate {
        public val id: Int
        public val vehicleId: Int?
    }

    /** What [swapSessionChoices] reads of a session: `{ id, label, laps.length }`. */
    public interface SwapSession {
        public val id: Int
        public val label: String?
        public val lapCount: Int
    }

    /**
     * One picker row: the `after_session_id` it sends — null for the event's
     * start — and its words.
     */
    public data class SwapSessionChoice(val id: Int?, val label: String)

    /**
     * `eventLastDay(event)`: the last day an event covers — its start plus its
     * day count, less one, with a part day counting whole (`ceil`, at least 1;
     * a zero count reads as one, as JavaScript's `days || 1` does). The rule
     * the server's swap check uses.
     */
    public fun eventLastDay(event: RemoteRecording.EventCandidate): String {
        val days = if (event.days == 0.0 || event.days.isNaN()) 1.0 else event.days
        val span = maxOf(1.0, kotlin.math.ceil(days)).toLong()
        return java.time.LocalDate.parse(event.startDate).plusDays(span - 1).toString()
    }

    /**
     * `swapSessionEvent(vehicleId, date, events)`: the event on this car a swap
     * on [date] could fall between sessions of — one whose days cover the date,
     * matched by `vehicleId` as the server matches it (never the free-text car;
     * a null never matches). Two covering events go to the one that started
     * later, then the higher id. Null when none does, or the date is blank, and
     * the picker offers nothing.
     */
    public fun <E : SwapEvent> swapSessionEvent(vehicleId: Int, date: String?, events: List<E>?): E? {
        var best: E? = null
        for (e in events.orEmpty()) {
            if (e.vehicleId == null || e.vehicleId != vehicleId) continue
            if (date.isNullOrEmpty() || e.startDate > date || eventLastDay(e) < date) continue
            val b = best
            if (b == null || e.startDate > b.startDate || (e.startDate == b.startDate && e.id > b.id)) best = e
        }
        return best
    }

    /**
     * `swapSessionChoices(sessions)`: the picker's rows — the event's start,
     * then after each session in the order they ran ("After Session 2 · 5
     * laps"). A swap after a session means the part coming off ran it and
     * everything before it, and the part going on ran everything after. A
     * session with no label (or a blank one) is named by its place.
     */
    public fun swapSessionChoices(sessions: List<SwapSession>?): List<SwapSessionChoice> =
        listOf(SwapSessionChoice(null, "Start of the day")) +
            sessions.orEmpty().mapIndexed { i, s ->
                val name = s.label?.trim()?.ifEmpty { null } ?: "Session ${i + 1}"
                val n = s.lapCount
                SwapSessionChoice(
                    id = s.id,
                    label = "After $name" + if (n > 0) " · $n lap${if (n == 1) "" else "s"}" else "",
                )
            }

    /**
     * `defaultSwapChoice(sessions)`: where the server puts a swap it isn't
     * told the point of — after the last session logged so far, or the event's
     * start (null) when none is.
     */
    public fun defaultSwapChoice(sessions: List<SwapSession>?): Int? = sessions?.lastOrNull()?.id

    /** A number the way JavaScript stringifies it: `4.5` → "4.5", `4.0` → "4". */
    private fun trimmed(value: Double): String =
        if (value == Math.rint(value) && kotlin.math.abs(value) < 1e15) {
            value.toLong().toString()
        } else {
            value.toString()
        }

    private const val EM_DASH = "—"

    // ---------- setup sheet spec (NS-40) ------------------------------------

    /** A field's layout: four corners, two axles, or one number. */
    public enum class SetupShape { CORNERS, AXLE, NUMBER }

    /**
     * A field's metric alternative: [perUnit] stored units per one displayed unit
     * (psi per bar, gallons per litre), with the display step and precision.
     */
    public data class SetupMetric(val unit: String, val perUnit: Double, val step: Double, val dp: Int)

    /** One row of the setup form, `SETUP_FIELDS` in `garage.js`. */
    public data class SetupField(
        val key: String,
        val label: String,
        val unit: String,
        val shape: SetupShape,
        val step: Double,
        val metric: SetupMetric? = null,
    )

    private val BAR = SetupMetric("bar", Units.PSI_PER_BAR, 0.05, 2)
    private val LITRES = SetupMetric("L", 1 / Units.L_PER_GAL, 1.0, 1)

    /** The setup sheet's fields, in the order the form, the summary and the diff use. */
    public val SETUP_FIELDS: List<SetupField> = listOf(
        SetupField("tp_cold", "Tire pressure — cold", "psi", SetupShape.CORNERS, 0.5, BAR),
        SetupField("tp_hot", "Tire pressure — hot", "psi", SetupShape.CORNERS, 0.5, BAR),
        SetupField("camber", "Camber", "°", SetupShape.AXLE, 0.1),
        SetupField("toe", "Toe", "", SetupShape.AXLE, 0.01),
        SetupField("caster", "Caster", "°", SetupShape.AXLE, 0.1),
        SetupField("rebound", "Rebound", "clk", SetupShape.AXLE, 1.0),
        SetupField("compression", "Compression", "clk", SetupShape.AXLE, 1.0),
        SetupField("sway", "Sway bar", "pos", SetupShape.AXLE, 1.0),
        SetupField("fuel", "Fuel", "gal", SetupShape.NUMBER, 0.5, LITRES),
    )

    public val CORNER_KEYS: List<Pair<String, String>> = listOf("fl" to "FL", "fr" to "FR", "rl" to "RL", "rr" to "RR")
    public val AXLE_KEYS: List<Pair<String, String>> = listOf("f" to "F", "r" to "R")

    /** A part reference a sheet can carry: which consumable was on the car. */
    public data class PartRef(val key: String, val label: String, val kind: PartKind)

    public val PART_REFS: List<PartRef> = listOf(
        PartRef("tires_id", "Tires", PartKind.TIRES),
        PartRef("tires_f_id", "Front tires", PartKind.TIRES_FRONT),
        PartRef("tires_r_id", "Rear tires", PartKind.TIRES_REAR),
        PartRef("pads_f_id", "Front pads", PartKind.PADS_FRONT),
        PartRef("pads_r_id", "Rear pads", PartKind.PADS_REAR),
    )

    private fun metricSpec(f: SetupField, units: UnitSystem): SetupMetric? =
        if (Units.isMetric(units)) f.metric else null

    /** `Math.round(v * 10 ** dp) / 10 ** dp`, JavaScript's half-up. */
    private fun roundTo(v: Double, dp: Int): Double = JsMath.round(v, Math.pow(10.0, dp.toDouble()))

    /** The unit label for a field in the user's system. */
    public fun setupUnit(f: SetupField, units: UnitSystem): String = metricSpec(f, units)?.unit ?: f.unit

    /** The input step for a field in the user's system. */
    public fun setupStep(f: SetupField, units: UnitSystem): Double = metricSpec(f, units)?.step ?: f.step

    /** Stored → displayed, rounded to the display unit's precision. Null passes through. */
    public fun setupToDisplay(f: SetupField, v: Double?, units: UnitSystem): Double? {
        if (v == null) return null
        val m = metricSpec(f, units) ?: return v
        return roundTo(v / m.perUnit, m.dp)
    }

    /** Displayed → stored, to two decimals, which is what `sanitizeSetup` keeps. */
    public fun setupToStored(f: SetupField, v: Double?, units: UnitSystem): Double? {
        if (v == null) return null
        val m = metricSpec(f, units) ?: return v
        return roundTo(v * m.perUnit, 2)
    }

    /** The field a flat key ("tp_cold.fl") belongs to, or null (a part ref, notes). */
    public fun setupFieldFor(flatKey: String): SetupField? {
        val root = flatKey.substringBefore('.')
        return SETUP_FIELDS.firstOrNull { it.key == root }
    }

    private fun subKeys(shape: SetupShape): List<String> =
        (if (shape == SetupShape.CORNERS) CORNER_KEYS else AXLE_KEYS).map { it.first }

    private fun CornerValues.corner(sub: String): Double? = when (sub) {
        "fl" -> fl
        "fr" -> fr
        "rl" -> rl
        "rr" -> rr
        else -> null
    }

    private fun AxleValues.axle(sub: String): Double? = when (sub) {
        "f" -> f
        "r" -> r
        else -> null
    }

    /** A corner or axle group's value by sub-key — the typed sheet read the way the JS indexes its object. */
    private fun groupValue(sheet: SetupSheet, key: String, sub: String): Double? = when (key) {
        "tp_cold" -> sheet.tpCold?.corner(sub)
        "tp_hot" -> sheet.tpHot?.corner(sub)
        "camber" -> sheet.camber?.axle(sub)
        "toe" -> sheet.toe?.axle(sub)
        "caster" -> sheet.caster?.axle(sub)
        "rebound" -> sheet.rebound?.axle(sub)
        "compression" -> sheet.compression?.axle(sub)
        "sway" -> sheet.sway?.axle(sub)
        else -> null
    }

    /** A part reference's id by its key, `sheet[key]` in the JS. */
    public fun partRefValue(sheet: SetupSheet, key: String): Int? = when (key) {
        "tires_id" -> sheet.tiresId
        "tires_f_id" -> sheet.tiresFId
        "tires_r_id" -> sheet.tiresRId
        "pads_f_id" -> sheet.padsFId
        "pads_r_id" -> sheet.padsRId
        else -> null
    }

    /**
     * The value at a flat key ("tp_cold.fl", "fuel", "tires_id"), or null.
     * Port-only: the JS indexes its plain object directly.
     */
    public fun sheetValue(sheet: SetupSheet?, flatKey: String): Double? {
        if (sheet == null) return null
        val root = flatKey.substringBefore('.')
        val sub = flatKey.substringAfter('.', "")
        if (root == "fuel") return sheet.fuel
        partRefValue(sheet, root)?.let { return it.toDouble() }
        return if (sub.isEmpty()) null else groupValue(sheet, root, sub)
    }

    private fun CornerValues?.with(sub: String, value: Double?): CornerValues? {
        val base = this ?: CornerValues()
        val next = when (sub) {
            "fl" -> base.copy(fl = value)
            "fr" -> base.copy(fr = value)
            "rl" -> base.copy(rl = value)
            "rr" -> base.copy(rr = value)
            else -> base
        }
        return if (next == CornerValues()) null else next
    }

    private fun AxleValues?.with(sub: String, value: Double?): AxleValues? {
        val base = this ?: AxleValues()
        val next = when (sub) {
            "f" -> base.copy(f = value)
            "r" -> base.copy(r = value)
            else -> base
        }
        return if (next == AxleValues()) null else next
    }

    /**
     * The sheet with one flat key set (null clears it). Port-only, for the form:
     * the JS builds its sheet from named inputs instead. A group left with no
     * value is dropped, as `sanitizeSetup` drops it.
     */
    public fun withSheetValue(sheet: SetupSheet, flatKey: String, value: Double?): SetupSheet {
        val root = flatKey.substringBefore('.')
        val sub = flatKey.substringAfter('.', "")
        val id = value?.toInt()
        return when (root) {
            "tp_cold" -> sheet.copy(tpCold = sheet.tpCold.with(sub, value))
            "tp_hot" -> sheet.copy(tpHot = sheet.tpHot.with(sub, value))
            "camber" -> sheet.copy(camber = sheet.camber.with(sub, value))
            "toe" -> sheet.copy(toe = sheet.toe.with(sub, value))
            "caster" -> sheet.copy(caster = sheet.caster.with(sub, value))
            "rebound" -> sheet.copy(rebound = sheet.rebound.with(sub, value))
            "compression" -> sheet.copy(compression = sheet.compression.with(sub, value))
            "sway" -> sheet.copy(sway = sheet.sway.with(sub, value))
            "fuel" -> sheet.copy(fuel = value)
            "tires_id" -> sheet.copy(tiresId = id)
            "tires_f_id" -> sheet.copy(tiresFId = id)
            "tires_r_id" -> sheet.copy(tiresRId = id)
            "pads_f_id" -> sheet.copy(padsFId = id)
            "pads_r_id" -> sheet.copy(padsRId = id)
            else -> sheet
        }
    }

    /** Every flat key a field has: "tp_cold.fl" … or just "fuel". Port-only, for the form. */
    public fun flatKeys(f: SetupField): List<String> =
        if (f.shape == SetupShape.NUMBER) listOf(f.key) else subKeys(f.shape).map { "${f.key}.$it" }

    /** True when a sheet records nothing at all — the server refuses to store one. */
    public fun isEmptySheet(sheet: SetupSheet): Boolean =
        flattenSetup(sheet).isEmpty() && sheet.notes.isNullOrBlank()

    /**
     * A sheet flattened to "field.sub" → value, numbers then part refs, in spec
     * order (notes left out). Part refs are their ids, as doubles.
     */
    public fun flattenSetup(sheet: SetupSheet?): List<Pair<String, Double>> {
        if (sheet == null) return emptyList()
        val out = mutableListOf<Pair<String, Double>>()
        for (f in SETUP_FIELDS) {
            for (key in flatKeys(f)) sheetValue(sheet, key)?.let { out += key to it }
        }
        for (ref in PART_REFS) partRefValue(sheet, ref.key)?.let { out += ref.key to it.toDouble() }
        return out
    }

    /** Human label for a flat key: "tp_cold.fl" → "Tire pressure — cold FL". */
    public fun flatLabel(key: String): String {
        val root = key.substringBefore('.')
        val sub = key.substringAfter('.', "")
        PART_REFS.firstOrNull { it.key == root }?.let { return it.label }
        val f = SETUP_FIELDS.firstOrNull { it.key == root } ?: return key
        val subLabel = if (sub.isEmpty()) {
            ""
        } else {
            (if (f.shape == SetupShape.CORNERS) CORNER_KEYS else AXLE_KEYS).firstOrNull { it.first == sub }?.second ?: sub
        }
        return if (subLabel.isNotEmpty()) "${f.label} $subLabel" else f.label
    }

    /** Unit for a flat key ("psi" / "bar"); "" for part refs and unitless fields. */
    public fun flatUnit(key: String, units: UnitSystem): String =
        setupFieldFor(key)?.let { setupUnit(it, units) } ?: ""

    /**
     * A flat key's stored value as the user reads it: "31 psi" / "2.14 bar",
     * "-3.2°", unitless fields bare, "—" for none. Part refs are the caller's
     * job (they need the garage) and come back as the bare id.
     */
    public fun fmtSetupValue(key: String, v: Double?, units: UnitSystem): String {
        if (v == null) return "—"
        val f = setupFieldFor(key) ?: return Units.jsNumber(v)
        val unit = setupUnit(f, units)
        val shown = Units.jsNumber(setupToDisplay(f, v, units) ?: v)
        return if (unit.isEmpty()) shown else "$shown${if (unit == "°") "" else " "}$unit"
    }

    /** One changed value between two sheets. */
    public data class SetupChange(val key: String, val from: Double?, val to: Double?)

    /** What changed between two sheets, in spec order; a null [prev] makes everything new. */
    public fun diffSetups(prev: SetupSheet?, cur: SetupSheet?): List<SetupChange> {
        val beforeList = flattenSetup(prev)
        val afterList = flattenSetup(cur)
        val before = beforeList.toMap()
        val after = afterList.toMap()
        val keys = LinkedHashSet<String>().apply {
            beforeList.forEach { add(it.first) }
            afterList.forEach { add(it.first) }
        }
        return keys.filter { before[it] != after[it] }.map { SetupChange(it, before[it], after[it]) }
    }

    /**
     * The sheet a day's setup is compared against: the latest sheet on an
     * earlier day of the same event, or null. The changed-value marks diff
     * against it, and offline it stands in for the server's prefill.
     */
    public fun previousSheet(setups: List<Setup>?, day: Int): SetupSheet? =
        setups.orEmpty().filter { it.day < day }.maxByOrNull { it.day }?.data

    // ---- The car's setup and what a day inherits (NS-61) --------------------
    //
    // A day's sheet is the car's baseline active on the event's date, plus the
    // day's own override, carried forward day to day. The server resolves it and
    // sends complete sheets; a phone needs the arithmetic for its offline
    // mirrors. Names are the JS's (`public/js/garage.js`), pinned by the
    // `inherit` block of `contracts/logic/setups.json`. Sheets are typed here
    // where the JS indexes a plain object, so every walk goes through the flat
    // keys of `SETUP_FIELDS`.

    /** What lives on the car: the things set in the garage and left alone. */
    public val BASELINE_KEYS: List<String> =
        listOf("tp_cold", "camber", "toe", "caster", "rebound", "compression", "sway")

    /**
     * What a day hands to the next: the baseline keys plus what is bolted on.
     * Hot pressures, fuel and notes are that day's readings and never carry.
     */
    public val CARRY_KEYS: List<String> =
        BASELINE_KEYS + listOf("tires_id", "tires_f_id", "tires_r_id", "pads_f_id", "pads_r_id")

    /** The form fields a car's baseline offers — [SETUP_FIELDS] narrowed to its keys. */
    public val BASELINE_FIELDS: List<SetupField> = SETUP_FIELDS.filter { it.key in BASELINE_KEYS }

    /** Every flat key a sheet can hold, in spec order: numbers, then part refs. */
    private val allFlatKeys: List<String> by lazy {
        SETUP_FIELDS.flatMap { flatKeys(it) } + PART_REFS.map { it.key }
    }

    /** A sheet with nothing in it reads as null, as the JS's empty object does. */
    private fun SetupSheet.orNull(): SetupSheet? = if (this == SetupSheet()) null else this

    private fun pickKeys(sheet: SetupSheet?, keys: List<String>): SetupSheet? {
        if (sheet == null) return null
        var out = SetupSheet()
        for (key in allFlatKeys) {
            if (key.substringBefore('.') !in keys) continue
            sheetValue(sheet, key)?.let { out = withSheetValue(out, key, it) }
        }
        return out.orNull()
    }

    /** The part of a sheet a car's baseline keeps, or null when nothing is left. */
    public fun baselineSheet(sheet: SetupSheet?): SetupSheet? = pickKeys(sheet, BASELINE_KEYS)

    /** The part of a day's sheet the next day starts from. */
    public fun carrySetup(sheet: SetupSheet?): SetupSheet? = pickKeys(sheet, CARRY_KEYS)

    /** The baseline in force on a date: the latest entry at or before it. */
    public fun activeBaseline(baselines: List<VehicleSetup>?, date: String): VehicleSetup? {
        var best: VehicleSetup? = null
        for (b in baselines.orEmpty()) {
            if (b.effectiveOn <= date && (best == null || b.effectiveOn > best.effectiveOn)) best = b
        }
        return best
    }

    /**
     * [over] laid on [base], value by value: a group merges per corner / axle,
     * so overriding the front camber keeps the inherited rear.
     */
    public fun mergeSetup(base: SetupSheet?, over: SetupSheet?): SetupSheet? {
        var out = base ?: SetupSheet()
        if (over != null) {
            for (key in allFlatKeys) sheetValue(over, key)?.let { out = withSheetValue(out, key, it) }
            over.notes?.let { out = out.copy(notes = it) }
        }
        return out.orNull()
    }

    /**
     * What [sheet] says that [carried] does not already: the stored override. A
     * value equal to the inherited one is dropped, so it keeps following the car.
     * A value the sheet leaves out is inherited too — a blank cannot override.
     */
    public fun overrideOf(sheet: SetupSheet?, carried: SetupSheet?): SetupSheet? {
        if (sheet == null) return null
        var out = SetupSheet()
        for (key in allFlatKeys) {
            val v = sheetValue(sheet, key) ?: continue
            if (sheetValue(carried, key) != v) out = withSheetValue(out, key, v)
        }
        sheet.notes?.let { if (it != carried?.notes) out = out.copy(notes = it) }
        return out.orNull()
    }

    /**
     * Every day's complete sheet. [baseline] is the car's sheet active on the
     * event's date (or null), [rows] the stored overrides (`Setup.data` is the
     * override; `inherited` is ignored), [days] the event's length. A day with
     * no override of its own is `inherited`; a day with nothing to show is left
     * out.
     */
    public fun resolveSetups(baseline: SetupSheet?, rows: List<Setup>?, days: Double): List<Setup> {
        val own = rows.orEmpty().associate { it.day to it.data }
        val want = if (days.isFinite()) kotlin.math.ceil(days).toInt() else 1
        val span = minOf(14, maxOf(1, want, own.keys.maxOrNull() ?: 1))
        val out = mutableListOf<Setup>()
        var carried = baselineSheet(baseline)
        for (day in 1..span) {
            val data = mergeSetup(carried, own[day]) ?: continue
            out += Setup(day = day, data = data, inherited = day !in own)
            carried = carrySetup(data)
        }
        return out
    }

    /**
     * What a day starts from before its own override: the day before's carry,
     * or the baseline on day 1.
     */
    public fun carriedInto(baseline: SetupSheet?, rows: List<Setup>?, day: Int): SetupSheet? {
        if (day <= 1) return baselineSheet(baseline)
        val earlier = rows.orEmpty().filter { it.day < day }
        val prev = resolveSetups(baseline, earlier, (day - 1).toDouble()).lastOrNull()
        return if (prev != null) carrySetup(prev.data) else baselineSheet(baseline)
    }

    /**
     * The offline mirror of a setup write on a cached event detail: [setups] is
     * the detail's resolved list, [sheet] the PUT body (the complete sheet), or
     * null for a DELETE. The cache holds resolved sheets, not the stored
     * overrides, so a day with its own sheet stands in for its override in full
     * — exact for what the driver sees, and the next online read replaces it.
     */
    public fun mirrorSetupWrite(
        setups: List<Setup>?,
        baseline: SetupSheet?,
        days: Double,
        day: Int,
        sheet: SetupSheet?,
    ): List<Setup> {
        val own = setups.orEmpty().filter { !it.inherited && it.day != day }.toMutableList()
        if (sheet != null) own += Setup(day = day, data = sheet)
        return resolveSetups(baseline, own, days)
    }

    /**
     * What a day's sheet is marked against on the event page: the day before, or
     * on day 1 the car's baseline — so the marks read "what I changed at the
     * track".
     */
    public fun comparisonSheet(setups: List<Setup>?, baseline: SetupSheet?, day: Int): SetupSheet? =
        previousSheet(setups, day) ?: baseline
}

/**
 * `PART_KINDS` in `public/js/garage.js` — the label shown for each kind. A kind
 * a newer server introduces falls back to its raw value rather than rendering
 * blank.
 */
public val PartKind.label: String
    get() = when (this) {
        PartKind.PADS_FRONT -> "Front pads"
        PartKind.PADS_REAR -> "Rear pads"
        PartKind.TIRES -> "Tires (full set)"
        PartKind.TIRES_FRONT -> "Front tires"
        PartKind.TIRES_REAR -> "Rear tires"
        PartKind.WHEELS -> "Wheels"
        PartKind.ROTORS_FRONT -> "Front rotors"
        PartKind.ROTORS_REAR -> "Rear rotors"
        PartKind.BRAKE_FLUID -> "Brake fluid"
        PartKind.OIL -> "Oil"
        PartKind.OTHER -> "Other"
        else -> rawValue
    }

/**
 * `WEAR_LIMIT_HINTS` — the suggested replace-at level, shown as a form
 * placeholder. A hint, never enforced.
 */
public val PartKind.wearLimitHint: String?
    get() = when (this) {
        PartKind.PADS_FRONT, PartKind.PADS_REAR -> "3 (mm)"
        PartKind.TIRES, PartKind.TIRES_FRONT, PartKind.TIRES_REAR -> "3 (32nds)"
        PartKind.ROTORS_FRONT -> "28 (mm)"
        PartKind.ROTORS_REAR -> "26 (mm)"
        else -> null
    }

/**
 * The unit a first measurement of this kind is most likely in for an imperial
 * user — the web measurement form's default before the unit preference
 * existed. The screens read [Garage.defaultMeasurementUnit], which takes the
 * account's system; this stays as the imperial table it always was.
 */
public val PartKind.defaultUnit: String
    get() = Garage.defaultMeasurementUnit(this, UnitSystem.IMPERIAL)
