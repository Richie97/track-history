package app.trackevolution.core.heartrate

import app.trackevolution.core.HeartRate
import app.trackevolution.core.api.ApiException
import app.trackevolution.core.model.SessionHeartRate
import app.trackevolution.core.offline.OfflineStore
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * One recorded session this phone is still looking for heart rate for (NS-63):
 * the laps' clock, which nothing else keeps once the recording is saved, and how
 * the looking has gone.
 *
 * It lives on the phone only, out of backups, and goes after
 * [HeartRate.LOOK_DAYS], the clock with it.
 */
@Serializable
public data class HeartRatePending(
    /**
     * What the session `POST` answered: a temp (negative) id when the save was
     * queued offline, rewritten once the queue has flushed it.
     */
    @SerialName("session_id") val sessionId: Int,
    @SerialName("saved_at_ms") val savedAtMs: Double,
    val windows: List<HeartRate.Window>,
    /** The last look that got an answer from the health store. */
    @SerialName("looked_at_ms") val lookedAtMs: Double? = null,
    /** How many readings the server was last sent. 0: nothing found yet. */
    @SerialName("sent_readings") val sentReadings: Int = 0,
) {
    /** The store answered and had nothing inside the laps. */
    public val cameUpEmpty: Boolean get() = lookedAtMs != null && sentReadings == 0
}

/** What a health store answered for a span of time. */
public data class HeartRateReadout(
    /**
     * `source` here is the store's own key for an app and its device, so two of
     * a kind are never taken for one.
     */
    val samples: List<HeartRate.Sample> = emptyList(),
    /** What each key may be called off the phone ([HeartRateSource]). */
    val names: Map<String, String> = emptyMap(),
)

/** What a source is called once it leaves the phone. */
public object HeartRateSource {
    public const val NAME_MAX: Int = 40

    /** When nothing better is known. Never the store's own key. */
    public const val UNKNOWN: String = "Health app"

    /**
     * The name of the app that wrote the readings, as its icon is labelled:
     * "Oura", "Samsung Health". Never the device's own name, which people give
     * their first name to.
     */
    public fun name(appLabel: String?): String =
        appLabel?.trim().orEmpty().ifEmpty { UNKNOWN }.take(NAME_MAX)
}

/**
 * The phone's half of heart rate (NS-63): after a session is saved it reads the
 * health store for the session's span, matches what it finds to the laps and
 * sends that; and it looks again each time the app is opened, at most hourly,
 * because a watch or a ring can sync hours later. iOS's `HeartRateSync`, rule for
 * rule.
 *
 * Every effect is injected (the health store, the server, the file, the clock),
 * so the rules run on the JVM against a fake store. `:app`'s
 * `HeartRateController` supplies the real ones.
 *
 * **Confined to one thread**, the main one in the app: the list can change under
 * every suspension, and is read again after each, but nothing here locks.
 */
public class HeartRateSync(private val effects: Effects) {
    /** Whether this account and this phone may be read for. */
    public enum class Permission {
        /** The account's switch is off: what is waiting is deleted. */
        OFF,

        /**
         * Nobody has said yet: the account hasn't loaded, or this phone hasn't
         * been allowed. Nothing is read and nothing is deleted.
         */
        UNKNOWN,

        ON,
    }

    public interface Effects {
        public fun permission(): Permission

        /**
         * The health store's heart rate between two instants, epoch ms. Throws
         * when it couldn't be asked; empty is an answer.
         */
        public suspend fun read(startMs: Double, endMs: Double): HeartRateReadout

        public suspend fun send(sessionId: Int, body: SessionHeartRate)

        /**
         * `ApiClient.tempIdState`: the real id once flushed, and whether the
         * create is still queued.
         */
        public suspend fun tempIdState(id: Int): OfflineStore.TempIdState

        public fun load(): List<HeartRatePending>

        public fun save(entries: List<HeartRatePending>)

        public fun nowMs(): Double
    }

    public var entries: List<HeartRatePending> = effects.load()
        private set
    private var looking = false
    private var lookAgain = false

    // ---- what changes the list ---------------------------------------------

    /**
     * A recorded session was saved. Kept only while the switch is on and this
     * phone is allowed; a session with no timed lap has nothing to match.
     */
    public fun sessionSaved(id: Int, windows: List<HeartRate.Window>) {
        if (effects.permission() != Permission.ON || windows.isEmpty()) return
        keep(entries.filterNot { it.sessionId == id } + HeartRatePending(id, effects.nowMs(), windows))
    }

