package app.trackevolution

import android.app.Application
import app.trackevolution.analytics.AppAnalytics
import app.trackevolution.data.AppServices
import app.trackevolution.push.CommentNotifications

/**
 * Owns the process-wide singletons.
 *
 * The app went without an `Application` class until NS-22, because nothing
 * needed to outlive an activity. The offline queue does: a replay worker can run
 * with no UI on screen, and it has to reach the *same* `OfflineStore` the UI
 * writes through — see [AppServices] for why an equivalent instance is not good
 * enough.
 */
class TrackEvolutionApp : Application() {

    override fun onCreate() {
        super.onCreate()
        // Starting the scheduler here, rather than from the activity, is the
        // point: writes queued in a paddock must replay on reconnect even if
        // the app was launched by the recording notification and never showed
        // the logbook at all.
        val services = AppServices.get(this)
        services.sync.start()
        // Best-lap video uploads (NS-45) pick up where the last process left
        // them, for the same reason: a clip cut in the paddock uploads at home
        // whether or not the app is opened there.
        services.clips.start()
        // Heart rate (NS-63) looks again each time the app comes to the front, for
        // the drivers who turned it on.
        services.heart.start()
        // Every cold start asks Play what this Google account owns and re-posts
        // anything the server doesn't know about or hasn't had acknowledged
        // (NS-32 req. 8). From here rather than the activity for the same
        // reason as the scheduler: the purchase → server → acknowledge chain
        // must not depend on the logbook ever being shown.
        services.billing.start()
        // Coach-comment notifications (NS-54): FCM draws a background message
        // on this channel, so it has to exist before the first one arrives.
        CommentNotifications.ensureChannel(this)
        // Google Analytics: screen views by shape, release builds only. See
        // AppAnalytics for what is and is not sent.
        AppAnalytics.start(this)
    }
}
