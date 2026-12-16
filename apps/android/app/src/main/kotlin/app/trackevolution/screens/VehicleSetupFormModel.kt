package app.trackevolution.screens

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.SavedStateHandle
import app.trackevolution.core.EventDates
import app.trackevolution.core.Garage
import app.trackevolution.core.Units
import app.trackevolution.core.api.ApiClient
import app.trackevolution.core.api.ApiException
import app.trackevolution.core.model.SetupSheet
import app.trackevolution.core.model.UnitSystem
import app.trackevolution.navigation.SavedState
import app.trackevolution.ui.LoadState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.Json
import java.time.LocalDate

/**
 * One entry of the car's dated baseline setup, added or edited from the car page
 * (NS-61) — the web's `carSetupFormHtml` as a destination of its own, never a
 * dialog, as [SetupFormModel] is. iOS's `VehicleSetupFormModel` is the same form.
 *
 * Built from `Garage.BASELINE_FIELDS`: the day form's fields narrowed to what
 * lives on a car — cold pressures, alignment, dampers, sway bars. Hot pressures,
 * fuel, notes and part refs are a day's readings and are not here.
 *
 * The draft is the typed text, in the driver's units, in the [SavedStateHandle]
 * like the day form's: [values] per flat key, plus [effectiveOn] and [note].
 * [hydrated] is the event form's rule: once filled, a later load never
 * overwrites it. Where it starts, in order: a restored draft; the entry being
 * edited; the newest entry (an update copies the car forward); the server's
 * prefill from the car's last event sheet (a first entry).
 *
 * Saving is a `PUT` keyed by the date, so it is idempotent. A moved date is a
 * `PUT` of the new one and then a `DELETE` of the old, in that order, so a
 * failure in between leaves the car with both rather than neither.
 */
class VehicleSetupFormModel(
    private val scope: CoroutineScope,
    private val api: ApiClient,
    val vehicleId: Int,
    /** The entry being edited, null for a new one. */
    val date: String?,
    private val units: UnitSystem = Units.DEFAULT_UNITS,
    saved: SavedStateHandle? = null,
) {
    var state by mutableStateOf<LoadState>(LoadState.Loading)
        private set

    /** Where the draft came from, said under the title. */
    var source by mutableStateOf<String?>(null)
        private set

    var error by mutableStateOf<String?>(null)
        private set

    var saving by mutableStateOf(false)
        private set

    /** True once a save or delete went through, so the screen pops. */
    var done by mutableStateOf(false)
        private set

    private var valuesJson by SavedState(saved, "carSetupValues", "{}")
    var effectiveOn by SavedState(saved, "carSetupDate", "")
    var note by SavedState(saved, "carSetupNote", "")
    private var hydrated by SavedState(saved, "hydrated", false)

    private val codec = MapSerializer(String.serializer(), String.serializer())

    /** The typed text per flat key, in the driver's units. */
    val values: Map<String, String>
        get() = runCatching { Json.decodeFromString(codec, valuesJson) }.getOrDefault(emptyMap())

    fun setValue(key: String, text: String) {
        valuesJson = Json.encodeToString(codec, values + (key to text))
    }

    fun load() {
        scope.launch {
            try {
                val entries = api.garage().firstOrNull { it.id == vehicleId }?.setups.orEmpty()
                if (!hydrated) {
                    val today = EventDates.todayIso()
                    val edited = date?.let { d -> entries.firstOrNull { it.effectiveOn == d } }
                    val latest = entries.firstOrNull()
                    when {
                        edited != null -> {
                            fill(edited.data, edited.effectiveOn, edited.note.orEmpty())
                        }
                        latest != null -> {
                            source = "Starts from the current setup — change what you changed on the car."
                            fill(latest.data, today, "")
                        }
                        else -> {
                            // A car's first entry: what it ran at its last event with a
                            // sheet. Offline, or with nothing to copy, a blank form.
                            val prefill = try {
                                api.vehicleSetupPrefill(vehicleId)
                            } catch (_: ApiException) {
                                null
                            }
                            if (prefill != null) {
                                source = "Pre-filled from this car's last event sheet — check it is what the car runs."
                            }
                            fill(prefill, today, "")
                        }
                    }
                    hydrated = true
                }
                state = LoadState.Ready
            } catch (e: ApiException) {
                state = LoadState.Failed(e.message ?: "Couldn't load this car.")
            }
        }
    }

    /** The draft from a stored sheet: every value converted into the driver's units. */
    private fun fill(sheet: SetupSheet?, date: String, note: String) {
        val out = LinkedHashMap<String, String>()
        if (sheet != null) {
            for (field in Garage.BASELINE_FIELDS) {
                for (key in Garage.flatKeys(field)) {
                    Garage.setupToDisplay(field, Garage.sheetValue(sheet, key), units)?.let { out[key] = Units.jsNumber(it) }
                }
            }
        }
        valuesJson = Json.encodeToString(codec, out)
        effectiveOn = date
        this.note = note
    }

    /**
     * The sheet the draft spells, in stored units, narrowed to what lives on a
     * car — or null with [error] set when a field doesn't read as a number or
     * nothing is filled in. A comma reads as a decimal point, as the day form's.
     */
    fun sheet(): SetupSheet? {
        var out = SetupSheet()
        for (field in Garage.BASELINE_FIELDS) {
            for (key in Garage.flatKeys(field)) {
                val text = values[key]?.trim()?.replace(',', '.').orEmpty()
                if (text.isEmpty()) continue
                val v = text.toDoubleOrNull()
                if (v == null || !v.isFinite()) {
                    error = "Couldn't read ${Garage.flatLabel(key)} \"$text\"."
                    return null
                }
                out = Garage.withSheetValue(out, key, Garage.setupToStored(field, v, units))
            }
        }
        val narrowed = Garage.baselineSheet(out)
        if (narrowed == null) error = "Nothing filled in yet."
        return narrowed
    }

    fun save() {
        error = null
        val sheet = sheet() ?: return
        val newDate = effectiveOn.trim()
        if (runCatching { LocalDate.parse(newDate) }.isFailure) {
            error = "Pick the date it takes effect (yyyy-mm-dd)."
            return
        }
        val note = note.trim().takeIf { it.isNotEmpty() }
        write {
            api.putVehicleSetup(vehicleId, newDate, sheet, note)
            // A changed date moves the entry: the old one goes once the new is in.
            if (date != null && date != newDate) api.deleteVehicleSetup(vehicleId, date)
        }
    }

    fun delete() {
        val date = date ?: return
        error = null
        write { api.deleteVehicleSetup(vehicleId, date) }
    }

    private fun write(block: suspend () -> Unit) {
        saving = true
        scope.launch {
            try {
                block()
                done = true
            } catch (e: ApiException) {
                error = e.message
            }
            saving = false
        }
    }
}
