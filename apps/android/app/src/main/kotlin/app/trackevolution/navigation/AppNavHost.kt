package app.trackevolution.navigation

import app.trackevolution.core.model.SetupSheet
import kotlinx.serialization.json.Json
import app.trackevolution.core.NewEventDates
import android.net.Uri
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.width
import androidx.compose.material3.VerticalDivider
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.LocalContext
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.navigation
import androidx.navigation.toRoute
import app.trackevolution.auth.ChecklistTemplateStore
import app.trackevolution.auth.UnitsStore
import app.trackevolution.ui.LocalUnitSystem
import app.trackevolution.auth.CustomTabs
import app.trackevolution.core.api.ApiClient
import app.trackevolution.core.api.LogbookOwner
import app.trackevolution.heartrate.LocalHeartRate
import app.trackevolution.core.model.Entitlement
import app.trackevolution.BuildConfig
import app.trackevolution.ai.AICoachAccess
import app.trackevolution.ai.AICoachChat
import app.trackevolution.ai.AICoachSettingsState
import app.trackevolution.ai.LocalAICoachKeys
import app.trackevolution.ai.isDevServer
import app.trackevolution.core.model.ItemShareKind
import app.trackevolution.core.model.SessionDraft
import app.trackevolution.core.offline.OfflineStore
import app.trackevolution.recording.RecordScreen
import app.trackevolution.recording.RecorderState
import app.trackevolution.screens.CoachInviteModel
import app.trackevolution.screens.CoachInviteScreen
import app.trackevolution.screens.CoachingModel
import app.trackevolution.screens.CoachingScreen
import app.trackevolution.screens.LogbookOwnerScope
import app.trackevolution.screens.ProfileFormModel
import app.trackevolution.screens.ProfileFormScreen
import app.trackevolution.screens.SampleHomeModel
import app.trackevolution.screens.SampleHomeScreen
import app.trackevolution.screens.SpreadsheetHelpScreen
import app.trackevolution.screens.StudentHomeModel
import app.trackevolution.screens.StudentHomeScreen
import app.trackevolution.screens.rememberStudentProfile
import app.trackevolution.screens.CommentsModel
import app.trackevolution.screens.CompareLapsModel
import app.trackevolution.screens.CompareLapsScreen
import app.trackevolution.screens.DetailPlaceholder
import app.trackevolution.screens.EventFormModel
import app.trackevolution.screens.GarageDetailPlaceholder
import app.trackevolution.screens.EventFormScreen
import app.trackevolution.screens.WrappedModel
import app.trackevolution.screens.WrappedPreview
import app.trackevolution.screens.WrappedScreen
import app.trackevolution.screens.EventModel
import app.trackevolution.screens.EventScreen
import app.trackevolution.screens.LapDetailScreen
import app.trackevolution.screens.LeaderboardLapModel
import app.trackevolution.screens.LeaderboardLapScreen
import app.trackevolution.screens.LeaderboardModel
import app.trackevolution.screens.LeaderboardScreen
import app.trackevolution.screens.SessionCompareScreen
import app.trackevolution.screens.SetupFormModel
import app.trackevolution.screens.SetupFormScreen
import app.trackevolution.screens.YouTubeUploadModel
import app.trackevolution.screens.YouTubeUploadScreen
import app.trackevolution.youtube.LocalYouTube
import app.trackevolution.screens.SettingsModel
import app.trackevolution.screens.SettingsScreen
import app.trackevolution.screens.TrackDaysGuideScreen
import app.trackevolution.screens.SharedLogbookModel
import app.trackevolution.screens.SharedLogbookScreen
import app.trackevolution.screens.SharedItemModel
import app.trackevolution.screens.SharedCompareModel
import app.trackevolution.screens.SharedCompareScreen
import app.trackevolution.screens.SharedItemScreen
import app.trackevolution.screens.TrackMapModel
import app.trackevolution.screens.TrackMapScreen
import app.trackevolution.screens.TrackModel
import app.trackevolution.screens.TrackScreen
import app.trackevolution.screens.VehicleModel
import app.trackevolution.screens.VehicleScreen
import app.trackevolution.screens.VehicleSetupFormModel
import app.trackevolution.screens.VehicleSetupFormScreen
import app.trackevolution.ui.LocalLayoutMetrics
import app.trackevolution.ui.PageColumn
import app.trackevolution.ui.PaneWidth
import app.trackevolution.ui.stage.StageHandoff
import app.trackevolution.ui.theme.ThemeChoice
import app.trackevolution.videoimport.ImportModel
import app.trackevolution.videoimport.ImportScreen
import app.trackevolution.videoimport.ImportedClip

/**
 * The logbook's navigation graph (NS-26).
 *
 * Navigation Compose with **type-safe routes**: a destination is a
 * `@Serializable` class from [Route], so a renamed argument breaks the build
 * rather than a tap. The Capacitor app approximated all of this with a
 * `backButton` listener and a hash router; none of that is ported.
 *
 * Every screen reads through [ApiClient], which **is** the offline layer
 * (NS-22) — no composable here talks to the network any other way, so there is
 * no second path with its own offline behaviour to get wrong.
 */