    /** The driver deleted a session's heart rate, or the session: stop looking. */
    public fun forget(sessionId: Int) {
        if (entries.any { it.sessionId == sessionId }) keep(entries.filterNot { it.sessionId == sessionId })
    }

    /** The switch went off, everything was deleted, or the account changed. */
    public fun clear() {
        if (entries.isNotEmpty()) keep(emptyList())
    }

    // ---- looking -----------------------------------------------------------

    /**
     * Every entry that is due, one at a time. Answers the sessions whose heart
     * rate changed on the server. A call while one is running makes it go round
     * once more, so a session saved meanwhile isn't left for the next opening.
     */
    public suspend fun look(): Set<Int> {
        if (looking) {
            lookAgain = true
            return emptySet()
        }
        looking = true
        val sent = mutableSetOf<Int>()
        try {
            do {
                lookAgain = false
                // The clock goes on time whatever the switch says.
                dropExpired()
                when (effects.permission()) {
                    Permission.OFF -> {
                        clear()
                        return sent
                    }
                    Permission.UNKNOWN -> return sent
                    Permission.ON -> Unit
                }
                for (id in entries.map { it.sessionId }) {
                    lookAt(id)?.let { sent += it }
                    // Switched off while a request was out: nothing more is read.
                    if (effects.permission() != Permission.ON) break
                }
            } while (lookAgain)
        } finally {
            looking = false
        }
        return sent
    }

    /**
     * One entry. The list can change under every suspension (the switch, a
     * sign-out, a delete), so the entry is found again by id after each, and one
     * that has gone is let go.
     */
    private suspend fun lookAt(sessionId: Int): Int? {
        val found = entry(sessionId) ?: return null
        if (HeartRate.pendingState(found.savedAtMs, found.lookedAtMs, effects.nowMs()) != HeartRate.PendingState.DUE) {
            return null
        }

        var id = sessionId
        if (OfflineStore.isTemp(id)) {
            val state = effects.tempIdState(id)
            if (entry(id) == null) return null
            val mapped = state.mapped
            if (mapped == null) {
                // Not queued either: the server refused the session, and there is
                // nothing to add to.
                if (!state.queued) forget(id)
                return null
            }
            replace(id) { it.copy(sessionId = mapped) }
            id = mapped
        }

        if (found.windows.isEmpty()) {
            forget(id)
            return null
        }
        val readout = try {
            effects.read(found.windows.minOf { it.startMs }, found.windows.maxOf { it.endMs })
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            // Not an answer. Asked again next time, not in an hour.
            return null
        }
        val entry = entry(id) ?: return null
        if (effects.permission() != Permission.ON) return null

        val matched = HeartRate.sessionHeartRate(readout.samples, entry.windows)
        val count = HeartRate.readingCount(matched)
        if (matched == null || count <= entry.sentReadings) {
            replace(id) { it.copy(lookedAtMs = effects.nowMs()) }
            return null
        }
        val body = matched.copy(
            source = readout.names[matched.source] ?: HeartRateSource.UNKNOWN,
            // After the first send, the server answers 409 rather than bring back
            // readings the driver has deleted since.
            again = if (entry.sentReadings > 0) true else null,
        )
        try {
            effects.send(id, body)
        } catch (e: ApiException) {
            // Refused for good: the session is gone, or the readings were deleted,
            // or the switch is off. Anything else is worth another go.
            if (e.status in REFUSED) forget(id)
            return null
        }
        replace(id) { it.copy(lookedAtMs = effects.nowMs(), sentReadings = count) }
        return id
    }

    private fun dropExpired() {
        val now = effects.nowMs()
        val kept = entries.filterNot {
            HeartRate.pendingState(it.savedAtMs, it.lookedAtMs, now) == HeartRate.PendingState.EXPIRED
        }
        if (kept.size != entries.size) keep(kept)
    }

    private fun entry(sessionId: Int): HeartRatePending? = entries.firstOrNull { it.sessionId == sessionId }

    private fun replace(sessionId: Int, change: (HeartRatePending) -> HeartRatePending) {
        if (entry(sessionId) != null) keep(entries.map { if (it.sessionId == sessionId) change(it) else it })
    }

    private fun keep(next: List<HeartRatePending>) {
        entries = next
        effects.save(next)
    }

    private companion object {
        val REFUSED = setOf<Int?>(400, 404, 409, 413)
    }
}
