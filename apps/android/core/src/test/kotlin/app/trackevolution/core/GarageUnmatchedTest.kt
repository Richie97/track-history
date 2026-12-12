package app.trackevolution.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/**
 * The Garage tab's "Cars in your events" offer — `unmatchedCars` — and its
 * agreement with the web app.
 *
 * Carries the JS cases from `test/unit/garage.test.js` (the `unmatchedCars`
 * block) and asserts row-for-row equality with
 * `contracts/logic/garage-unmatched.json`, which `npm run contracts:logic`
 * generates from `public/js/garage.js` — the same fixture the iOS Kit asserts
 * against.
 */
class GarageUnmatchedTest {

    private data class Row(
        override val id: Int,
        override val car: String?,
        override val vehicleId: Int? = null,
        override val startDate: String = "2026-06-%02d".format(id),
        override val days: Double = 1.0,
    ) : Garage.UnmatchedCarEvent

    private data class Car(override val name: String) : Garage.NamedCar

    // ---- The JS cases ----------------------------------------------------------

    @Test
    fun `groups unlinked events by trimmed, case-insensitive car, spelled as the latest event spells it`() {
        val rows = Garage.unmatchedCars(listOf(Row(1, "miata"), Row(3, " Miata "), Row(2, "MIATA"), Row(4, "Civic")), emptyList())
        assertEquals(listOf(Garage.UnmatchedCar("Miata", 3), Garage.UnmatchedCar("Civic", 1)), rows)
    }

    @Test
    fun `skips linked events, blank cars and names the garage already has`() {
        val rows = Garage.unmatchedCars(
            listOf(Row(1, "Z06", vehicleId = 7), Row(2, null), Row(3, "  "), Row(4, "gt3"), Row(5, "Civic")),
            listOf(Car("GT3 ")),
        )
        assertEquals(listOf(Garage.UnmatchedCar("Civic", 1)), rows)
    }

    @Test
    fun `orders most events first, then by name`() {
        val rows = Garage.unmatchedCars(listOf(Row(1, "b"), Row(2, "a"), Row(3, "c"), Row(4, "c")), emptyList())
        assertEquals(listOf("c", "a", "b"), rows.map { it.name })
    }

    @Test
    fun `is empty with no events`() {
        assertTrue(Garage.unmatchedCars(null, null).isEmpty())
    }

    // ---- Cross-language agreement ----------------------------------------------

    @Test
    fun `matches the JavaScript implementation on the shared fixture`() {
        val fixture = Json.parseToJsonElement(RepoRoot.path("contracts/logic/garage-unmatched.json").readText()).jsonObject
        val cases = fixture["cases"]!!.jsonArray
        assertEquals(3, cases.size, "the fixture grew — check the new case is covered")
        for (element in cases) {
            val case = element.jsonObject
            val name = case["name"]!!.jsonPrimitive.content
            val events = case["events"]!!.jsonArray.map {
                val o = it.jsonObject
                Row(
                    id = o.int("id")!!,
                    car = (o["car"] as? JsonElement)?.let { c -> if (c is JsonNull) null else c.jsonPrimitive.content },
                    vehicleId = o.int("vehicle_id"),
                    startDate = o["start_date"]!!.jsonPrimitive.content,
                )
            }
            val vehicles = case["vehicles"]!!.jsonArray.map { Car(it.jsonObject["name"]!!.jsonPrimitive.content) }
            val want = case["expected"]!!.jsonArray.map {
                val o = it.jsonObject
                Garage.UnmatchedCar(o["name"]!!.jsonPrimitive.content, o["events"]!!.jsonPrimitive.int)
            }
            assertEquals(want, Garage.unmatchedCars(events, vehicles), name)
        }
    }

    private fun JsonObject.int(key: String): Int? = (this[key] as? JsonElement)?.let {
        if (it is JsonNull) null else it.jsonPrimitive.intOrNull
    }
}
