package app.trackevolution.screens

import android.content.Context
import android.content.SharedPreferences
import android.graphics.Bitmap
import app.trackevolution.core.WrappedStory
import app.trackevolution.core.api.ApiClient
import app.trackevolution.core.api.ApiException
import app.trackevolution.core.model.UnitSystem
import app.trackevolution.core.model.Wrapped
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream

/**
 * The share link's preview image (NS-36, #155): the wide poster, drawn here and
 * kept by the server as the og:image of `/share/<slug>/wrapped/<year>`.
 *
 * The port of `previewBlob` and `sendWrappedPreview` on the web, and of iOS's
 * `WrappedPreview`. The Worker cannot rasterise text, so the picture comes from
 * whichever of the driver's clients opens the season — and a driver who only
 * has the phone would otherwise share a link that previews with the brand card
 * for ever.
 *
 * It is the *public* poster: the free card set only, in the third person
 * ([WrappedStory.previewLines]), and always dark, so the card under a link
 * doesn't depend on the theme of whoever opened Wrapped last. Sent when the
 * owner opens a season that has a public page, and again only once what it says
 * has changed. Best effort and silent: a failure leaves the previous image, or
 * the brand card, and the next visit tries again.
 */
object WrappedPreview {
    /** `WRAPPED_IMAGE_MAX_BYTES` in `src/lib/wrappedImage.ts`. */
    const val MAX_BYTES = 400_000

    /** Where the last-sent signature is remembered — the web's localStorage key. */
    fun key(year: Int): String = "th-wrapped-preview-$year"

    /**
     * The poster's words with the slug: a new share link is a new page, which
     * has no image yet however little the season changed.
     */
    fun signature(data: Wrapped, units: UnitSystem, slug: String): String =
        "$slug|${WrappedStory.previewSignature(data, units)}"

    /**
     * The 1200×630 JPEG the server accepts, or null when it wouldn't fit. A
     * JPEG because the gradient makes a PNG several times the size; the quality
     * steps down only if a season somehow outgrows the limit.
     */
    fun jpeg(context: Context, data: Wrapped, units: UnitSystem): ByteArray? {
        val bitmap = WrappedPoster.draw(
            context, data, units, dark = true, wide = true, lines = WrappedStory.previewLines(data, units),
        )
        try {
            for (quality in intArrayOf(90, 75, 60)) {
                val out = ByteArrayOutputStream()
                if (bitmap.compress(Bitmap.CompressFormat.JPEG, quality, out) && out.size() <= MAX_BYTES) return out.toByteArray()
            }
            return null
        } finally {
            bitmap.recycle()
        }
    }

    /** The same `wrapped` preferences file the banner's dismissals live in. */
    fun prefs(context: Context): SharedPreferences =
        context.applicationContext.getSharedPreferences("wrapped", Context.MODE_PRIVATE)

    suspend fun send(
        context: Context,
        api: ApiClient,
        data: Wrapped,
        units: UnitSystem,
        slug: String?,
        prefs: SharedPreferences = prefs(context),
    ) {
        if (slug.isNullOrBlank()) return
        val key = key(data.year)
        val signature = signature(data, units, slug)
        if (prefs.getString(key, null) == signature) return
        val jpeg = withContext(Dispatchers.Default) { runCatching { jpeg(context, data, units) }.getOrNull() } ?: return
        try {
            api.putWrappedImage(data.year, jpeg)
            prefs.edit().putString(key, signature).apply()
        } catch (e: ApiException) {
            // Offline, or the server said no — try on the next visit.
        }
    }
}
