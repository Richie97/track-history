package app.trackevolution.heartrate

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import app.trackevolution.BuildConfig
import app.trackevolution.core.HeartRate
import app.trackevolution.core.heartrate.HeartRateReadout
import app.trackevolution.core.heartrate.HeartRateSource
import java.time.Duration
import java.time.Instant
import kotlin.math.round
import kotlin.math.sin

/** Whether this phone has a health store the app can read. */
enum class HealthStore {
    /** Below Android 9, or a phone that can't have one. */
    NONE,

    /** An Android 9 to 13 phone without the Health Connect app, or with an old one. */
    NEEDS_INSTALL,

    READY,
}

/**
 * Where this phone's heart rate comes from (NS-63). An interface so the rules
 * above it run against a fake.
 */
interface HealthReading {
    fun store(): HealthStore

    /** Whether the driver has let this app read heart rate here. */
    suspend fun isAllowed(): Boolean

    /** Every heart-rate reading that may matter between two instants, epoch ms. */
    suspend fun heartRate(startMs: Double, endMs: Double): HeartRateReadout
}

/** Health Connect, for reading heart rate and nothing else. The app writes nothing to it. */
class HealthConnect(context: Context) : HealthReading {
    private val appContext = context.applicationContext

    override fun store(): HealthStore = when {
        // Health Connect needs Android 9, one step above our minSdk.
        Build.VERSION.SDK_INT < Build.VERSION_CODES.P -> HealthStore.NONE
        else -> when (HealthConnectClient.getSdkStatus(appContext)) {
            HealthConnectClient.SDK_AVAILABLE -> HealthStore.READY
            HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> HealthStore.NEEDS_INSTALL
            else -> HealthStore.NONE
        }
    }

    private fun client() = HealthConnectClient.getOrCreate(appContext)

    override suspend fun isAllowed(): Boolean =
        store() == HealthStore.READY && client().permissionController.getGrantedPermissions().contains(READ_HEART_RATE)

    /**
     * An app may write a whole workout as one record, which counts as being where
     * it *starts*. So this reads from well before the span and leaves the matching
     * to pick the samples inside the laps.
     */
    override suspend fun heartRate(startMs: Double, endMs: Double): HeartRateReadout {
        val client = client()
        val span = TimeRangeFilter.between(
            Instant.ofEpochMilli(startMs.toLong()).minus(LONGEST_RECORD),
            Instant.ofEpochMilli(endMs.toLong()),
        )
        val samples = mutableListOf<HeartRate.Sample>()
        val names = mutableMapOf<String, String>()
        var page: String? = null
        do {
            val response = client.readRecords(
                ReadRecordsRequest(recordType = HeartRateRecord::class, timeRangeFilter = span, pageToken = page),
            )
            for (record in response.records) {
                val app = record.metadata.dataOrigin.packageName
                val device = record.metadata.device
                // The app alone would mix two watches that share one.
                val key = listOf(app, device?.manufacturer, device?.model).joinToString(" ") { it.orEmpty() }
                names.getOrPut(key) { HeartRateSource.name(labelOf(app)) }
                for (sample in record.samples) {
                    val at = sample.time.toEpochMilli().toDouble()
                    if (at < startMs || at >= endMs) continue
                    samples += HeartRate.Sample(at, at, sample.beatsPerMinute.toDouble(), key)
                }
            }
            page = response.pageToken
        } while (!page.isNullOrEmpty())
        return HeartRateReadout(samples, names)
    }

    /** The name under an app's icon, or null for one this phone no longer has. */
    private fun labelOf(packageName: String): String? = try {
        val packages = appContext.packageManager
        packages.getApplicationLabel(packages.getApplicationInfo(packageName, 0)).toString()
    } catch (_: PackageManager.NameNotFoundException) {
        null
    }

    companion object {
        /** The one permission this app asks Health Connect for. */
        val READ_HEART_RATE: String = HealthPermission.getReadPermission(HeartRateRecord::class)

        private val LONGEST_RECORD: Duration = Duration.ofHours(12)
    }
}

/**
 * Health Connect, or a made-up watch in a debug build that asked for one, for
 * looking at the screens on an emulator with nothing in its health store:
 *
 *     adb shell am start -n app.trackevolution/.MainActivity --ez fakeHeartRate true
 *
 * A reading every five seconds, allowed without the system's screen. `false`
 * turns it off again. No release build reads the flag.
 */
class HealthSource(context: Context) : HealthReading {
    private val real = HealthConnect(context)
    private val prefs by lazy { context.applicationContext.getSharedPreferences("debug_heart_rate", Context.MODE_PRIVATE) }

    private val current: HealthReading
        get() = if (BuildConfig.DEBUG && prefs.getBoolean(FAKE, false)) MadeUpHealth else real

    fun setMadeUp(on: Boolean) {
        if (BuildConfig.DEBUG) prefs.edit().putBoolean(FAKE, on).apply()
    }

    override fun store() = current.store()
    override suspend fun isAllowed() = current.isAllowed()
    override suspend fun heartRate(startMs: Double, endMs: Double) = current.heartRate(startMs, endMs)

    companion object {
        /** `MainActivity`'s intent extra, debug builds only. */
        const val EXTRA_FAKE = "fakeHeartRate"
        private const val FAKE = "fake"
    }
}

private object MadeUpHealth : HealthReading {
    override fun store() = HealthStore.READY
    override suspend fun isAllowed() = true
    override suspend fun heartRate(startMs: Double, endMs: Double): HeartRateReadout {
        val samples = generateSequence(startMs) { it + 5000 }.takeWhile { it < endMs }.map { ms ->
            HeartRate.Sample(ms, ms, round(152 + 14 * sin(ms / 23_000)), "made-up")
        }
        return HeartRateReadout(samples.toList(), mapOf("made-up" to "Made-up watch"))
    }
}
