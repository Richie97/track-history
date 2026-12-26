package app.trackevolution.core.heartrate

import app.trackevolution.core.HeartRate
import app.trackevolution.core.model.EventHeartRate
import app.trackevolution.core.model.HeartReading
import app.trackevolution.core.model.Lap
import app.trackevolution.core.model.LapChannels
import app.trackevolution.core.model.SessionChannels
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** What the screens draw of heart rate (NS-63). Every reading is made up. */
class HeartTracesTest {
    /** 100 km/h all the way round, on a 20 m grid. */
    private val channels = SessionChannels(
        v = 1,
        dStepM = 20.0,
        laps = listOf(
            LapChannels(n = 1, timeMs = 72_000, speed = List(101) { 100.0 }),
            LapChannels(n = 2, timeMs = 73_000, speed = List(101) { 100.0 }),
        ),
    )
    private val laps = listOf(
        Lap(id = 11, sessionId = 1, lapNum = 1, timeMs = 72_000),
        Lap(id = 12, sessionId = 1, lapNum = 2, timeMs = 73_000),
    )

    private fun row(lapId: Int, step: Int, end: Int) = EventHeartRate.Lap(
        lapId = lapId, source = "Fitbit", avg = 153, max = 157,
        readings = (0 until end step step).map { HeartReading(it.toDouble(), 150 + it / 10) },
    )

    @Test
    fun `only a lap with close readings gets a trace`() {
        val byLap = HeartTraces.heartByLap(listOf(row(11, step = 5, end = 72), row(12, step = 60, end = 73)))
        val traces = HeartTraces.heartTraces(laps, channels, byLap)
        assertEquals(setOf(0), traces.keys)
        assertEquals(15, traces[0]!!.size)
        assertEquals(0.0, traces[0]!!.first().d)
    }

    @Test
    fun `a lap with no channels has no trace`() {
        val typed = listOf(Lap(id = 13, sessionId = 1, lapNum = 1, timeMs = 80_000))
        val byLap = HeartTraces.heartByLap(listOf(row(13, step = 5, end = 80)))
        assertTrue(HeartTraces.heartTraces(typed, channels, byLap).isEmpty())
    }

    @Test
    fun `a place between two readings is on the line, and off its ends is nothing`() {
        val series = listOf(
            HeartRate.Point(1.0, 150, 100.0), HeartRate.Point(6.0, 160, 300.0), HeartRate.Point(11.0, 156, 300.0),
        )
        assertEquals(150.0, HeartTraces.heartAt(series, 100.0))
        assertEquals(155.0, HeartTraces.heartAt(series, 200.0))
        assertEquals(160.0, HeartTraces.heartAt(series, 300.0))
        assertNull(HeartTraces.heartAt(series, 99.0))
        assertNull(HeartTraces.heartAt(series, 301.0))
        assertNull(HeartTraces.heartAt(emptyList(), 100.0))
        assertNull(HeartTraces.heartAt(null, 100.0))
    }

    @Test
    fun `a flat line still has room round it`() {
        val flat = mapOf(0 to listOf(HeartRate.Point(0.0, 150, 0.0), HeartRate.Point(5.0, 150, 100.0)))
        assertEquals(148.0, HeartTraces.heartDomain(flat)!!.low)
        assertEquals(152.0, HeartTraces.heartDomain(flat)!!.high)
        assertNull(HeartTraces.heartDomain(emptyMap()))
    }

    @Test
    fun `the session average counts every lap's readings`() {
        val one = EventHeartRate.Lap(11, "Oura", 150, 150, listOf(HeartReading(30.0, 150)))
        val two = EventHeartRate.Lap(12, "Oura", 156, 156, listOf(HeartReading(30.0, 156)))
        assertNull(HeartTraces.heartStat(laps, HeartTraces.heartByLap(listOf(one))))
        assertEquals(
            HeartTraces.Stat(153, "Oura"),
            HeartTraces.heartStat(laps, HeartTraces.heartByLap(listOf(one, two))),
        )
    }

    @Test
    fun `a lap says only what its readings can carry`() {
        val byLap = HeartTraces.heartByLap(
            listOf(
                EventHeartRate.Lap(11, "Fitbit", 158, 158, List(15) { HeartReading(it * 5.0, 158) }),
                EventHeartRate.Lap(12, "Oura", 155, 156, listOf(HeartReading(20.0, 154), HeartReading(60.0, 156))),
            ),
        )
        assertEquals("158 avg · 158 peak", HeartTraces.heartText(laps[0], byLap))
        assertEquals("~155 avg (2 readings)", HeartTraces.heartText(laps[1], byLap))
        assertNull(HeartTraces.heartText(laps[0], emptyMap()))
    }
}
