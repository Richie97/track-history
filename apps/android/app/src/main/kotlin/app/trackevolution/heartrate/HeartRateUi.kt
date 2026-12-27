package app.trackevolution.heartrate

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import app.trackevolution.core.EventDates
import app.trackevolution.core.api.ApiException
import app.trackevolution.core.api.LogbookOwner
import app.trackevolution.core.model.HeartRateSettings
import app.trackevolution.screens.EventModel
import app.trackevolution.ui.LocalLogbookOwner
import app.trackevolution.ui.TEConfirmDialog
import app.trackevolution.ui.TEErrorBanner
import app.trackevolution.ui.theme.TrackCard
import app.trackevolution.ui.theme.TrackTheme
import kotlinx.coroutines.launch

// ---- on a page ---------------------------------------------------------------

/**
 * Reads an event's heart rate beside the event, when this logbook shows it, and
 * again when it has changed. Apart from the event on purpose: it is never cached
 * on the phone, and a page without it is the page as it was.
 */
@Composable
fun LoadsHeartRate(model: EventModel) {
    val state by LocalHeartRate.current.state.collectAsState()
    val shows = state.shows && LocalLogbookOwner.current == LogbookOwner.Me
    val loaded = model.detail != null
    LaunchedEffect(model.eventId, loaded, shows, state.revision) {
        if (loaded) model.loadHeartRate(shows)
    }
}

/** What a session with no heart rate says while this phone is still looking for it. */
@Composable
fun HeartRateNote(sessionId: Int, modifier: Modifier = Modifier) {
    val state by LocalHeartRate.current.state.collectAsState()
    if (!state.shows || LocalLogbookOwner.current != LogbookOwner.Me) return
    val note = state.note(sessionId) ?: return
    Text(
        note,
        style = TrackTheme.typography.xs,
        color = TrackTheme.colors.textMuted,
        modifier = modifier.testTag("heartRateNote-$sessionId"),
    )
}

/** "♥ 158 avg · 171 peak", under a lap. */
@Composable
fun HeartRateLine(text: String, modifier: Modifier = Modifier) {
    Text(
        "♥ $text",
        style = TrackTheme.typography.xs,
        color = TrackTheme.colors.textMuted,
        // The caller's modifier last, so a row that already says it can keep it quiet.
        modifier = Modifier.testTag("heartRateLine").semantics { contentDescription = "Heart rate, $text" }.then(modifier),
    )
}

// ---- Settings ----------------------------------------------------------------

/**
 * Whether Settings has a heart rate section: nothing to offer on a phone that can
 * have no health store, unless there is a switch to turn off.
 */
internal fun showsHeartRateSettings(state: HeartRateState): Boolean =
    state.on != null && (state.store != HealthStore.NONE || state.on)

/** "Last reading: Summit Point, Jun 20, from Oura." */
internal fun lastReadingLine(last: HeartRateSettings.Last?): String =
    if (last == null) {
        "No session has a reading yet."
    } else {
        "Last reading: ${last.trackName}, ${EventDates.fmtDate(last.startDate)}, from ${last.source}."
    }

/**
 * Settings → Heart rate (NS-63): the switch, what it does, the last session that
 * got a reading, and the ways to delete.
 *
 * Off, it is one line and a door to the page that turns it on.
 */
