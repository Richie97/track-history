package app.trackevolution.ui

import androidx.compose.runtime.staticCompositionLocalOf
import app.trackevolution.core.api.LogbookOwner

/**
 * Whose logbook the composition below is showing (NS-38), for the leaf
 * decisions no screen should have to thread a parameter through — today, what
 * the channel panel says where a student's channels stop at the free half. The
 * screens' own decisions (read-only, the tier) are explicit parameters; this is
 * only for wording. Published by `LogbookOwnerScope` for a student's
 * pages and the sample's.
 */
val LocalLogbookOwner = staticCompositionLocalOf<LogbookOwner> { LogbookOwner.Me }

/**
 * What a coach is told where a free student's channels stop — in place of the
 * paywall, which is the student's to answer, not theirs. `studentFreeNote` in
 * `public/app.js`.
 */
fun studentFreeNote(name: String?): String =
    "${name ?: "This driver"} is on the free plan, so you see lap times, racing lines and the " +
        "speed, throttle and brake traces. The rest shows once they have Pro."

/**
 * What the channel panel says where the free half ends on a shared event or
 * session's page (NS-48) — the **owner's** tier, which the viewer, who may have
 * no account, has nothing to buy for. Null everywhere else, where the panel
 * offers Pro (or, for a coach, says [studentFreeNote]).
 */
val LocalChannelFreeNote = staticCompositionLocalOf<String?> { null }

/**
 * The line above the sample logbook's channel charts for a viewer without Pro
 * (NS-64, `LogbookOwner.sampleProNote`). Null everywhere else.
 */
val LocalSampleProNote = staticCompositionLocalOf<String?> { null }
