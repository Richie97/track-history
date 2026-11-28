package app.trackevolution.screens

import android.content.Context
import android.graphics.BitmapFactory
import androidx.test.core.app.ApplicationProvider
import app.trackevolution.core.api.ApiClient
import app.trackevolution.core.model.UnitSystem
import app.trackevolution.core.model.Wrapped
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.content.ByteArrayContent
import io.ktor.http.headersOf
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * The share link's preview image (#155): what [WrappedPreview] hands the server
 * has to be the one thing `wrappedImageError` accepts — a JPEG of exactly
 * 1200×630, under the size limit — and it is sent once per thing it says.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class WrappedPreviewTest {

    private val context: Context = ApplicationProvider.getApplicationContext()

    /** The golden capture: a real server response, Pro cards and all. */
    private val golden: Wrapped by lazy {
        var dir: File? = File("").absoluteFile
        while (dir != null && !File(dir, "package.json").isFile) dir = dir.parentFile
        val body = (Json.parseToJsonElement(File(dir!!, "contracts/golden/wrapped.json").readText()) as JsonObject)["body"]!!
        Json.decodeFromJsonElement(Wrapped.serializer(), body)
    }

    private val sent = mutableListOf<Pair<String, ByteArray>>()
    private var status = HttpStatusCode.OK

    private fun api(): ApiClient = ApiClient(
        MockEngine { request ->
            sent += "${request.method.value} ${request.url.encodedPath}" to (request.body as ByteArrayContent).bytes()
            respond("""{"ok":true}""", status, headersOf(HttpHeaders.ContentType, "application/json"))
        },
        baseUrl = "https://example.test",
    )

    private fun prefs() = context.getSharedPreferences("wrapped-preview-test", Context.MODE_PRIVATE).also { it.edit().clear().commit() }

    @Test
    fun `the preview is a 1200 by 630 JPEG under the limit`() {
        val bytes = WrappedPreview.jpeg(context, golden, UnitSystem.IMPERIAL)!!
        assertEquals(listOf(0xFF.toByte(), 0xD8.toByte()), bytes.take(2))
        assertTrue(bytes.size <= WrappedPreview.MAX_BYTES)
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        assertEquals(1200 to 630, bounds.outWidth to bounds.outHeight)
        System.getenv("TE_PREVIEW_OUT")?.let { File(it, "android-preview.jpg").writeBytes(bytes) }
    }

    @Test
    fun `the signature carries the slug and never the Pro tire`() {
        val signature = WrappedPreview.signature(golden, UnitSystem.IMPERIAL, "eric")
        assertTrue(signature.startsWith("eric|{\"title\":\""))
        golden.pro?.tire?.let { assertFalse("the public poster has no tire row", signature.contains(it.name)) }
        assertEquals(signature, WrappedPreview.signature(golden.copy(pro = null), UnitSystem.IMPERIAL, "eric"))
        assertNotEquals(signature, WrappedPreview.signature(golden, UnitSystem.IMPERIAL, "other"))
        assertEquals("th-wrapped-preview-2026", WrappedPreview.key(2026))
    }

    @Test
    fun `it is sent once, and again only when what it says changes`() = runTest {
        val prefs = prefs()
        val api = api()
        WrappedPreview.send(context, api, golden, UnitSystem.IMPERIAL, "eric", prefs)
        assertEquals("PUT /api/wrapped/${golden.year}/image", sent.single().first)
        WrappedPreview.send(context, api, golden, UnitSystem.IMPERIAL, "eric", prefs)
        assertEquals(1, sent.size)
        WrappedPreview.send(context, api, golden, UnitSystem.IMPERIAL, "a-new-link", prefs)
        assertEquals(2, sent.size)
    }

    @Test
    fun `nothing is sent without a share link, and a refusal is tried again`() = runTest {
        val prefs = prefs()
        val api = api()
        WrappedPreview.send(context, api, golden, UnitSystem.IMPERIAL, null, prefs)
        WrappedPreview.send(context, api, golden, UnitSystem.IMPERIAL, " ", prefs)
        assertTrue(sent.isEmpty())
        status = HttpStatusCode.InternalServerError
        WrappedPreview.send(context, api, golden, UnitSystem.IMPERIAL, "eric", prefs)
        status = HttpStatusCode.OK
        WrappedPreview.send(context, api, golden, UnitSystem.IMPERIAL, "eric", prefs)
        assertEquals(2, sent.size)
    }
}
