package app.trackevolution.core.heartrate

import app.trackevolution.core.HeartRate
import app.trackevolution.core.api.ApiException
import app.trackevolution.core.model.SessionHeartRate
import app.trackevolution.core.offline.OfflineStore
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.File
import java.io.IOException

/**
 * The phone's looking (NS-63), against a fake health store, a fake server and a
 * fake clock: iOS's `HeartRateSyncTests`, one for one. Every reading is made up.
 */
class HeartRateSyncTest {
    private val t0 = 1_750_000_000_000.0
    private val hour = HeartRate.LOOK_EVERY_MS

    /** Everything outside the sync, as knobs and records. */
    private inner class World : HeartRateSync.Effects {
        var permission = HeartRateSync.Permission.ON
        var now = t0 + 30 * 60 * 1000
        var readout = HeartRateReadout()
        var readError: Exception? = null
        val reads = mutableListOf<Pair<Double, Double>>()
        var sendError: ApiException? = null
        val sent = mutableListOf<Pair<Int, SessionHeartRate>>()
        var temp = OfflineStore.TempIdState(mapped = null, queued = false)
        var file: List<HeartRatePending> = emptyList()

        /** Runs while a read is out, for what can change under it. */
        var duringRead: () -> Unit = {}

        override fun permission() = permission

        override suspend fun read(startMs: Double, endMs: Double): HeartRateReadout {
            reads += startMs to endMs
            duringRead()
            readError?.let { throw it }
            return readout
        }

        override suspend fun send(sessionId: Int, body: SessionHeartRate) {
            sendError?.let { throw it }
            sent += sessionId to body
        }

        override suspend fun tempIdState(id: Int) = temp
        override fun load() = file
        override fun save(entries: List<HeartRatePending>) {
            file = entries
        }

        override fun nowMs() = now
    }

    private val windows = HeartRate.lapWindows(
        t0,
        listOf(HeartRate.TimedLap(120_000, 100.0, 220.0), HeartRate.TimedLap(121_000, 220.0, 341.0)),
    )

    /** A reading every [step] seconds across both laps, from one watch. */
    private fun watch(step: Int = 5) = HeartRateReadout(
        samples = (100 until 341 step step).map {
            HeartRate.Sample(t0 + it * 1000, t0 + it * 1000, 150.0, "watch-1")
        },
        names = mapOf("watch-1" to "Fitbit"),
    )

    // ---- a session is saved ------------------------------------------------

    @Test
    fun `a saved session is read for its own span and sent`() = runTest {
        val world = World().apply { readout = watch() }
        val sync = HeartRateSync(world)
        sync.sessionSaved(7, windows)
        assertEquals(setOf(7), sync.look())
        assertEquals(listOf(t0 + 100_000 to t0 + 341_000), world.reads)
        val (id, body) = world.sent.single()
        assertEquals(7, id)
        assertEquals("Fitbit", body.source)
        assertEquals(listOf(1, 2), body.laps.map { it.lapNum })
        assertNull(body.again)
        assertFalse(sync.entries.single().cameUpEmpty)
    }

    @Test
    fun `with the switch off nothing is kept, read or sent`() = runTest {
        val world = World().apply {
            permission = HeartRateSync.Permission.OFF
            readout = watch()
        }
        val sync = HeartRateSync(world)
        sync.sessionSaved(7, windows)
        assertTrue(sync.look().isEmpty())
        assertTrue(world.file.isEmpty())
        assertTrue(world.reads.isEmpty())
        assertTrue(world.sent.isEmpty())
    }

    @Test
    fun `a phone that isn't allowed keeps nothing`() {
        val world = World().apply { permission = HeartRateSync.Permission.UNKNOWN }
        HeartRateSync(world).sessionSaved(7, windows)
        assertTrue(world.file.isEmpty())
    }

    @Test
    fun `a session with no timed lap is not kept`() {
        val world = World()
        HeartRateSync(world).sessionSaved(7, emptyList())
        assertTrue(world.file.isEmpty())
    }

