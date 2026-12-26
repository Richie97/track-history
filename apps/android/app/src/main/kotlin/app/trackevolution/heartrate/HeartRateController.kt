package app.trackevolution.heartrate

import android.content.Context
import android.util.Log
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import app.trackevolution.core.HeartRate
import app.trackevolution.core.api.ApiClient
import app.trackevolution.core.api.ApiException
import app.trackevolution.core.heartrate.HeartRatePending
import app.trackevolution.core.heartrate.HeartRatePendingFile
import app.trackevolution.core.heartrate.HeartRateReadout
import app.trackevolution.core.heartrate.HeartRateSync
import app.trackevolution.core.model.Entitlement
import app.trackevolution.core.model.HeartRateSettings
import app.trackevolution.core.model.SessionHeartRate
import app.trackevolution.core.model.User
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.io.File

/** Where the review hands a recorded session's laps, with their clock, once it is saved. */
fun interface HeartRateSink {
    fun sessionSaved(id: Int, windows: List<HeartRate.Window>)
}

/** What the screens see of heart rate: everything a page or Settings asks. */
data class HeartRateState(
    /** The account's switch. Null until an account has loaded. */
    val on: Boolean? = null,
    val pro: Boolean = false,
    /** What this phone can read from. */
    val store: HealthStore = HealthStore.NONE,
    /** Whether Health Connect lets the app read heart rate here. Null until it was asked. */
    val allowed: Boolean? = null,
    /** The sessions still being looked for. */
    val pending: List<HeartRatePending> = emptyList(),
    /** Bumped when what the server holds has changed, so an open page reads it again. */
    val revision: Int = 0,
) {
    /** Whether the driver's own pages show heart rate. Never a student's or the sample's. */
    val shows: Boolean get() = on == true && pro

    /** What a session with nothing to show says, while this phone is looking. */
    fun note(sessionId: Int, nowMs: Long = System.currentTimeMillis()): String? =
        pending.firstOrNull { it.sessionId == sessionId && it.cameUpEmpty }
            ?.let { emptyNote(it.savedAtMs, nowMs.toDouble()) }

    companion object {
        /**
         * A watch or a ring can sync late, so the first hour's empty answer is the
         * normal one. After it, the two things a driver can check.
         */
        fun emptyNote(savedAtMs: Double, nowMs: Double): String =
            if (nowMs - savedAtMs < HeartRate.LOOK_EVERY_MS) {
                "No heart rate yet. Your watch or ring may still be syncing, so the app looks again when you open it."
            } else {
                "No heart rate found for this session. Check that a workout was running, and that your watch or " +
                    "ring's app shares heart rate with Health Connect."
            }
    }
}

/**
 * The seam between the screens and [HeartRateController], published as
 * [LocalHeartRate]. The default is inert, so a screen test never reaches Health
 * Connect.
 */
interface HeartRateControl {
    val state: StateFlow<HeartRateState>

    /** The account's switch on. The system's own permission screen is the caller's next step. */
    suspend fun turnOn()

    /** Off deletes every stored reading, on the server and what waits here. */
    suspend fun turnOff()

    /**
     * *Delete my heart rate data*: everything stored, and the looking for past
     * sessions with it. The switch stays on for new ones.
     */
    suspend fun deleteAll()

    suspend fun delete(sessionId: Int)

    /** The session itself was deleted. */
    fun sessionDeleted(id: Int)

    /** What Settings shows: the last session that got a reading. */
    suspend fun settings(): HeartRateSettings

    /** Reads the phone's side again: back from the permission screen, or from the Play Store. */
    suspend fun refreshPhone()

    companion object {
        val NONE: HeartRateControl = object : HeartRateControl {
            override val state: StateFlow<HeartRateState> = MutableStateFlow(HeartRateState())
            override suspend fun turnOn() = Unit
            override suspend fun turnOff() = Unit
            override suspend fun deleteAll() = Unit
            override suspend fun delete(sessionId: Int) = Unit
            override fun sessionDeleted(id: Int) = Unit
            override suspend fun settings() = HeartRateSettings(on = false)
            override suspend fun refreshPhone() = Unit
        }
    }
}

/** Published once by `MainActivity`, from `AppServices.heart`. */
val LocalHeartRate = staticCompositionLocalOf { HeartRateControl.NONE }

/**
 * Heart rate on laps (NS-63, docs/specs/native/NS-63-heart-rate.md): the
 * account's switch, this phone's permission, and the looking.
 *
 * The rules are `:core`'s [HeartRateSync]; this gives them Health Connect, the
 * server, the clock and a file (`files/heart-rate/pending.json`, out of backups:
 * it holds the laps' clock and no reading). Process-wide (`AppServices`), like
 * the clip uploads, because the looking goes on after the review has closed.
 *
 * **It never raises the subject.** With the switch off nothing here asks for
 * permission, reads the store, writes the file or calls the server. And nothing
 * here is an analytics event.
 *
 * [scope] must be the main thread's: `HeartRateSync` is confined to one.
 */
