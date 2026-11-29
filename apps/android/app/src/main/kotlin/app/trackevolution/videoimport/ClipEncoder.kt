package app.trackevolution.videoimport

import android.content.Context
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import android.os.Handler
import android.os.HandlerThread
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.Metadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.Presentation
import androidx.media3.muxer.Muxer
import androidx.media3.transformer.AudioEncoderSettings
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.DefaultMuxer
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import app.trackevolution.core.telemetry.LapClips
import kotlinx.coroutines.suspendCancellableCoroutine
import java.io.File
import java.io.FileNotFoundException
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlin.math.roundToInt
import kotlin.math.roundToLong

/**
 * Re-encodes a lap's window to H.264 (#430) — what [ClipCutter.clip] does
 * instead of the passthrough cut when the source's average bitrate is above
 * the target (`LapClips.clipNeedsEncode`). A PDR records at 5.7–8.8 Mbps; the
 * clip comes out at about 3 Mbps, roughly half the size, with no visible loss.
 *
 * Media3 Transformer does the work on the hardware codecs:
 *
 * - **The window** is a `ClippingConfiguration` on the media item, so the
 *   clip starts on the window rather than on the keyframe before it. Its
 *   timeline is the source's minus the window's start, which makes the lap's
 *   offset `lapStart − windowStart` (rounded to the millisecond the clipping
 *   takes); the first frame lands within a frame of 0, which is the error.
 * - **H.264 at [LapClips.CLIP_VIDEO_BPS]** through `DefaultEncoderFactory`'s
 *   requested `VideoEncoderSettings` (a non-default setting is also what makes
 *   Transformer transcode rather than transmux an H.264 source), with fallback
 *   on, so a device that can't do the exact request gets the nearest it can.
 *   Audio is AAC; [LapClips.CLIP_AUDIO_BPS] applies when the audio has to be
 *   transcoded — an AAC source's audio is copied as it is (Transformer 1.5
 *   transmuxes audio that needs no change), which is ~100 kbps either way.
 * - **The size** is [LapClips.clipEncodeSize] of the *displayed* size (a 90° /
 *   270° rotation swaps width and height — Transformer's decoder hands the
 *   effects frames already rotated for display). A `Presentation` is added
 *   only when that is smaller than the source, i.e. a 4K GoPro.
 * - **Only picture and sound.** Transformer writes one video and one audio
 *   track — the telemetry track (`marl`, `adco`, `gpmd`) never goes in — but
 *   it does copy the source's metadata entries into the muxer, a location
 *   among them, so the muxer here drops every one ([NoMetadataMuxerFactory]):
 *   the clip carries no GPS, as the passthrough cut doesn't.
 *
 * Transformer must be built, started and cancelled on one thread with a
 * `Looper`; each encode gets its own [HandlerThread], and cancelling the
 * coroutine cancels the export (and the caller deletes the partial file).
 * Robolectric has no codecs, so this is tested on a device (`ClipCutterTest`).
 */
@OptIn(UnstableApi::class)
internal object ClipEncoder {

    /** What the source is, as far as the clip decision needs to know. */
    data class Source(
        val bytes: Long?,
        val durationS: Double?,
        /** The displayed size: the coded size with a 90° / 270° rotation applied. */
        val width: Int?,
        val height: Int?,
    )

    /** The source's size on disk, duration and displayed size, read through the same descriptor the cut uses. */
    fun probe(context: Context, uri: Uri): Source {
        val pfd = context.contentResolver.openFileDescriptor(uri, "r") ?: throw FileNotFoundException("Couldn't open $uri")
        return pfd.use {
            val bytes = it.statSize.takeIf { size -> size > 0 }
            val extractor = MediaExtractor()
            try {
                extractor.setDataSource(it.fileDescriptor)
                val video = ClipCutter.pickTracks(extractor).first
                val formats = (0 until extractor.trackCount).map { t -> extractor.getTrackFormat(t) }
                val durationUs = formats.maxOfOrNull { f -> if (f.containsKey(MediaFormat.KEY_DURATION)) f.getLong(MediaFormat.KEY_DURATION) else 0L } ?: 0L
                val vf = video?.let { t -> formats[t] }
                val rotation = vf?.takeIf { f -> f.containsKey(MediaFormat.KEY_ROTATION) }?.getInteger(MediaFormat.KEY_ROTATION) ?: 0
                val w = vf?.takeIf { f -> f.containsKey(MediaFormat.KEY_WIDTH) }?.getInteger(MediaFormat.KEY_WIDTH)
                val h = vf?.takeIf { f -> f.containsKey(MediaFormat.KEY_HEIGHT) }?.getInteger(MediaFormat.KEY_HEIGHT)
                val swap = rotation % 180 != 0
                Source(
                    bytes = bytes,
                    durationS = durationUs.takeIf { d -> d > 0 }?.let { d -> d / 1_000_000.0 },
                    width = if (swap) h else w,
                    height = if (swap) w else h,
                )
            } finally {
                extractor.release()
            }
        }
    }

