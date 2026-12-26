package app.trackevolution

import app.trackevolution.ai.LocalAICoachKeys

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.core.content.IntentCompat
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import app.trackevolution.auth.AuthController
import app.trackevolution.auth.AuthProvidersStore
import app.trackevolution.auth.AuthState
import app.trackevolution.auth.CustomTabs
import app.trackevolution.youtube.LocalYouTube
import app.trackevolution.youtube.YouTubeController
import app.trackevolution.auth.units
import app.trackevolution.auth.ServerPreference
import app.trackevolution.auth.ServerOverride
import app.trackevolution.analytics.AppAnalytics
import app.trackevolution.auth.SignInScreen
import app.trackevolution.core.DeepLink
import app.trackevolution.core.api.ApiClient
import app.trackevolution.data.AppServices
import app.trackevolution.navigation.PendingInvite
import app.trackevolution.navigation.SIGN_IN_ANALYTICS_PATH
import app.trackevolution.navigation.Router
import app.trackevolution.recording.Haptics
import app.trackevolution.recording.Recorder
import app.trackevolution.recording.RecorderPermissions
import app.trackevolution.clips.LocalClipStatus
import app.trackevolution.push.CommentNotifications
import app.trackevolution.heartrate.HealthSource
import app.trackevolution.heartrate.LocalHeartRate
import app.trackevolution.push.LocalCommentPush
import app.trackevolution.recording.RecordingFlow
import app.trackevolution.navigation.rememberScreenModel
import app.trackevolution.recording.RecordingService
import app.trackevolution.ui.ProvideFoldGeometry
import app.trackevolution.ui.ProvideLayoutMetrics
import app.trackevolution.ui.LocalUnitSystem
import app.trackevolution.ui.theme.ThemeChoice
import app.trackevolution.ui.theme.ThemePreference
import app.trackevolution.ui.theme.TrackTheme

/**
 * The single activity the app runs in (spec: NS-02).
 *
 * It now owns the theme and the sign-in flow. The logbook screens arrive with
 * NS-26 and the recorder UI with NS-18, so what sits behind sign-in is still a
 * placeholder — but everything under it is real.
 *
 * `launchMode="singleTask"` in the manifest is load-bearing for auth: returning
 * from the browser has to resume *this* task and arrive at [onNewIntent], rather
 * than stacking a second activity that knows nothing about the flow in progress.
 */
class MainActivity : ComponentActivity() {

    private lateinit var api: ApiClient
    private lateinit var auth: AuthController

    /**
     * Where a link waits until there is a graph and a session to send it to. A
     * cold start hands the intent over long before either exists, and dropping
     * it would make a tapped share link open a blank app.
     */
    private val router = Router()

    /**
     * A coaching invite link (NS-38), held until there is a session — persisted,
     * because the sign-in it waits for leaves the process for a browser.
     */
    private lateinit var pendingInvite: PendingInvite

    /**
     * Publishing to YouTube (NS-46): the account's connection off the auth
     * state, and the connect step — a Custom Tab, which has to be opened from
     * this Activity. Activity-scoped like [auth], which it reads.
     */
    private lateinit var youtube: YouTubeController

    /**
     * Set when the app was opened by tapping the recording notification, which
     * must land on the recording rather than the dashboard.
     */
    private var openRecorder by mutableStateOf(false)

    /**
     * Videos shared into the app ("Send to Track Evolution" from Files, Photos or
     * the camera app), parked until the signed-in graph can open the import
     * chooser on them. The read grant travels with this task, which is why the
     * activity is `singleTask` and the URIs are read from here rather than
     * persisted.
     */
    private var incomingImport by mutableStateOf<List<Uri>?>(null)