class HeartRateController(
    private val api: ApiClient,
    private val health: HealthReading,
    private val file: HeartRatePendingFile,
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate),
) : HeartRateControl, HeartRateSink {

    private val _state = MutableStateFlow(HeartRateState())
    override val state: StateFlow<HeartRateState> = _state.asStateFlow()

    private val sync = HeartRateSync(
        object : HeartRateSync.Effects {
            override fun permission() = this@HeartRateController.permission()
            override suspend fun read(startMs: Double, endMs: Double): HeartRateReadout = health.heartRate(startMs, endMs)
            override suspend fun send(sessionId: Int, body: SessionHeartRate) {
                api.putHeartRate(sessionId, body)
            }
            override suspend fun tempIdState(id: Int) = api.tempIdState(id)
            override fun load() = file.load()
            override fun save(entries: List<HeartRatePending>) {
                file.save(entries)
                _state.value = _state.value.copy(pending = entries)
            }
            override fun nowMs() = System.currentTimeMillis().toDouble()
        },
    )

    init {
        _state.value = _state.value.copy(pending = sync.entries)
    }

    private fun permission(): HeartRateSync.Permission {
        val now = _state.value
        return when {
            // No account yet is not an answer, so nothing waiting is thrown away for it.
            now.on == null -> HeartRateSync.Permission.UNKNOWN
            !now.on -> HeartRateSync.Permission.OFF
            now.allowed == true -> HeartRateSync.Permission.ON
            else -> HeartRateSync.Permission.UNKNOWN
        }
    }

    // ---- lifecycle ---------------------------------------------------------

    /**
     * Looks again each time the app comes to the front. Off the process's
     * lifecycle, not an activity's: a rotation is not the app coming back.
     */
    fun start() {
        ProcessLifecycleOwner.get().lifecycle.addObserver(
            object : DefaultLifecycleObserver {
                override fun onStart(owner: LifecycleOwner) {
                    scope.launch { refreshPhone() }
                }
            },
        )
    }

    /** The account the app has now, from the auth state. Null: none has loaded. */
    fun accountIs(user: User?, entitlement: Entitlement?) {
        val was = _state.value.on
        _state.value = _state.value.copy(on = user?.heartRate, pro = Entitlement.canViewHeartRate(entitlement))
        if (_state.value.on != was) scope.launch { refreshPhone() }
    }

    /** Sign-out, or another server: what waits is the account's, so it goes. */
    fun clear() {
        sync.clear()
    }

    override suspend fun refreshPhone() {
        val store = health.store()
        // Whether there is a store is asked of the phone, not of the store; the
        // permission is asked only once the switch is on.
        val allowed = if (_state.value.on != true) {
            null
        } else {
            store == HealthStore.READY && orNull { health.isAllowed() } == true
        }
        _state.value = _state.value.copy(store = store, allowed = allowed)
        look()
    }

    private suspend fun look() {
        val changed = sync.look()
        if (changed.isNotEmpty()) {
            Log.i(TAG, "heart rate added to ${changed.size} session(s)")
            bump()
        }
    }

    private fun bump() {
        _state.value = _state.value.copy(revision = _state.value.revision + 1)
    }

    // ---- the switch --------------------------------------------------------

    override suspend fun turnOn() = finished {
        api.setHeartRate(true)
        switched(true)
    }

    override suspend fun turnOff() = finished {
        api.setHeartRate(false)
        switched(false)
        clear()
        bump()
    }

    /**
     * The account's copy on this phone follows: read again so that a start with no
     * signal finds the switch as it was left. Its failure changes nothing here.
     */
    private suspend fun switched(on: Boolean) {
        _state.value = _state.value.copy(on = on)
        orNull { api.me() }
    }

    override suspend fun deleteAll() = finished {
        api.deleteHeartRate()
        clear()
        bump()
    }

    override suspend fun delete(sessionId: Int) = finished {
        api.deleteSessionHeartRate(sessionId)
        sync.forget(sessionId)
        bump()
    }

    override fun sessionDeleted(id: Int) {
        sync.forget(id)
    }

    override suspend fun settings(): HeartRateSettings = api.heartRateSettings()

    /** Never holds the save up: the look goes on behind it. */
    override fun sessionSaved(id: Int, windows: List<HeartRate.Window>) {
        scope.launch {
            sync.sessionSaved(id, windows)
            look()
        }
    }

    /**
     * Runs [block] in this object's own scope and waits for it, so that a screen
     * going away halfway (a rotation) can't leave the server changed and the phone
     * not.
     */
    private suspend fun finished(block: suspend () -> Unit) {
        scope.async { block() }.await()
    }

    /** [block]'s answer, or null where the server or the health store gave none. */
    private suspend fun <T> orNull(block: suspend () -> T): T? = try {
        block()
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        null
    }

    companion object {
        private const val TAG = "HeartRate"

        /** `filesDir/heart-rate/`, named in both backup XMLs. */
        const val DIR = "heart-rate"

        fun of(context: Context, api: ApiClient, health: HealthReading): HeartRateController =
            HeartRateController(api, health, HeartRatePendingFile(File(context.applicationContext.filesDir, DIR)))
    }
}

/**
 * What a failed change says. A dropped connection gets words a driver can act on;
 * everything else is the server's own.
 */
internal fun heartRateFailure(error: Exception): String =
    if (error is ApiException.Transport) {
        "Changing heart rate needs a connection. Nothing has changed."
    } else {
        error.message ?: "Something went wrong. Try again."
    }