@Composable
fun AppNavHost(
    nav: NavHostController,
    api: ApiClient,
    /**
     * Only ever reaches [SettingsModel], so this is typed as the narrow
     * interface rather than `AuthController`: it lets the whole graph be
     * composed in a Robolectric test without standing up an encrypted token
     * store, which is what #108's dashboard → record test needs.
     */
    auth: ChecklistTemplateStore,
    /** The unit preference's write seam, likewise only reaching [SettingsModel]. */
    unitsStore: UnitsStore,
    checklistTemplate: List<String>,
    hasCustomChecklistTemplate: Boolean,
    themeChoice: ThemeChoice,
    onThemeChange: (ThemeChoice) -> Unit,
    serverUrl: String,
    recorderState: RecorderState,
    /** Idle means no live recording and none waiting to be saved (#108). */
    recorderIdle: Boolean,
    onStartRecording: (Int?) -> Unit,
    onStopRecording: () -> Unit,
    onSignOut: () -> Unit,
    /**
     * Parsed clips leaving the import chooser for the review overlay, with the
     * event they were imported from. Defaulted so a test composing the graph
     * for something else need not care.
     */
    onImportParsed: (Route.Import, List<ImportedClip>) -> Unit = { _, _ -> },
    /**
     * Session drafts an import staged for the New Event form (`Route.Import`
     * with `forNewEvent`), and the call that takes them once the form has.
     * Defaulted for the same reason as [onImportParsed].
     */
    stagedImports: List<SessionDraft> = emptyList(),
    onConsumeStagedImports: () -> Unit = {},
    /**
     * The dates the staged drafts were driven on, when a review's *Save to a
     * new event* staged them (#344) — read as they arrive, before they are
     * consumed. Null for the form's own import, which leaves the date alone.
     */
    stagedSpan: () -> NewEventDates.Span? = { null },
    /**
     * A new event was created, with the staged drafts it posted and the
     * session ids they were posted as — told to the review a *Save to a new
     * event* came from (#344) before the form makes way for the event, and to
     * any best-lap clips those drafts carried (NS-45). Defaulted for the same
     * reason as [onImportParsed].
     */
    onEventCreated: (Int, List<SessionDraft>, List<Int>) -> Unit = { _, _, _ -> },
    /** Videos handed in by the share sheet, waiting for the import chooser. */
    incomingImport: List<Uri>? = null,
    onConsumedIncomingImport: () -> Unit = {},
    /**
     * The account's tier as the server last said it (NS-32) — offline, the
     * cached `/api/me`. Null is "no session", which the gates treat as free.
     * Defaulted so a test composing the graph for something else need not care,
     * and because the gates are off until phase D anyway.
     */
    entitlement: Entitlement? = null,
    /** The account's share slug, for Season Wrapped's public link; null without one. */
    shareSlug: String? = null,
    /**
     * A Pro surface was asked for by a free account with the gates on, or
     * Settings' Subscribe was tapped: the scaffold shows the paywall sheet.
     */
    onRequirePro: () -> Unit = {},
    /**
     * Whether the start destination should render the detail pane's empty state
     * rather than the dashboard (NS-34).
     *
     * True exactly when the dashboard is already the list pane beside this graph.
     * The *route* is unchanged either way — `Route.Dashboard` is still the start
     * destination, still what `popUpTo` targets and still where back lands — so
     * nothing about navigation has two versions; only what that one destination
     * draws does.
     */
    dashboardAsDetailPlaceholder: Boolean = false,
    /** The Garage tab's version of [dashboardAsDetailPlaceholder] (NS-37). */
    garageAsDetailPlaceholder: Boolean = false,
    /** Which row the list pane should mark, when there is a list pane. */
    selection: Route? = null,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val openLink: (String) -> Unit = { CustomTabs.open(context, it) }
    val share: (String) -> Unit = { shareLink(context, it) }

    FollowTempIds(nav, api)

    // Share with a coach (NS-38): the two ways out of a student's logbook every
    // page of it shares — the banner, to their dashboard, and a revoked grant, to
    // Coaching. The dashboard is popped back to when it is already underneath,
    // so tapping the banner five pages deep does not stack a second copy.
    val root = api
    val openStudentHome: (Int) -> Unit = { id ->
        if (!nav.popBackStack(Route.Student(id), inclusive = false)) nav.navigate(Route.Student(id))
    }
    val onStudentGone: () -> Unit = { nav.show(Route.Coaching) }

    // The sample logbook's one way out (NS-64): every page of it comes off the
    // stack, and a driver with nothing logged yet lands on their first event.
    val leaveSample: (Boolean) -> Unit = { hasEvents ->
        nav.show(if (hasEvents) Route.Dashboard else Route.EventForm())
    }

    // Whose logbook a page reads, for every route that carries `student` and
    // `sample`.
    @Composable
    fun OwnerScope(
        student: Int?,
        sample: Boolean = false,
        content: @Composable (owner: LogbookOwner, api: ApiClient) -> Unit,
    ) = LogbookOwnerScope(
        api = root,
        studentId = student,
        sample = sample,
        viewer = entitlement,
        onOpenStudentHome = openStudentHome,
        onGone = onStudentGone,
        onLeaveSample = leaveSample,
        content = content,
    )

    // The AI Coach (#320): your own logbook only, never during a recording, and
    // never past the offline layer — the doors say "needs a connection" while
    // the last request failed at the network level.
    val aiKeys = LocalAICoachKeys.current
    val offline = api.syncStatus.collectAsState().value.offline
    val openSettings: () -> Unit = { nav.navigate(Route.Settings) { launchSingleTop = true } }
    @Composable
    fun aiCoachFor(owner: LogbookOwner, key: String = "ai-coach"): AICoachAccess? {
        val chat = rememberScreenModel(key = key) { scope, _ -> AICoachChat(scope, root, aiKeys) }
        if (owner.readOnly || recorderState.isRecording) return null
        return AICoachAccess(
            chat = chat,
            keys = aiKeys,
            pro = Entitlement.canUseAICoach(entitlement),
            onOpenSettings = openSettings,
            onSubscribe = onRequirePro,
            onSignedOut = onSignOut,
        )
    }

    // Two tabs, two nested graphs (NS-37). Every logbook destination — and
    // Settings, which belongs to no tab and is reached from the dashboard — is
    // in the Events graph; the car and the garage list are in the Garage graph.
    // `Tabs.kt` switches between them with saved back stacks.
    NavHost(navController = nav, startDestination = EventsGraph, modifier = modifier) {
        navigation<EventsGraph>(startDestination = Route.Dashboard) {

            pageComposable<Route.Dashboard> {
                if (dashboardAsDetailPlaceholder) {
                    DetailPlaceholder(
                        api = api,
                        onOpenEvent = { nav.navigate(Route.Event(it)) },
                    )
                } else {
                    DashboardPane(
                        nav = nav,
                        api = api,
                        recorderIdle = recorderIdle,
                        selection = selection,
                        inListPane = false,
                    )
                }
            }

            pageComposable<Route.Event> { entry ->
                val route = entry.toRoute<Route.Event>()
                OwnerScope(route.student, route.sample) { owner, api ->
                val heartRate = LocalHeartRate.current
                val model = rememberScreenModel { scope, _ ->
                    EventModel(scope, api, route.id, onSessionDeleted = heartRate::sessionDeleted)
                }
                // Coach comments (NS-52): their own model, keyed apart from the
                // event's in this entry's store, with its drafts in the entry's
                // saved state.
                val comments = rememberScreenModel(key = "comments") { scope, handle ->
                    CommentsModel(scope, api, owner, route.id, handle)
                }
                EventScreen(
                    model = model,
                    comments = comments.takeIf { owner != LogbookOwner.Sample },
                    onCommentsGone = onStudentGone,
                    studentName = (owner as? LogbookOwner.Student)?.name,
                    checklistTemplate = checklistTemplate,
                    onEdit = { nav.navigate(Route.EventForm(editId = it)) },
                    onOpenTrack = { nav.navigate(Route.Track(it, student = route.student, sample = route.sample)) },
                    onRecord = { nav.navigate(Route.Record(eventId = it)) },
                    // Not gated: importing is free (NS-32). What a free account
                    // gets out of a clip is the lap times, the racing line and the
                    // car metrics — the per-lap channels the same import writes are
                    // withheld by the server on the way back out, not by a paywall
                    // on the way in.
                    onImport = { id -> nav.navigate(Route.Import(eventId = id)) },
                    onDeleted = { nav.popBackStack() },
                    // Always: the recorder is built into this app, unlike the web
                    // build where `platform.bgLocation` is null and it is hidden.
                    recorderAvailable = true,
                    // The Pro half of the channel panel (#264): the server already
                    // stripped what a free account may not see, and this decides
                    // whether the panel draws its derived views and its upsell.
                    // In a student's logbook (NS-38) the **student's** tier, not the
                    // viewer's: a free coach of a Pro student reads the full panel.
                    canViewChannels = Entitlement.canViewChannels(owner.entitlement(entitlement)),
                    onSubscribe = onRequirePro,
                    // Every lap is a door (#268), and the session's overlay is a
                    // destination of its own below expanded width.
                    onOpenLap = { sessionId, lapId ->
                        nav.navigate(Route.Lap(route.id, sessionId, lapId, route.student, route.sample))
                    },
                    onCompareLaps = { sessionId ->
                        nav.navigate(Route.SessionCompare(route.id, sessionId, null, route.student, route.sample))
                    },
                    // The racing line on a real map (NS-53) — a coach's view too.
                    // Not in the sample (NS-64), whose circuit is nowhere.
                    onOpenMap = if (route.sample) {
                        null
                    } else {
                        { sessionId: Int -> nav.navigate(Route.TrackMap.session(route.id, sessionId, route.student)) }
                    },
                    readOnly = owner.readOnly,
                    // The setup notebook (NS-40): the owner's own tier — it is
                    // never shared with a coach, so a read-only page has none.
                    canUseSetups = !owner.readOnly && Entitlement.canUseSetups(entitlement),
                    aiCoach = aiCoachFor(owner),
                    offline = offline,
                    onOpenCar = { id -> nav.navigate(Route.Vehicle(id)) },
                    onOpenSetup = { day, startFrom ->
                        nav.navigate(
                            Route.SetupForm(
                                route.id,
                                day,
                                startFrom?.let { SetupFormJson.encodeToString(SetupSheet.serializer(), it) },
                            ),
                        )
                    },
                )
                }
            }

            // One day's setup sheet (NS-40), a destination rather than a dialog.
            // The units are read once, at construction: the draft holds typed text.
            pageComposable<Route.SetupForm> { entry ->
                val route = entry.toRoute<Route.SetupForm>()
                val units = LocalUnitSystem.current
                val model = rememberScreenModel { scope, handle ->
                    SetupFormModel(
                        scope = scope,
                        api = api,
                        eventId = route.eventId,
                        day = route.day,
                        startFrom = route.startFrom?.let {
                            runCatching { SetupFormJson.decodeFromString(SetupSheet.serializer(), it) }.getOrNull()
                        },
                        units = units,
                        saved = handle,
                    )
                }
                SetupFormScreen(model = model, onDone = { nav.popBackStack() })
            }

            pageComposable<Route.Lap> { entry ->
                val route = entry.toRoute<Route.Lap>()
                OwnerScope(route.student, route.sample) { owner, api ->
                // Its own model over the same event: the read comes through the
                // offline cache the page already warmed, so this costs no request.
                val model = rememberScreenModel { scope, _ -> EventModel(scope, api, route.eventId) }
                val comments = rememberScreenModel(key = "comments") { scope, handle ->
                    CommentsModel(scope, api, owner, route.eventId, handle)
                }
                LapDetailScreen(
                    model = model,
                    comments = comments.takeIf { owner != LogbookOwner.Sample },
                    onCommentsGone = onStudentGone,
                    studentName = (owner as? LogbookOwner.Student)?.name,
                    sessionId = route.sessionId,
                    lapId = route.lapId,
                    canViewChannels = Entitlement.canViewChannels(owner.entitlement(entitlement)),
                    onCompare = {
                        nav.navigate(
                            Route.SessionCompare(route.eventId, route.sessionId, route.lapId, route.student, route.sample),
                        )
                    },
                    // The importer for this lap's own event (#342) — not for a coach.
                    onImport = if (owner.readOnly) null else { { nav.navigate(Route.Import(eventId = route.eventId)) } },
                    onSubscribe = onRequirePro,
                    // The best-lap video (NS-45), read through this owner's client
                    // and gated by their tier.
                    videoApi = api,
                    owner = owner,
                    viewer = entitlement,
                    // The stage's lap stepper (NS-51) replaces this destination,
                    // so Back still returns to the event; the place on track
                    // crosses through the handoff.
                    onOpenMap = if (route.sample) {
                        null
                    } else {
                        { nav.navigate(Route.TrackMap.session(route.eventId, route.sessionId, route.student)) }
                    },
                    // The upload form (NS-46); the panel draws nothing for a coach.
                    onYouTubeUpload = { clipId -> nav.navigate(Route.YouTubeUpload(clipId)) },
                    onStepLap = { lapId, k ->
                        k?.let { StageHandoff.put(lapId, it) }
                        nav.navigate(Route.Lap(route.eventId, route.sessionId, lapId, route.student, route.sample)) {
                            popUpTo<Route.Lap> { inclusive = true }
                        }
                    },
                )
                }
            }

            // Upload a best-lap video to YouTube (NS-46): a destination rather
            // than a dialog, its fields in the entry's saved state. What was
            // last sent for this clip is read once, at construction.
            pageComposable<Route.YouTubeUpload> { entry ->
                val route = entry.toRoute<Route.YouTubeUpload>()
                val youtube = LocalYouTube.current
                val model = rememberScreenModel { scope, handle ->
                    YouTubeUploadModel(
                        scope = scope,
                        api = api,
                        clipId = route.clipId,
                        lastSent = youtube.lastSent(route.clipId),
                        saved = handle,
                    )
                }
                YouTubeUploadScreen(model = model, onDone = { nav.popBackStack() })
            }

            pageComposable<Route.SessionCompare> { entry ->
                val route = entry.toRoute<Route.SessionCompare>()
                OwnerScope(route.student, route.sample) { owner, api ->
                val model = rememberScreenModel { scope, _ -> EventModel(scope, api, route.eventId) }
                val comments = rememberScreenModel(key = "comments") { scope, handle ->
                    CommentsModel(scope, api, owner, route.eventId, handle)
                }
                SessionCompareScreen(
                    model = model,
                    comments = comments.takeIf { owner != LogbookOwner.Sample },
                    sessionId = route.sessionId,
                    lapId = route.lapId,
                    canViewChannels = Entitlement.canViewChannels(owner.entitlement(entitlement)),
                    onSubscribe = onRequirePro,
                    videoApi = api,
                    owner = owner,
                    viewer = entitlement,
                )
                }
            }

            pageComposable<Route.EventForm> { entry ->
                val route = entry.toRoute<Route.EventForm>()
                // The form's own destination, so saving can pop exactly it and
                // nothing else — the screen underneath might be the dashboard, an
                // event, or a track page.
                val formDestination = entry.destination.id
                // The system the temperature is typed in. Read once, at construction:
                // the draft holds the *typed* number, and a model that changed its
                // mind about what that number meant would move the driver's entry.
                val units = LocalUnitSystem.current
                val model = rememberScreenModel { scope, handle ->
                    EventFormModel(
                        scope = scope,
                        api = api,
                        editId = route.editId,
                        presetTrack = route.presetTrack,
                        presetCar = route.presetCar,
                        units = units,
                        saved = handle,
                    )
                }
                // Drafts handed back by a review begun from this form's "Import
                // video…": taken the moment the form is back on screen.
                LaunchedEffect(stagedImports) {
                    if (stagedImports.isNotEmpty() && route.editId == null) {
                        model.stage(stagedImports, stagedSpan())
                        onConsumeStagedImports()
                    }
                }
                EventFormScreen(
                    model = model,
                    onImport = { nav.navigate(Route.Import(forNewEvent = true)) },
                    onSaved = { id ->
                        // A new event opens; an edit returns to the event that was
                        // already underneath. Either way the form itself is gone
                        // from the back stack — going "back" into a saved form is
                        // an invitation to save it twice.
                        if (route.editId == null) {
                            onEventCreated(id, model.postedStaged, model.postedStagedIds)
                            nav.navigate(Route.Event(id)) {
                                popUpTo(formDestination) { inclusive = true }
                            }
                        } else {
                            nav.popBackStack()
                        }
                    },
                    onCancel = { nav.popBackStack() },
                )
            }

            pageComposable<Route.Track> { entry ->
                val route = entry.toRoute<Route.Track>()
                OwnerScope(route.student, route.sample) { owner, api ->
                val model = rememberScreenModel { scope, saved -> TrackModel(scope, api, route.id, saved) }
                // At expanded width the two-lap compare opens **beside** the page
                // rather than as its own destination (NS-34 ticket 3). Same
                // `CompareLapsScreen`, same `Route.CompareLaps` — which a deep link
                // can still land on — only the container changes.
                //
                // The width is `sideColumnWidth`'s, and so is the decision to split
                // at all: the event page's numbers, because it is the same kind of
                // content — two laps of channel traces need the width a track map
                // and its charts need. Measured against the column this page is
                // actually in and **never the window's class**, which is the whole
                // subject of `sideColumnWidth`: a tablet in portrait is an expanded
                // *window* whose detail pane has about 627dp to give, and two
                // columns do not go into that. Reading the class here gave the
                // compare its 380dp floor and left the track page ~230dp.
                //
                // This page lives in the graph rather than in `TrackScreen`, which
                // is how it was missed when the event and vehicle pages took the
                // same fix.
                val compareWidth = LocalLayoutMetrics.current.sideColumnWidth(0.46f, 380.dp, 620.dp)
                val sideBySide = compareWidth != null
                var comparing by rememberSaveable { mutableStateOf(false) }
                // The two laps a Corners row asked for (NS-59), as lap ids; -1
                // is the ordinary door, which opens on the default picks.
                var compareLapA by rememberSaveable { mutableStateOf(-1) }
                var compareLapB by rememberSaveable { mutableStateOf(-1) }
                val page = @Composable {
                    TrackScreen(
                        model = model,
                        onOpenEvent = { nav.navigate(Route.Event(it, student = route.student, sample = route.sample)) },
                        onAddEvent = { name -> nav.navigate(Route.EventForm(presetTrack = name)) },
                        onCompareLaps = {
                            compareLapA = -1
                            compareLapB = -1
                            if (sideBySide) {
                                comparing = true
                            } else {
                                nav.navigate(Route.CompareLaps(route.id, route.student, sample = route.sample))
                            }
                        },
                        // Corner trends (NS-59): the owner's own tier, and never
                        // for a coach. *Compare these laps* takes the door above
                        // — beside the page when it has the room, a destination
                        // when it has not — with the row's two laps picked.
                        canViewCornerTrends = !owner.readOnly && Entitlement.canViewCornerTrends(entitlement),
                        onSubscribe = onRequirePro,
                        onCompareCornerLaps = { lapA, lapB ->
                            if (sideBySide) {
                                compareLapA = lapA
                                compareLapB = lapB
                                comparing = true
                            } else {
                                nav.navigate(Route.CompareLaps(route.id, route.student, lapA = lapA, lapB = lapB))
                            }
                        },
                        // A destination rather than a column, at every width: other
                        // drivers' laps are a place you go and come back from, not a
                        // second reading of this page's own.
                        onLeaderboard = { nav.navigate(Route.Leaderboard(route.id)) },
                        onShare = share,
                        serverUrl = serverUrl,
                        readOnly = owner.readOnly,
                        // Costs are never shared with a coach (NS-38), so only
                        // the owner's own tier decides the roll-up.
                        canViewSpend = !owner.readOnly && Entitlement.canViewSpend(entitlement),
                    )
                }
                if (compareWidth != null && comparing) {
                    Row(Modifier.fillMaxSize()) {
                        PaneWidth(Modifier.weight(1f)) { page() }
                        VerticalDivider()
                        PaneWidth(Modifier.width(compareWidth)) {
                            // Keyed by the pair, so a second row's laps get a
                            // model of their own rather than the first row's picks.
                            val presetA = compareLapA.takeIf { it >= 0 }
                            val presetB = compareLapB.takeIf { it >= 0 }
                            val compare = rememberScreenModel(
                                key = if (presetA != null && presetB != null) {
                                    "compare-${route.id}-$presetA-$presetB"
                                } else {
                                    "compare-${route.id}"
                                },
                            ) { scope, _ ->
                                CompareLapsModel(scope, api, route.id, presetA, presetB)
                            }
                            // A destination has a back gesture and a column has
                            // nothing, so the column needs a way out of its own.
                            // `key`: the screen loads its model once per
                            // composition, and another row's pair is another model.
                            key(compare) {
                            CompareLapsScreen(
                                model = compare,
                                videoApi = api,
                                canPlayVideo = Entitlement.canSaveLapVideo(owner.entitlement(entitlement)),
                                onClose = { comparing = false },
                                readOnly = owner.readOnly,
                                aiCoach = aiCoachFor(owner, key = "ai-coach-compare"),
                                offline = offline,
                                onNavigate = if (owner.readOnly) {
                                    null
                                } else {
                                    { next: Route ->
                                        comparing = false
                                        nav.navigate(next)
                                    }
                                },
                            )
                            }
                        }
                    }
                } else {
                    page()
                }
                }
            }

            pageComposable<Route.CompareLaps> { entry ->
                val route = entry.toRoute<Route.CompareLaps>()
                OwnerScope(route.student, route.sample) { owner, api ->
                    val model = rememberScreenModel { scope, _ ->
                        CompareLapsModel(scope, api, route.trackId, route.lapA, route.lapB)
                    }
                    CompareLapsScreen(
                        model = model,
                        onNavigate = if (owner.readOnly) null else { { next: Route -> nav.navigate(next) } },
                        videoApi = api,
                        canPlayVideo = Entitlement.canSaveLapVideo(owner.entitlement(entitlement)),
                        readOnly = owner.readOnly,
                        aiCoach = aiCoachFor(owner),
                        offline = offline,
                    )
                }
            }

            pageComposable<Route.Leaderboard> { entry ->
                val route = entry.toRoute<Route.Leaderboard>()
                val model = rememberScreenModel { scope, _ -> LeaderboardModel(scope, api, route.trackId) }
                LeaderboardScreen(
                    model = model,
                    onOpenLap = { nav.navigate(Route.LeaderboardLap(route.trackId, it)) },
                )
            }

            pageComposable<Route.LeaderboardLap> { entry ->
                val route = entry.toRoute<Route.LeaderboardLap>()
                val model = rememberScreenModel { scope, _ ->
                    LeaderboardLapModel(scope, api, route.trackId, route.lapId)
                }
                LeaderboardLapScreen(
                    model = model,
                    canViewChannels = Entitlement.canViewChannels(entitlement),
                    onSubscribe = onRequirePro,
                    onNavigate = { next: Route -> nav.navigate(next) },
                    videoApi = api,
                    canPlayVideo = Entitlement.canSaveLapVideo(entitlement),
                )
            }

            pageComposable<Route.Settings> {
                val model = rememberScreenModel { scope, _ -> SettingsModel(scope, api, auth, unitsStore) }
                val aiSettings = rememberScreenModel(key = "ai-coach") { scope, _ -> AICoachSettingsState(scope, api, aiKeys) }
                SettingsScreen(
                    model = model,
                    checklistTemplate = checklistTemplate,
                    hasCustomChecklistTemplate = hasCustomChecklistTemplate,
                    themeChoice = themeChoice,
                    onThemeChange = onThemeChange,
                    serverUrl = serverUrl,
                    onOpenLink = openLink,
                    onShare = share,
                    onSignOut = onSignOut,
                    entitlement = entitlement ?: Entitlement.FREE,
                    onSubscribe = onRequirePro,
                    onOpenCoaching = { nav.navigate(Route.Coaching) },
                    onOpenTrackDaysGuide = { nav.navigate(Route.TrackDaysGuide) },
                    onOpenSample = { nav.navigate(Route.Sample) },
                    aiCoach = aiSettings,
                    // Debug builds on a dev host: the server's scripted AI
                    // provider, which it answers only there (NS-58).
                    offerFakeAICoach = BuildConfig.DEBUG && isDevServer(serverUrl),
                )
            }

            pageComposable<Route.TrackDaysGuide> {
                TrackDaysGuideScreen()
            }

            pageComposable<Route.SpreadsheetHelp> {
                SpreadsheetHelpScreen()
            }

            // ---- The sample logbook (NS-64) ------------------------------------
            // Its front page and its car; the rest are the owner's own pages,
            // reached with `sample` set.

            pageComposable<Route.Sample> {
                OwnerScope(student = null, sample = true) { _, api ->
                    val model = rememberScreenModel { scope, _ -> SampleHomeModel(scope, api) }
                    SampleHomeScreen(
                        model = model,
                        onOpenEvent = { nav.navigate(Route.Event(it, sample = true)) },
                        onOpenTrack = { nav.navigate(Route.Track(it, sample = true)) },
                        onOpenVehicle = { nav.navigate(Route.SampleVehicle(it)) },
                        onOpenCompare = { eventId, sessionId ->
                            nav.navigate(Route.SessionCompare(eventId, sessionId, sample = true))
                        },
                    )
                }
            }

            pageComposable<Route.SampleVehicle> { entry ->
                val route = entry.toRoute<Route.SampleVehicle>()
                OwnerScope(student = null, sample = true) { _, api ->
                    val model = rememberScreenModel { scope, _ -> VehicleModel(scope, api, route.vehicleId) }
                    VehicleScreen(
                        model = model,
                        onOpenEvent = { nav.navigate(Route.Event(it, sample = true)) },
                        onOpenTrack = { nav.navigate(Route.Track(it, sample = true)) },
                    )
                }
            }

            // ---- Share with a coach (NS-38) -----------------------------------

            pageComposable<Route.Coaching> {
                val model = rememberScreenModel { scope, _ -> CoachingModel(scope, api) }
                CoachingScreen(
                    model = model,
                    entitlement = entitlement,
                    onOpenStudent = { nav.navigate(Route.Student(it)) },
                    onEditProfile = { nav.navigate(Route.Profile) },
                    onShare = share,
                    onRequirePro = onRequirePro,
                    onOpenComment = { nav.navigate(Route.Event(it.eventId, student = it.studentId)) },
                )
            }

            pageComposable<Route.Profile> {
                val model = rememberScreenModel { scope, handle -> ProfileFormModel(scope, api, handle) }
                ProfileFormScreen(model = model, onSaved = { nav.popBackStack() })
            }

            pageComposable<Route.CoachInvite> { entry ->
                val route = entry.toRoute<Route.CoachInvite>()
                val self = entry.destination.id
                val model = rememberScreenModel { scope, _ -> CoachInviteModel(scope, api, route.token) }
                // Leaving takes the invite off the stack with it: going back into a
                // burned (or declined) link is an invitation to try it twice.
                val leaveFor: (Route) -> Unit = { next ->
                    nav.navigate(next) { popUpTo(self) { inclusive = true } }
                }
                CoachInviteScreen(
                    model = model,
                    onAccepted = { leaveFor(Route.Student(it)) },
                    onOpenStudent = { leaveFor(Route.Student(it)) },
                    onDone = { if (!nav.popBackStack()) nav.show(Route.Dashboard) },
                )
            }

            // A student's logbook, read by their coach: a pushed destination on
            // the Events tab, never a third tab. The pages under it are the
            // owner's own, above, reached with `student` set.
            pageComposable<Route.Student> { entry ->
                val route = entry.toRoute<Route.Student>()
                OwnerScope(route.id) { _, api ->
                    val model = rememberScreenModel { scope, _ -> StudentHomeModel(scope, api) }
                    StudentHomeScreen(
                        model = model,
                        profile = rememberStudentProfile(root, route.id),
                        onOpenEvent = { nav.navigate(Route.Event(it, student = route.id)) },
                        onOpenTrack = { nav.navigate(Route.Track(it, student = route.id)) },
                        onOpenVehicle = { nav.navigate(Route.StudentVehicle(route.id, it)) },
                    )
                }
            }

            pageComposable<Route.StudentVehicle> { entry ->
                val route = entry.toRoute<Route.StudentVehicle>()
                OwnerScope(route.studentId) { _, api ->
                    val model = rememberScreenModel { scope, _ -> VehicleModel(scope, api, route.vehicleId) }
                    VehicleScreen(
                        model = model,
                        onOpenEvent = { nav.navigate(Route.Event(it, student = route.studentId)) },
                        onOpenTrack = { nav.navigate(Route.Track(it, student = route.studentId)) },
                    )
                }
            }

            // Plain `composable`, not `pageComposable`: the story is full-window at
            // every width, and the scaffold drops to one pane for it.
            // The racing line on a real map (NS-53). A plain `composable`, as the
            // recorder's is: the map wants the whole pane, not a capped column.
            composable<Route.TrackMap> { entry ->
                val route = entry.toRoute<Route.TrackMap>()
                OwnerScope(route.student) { _, api ->
                    val model = rememberScreenModel { scope, _ -> TrackMapModel(scope, api, route.source) }
                    TrackMapScreen(model = model, onBack = { nav.popBackStack() })
                }
            }

            composable<Route.Wrapped> { entry ->
                val route = entry.toRoute<Route.Wrapped>()
                val model = rememberScreenModel { scope, _ -> WrappedModel(scope, api, route.year) }
                WrappedScreen(
                    model = model,
                    shareUrlFor = { year ->
                        shareSlug?.takeIf { it.isNotBlank() }?.let { "${serverUrl.trimEnd('/')}/share/$it/wrapped/$year" }
                    },
                    onClose = { nav.popBackStack() },
                    onSubscribe = onRequirePro,
                    sendPreview = { data, units -> WrappedPreview.send(context, api, data, units, shareSlug) },
                )
            }

            composable<Route.Record> { entry ->
                val route = entry.toRoute<Route.Record>()

                // Which event this recording actually belongs to. A *running*
                // recording carries its own attachment and outranks the route,
                // because it may have been started somewhere the route knows
                // nothing about — the notification, or the banner, both of which
                // navigate here as `Route.Record()` with no id at all. Reading the
                // route in that case is how the screen ends up describing an
                // attachment that isn't the one in effect.
                val targetId = recorderState.eventId?.toIntOrNull() ?: route.eventId

                // The name is a lookup rather than something the route carries, for
                // the same reason: the id in effect isn't always the id we were
                // navigated with. `events()` is the offline layer's cached list the
                // dashboard already warmed, so this is normally free, and null —
                // offline with a cold cache — degrades to naming no track rather
                // than to claiming there is no event.
                val eventLabel by produceState<String?>(null, targetId) {
                    value = targetId?.let { id ->
                        runCatching { api.events().firstOrNull { it.id == id }?.trackName }.getOrNull()
                    }
                }

                RecordScreen(
                    state = recorderState,
                    isAttached = targetId != null,
                    eventLabel = eventLabel,
                    // The recorder's gate is at *start* (NS-32 rule 5): a free account
                    // with the gates on sees the paywall here instead of a disabled
                    // button, and a cached Pro proceeds offline. Stop is never gated.
                    onStart = {
                        if (Entitlement.recordGate(entitlement) == Entitlement.Gate.PAYWALL) {
                            onRequirePro()
                        } else {
                            onStartRecording(route.eventId)
                        }
                    },
                    onStop = onStopRecording,
                )
            }

            composable<Route.Import> { entry ->
                val route = entry.toRoute<Route.Import>()
                val resolver = context.applicationContext.contentResolver
                val model = rememberScreenModel { scope, _ -> ImportModel(scope, resolver) }
                ImportScreen(
                    model = model,
                    incoming = incomingImport,
                    onConsumedIncoming = onConsumedIncomingImport,
                    onParsed = { clips -> onImportParsed(route, clips) },
                )
            }

            pageComposable<Route.Shared> { entry ->
                val route = entry.toRoute<Route.Shared>()
                val model = rememberScreenModel { scope, _ -> SharedLogbookModel(scope, api, route.slug) }
                SharedLogbookScreen(model = model)
            }

            // One shared event or session (NS-48), lap or comparison (NS-56):
            // read through its link, never through the viewer's logbook — the
            // root client, unscoped. A comparison is its own shape and screen.
            pageComposable<Route.SharedItem> { entry ->
                val route = entry.toRoute<Route.SharedItem>()
                if (route.itemKind == ItemShareKind.COMPARE) {
                    val model = rememberScreenModel(key = "shared-compare") { scope, _ ->
                        SharedCompareModel(scope, api, route.token)
                    }
                    SharedCompareScreen(model = model)
                } else {
                    val model = rememberScreenModel { scope, _ ->
                        SharedItemModel(scope, api, route.itemKind, route.token)
                    }
                    SharedItemScreen(model = model, api = api)
                }
            }
        }

        navigation<GarageGraph>(startDestination = Route.Garage) {

            pageComposable<Route.Garage> {
                if (garageAsDetailPlaceholder) {
                    // At expanded width the garage list is the pane beside this, so
                    // its root draws "Pick a car" rather than the list twice (NS-34).
                    GarageDetailPlaceholder(api = api)
                } else {
                    GaragePane(nav = nav, api = api, selection = null, inListPane = false, onRequirePro = onRequirePro)
                }
            }

            pageComposable<Route.Vehicle> { entry ->
                val route = entry.toRoute<Route.Vehicle>()
                val model = rememberScreenModel { scope, _ -> VehicleModel(scope, api, route.id) }
                VehicleScreen(
                    model = model,
                    onRequirePro = onRequirePro,
                    // The logbook's rows live in the Events tab: an arrival there.
                    onOpenEvent = { nav.go(Route.Event(it)) },
                    onOpenTrack = { nav.go(Route.Track(it)) },
                    // A new event lives in the Events tab too.
                    onAddEvent = { car -> nav.go(Route.EventForm(presetCar = car)) },
                    onDeleted = { nav.popBackStack(Route.Garage, inclusive = false) },
                    // The car's setup (NS-61): a destination in this graph, never a dialog.
                    onOpenSetup = { date -> nav.navigate(Route.VehicleSetup(route.id, date)) },
                )
            }

            // One entry of the car's dated setup. The units are read once, at
            // construction: the draft holds typed text.
            pageComposable<Route.VehicleSetup> { entry ->
                val route = entry.toRoute<Route.VehicleSetup>()
                val units = LocalUnitSystem.current
                val model = rememberScreenModel { scope, handle ->
                    VehicleSetupFormModel(
                        scope = scope,
                        api = api,
                        vehicleId = route.vehicleId,
                        date = route.date,
                        units = units,
                        saved = handle,
                    )
                }
                VehicleSetupFormScreen(model = model, onDone = { nav.popBackStack() })
            }
        }
    }
}