@Composable
fun HeartRateSettingsCard(onOpenLink: (String) -> Unit) {
    val control = LocalHeartRate.current
    val state by control.state.collectAsState()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var showingPage by rememberSaveable { mutableStateOf(false) }
    var confirmingOff by rememberSaveable { mutableStateOf(false) }
    var confirmingDelete by rememberSaveable { mutableStateOf(false) }
    var working by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    // The system's own screen came back without a yes. It stops appearing after a
    // second no, so from then on only Health Connect's settings can change it.
    var refused by rememberSaveable { mutableStateOf(false) }

    fun run(then: () -> Unit = {}, action: suspend () -> Unit) {
        working = true
        error = null
        scope.launch {
            try {
                action()
                then()
            } catch (e: ApiException) {
                error = heartRateFailure(e)
            } finally {
                working = false
            }
        }
    }

    val permission = rememberLauncherForActivityResult(
        PermissionController.createRequestPermissionResultContract(),
    ) { granted ->
        refused = HealthConnect.READ_HEART_RATE !in granted
        scope.launch { control.refreshPhone() }
    }

    /** Asks the system, unless this phone has already said yes. */
    suspend fun allowThisPhone() {
        control.refreshPhone()
        val phone = control.state.value
        if (phone.store == HealthStore.READY && phone.allowed != true) permission.launch(setOf(HealthConnect.READ_HEART_RATE))
    }

    TrackCard(Modifier.fillMaxWidth().testTag("heartRateCard")) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (state.on == true) {
                OnState(
                    state = state,
                    refused = refused,
                    working = working,
                    onAllow = { run { allowThisPhone() } },
                    onOpenSettings = { openHealthConnect(context) },
                    onInstall = { installHealthConnect(context) },
                    onTurnOff = { confirmingOff = true },
                    onDelete = { confirmingDelete = true },
                )
            } else {
                Body("See your heart rate beside each lap you record, from the watch, ring or strap you already wear. Off until you turn it on.")
                if (state.store == HealthStore.NEEDS_INSTALL) {
                    Body("It comes through Health Connect, Google's free app, which this phone needs first.")
                    Quiet("Get Health Connect", "heartRateInstall") { installHealthConnect(context) }
                } else {
                    Quiet("Set up heart rate", "heartRateSetUp") { showingPage = true }
                }
            }
            error?.let { TEErrorBanner(it) }
        }
    }

    if (showingPage) {
        HeartRatePage(
            pro = state.pro,
            working = working,
            error = error,
            onTurnOn = {
                // The account's switch first, then the system's own screen: the page
                // the driver has just read is what they are agreeing to.
                run(then = { showingPage = false }) {
                    control.turnOn()
                    allowThisPhone()
                }
            },
            onOpenPrivacy = { onOpenLink(HEART_RATE_PRIVACY_URL) },
            onDismiss = { showingPage = false; error = null },
        )
    }
    if (confirmingOff) {
        TEConfirmDialog(
            text = "Turn heart rate off? This deletes every heart rate reading Track Evolution has stored. " +
                "The originals stay in Apple Health or Health Connect.",
            confirm = "Turn off and delete",
            onConfirm = { confirmingOff = false; run { control.turnOff() } },
            onDismiss = { confirmingOff = false },
        )
    }
    if (confirmingDelete) {
        TEConfirmDialog(
            text = "Delete your heart rate data? This deletes every heart rate reading Track Evolution has stored. " +
                "Heart rate stays on for new sessions. The originals stay in Apple Health or Health Connect.",
            confirm = "Delete",
            onConfirm = { confirmingDelete = false; run { control.deleteAll() } },
            onDismiss = { confirmingDelete = false },
        )
    }
}

@Composable
private fun OnState(
    state: HeartRateState,
    refused: Boolean,
    working: Boolean,
    onAllow: () -> Unit,
    onOpenSettings: () -> Unit,
    onInstall: () -> Unit,
    onTurnOff: () -> Unit,
    onDelete: () -> Unit,
) {
    val control = LocalHeartRate.current
    var settings by remember { mutableStateOf<HeartRateSettings?>(null) }
    var couldNotLoad by remember { mutableStateOf(false) }
    LaunchedEffect(control, state.revision) {
        try {
            settings = control.settings()
            couldNotLoad = false
        } catch (_: ApiException) {
            couldNotLoad = settings == null
        }
    }

    Text(
        "On. The app adds the heart rate your watch, ring or strap recorded to laps you time with a phone. Only you can see it.",
        style = TrackTheme.typography.sm,
        color = TrackTheme.colors.textBody,
        modifier = Modifier.testTag("heartRateOn"),
    )
    when {
        state.store == HealthStore.NEEDS_INSTALL -> {
            Body("This phone needs Health Connect, Google's free app, before it can add any.")
            Quiet("Get Health Connect", "heartRateInstall", onClick = onInstall)
        }
        state.store == HealthStore.READY && state.allowed == false && refused -> {
            Body("Health Connect isn't sharing heart rate with Track Evolution. You can allow it there.")
            Quiet("Open Health Connect", "heartRateOpenHealthConnect", onClick = onOpenSettings)
        }
        state.store == HealthStore.READY && state.allowed == false -> {
            Body("This phone isn't allowed to read heart rate yet, so sessions recorded with it get none.")
            Accent("Let this phone read heart rate", "heartRateAllow", enabled = !working, onClick = onAllow)
        }
    }
    Body(
        when {
            couldNotLoad -> "Couldn't load the last reading."
            else -> settings?.let { lastReadingLine(it.last) } ?: "Loading…"
        },
        Modifier.testTag("heartRateLast"),
    )
    if (!state.pro) Body(PRO_NOTE)
    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        Quiet("Turn off and delete", "heartRateOff", enabled = !working, onClick = onTurnOff)
        if (settings?.last != null || couldNotLoad) {
            Quiet("Delete my data", "heartRateDelete", enabled = !working, onClick = onDelete)
        }
    }
}

