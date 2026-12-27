package app.trackevolution.heartrate

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Bundle

/** Our privacy policy, at the heart rate section. */
const val HEART_RATE_PRIVACY_URL = "https://docs.trackevolution.app/docs/privacy.html#heart-rate"

/**
 * What Health Connect opens from its permission screen's *privacy policy* link
 * (NS-63). It shows nothing of its own: the policy opens in the browser.
 */
class HealthPrivacyActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(HEART_RATE_PRIVACY_URL)))
        } catch (_: ActivityNotFoundException) {
            // No browser: nothing to show it with.
        }
        // Theme.NoDisplay must be finished before it resumes.
        finish()
    }
}