    /**
     * Encodes [window] of [uri] into [out]. Throws [ExportException] when the
     * device's codecs can't do it (the caller falls back to the passthrough
     * cut), and anything else that leaves no usable clip. Deletes [out] on any
     * failure, cancellation included.
     */
    suspend fun encode(context: Context, uri: Uri, window: LapClips.ClipWindow, out: File, source: Source?): ClipCutter.Cut {
        out.parentFile?.mkdirs()
        out.delete()
        val startMs = (window.startS * 1000).roundToLong()
        val endMs = (window.endS * 1000).roundToLong()
        val lapStartMs = (window.startS + window.lapOffsetS) * 1000
        // A telemetry clock that ran past the video: the passthrough cut's
        // refusal, made before minutes of encoding rather than after.
        source?.durationS?.let { if (it * 1000 < lapStartMs) throw IllegalStateException("The lap isn't in the video") }

        val item = MediaItem.Builder()
            .setUri(uri)
            .setClippingConfiguration(
                MediaItem.ClippingConfiguration.Builder().setStartPositionMs(startMs).setEndPositionMs(endMs).build(),
            )
            .build()
        val size = LapClips.clipEncodeSize(source?.width, source?.height)
        val scale = size != null && (size.width != source?.width || size.height != source?.height)
        val effects = if (scale) {
            Effects(emptyList(), listOf(Presentation.createForWidthAndHeight(size!!.width, size.height, Presentation.LAYOUT_SCALE_TO_FIT)))
        } else {
            Effects.EMPTY
        }
        val edited = EditedMediaItem.Builder(item).setEffects(effects).build()

        try {
            val result = export(context, edited, out)
            if (!out.exists() || out.length() == 0L) throw IllegalStateException("The encode wrote nothing")
            val lapOffsetMs = (lapStartMs - startMs).roundToInt()
            val durationMs = ClipCutter.durationMs(out) ?: result.durationMs.takeIf { it > 0 }?.toInt() ?: (endMs - startMs).toInt()
            if (durationMs < lapOffsetMs) throw IllegalStateException("The lap isn't in the video")
            return ClipCutter.Cut(file = out, sizeBytes = out.length(), durationMs = durationMs, lapOffsetMs = lapOffsetMs)
        } catch (e: Throwable) {
            out.delete()
            throw e
        }
    }

    /** Runs one export on its own looper thread, as a cancellable suspend call. */
    private suspend fun export(context: Context, edited: EditedMediaItem, out: File): ExportResult {
        val thread = HandlerThread("clip-encode").apply { start() }
        val handler = Handler(thread.looper)
        try {
            return suspendCancellableCoroutine { cont ->
                // Touched on the handler thread only.
                var transformer: Transformer? = null
                handler.post {
                    if (!cont.isActive) return@post
                    val encoders = DefaultEncoderFactory.Builder(context.applicationContext)
                        .setRequestedVideoEncoderSettings(VideoEncoderSettings.Builder().setBitrate(LapClips.CLIP_VIDEO_BPS).build())
                        .setRequestedAudioEncoderSettings(AudioEncoderSettings.Builder().setBitrate(LapClips.CLIP_AUDIO_BPS).build())
                        .setEnableFallback(true)
                        .build()
                    val t = Transformer.Builder(context.applicationContext)
                        .setLooper(thread.looper)
                        .setVideoMimeType(MimeTypes.VIDEO_H264)
                        .setAudioMimeType(MimeTypes.AUDIO_AAC)
                        .setEncoderFactory(encoders)
                        .setMuxerFactory(NoMetadataMuxerFactory(DefaultMuxer.Factory()))
                        .addListener(
                            object : Transformer.Listener {
                                override fun onCompleted(composition: Composition, exportResult: ExportResult) {
                                    cont.resume(exportResult)
                                }

                                override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) {
                                    cont.resumeWithException(exportException)
                                }
                            },
                        )
                        .build()
                    transformer = t
                    try {
                        t.start(edited, out.path)
                    } catch (e: Exception) {
                        cont.resumeWithException(e)
                    }
                }
                cont.invokeOnCancellation { handler.post { transformer?.cancel() } }
            }
        } finally {
            // Runs the posted cancel first: quitSafely drains what is already due.
            thread.quitSafely()
        }
    }

    /**
     * The default muxer with every metadata entry dropped. Transformer copies
     * the source's (`Mp4LocationData` from a `©xyz` box among them) into the
     * output; the clip's privacy rule is the passthrough cut's — picture and
     * sound, nothing else.
     */
    private class NoMetadataMuxerFactory(private val inner: Muxer.Factory) : Muxer.Factory {
        override fun create(path: String): Muxer {
            val muxer = inner.create(path)
            return object : Muxer by muxer {
                override fun addMetadataEntry(metadataEntry: Metadata.Entry) = Unit
            }
        }

        override fun getSupportedSampleMimeTypes(trackType: Int) = inner.getSupportedSampleMimeTypes(trackType)
    }
}