/**
 * A logbook destination, with its content column capped and centred (NS-34).
 *
 * Identical to `composable<T>` except for the [PageColumn] around the screen, so
 * that "this page is read as a column" is one word at the destination rather
 * than a wrapper indented into every screen. Below the cap it is a no-op, which
 * is why a phone renders exactly as it did.
 *
 * The two destinations that deliberately keep `composable<T>` are **Record** and
 * **Import**: the record screen is a phone-in-a-mount layout and stays
 * full-window at every width (NS-34 explicitly gives it no width work), and the
 * importer is a chooser that hands straight over to the review overlay, which is
 * modal over the whole window.
 */
private inline fun <reified T : Any> NavGraphBuilder.pageComposable(
    noinline content: @Composable (NavBackStackEntry) -> Unit,
) = composable<T> { entry -> PageColumn { content(entry) } }

/**
 * Follows a row created offline to its real id once the queue has flushed.
 *
 * An offline create hands back a negative temp id (NS-22) and the screen
 * navigates straight to it. When the write reaches the server that id stops
 * existing — so the destination is replaced rather than left to 404 on its next
 * refresh, and the back stack entry underneath goes with it, since going back to
 * a screen that can no longer load is the same bug one gesture later.
 */
@Composable
private fun FollowTempIds(nav: NavHostController, api: ApiClient) {
    val sync by api.syncStatus.collectAsState()
    val entry by nav.currentBackStackEntryAsState()

    LaunchedEffect(sync.pending, entry) {
        if (sync.pending != 0) return@LaunchedEffect
        val current = entry ?: return@LaunchedEffect
        val route = current.routeOrNull() ?: return@LaunchedEffect
        val from = route.tempId() ?: return@LaunchedEffect
        val to = api.resolveTempId(from) ?: return@LaunchedEffect
        nav.navigate(route.remapTempId(from, to)) {
            popUpTo(current.destination.id) { inclusive = true }
        }
    }
}

