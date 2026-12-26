package app.trackevolution.core.heartrate

import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import java.io.File

/**
 * The file the looking is kept in: `pending.json` in [dir], which the app keeps
 * out of backups. It holds the laps' clock and no reading. Plain `java.io`, like
 * `ClipManifest`, and written the same way: a temp file and a rename.
 */
public class HeartRatePendingFile(private val dir: File) {
    private val file = File(dir, "pending.json")

    public fun load(): List<HeartRatePending> =
        runCatching { JSON.decodeFromString(LIST, file.readText()) }.getOrDefault(emptyList())

    /**
     * Nothing waiting is no file, so an account that never turns this on never
     * has one.
     */
    public fun save(entries: List<HeartRatePending>) {
        if (entries.isEmpty()) {
            file.delete()
            return
        }
        // A look that isn't remembered is asked again; it is never worth a crash.
        runCatching {
            dir.mkdirs()
            val temp = File(dir, "pending.json.tmp")
            temp.writeText(JSON.encodeToString(LIST, entries))
            if (!temp.renameTo(file)) {
                temp.copyTo(file, overwrite = true)
                temp.delete()
            }
        }
    }

    private companion object {
        val JSON = Json { ignoreUnknownKeys = true }
        val LIST = ListSerializer(HeartRatePending.serializer())
    }
}
