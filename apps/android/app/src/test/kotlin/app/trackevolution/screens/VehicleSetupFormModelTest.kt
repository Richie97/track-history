package app.trackevolution.screens

import app.trackevolution.core.api.ApiClient
import app.trackevolution.core.model.UnitSystem
import app.trackevolution.navigation.Route
import app.trackevolution.navigation.AppTab
import app.trackevolution.navigation.tab
import app.trackevolution.ui.LoadState
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.client.request.HttpRequestData
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.content.TextContent
import io.ktor.http.headersOf
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.double
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The car's setup form's model (NS-61), over the real `ApiClient` and
 * `MockEngine`: where the draft starts, that it is typed in the driver's units
 * and sent in stored ones narrowed to the car's keys, that a moved date is a
 * put then a delete, and that a sheet with nothing on the car is refused.
 */
class VehicleSetupFormModelTest {

    private val sent = java.util.concurrent.CopyOnWriteArrayList<HttpRequestData>()

    /**
     * The golden garage's first car, as car 3 with the given entries — a real
     * `GET /garage` row, so the decoder sees every required field.
     */
    private fun garage(setups: String): String {
        val golden = Json.parseToJsonElement(File(repoRoot, "contracts/golden/garage.json").readText())
            .jsonObject.getValue("body").jsonArray.first().jsonObject
        val car = golden + mapOf("id" to JsonPrimitive(3), "setups" to Json.parseToJsonElement(setups))
        return JsonArray(listOf(JsonObject(car))).toString()
    }

    /** Two entries, newest first. */
    private val garageJson = garage(
        """[{"effective_on":"2026-04-12","note":"Alignment","data":{"tp_cold":{"fl":29,"fr":29,"rl":27,"rr":27},"camber":{"f":-3.2,"r":-2.1}}},
            {"effective_on":"2026-01-10","note":null,"data":{"camber":{"f":-2.8,"r":-1.8}}}]""",
    )
    private val noEntries = garage("[]")

    private fun api(garage: String = garageJson, prefill: String = """{"data":null}"""): ApiClient {
        val engine = MockEngine { request ->
            sent += request
            val path = request.url.encodedPath
            val body = when {
                path.endsWith("/setups/prefill") -> prefill
                path.endsWith("/garage") -> garage
                else -> """{"ok":true}"""
            }
            respond(body, HttpStatusCode.OK, headersOf(HttpHeaders.ContentType, "application/json"))
        }
        return ApiClient(engine, baseUrl = "https://example.test")
    }

    private fun model(date: String? = null, units: UnitSystem = UnitSystem.IMPERIAL, api: ApiClient = api()) =
        VehicleSetupFormModel(CoroutineScope(Dispatchers.Default), api, vehicleId = 3, date = date, units = units)

    private fun loaded(model: VehicleSetupFormModel): VehicleSetupFormModel = runBlocking {
        model.load()
        withTimeout(5_000) { while (model.state == LoadState.Loading) delay(5) }
        model
    }

    private fun awaitDone(model: VehicleSetupFormModel) = runBlocking {
        withTimeout(5_000) { while (!model.done && model.error == null) delay(5) }
    }

    private fun bodyOf(request: HttpRequestData) =
        Json.parseToJsonElement((request.body as TextContent).text).jsonObject

    @Test
    fun `an entry being edited opens as typed text in the driver's units`() {
        val m = loaded(model(date = "2026-04-12", units = UnitSystem.METRIC))
        assertEquals("2026-04-12", m.effectiveOn)
        assertEquals("Alignment", m.note)
        // 29 psi is 2.00 bar to the display unit's two places.
        assertEquals("2", m.values["tp_cold.fl"])
        assertEquals("-3.2", m.values["camber.f"])
        assertNull(m.source)
    }

    @Test
    fun `an update starts from the newest entry dated today`() {
        val m = loaded(model())
        assertEquals("29", m.values["tp_cold.fl"])
        assertEquals(app.trackevolution.core.EventDates.todayIso(), m.effectiveOn)
        assertEquals("", m.note)
        assertNotNull(m.source)
    }

    @Test
    fun `a first entry starts from the server's prefill of the last event sheet`() {
        val m = loaded(model(api = api(garage = noEntries, prefill = """{"data":{"sway":{"f":2,"r":1}}}""")))
        assertEquals("2", m.values["sway.f"])
        assertTrue(m.source!!.startsWith("Pre-filled"))
    }

    @Test
    fun `a save converts back to stored units and keeps only what lives on the car`() {
        val m = loaded(model(date = "2026-04-12", units = UnitSystem.METRIC))
        m.setValue("tp_cold.fl", "1,9")
        // A held draft from the day form must not carry readings into a baseline.
        m.setValue("fuel", "9")
        m.save()
        awaitDone(m)
        val put = sent.first { it.method.value == "PUT" }
        assertEquals("/api/vehicles/3/setups/2026-04-12", put.url.encodedPath)
        val body = bodyOf(put)
        assertEquals("Alignment", body["note"]!!.jsonPrimitive.content)
        val data = body["data"]!!.jsonObject
        // 1.9 bar × 14.503774 = 27.56 psi, two decimals as sanitizeSetup keeps.
        assertEquals(27.56, data["tp_cold"]!!.jsonObject["fl"]!!.jsonPrimitive.double, 1e-9)
        assertNull(data["fuel"])
    }

    @Test
    fun `a moved date puts the new entry and then deletes the old one`() {
        val m = loaded(model(date = "2026-04-12"))
        m.effectiveOn = "2026-05-01"
        m.save()
        awaitDone(m)
        val writes = sent.filter { it.method.value == "PUT" || it.method.value == "DELETE" }
        assertEquals(listOf("PUT", "DELETE"), writes.map { it.method.value })
        assertEquals("/api/vehicles/3/setups/2026-05-01", writes[0].url.encodedPath)
        assertEquals("/api/vehicles/3/setups/2026-04-12", writes[1].url.encodedPath)
    }

    @Test
    fun `a sheet with nothing on the car, a bad number or a bad date is refused`() {
        val empty = loaded(model(api = api(garage = noEntries)))
        empty.save()
        assertEquals("Nothing filled in yet.", empty.error)

        val bad = loaded(model(date = "2026-04-12"))
        bad.setValue("camber.r", "two")
        bad.save()
        assertEquals("Couldn't read Camber R \"two\".", bad.error)

        val date = loaded(model(date = "2026-04-12"))
        date.effectiveOn = "next spring"
        date.save()
        assertNotNull(date.error)
        assertTrue(sent.none { it.method.value == "PUT" })
    }

    @Test
    fun `the page lives on the Garage tab`() {
        assertEquals(AppTab.Garage, Route.VehicleSetup(3).tab)
    }

    private companion object {
        val repoRoot: File = run {
            var candidate: File? = File(System.getProperty("user.dir")).absoluteFile
            while (candidate != null) {
                if (File(candidate, "package.json").isFile) return@run candidate
                candidate = candidate.parentFile
            }
            error("repository root not found above ${System.getProperty("user.dir")}")
        }
    }
}