/**
 * The route a back stack entry is showing, for the two things that need to know
 * — temp-id remapping and the "am I at the root" back rule.
 *
 * Only the id-carrying destinations are recognised, because they are the only
 * ones either caller acts on.
 */
private fun NavBackStackEntry.routeOrNull(): Route? = when {
    destination.hasRoute(Route.Event::class) -> toRoute<Route.Event>()
    destination.hasRoute(Route.EventForm::class) -> toRoute<Route.EventForm>()
    destination.hasRoute(Route.SetupForm::class) -> toRoute<Route.SetupForm>()
    destination.hasRoute(Route.Record::class) -> toRoute<Route.Record>()
    destination.hasRoute(Route.Import::class) -> toRoute<Route.Import>()
    destination.hasRoute(Route.Lap::class) -> toRoute<Route.Lap>()
    destination.hasRoute(Route.SessionCompare::class) -> toRoute<Route.SessionCompare>()
    destination.hasRoute(Route.TrackMap::class) -> toRoute<Route.TrackMap>()
    else -> null
}

/**
 * The temp id this route is parked on, if any — the first of them for a route
 * carrying several; the effect above re-runs on the next flush for the rest.
 */
private fun Route.tempId(): Int? {
    val ids = when (this) {
        is Route.Event -> listOf(id)
        is Route.EventForm -> listOfNotNull(editId)
        is Route.SetupForm -> listOf(eventId)
        is Route.Record -> listOfNotNull(eventId)
        is Route.Import -> listOfNotNull(eventId)
        is Route.Lap -> listOf(eventId, sessionId, lapId)
        is Route.SessionCompare -> listOfNotNull(eventId, sessionId, lapId)
        is Route.TrackMap -> listOfNotNull(eventId, sessionId)
        else -> emptyList()
    }
    return ids.firstOrNull { OfflineStore.isTemp(it) }
}

/** How a sheet rides a [Route.SetupForm] argument: nulls left out, unknown keys ignored. */
private val SetupFormJson = Json { explicitNulls = false; ignoreUnknownKeys = true }