    /**
     * Fine location and notifications, asked for at the moment the user asks to
     * record — in context, not at launch. Background ("allow all the time")
     * location is never asked for and is not declared in a release build: the
     * recording starts from here, visible, and its foreground service keeps
     * the fixes coming on "while using the app".
     */
    private val requestRecordingPermissions =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
            startRecordingIfAllowed()
        }

    /**
     * The event the pending start belongs to, held across the permission prompt
     * — the result callback has no arguments of its own, and a recording that
     * lost its event on the way through a system dialog would land unattached.
     */
    private var recordingEventId: Int? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        // Must precede super.onCreate: it swaps the splash theme out for the
        // real one, so the app never flashes the splash background as a window.
        installSplashScreen()
        super.onCreate(savedInstanceState)

        // Process-wide, not activity-scoped: the offline store behind this
        // client keeps the queue's pending count and flush lock in memory, and
        // the replay worker has to share them. See AppServices.
        val services = AppServices.get(this)
        val store = services.authStore
        val serverPreference = ServerPreference(this)
        api = services.api
        auth = AuthController(
            scope = lifecycleScope,
            api = api,
            store = store,
            providersStore = AuthProvidersStore(this),
            serverPreference = serverPreference,
        )
        auth.start()
        // Billing follows the session (NS-32 phase C). Each time the app becomes
        // signed in — at launch on a stored token, or after the browser hop — the
        // once-per-install legacy claim runs and any purchase held while signed
        // out is posted. Thirty-day sessions mean this cannot hang off the code
        // exchange: an already-signed-in user never passes through it again.
        lifecycleScope.launch {
            auth.state.map { it is AuthState.SignedIn }.distinctUntilChanged().filter { it }
                .collect {
                    services.billing.onSignedIn()
                    // Coach-comment notifications (NS-54): a device is keyed on
                    // the session, so every new session registers again — and
                    // sign-out needs nothing, since the session's row goes with it.
                    services.push.onSignedIn()
                }
        }
        // Every billing answer carries the fresh entitlement; it lands on the auth
        // state so the gates, Settings and the paywall read one value.
        lifecycleScope.launch {
            services.billing.entitlement.filterNotNull().collect(auth::setEntitlement)
        }
        // Heart rate (NS-63) follows the account: its switch and its tier come off
        // the auth state, and a switch changed in Settings goes back onto it. A
        // session that is over takes what was waiting with it; being signed out
        // for want of a connection does not.
        lifecycleScope.launch {
            auth.state.collect { state ->
                val account = state as? AuthState.SignedIn
                services.heart.accountIs(account?.user, account?.entitlement)
                if (state is AuthState.SignedOut && !store.isSignedIn) services.heart.clear()
            }
        }
        lifecycleScope.launch {
            services.heart.state.map { it.on }.distinctUntilChanged().filterNotNull().collect(auth::heartRateIs)
        }
        youtube = YouTubeController(
            api = api,
            account = auth.state
                .map { (it as? AuthState.SignedIn)?.user?.youtube }
                .stateIn(lifecycleScope, SharingStarted.Eagerly, null),
            refreshMe = auth::refreshUser,
            openBrowser = { url -> CustomTabs.open(this, url) },
        )
        // A recording a previous launch never finished is offered back rather
        // than left on disk unmentioned.
        Recorder.recoverPending(this)
        pendingInvite = PendingInvite(this)
        // Cold start: the launching intent is delivered here, not to onNewIntent.
        handleIntent(intent)

        setContent {
            // Retained across configuration changes, which is the whole point.
            //
            // It used to be built in `onCreate` against `lifecycleScope`, and the
            // review state went with the activity: folding a device, rotating one,
            // or changing the font scale destroys the activity, and the next one
            // started a fresh `RecordingFlow` with an empty `ReviewUiState`. The
            // picked start/finish line, the edited session labels, the notes and
            // the include flags were all gone — while `SignedInScaffold`'s
            // `reviewing` flag is `rememberSaveable` and came *back*, so the review
            // reopened with nothing in it. NS-34 ticket 4 is what looked for this;
            // the spec had assumed it already survived.
            //
            // A `ViewModel` is the right lifetime: longer than the activity, shorter
            // than the process. `viewModelScope` is cancelled when the flow is
            // actually finished with, rather than at every recreation.
            val recordingFlow = rememberScreenModel { scope, _ ->
                RecordingFlow(scope = scope, api = api, clips = services.clips, heart = services.heart)
            }
            val preference = remember { ThemePreference(applicationContext) }
            val choice by preference.choice.collectAsState(initial = ThemeChoice.System)
            val state by auth.state.collectAsState()
            val server by serverPreference.url.collectAsState(initial = ApiClient.DEFAULT_BASE_URL)
            // Measured once at the root and published downwards (NS-34), so every
            // screen reads one window width rather than measuring its own — and so
            // folding, rotating or resizing across a breakpoint re-lays out the
            // whole app rather than nothing at all. Outside the theme because it
            // is a fact about the window, not a design token.
            ProvideLayoutMetrics {
                // Posture beside width, and outside the theme for the same reason
                // (NS-34 ticket 4): how the device is folded is a fact about the
                // window. On anything that does not fold this resolves to flat and
                // costs one flow that never emits.
                ProvideFoldGeometry {
                    // The account's unit system, read by every chart and form
                    // below (`LocalUnitSystem`). Off the auth state rather than
                    // re-read from `/me` by each screen, so a change in Settings
                    // redraws the whole logbook at once, and imperial — what the
                    // app always showed — while signed out.
                    CompositionLocalProvider(
                        LocalUnitSystem provides state.units,
                        LocalClipStatus provides services.clips,
                        LocalCommentPush provides services.push,
                        LocalHeartRate provides services.heart,
                        LocalYouTube provides youtube,
                        LocalAICoachKeys provides services.aiKeys,
                    ) {
                        TrackTheme(choice) {
                            when (state) {
                                is AuthState.SignedIn -> SignedInScaffold(
                                    api = api,
                                    auth = auth,
                                    authState = state,
                                    billing = services.billing,
                                    router = router,
                                    pendingInvite = pendingInvite,
                                    flow = recordingFlow,
                                    serverUrl = server,
                                    themeChoice = choice,
                                    onThemeChange = { next ->
                                        lifecycleScope.launch { preference.set(next) }
                                    },
                                    startOnRecord = openRecorder,
                                    onConsumedStartOnRecord = { openRecorder = false },
                                    onStartRecording = ::requestPermissionsThenRecord,
                                    onSignOut = {
                                        // A deep link parked for a session that no longer
                                        // exists must not fire under the next one.
                                        router.clear()
                                        pendingInvite.clear()
                                        incomingImport = null
                                        // Lap videos waiting to upload go with the
                                        // logbook (NS-45): none may upload under
                                        // the next account.
                                        services.clips.clear()
                                        youtube.clear()
                                        // The AI Coach's provider keys (#320): the
                                        // next driver must not run on this one's account.
                                        services.aiKeys.clear()
                                        auth.signOut()
                                    },
                                    incomingImport = incomingImport,
                                    onConsumedIncomingImport = { incomingImport = null },
                                )
                                AuthState.Loading -> LoadingScreen()
                                else -> {
                                    LaunchedEffect(Unit) { AppAnalytics.screen(SIGN_IN_ANALYTICS_PATH) }
                                    SignInScreen(
                                        state = state,
                                        onSignIn = { auth.signIn(it, this@MainActivity) },
                                        // Debug only: pointing the app at `wrangler dev` is a
                                        // development affordance, not a user-facing setting.
                                        serverOverride = if (BuildConfig.DEBUG) {
                                            ServerOverride(current = server, onChange = auth::setServer)
                                        } else {
                                            null
                                        },
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        // Keep it as *the* intent so a later recreate sees the same one, and so
        // the guard in handleRedirect (no pending flow → ignore) does its job.
        setIntent(intent)
        handleIntent(intent)
    }

    /**
     * Ask, then record. Asking here rather than at launch is the point: a
     * permission prompt makes sense the moment someone taps "record", and makes
     * none on first open.
     */
    private fun requestPermissionsThenRecord(eventId: Int?) {
        recordingEventId = eventId
        val needed = buildList {
            if (!RecorderPermissions.hasFineLocation(this@MainActivity)) {
                add(android.Manifest.permission.ACCESS_FINE_LOCATION)
                add(android.Manifest.permission.ACCESS_COARSE_LOCATION)
            }
            if (!RecorderPermissions.hasNotifications(this@MainActivity) &&
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            ) {
                add(android.Manifest.permission.POST_NOTIFICATIONS)
            }
        }
        if (needed.isEmpty()) startRecordingIfAllowed() else requestRecordingPermissions.launch(needed.toTypedArray())
    }

    private fun startRecordingIfAllowed() {
        // The service refuses and reports anything still blocking, so this only
        // has to not start a recording that obviously cannot work.
        Recorder.start(this, eventId = recordingEventId?.toString())
        Haptics.confirm(this)
    }

    /**
     * One entry point for every URL the app is opened with: the OAuth redirect
     * first, since it is not navigation and must not be parsed as such, then
     * anything the routing table recognises.
     */
    private fun handleIntent(intent: Intent?) {
        if (BuildConfig.DEBUG && intent?.hasExtra(HealthSource.EXTRA_FAKE) == true) {
            AppServices.get(this).health.setMadeUp(intent.getBooleanExtra(HealthSource.EXTRA_FAKE, false))
        }
        if (intent?.getBooleanExtra(RecordingService.EXTRA_OPEN_RECORDER, false) == true) {
            openRecorder = true
        }
        sharedFiles(intent)?.let {
            incomingImport = it
            return
        }
        // A tapped coach-comment notification (NS-54) — FCM's own or the one
        // CommentMessagingService posted, both carrying the push's data as
        // extras. Parked like a link, so a cold start opens it once there is a
        // graph and a session.
        CommentNotifications.fromIntent(intent)?.let {
            router.offer(it)
            // Consumed: a rotation re-reads this intent in onCreate, and must
            // not open the comment a second time.
            intent?.removeExtra("kind")
            return
        }
        val uri = intent?.data ?: return
        if (auth.handleRedirect(uri)) return
        // Parked rather than navigated to: the nav graph consumes it once it
        // exists, which on a cold start is several frames after this.
        when (val link = DeepLink.parse(uri.toString())) {
            null -> Unit
            // A coaching invite (NS-38) waits for a session in storage rather
            // than in the router: signing in to accept it is a trip to the
            // browser, and the process may not be here when it comes back.
            is DeepLink.CoachInvite -> pendingInvite.park(link.token)
            // Back from connecting YouTube (NS-46): re-read `/me`, which is
            // what says *connected*, then show Settings, where the outcome is
            // said once. Ignored signed out — nobody was connecting anything.
            is DeepLink.YouTubeConnect -> {
                // Consumed: a rotation re-reads this intent in onCreate, and
                // must not say the outcome — or reset the stack — a second time.
                intent?.data = null
                lifecycleScope.launch {
                    // A cold start hasn't read `/me` yet; wait for it rather
                    // than racing the session the result belongs to.
                    val settled = auth.state.first { it !is AuthState.Loading && it !is AuthState.SigningIn }
                    if (settled !is AuthState.SignedIn) return@launch
                    youtube.onConnectResult(link.result)
                    router.offer(link)
                }
            }
            else -> router.offer(link)
        }
    }
}

/**
 * The files an `ACTION_SEND` / `ACTION_SEND_MULTIPLE` intent carries — videos,
 * or Track Precision CSVs — or null when the intent is anything else. `IntentCompat` rather than the typed
 * `getParcelableExtra`, which is API 33+.
 */
private fun sharedFiles(intent: Intent?): List<Uri>? = when (intent?.action) {
    Intent.ACTION_SEND ->
        listOfNotNull(IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java))
    Intent.ACTION_SEND_MULTIPLE ->
        IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java)?.toList()
    else -> null
}?.takeIf { it.isNotEmpty() }

@Composable
private fun LoadingScreen() {
    Box(
        modifier = Modifier.fillMaxSize().background(TrackTheme.colors.bgPage),
        contentAlignment = Alignment.Center,
    ) {
        CircularProgressIndicator(color = TrackTheme.colors.accent)
    }
}