    @Test
    fun `an empty answer sends nothing and says so`() = runTest {
        val world = World()
        val sync = HeartRateSync(world)
        sync.sessionSaved(7, windows)
        assertFalse(sync.entries.single().cameUpEmpty)
        sync.look()
        assertTrue(world.sent.isEmpty())
        assertTrue(sync.entries.single().cameUpEmpty)
    }

    // ---- looking again -----------------------------------------------------

    @Test
    fun `it looks at most hourly`() = runTest {
        val world = World()
        val sync = HeartRateSync(world)
        sync.sessionSaved(7, windows)
        sync.look()
        world.now += hour - 1
        sync.look()
        assertEquals(1, world.reads.size)
        world.now += 1
        sync.look()
        assertEquals(2, world.reads.size)
    }

    @Test
    fun `a late sync sends again only with more readings`() = runTest {
        val world = World()
        val sync = HeartRateSync(world)
        sync.sessionSaved(7, windows)
        sync.look()
        assertTrue(world.sent.isEmpty())

        // A ring syncs: one reading a minute.
        world.now += hour
        world.readout = watch(step = 60)
        assertEquals(setOf(7), sync.look())
        assertNull(world.sent.last().second.again)

        // Nothing new: nothing sent.
        world.now += hour
        assertTrue(sync.look().isEmpty())
        assertEquals(1, world.sent.size)

        // The watch syncs too, and says it is a repeat.
        world.now += hour
        world.readout = watch()
        assertEquals(setOf(7), sync.look())
        assertEquals(2, world.sent.size)
        assertEquals(true, world.sent.last().second.again)
    }

    @Test
    fun `a store that cannot be asked is asked again next time`() = runTest {
        val world = World().apply { readError = IOException("busy") }
        val sync = HeartRateSync(world)
        sync.sessionSaved(7, windows)
        sync.look()
        assertFalse(sync.entries.single().cameUpEmpty)
        world.readError = null
        world.readout = watch()
        assertEquals(setOf(7), sync.look())
    }

    @Test
    fun `after fourteen days the entry and its clock are gone`() = runTest {
        val world = World()
        val sync = HeartRateSync(world)
        sync.sessionSaved(7, windows)
        world.now += HeartRate.LOOK_DAYS * 24 * hour
        world.readout = watch()
        assertTrue(sync.look().isEmpty())
        assertTrue(world.reads.isEmpty())
        assertTrue(world.file.isEmpty())
    }

    @Test
    fun `the entry expires even before the account has loaded`() = runTest {
        val world = World()
        val sync = HeartRateSync(world)
        sync.sessionSaved(7, windows)
        world.permission = HeartRateSync.Permission.UNKNOWN
        sync.look()
        assertEquals(1, world.file.size)
        world.now += HeartRate.LOOK_DAYS * 24 * hour
        sync.look()
        assertTrue(world.file.isEmpty())
    }

    @Test
    fun `a session saved during a look is not lost`() = runTest {
        val world = World().apply { readout = watch() }
        val sync = HeartRateSync(world)
        sync.sessionSaved(7, windows)
        world.duringRead = {
            world.duringRead = {}
            sync.sessionSaved(8, windows)
        }
        assertEquals(setOf(7), sync.look())
        assertEquals(setOf(8), sync.look())
    }

    // ---- a session saved offline -------------------------------------------

    @Test
    fun `a temp session waits for the queue, then goes under its real id`() = runTest {
        val world = World().apply {
            readout = watch()
            temp = OfflineStore.TempIdState(mapped = null, queued = true)
        }
        val sync = HeartRateSync(world)
        sync.sessionSaved(-3, windows)
        assertTrue(sync.look().isEmpty())
        assertTrue(world.reads.isEmpty())
        assertEquals(listOf(-3), world.file.map { it.sessionId })

        world.temp = OfflineStore.TempIdState(mapped = 42, queued = false)
        assertEquals(setOf(42), sync.look())
        assertEquals(42, world.sent.single().first)
        assertEquals(listOf(42), world.file.map { it.sessionId })
    }

