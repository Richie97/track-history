package app.trackevolution.data

import android.content.Context
import app.trackevolution.BuildConfig
import app.trackevolution.ai.AICoachKeys
import app.trackevolution.auth.AuthStore
import app.trackevolution.billing.BillingController
import app.trackevolution.billing.BillingPrefs
import app.trackevolution.billing.ClientHeader
import app.trackevolution.clips.ClipUploads
import app.trackevolution.core.api.ApiClient
import app.trackevolution.core.offline.OfflineStore
import app.trackevolution.heartrate.HealthSource
import app.trackevolution.heartrate.HeartRateController
import app.trackevolution.push.FirebasePushTokens
import app.trackevolution.push.PushPrefs
import app.trackevolution.push.PushRegistrar
import androidx.core.app.NotificationManagerCompat
import io.ktor.client.engine.okhttp.OkHttp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

/**
 * The process-wide singletons: the database, the offline store, and the one
 * [ApiClient] everything talks through.
 *
 * **Why this exists rather than an `ApiClient` per screen.** `OfflineStore`
 * keeps the pending count and the flush lock in memory, and both are
 * load-bearing. Two stores over the same database would each believe the queue
 * was empty until they loaded it, and their flush locks would not see each
 * other — so a connectivity flap and a manual refresh could replay the same
 * queue concurrently and interleave writes, which is exactly the ordering
 * guarantee NS-22 is built to provide. The replay worker runs in the same
 * process as the UI and must therefore reach the *same* instance, not an
 * equivalent one.
 *
 * Held by [app.trackevolution.TrackEvolutionApp], which is the only thing whose
 * lifetime actually matches the process.
 */
internal class AppServices private constructor(context: Context) {

    private val db = OfflineDatabase.open(context)

    val authStore = AuthStore(context)

    private val offline = OfflineStore(RoomOfflinePersistence(db))

    /**
     * OkHttp is chosen here, not in `:core` — that is what keeps the pure module
     * free of an HTTP engine and testable on the JVM.
     */
    val api = ApiClient(
        OkHttp.create(),
        tokens = authStore,
        offline = offline,
        // `X-TE-Client: android/<versionCode>` on every request (NS-32 req. 6):
        // the transitional build's identification for the once-per-install
        // legacy claim. Added here so :core never sees BuildConfig.
        defaultHeaders = mapOf(ClientHeader.NAME to ClientHeader.value(BuildConfig.VERSION_CODE)),
    )

    val sync = SyncScheduler(context, api)

    /**
     * Best-lap video clips (NS-45): the cut, the job manifest the lap page
     * observes and the upload worker's queue. Process-wide so the worker,
     * which can run with no activity, reaches the manifest the UI reads.
     */
    val clips = ClipUploads(context, api)

    /** Health Connect, or a debug build's made-up watch (NS-63). */
    val health = HealthSource(context)

    /**
     * Heart rate on laps (NS-63): the account's switch, this phone's permission
     * and the looking. Process-wide because the looking goes on after the review
     * that saved the session has closed.
     */
    val heart = HeartRateController.of(context, api, health)

    /**
     * Play Billing. Process-wide for the same reason as the store above: it
     * queries purchases on every cold start and holds a purchase seen with no
     * session until sign-in, neither of which belongs to an activity.
     */
    val billing = BillingController(
        context,
        api = api,
        isSignedIn = { authStore.isSignedIn },
        prefs = BillingPrefs(context),
    )

    /**
     * Coach-comment notifications (NS-54): this phone's FCM registration,
     * kept in step with the driver's choice. Process-wide because Firebase's
     * token rotation reaches it from a service with no activity.
     */
    val push = PushRegistrar(
        scope = CoroutineScope(SupervisorJob() + Dispatchers.IO),
        register = { api.registerPushDevice(it) },
        unregister = { api.unregisterPushDevice() },
        tokens = FirebasePushTokens,
        isSignedIn = { authStore.isSignedIn },
        notificationsAllowed = { NotificationManagerCompat.from(context).areNotificationsEnabled() },
        prefs = PushPrefs(context),
    )

    /**
     * The AI Coach's provider keys (#320): this device only, encrypted, out of
     * backups, cleared on sign-out. The fake provider is honoured in debug
     * builds only.
     */
    val aiKeys = AICoachKeys.encrypted(context, fakeAllowed = BuildConfig.DEBUG)

    companion object {
        @Volatile
        private var instance: AppServices? = null

        fun get(context: Context): AppServices =
            instance ?: synchronized(this) {
                instance ?: AppServices(context.applicationContext).also { instance = it }
            }
    }
}