private const val PRO_NOTE = "It shows on your laps while you have Pro."

/**
 * The page that turns heart rate on: what is read, where it is kept, who sees it.
 * The one place the feature explains itself.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun HeartRatePage(
    pro: Boolean,
    working: Boolean,
    error: String?,
    onTurnOn: () -> Unit,
    onOpenPrivacy: () -> Unit,
    onDismiss: () -> Unit,
) {
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = TrackTheme.colors.surfaceRaised,
    ) {
        HeartRatePageBody(pro, working, error, onTurnOn, onOpenPrivacy, onDismiss)
    }
}

/** [HeartRatePage] without its sheet, which a test can't scroll. */
@Composable
internal fun HeartRatePageBody(
    pro: Boolean,
    working: Boolean,
    error: String?,
    onTurnOn: () -> Unit,
    onOpenPrivacy: () -> Unit,
    onDismiss: () -> Unit,
) {
    val colors = TrackTheme.colors
    val type = TrackTheme.typography
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp)
            .padding(bottom = 28.dp)
            .testTag("heartRatePage"),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Text("Heart rate", style = type.h1, color = colors.textStrong)
        Text("See your heart rate beside each lap you record with this phone.", style = type.body, color = colors.textBody)
        Fact(
            "What the app reads",
            "Your heart rate from Health Connect, for the time your laps took. Nothing else is read, and nothing is written there.",
        )
        Fact(
            "Where it's stored",
            "With your Track Evolution account, so you can see it on the web too. The time of day stays on this phone.",
        )
        Fact("Who sees it", "Only you. Never a coach, a shared page, a leaderboard or an AI assistant.")
        Fact(
            "Before you go out",
            "Start a workout on your watch, or an activity in your ring's app. Without one, most watches and rings " +
                "read too rarely to say much about a lap. Check that its app shares heart rate with Health Connect.",
        )
        Body("You can turn it off any time. That deletes every reading we've stored.")
        if (!pro) Body(PRO_NOTE)
        TextButton(onClick = onOpenPrivacy) { Text("Privacy policy", style = type.sm, color = colors.accentInk) }
        error?.let { TEErrorBanner(it) }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Accent(if (working) "Turning on…" else "Turn on heart rate", "heartRateTurnOn", enabled = !working, onClick = onTurnOn)
            Quiet("Not now", "heartRateNotNow", onClick = onDismiss)
        }
    }
}

@Composable
private fun Fact(title: String, words: String) {
    Column(
        verticalArrangement = Arrangement.spacedBy(3.dp),
        modifier = Modifier.clearAndSetSemantics { contentDescription = "$title. $words" },
    ) {
        Text(title, style = TrackTheme.typography.bodyStrong, color = TrackTheme.colors.textStrong)
        Text(words, style = TrackTheme.typography.sm, color = TrackTheme.colors.textMuted)
    }
}

@Composable
private fun Body(text: String, modifier: Modifier = Modifier) {
    Text(text, style = TrackTheme.typography.sm, color = TrackTheme.colors.textMuted, modifier = modifier)
}

@Composable
private fun Quiet(text: String, tag: String, enabled: Boolean = true, onClick: () -> Unit) {
    TextButton(onClick = onClick, enabled = enabled, modifier = Modifier.testTag(tag)) {
        Text(text, style = TrackTheme.typography.sm, color = TrackTheme.colors.accentInk)
    }
}

@Composable
private fun Accent(text: String, tag: String, enabled: Boolean = true, onClick: () -> Unit) {
    val colors = TrackTheme.colors
    Button(
        onClick = onClick,
        enabled = enabled,
        colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = colors.accentContrast),
        modifier = Modifier.testTag(tag),
    ) { Text(text, style = TrackTheme.typography.bodyStrong) }
}

// ---- out to Health Connect ----------------------------------------------------

private fun openHealthConnect(context: Context) = open(context, Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS))

/** Health Connect's page in the Play Store, on a phone where it is an app of its own. */
private fun installHealthConnect(context: Context) = open(
    context,
    Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=com.google.android.apps.healthdata&url=healthconnect%3A%2F%2Fonboarding"))
        .setPackage("com.android.vending")
        .putExtra("overlay", true)
        .putExtra("callerId", context.packageName),
)

private fun open(context: Context, intent: Intent) {
    try {
        context.startActivity(intent)
    } catch (_: ActivityNotFoundException) {
        // No Play Store, or no Health Connect screen: the card's words still stand.
    }
}