    @Test
    fun `a temp session the server refused is forgotten`() = runTest {
        val world = World()
        val sync = HeartRateSync(world)
        sync.sessionSaved(-3, windows)
        sync.look()
        assertTrue(world.file.isEmpty())
    }

    // ---- switched off, deleted, refused ------------------------------------

    @Test
    fun `turning the switch off forgets everything waiting`() = runTest {
        val world = World().apply { readout = watch() }
        val sync = HeartRateSync(world)
        sync.sessionSaved(7, windows)
        world.permission = HeartRateSync.Permission.OFF
        sync.look()
        assertTrue(world.reads.isEmpty())
        assertTrue(world.file.isEmpty())
    }

    @Test
    fun `turning the switch off during a read sends nothing`() = runTest {
        val world = World().apply { readout = watch() }
        val sync = HeartRateSync(world)
        sync.sessionSaved(7, windows)
        sync.sessionSaved(8, windows)
        world.duringRead = { world.permission = HeartRateSync.Permission.OFF }
        sync.look()
        assertEquals(1, world.reads.size)
        assertTrue(world.sent.isEmpty())
    }

    @Test
    fun `a session forgotten during a read is not sent`() = runTest {
        val world = World().apply { readout = watch() }
        val sync = HeartRateSync(world)
        sync.sessionSaved(7, windows)
        world.duringRead = { sync.forget(7) }
        sync.look()
        assertTrue(world.sent.isEmpty())
        assertTrue(world.file.isEmpty())
    }

    @Test
    fun `a refusal for good stops the looking`() = runTest {
        for (status in listOf(400, 404, 409, 413)) {
            val world = World().apply {
                readout = watch()
                sendError = ApiException.Server(status, "no")
            }
            val sync = HeartRateSync(world)
            sync.sessionSaved(7, windows)
            sync.look()
            assertTrue(world.file.isEmpty(), "$status")
        }
    }

    @Test
    fun `a failure on the way is tried again at the next opening`() = runTest {
        val failures = listOf(
            ApiException.Transport("offline"),
            ApiException.Server(503, "busy"),
            ApiException.Unauthorized("sign in"),
        )
        for (error in failures) {
            val world = World().apply {
                readout = watch()
                sendError = error
            }
            val sync = HeartRateSync(world)
            sync.sessionSaved(7, windows)
            sync.look()
            assertNull(world.file.single().lookedAtMs)
            world.sendError = null
            assertEquals(setOf(7), sync.look())
        }
    }

    // ---- what is stored and said -------------------------------------------

    @Test
    fun `the file comes back as it was, and goes with its last entry`(@TempDir tmp: File) {
        val dir = File(tmp, "heart-rate")
        val file = HeartRatePendingFile(dir)
        // Nothing waiting: not even the folder.
        file.save(emptyList())
        assertFalse(dir.exists())
        assertEquals(emptyList<HeartRatePending>(), file.load())

        val entry = HeartRatePending(sessionId = 7, savedAtMs = t0, windows = windows, sentReadings = 3)
        file.save(listOf(entry))
        assertEquals(listOf(entry), HeartRatePendingFile(dir).load())

        file.save(emptyList())
        assertEquals(emptyList<String>(), dir.list().orEmpty().toList())
    }

    @Test
    fun `a source is named by its app, and an unknown one by nothing of its own`() {
        assertEquals("Oura", HeartRateSource.name(" Oura "))
        assertEquals("Health app", HeartRateSource.name(null))
        assertEquals("Health app", HeartRateSource.name("  "))
        assertEquals(40, HeartRateSource.name("a".repeat(60)).length)
    }

    /** A key with no name is never sent as it stands. */
    @Test
    fun `a source with no name is not sent by its key`() = runTest {
        val world = World().apply { readout = watch().copy(names = emptyMap()) }
        val sync = HeartRateSync(world)
        sync.sessionSaved(7, windows)
        sync.look()
        assertEquals("Health app", world.sent.single().second.source)
    }
}
