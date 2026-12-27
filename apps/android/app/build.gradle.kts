// :app — Compose UI, services and platform integration (spec: NS-02).
//
// Everything that can be tested without an emulator belongs in :core instead.
// This module is the thin Android shell around it: activities, services,
// permissions, notifications, Android Auto later (NS-20).

import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.ksp)
    // Navigation's type-safe routes are @Serializable classes, so :app needs the
    // same plugin :core has.
    alias(libs.plugins.kotlin.serialization)
    // Reads google-services.json (committed beside this file — it identifies the
    // Firebase app, it grants nothing) into the resources Firebase starts from.
    alias(libs.plugins.google.services)
}

// Read through Gradle's provider API rather than System.getenv, so a value is a
// tracked build input: changing a version override re-runs the build instead of
// being served a stale one from the cache. Blank counts as unset — GitHub Actions
// hands an omitted workflow input to the job as an empty string, not as nothing.
//
// An extension on Project rather than a plain top-level function: inside
// android { } the innermost receiver is the Android extension, and hanging this
// off Project is what makes it resolve against the script's own receiver.
fun Project.env(name: String): String? =
    providers.environmentVariable(name).orNull?.trim()?.takeIf { it.isNotEmpty() }

android {
    // Inherited from the web-view shell this replaced — load-bearing. It makes
    // this an in-place Play Store update that keeps ratings, the install base
    // and the App Links association in public/.well-known/assetlinks.json,
    // rather than a second listing.
    namespace = "app.trackevolution"
    // 37 because `androidx.compose.material3.adaptive` 1.3.0 — the list-detail
    // scaffold behind NS-34's two-pane shell — refuses to compile against
    // anything older. Raising this is safe on its own: `compileSdk` only says
    // which APIs may be *referenced*, while `targetSdk` below (still 36) is what
    // opts the app into new runtime behaviour and what Play enforces at upload.
    // The two move independently and deliberately do here.
    compileSdk = 37

    defaultConfig {
        applicationId = "app.trackevolution"
        // 26 keeps notification channels and the modern location APIs available
        // without compat gymnastics.
        minSdk = 26
        // Google Play requires the target to stay within a year of the latest
        // Android release, and enforces it at *upload*: from 31 Aug 2026, an
        // update targeting below 36 (Android 16) is simply refused. This is a
        // recurring annual deadline, not a one-off — expect to raise it again
        // around Aug 2027, and note the check is on the target, so bumping
        // compileSdk alone does nothing.
        targetSdk = 36
        // versionCode must be strictly greater than the highest already
        // uploaded to Play — including builds that were rejected, since a
        // rejected submission still burns its code (version code 1 was the
        // Android Auto submission Play rejected; 2 was the first accepted one).
        //
        // Every uploaded build sets TE_VERSION_CODE: the deploy workflow
        // (android-release.yml) derives it from main's commit count — strictly
        // monotonic, already far past anything burned in the Console — so the
        // per-merge internal-track uploads never need a human to mint numbers,
        // and its dispatch input can still override past whatever the Console
        // actually holds. The 3 below is only what local builds get; it is not
        // kept in step with Play.
        versionCode = env("TE_VERSION_CODE")?.toInt() ?: 3
        versionName = env("TE_VERSION_NAME") ?: "1.30"
        // The one instrumented suite, ClipCutterTest (NS-45): Robolectric has
        // no MediaMuxer. Run with `./gradlew :app:connectedDebugAndroidTest`
        // against an emulator; no CI job does.
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    // Whether this build sends Google Analytics (AppAnalytics). Collection is
    // off in the manifest and switched on at launch only where this is true:
    // every release build, and a debug build only when asked for with
    // `-Pte.analytics=true` (for DebugView), so development, the emulator and
    // the Robolectric suite never count as users.
    val analyticsInDebug = providers.gradleProperty("te.analytics").orNull == "true"

    // The Maps SDK key (NS-53). Not in the checkout: read from a Gradle property,
    // the environment, or the gitignored local.properties, in that order, as
    // MAPS_API_KEY. Without one the manifest carries an empty key and the map
    // viewer offers the drawn line alone (MapSupport) — never a crash. The key
    // is restricted in the Cloud Console to this package, the Play, upload and
    // debug signing fingerprints, and the Maps SDK for Android alone.
    val mapsApiKey = providers.gradleProperty("MAPS_API_KEY").orNull?.trim()?.takeIf { it.isNotEmpty() }
        ?: env("MAPS_API_KEY")
        ?: rootProject.file("local.properties").takeIf { it.isFile }?.let { f ->
            Properties().apply { f.inputStream().use { load(it) } }
                .getProperty("MAPS_API_KEY")?.trim()?.takeIf { it.isNotEmpty() }
        }
        ?: ""
    defaultConfig.manifestPlaceholders["mapsApiKey"] = mapsApiKey
    defaultConfig.buildConfigField("boolean", "MAPS_KEY_SET", (mapsApiKey.isNotEmpty()).toString())

    signingConfigs {
        // The release build must be signed with the *existing* upload key, or
        // Play rejects the update as a different app (NS-27). So the key lives
        // in neither a checkout nor a keystore.properties file: the deploy
        // workflow writes it from a repository secret, and it dies with the
        // runner.
        val keystore = env("TE_UPLOAD_KEYSTORE")
        if (keystore != null) {
            create("upload") {
                storeFile = file(keystore)
                storePassword = env("TE_UPLOAD_KEYSTORE_PASSWORD")
                keyAlias = env("TE_UPLOAD_KEY_ALIAS")
                keyPassword = env("TE_UPLOAD_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        debug {
            buildConfigField("boolean", "ANALYTICS", analyticsInDebug.toString())
        }
        release {
            buildConfigField("boolean", "ANALYTICS", "true")
            // R8 on: shrink, optimize and obfuscate. Not optional — Google Play
            // scores every app's "app optimization" (obfuscation, code and
            // resource shrinking) and warns that a category under 25% "may
            // impact your visibility and publishing capabilities"; an
            // unminified bundle scored 1% on obfuscation and drew exactly that
            // notice. It also makes the release the size Play expects and
            // strips the debug-only surfaces' dependencies for good measure.
            //
            // Two consequences to keep in view. Stack traces from a release
            // build are obfuscated, so the deploy workflow uploads
            // build/outputs/mapping/release/mapping.txt with the bundle and
            // Play deobfuscates crashes in the Console. And anything reached by
            // reflection needs a keep rule in proguard-rules.pro — the libraries
            // in use (Room, WorkManager, kotlinx.serialization, Tink) ship their
            // own consumer rules, so that file only carries what they don't.
            // A missing class fails the build rather than the app: R8 lists it
            // in build/outputs/mapping/release/missing_rules.txt.
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            // Deliberately no `ndk { debugSymbolLevel = … }`. Play warns on
            // every bundle that it "contains native code, and you've not
            // uploaded debug symbols" — the native code is AndroidX's
            // (graphics-path, datastore's shared counter; the app has none of
            // its own), and those .so files ship in their AARs already
            // stripped. Setting debugSymbolLevel makes AGP log "native debug
            // metadata has already been stripped" for each one and emit no
            // zip, so there is nothing to upload and the warning cannot be
            // cleared from this side. It is a warning, not a rejection.
            // Without that environment — every local build — the release variant
            // stays *unsigned* rather than falling back to the debug key:
            // `assembleRelease` still works on a laptop, and an artifact signed
            // with anything but the real upload key cannot be produced by
            // accident. The deploy workflow verifies the signer before uploading.
            signingConfigs.findByName("upload")?.let { signingConfig = it }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
        // BuildConfig.DEBUG gates the dev-server override on the sign-in screen
        // (NS-09), which must never be reachable in a release build.
        buildConfig = true
    }

    testOptions {
        unitTests {
            // Robolectric needs the merged resources and manifest to stand up
            // an Application; without this the offline-store and chart tests
            // fail at startup rather than at an assertion.
            isIncludeAndroidResources = true
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

ksp {
    // The schema is checked in. There is deliberately no destructive-migration
    // fallback (see OfflineDatabase): the write queue holds sessions that exist
    // nowhere else yet, so a future schema change owes this database a real
    // migration, and a committed schema is what makes that diffable in review.
    arg("room.schemaLocation", "$projectDir/schemas")
}

dependencies {
    // The pure-logic module. Depending on it here is what proves the module
    // split actually works end to end, rather than discovering at NS-16 that
    // the shell cannot consume it.
    implementation(project(":core"))

    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.core.splashscreen)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.datastore.preferences)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.process)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.viewmodel.savedstate)
    implementation(libs.androidx.browser)
    implementation(libs.androidx.security.crypto)
    implementation(libs.play.services.location)
    // Version floor only; see the note in libs.versions.toml.
    implementation(libs.androidx.fragment)

    // Play Billing (NS-32 phase C) — the Android purchase terminal. Here and
    // never in :core: the server owns the entitlement, so :core only needs the
    // model and the `/billing` client methods, and checkNoAndroidDependency
    // fails the build if the store SDK leaks across. See billing/BillingController.
    implementation(libs.play.billing.ktx)

    // The coaching invite's QR code (NS-38), for handing a link over in the
    // paddock. The encoder only; the matrix is drawn on a Compose Canvas.
    implementation(libs.zxing.core)

    // Best-lap video playback on the lap page (NS-45): ExoPlayer plays the
    // signed URL, and media3-ui's PlayerView is the controls. Media3 ships its
    // own consumer rules, so proguard-rules.pro needs nothing for it.
    implementation(libs.media3.exoplayer)
    implementation(libs.media3.ui)
    // The clip's re-encode (#430): Transformer cuts the lap's window to H.264
    // at 3 Mbps + AAC, and media3-effect's Presentation scales a 4K source
    // down to 1080p. media3-muxer is on the classpath for the Muxer interface
    // ClipEncoder wraps to drop the source's metadata (its GPS). Consumer
    // rules ship with all three too.
    implementation(libs.media3.transformer)
    implementation(libs.media3.effect)
    implementation(libs.media3.muxer)

    // The racing line on a real map (NS-53): Google Maps through maps-compose,
    // in :app alone so :core's checkNoAndroidDependency stays untouched.
    implementation(libs.play.services.maps)
    implementation(libs.maps.compose)

    // Heart rate on laps (NS-63): Health Connect, read by heartrate/HealthConnect.kt
    // alone, and only once the driver has turned it on.
    implementation(libs.androidx.health.connect.client)

    // Google Analytics for Firebase: screen views by route shape, nothing else
    // (analytics/AppAnalytics.kt). The manifest switches off advertising ids,
    // ad signals and automatic screen reporting.
    implementation(platform(libs.firebase.bom))
    implementation(libs.firebase.analytics)
    // Coach-comment notifications (NS-54, push/): the FCM token and the
    // foreground message. Auto-init is off in the manifest until a driver opts in.
    implementation(libs.firebase.messaging)

    // The engine :core's ApiClient is constructed with. Choosing it here rather
    // than there is what keeps :core a plain JVM module.
    implementation(libs.ktor.client.okhttp)

    // The durable half of NS-22: Room backs :core's OfflinePersistence, and
    // WorkManager is what replays the queue after the process is gone.
    implementation(libs.androidx.room.runtime)
    implementation(libs.androidx.room.ktx)
    ksp(libs.androidx.room.compiler)
    implementation(libs.androidx.work.runtime.ktx)

    // The logbook's navigation (NS-26). Type-safe routes, so a deep link that
    // no longer matches fails to compile rather than at a tap.
    implementation(libs.androidx.navigation.compose)

    // Android Auto (NS-20) — DEBUG ONLY, and deliberately so. Shipping a
    // car-compatible artifact to Play is what got the app rejected under the car
    // app quality guidelines (PF-1: no meaningful POI functionality, because a
    // lap timer is not a POI app and no driving-task category exists). Keeping
    // these off the release classpath means a release APK cannot carry the Car
    // App Library at all. The manifest half is in src/debug/AndroidManifest.xml;
    // the sources are in src/debug/kotlin. See TrackAutoService.
    //
    // Still in :app rather than a separate :auto module because the car screen
    // drives the recorder directly and a library module cannot depend on an
    // application one.
    debugImplementation(libs.androidx.car.app)
    debugImplementation(libs.androidx.car.app.projected)

    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.ui.tooling.preview)
    implementation(libs.compose.material3)
    // The two-pane shell (NS-34 ticket 2). `adaptive-layout` carries
    // ListDetailPaneScaffold; `adaptive-navigation` is deliberately *not* here,
    // because the app's navigation is the type-safe NavHost from NS-26 and a
    // second navigator would be a second answer to "where am I".
    implementation(libs.compose.material3.adaptive)
    implementation(libs.compose.material3.adaptive.layout)
    // The Events / Garage tabs (NS-37). A *layout* like the scaffold above: the
    // suite draws the bar or rail and the NavHost still owns navigation.
    implementation(libs.compose.material3.adaptive.navigation.suite)
    // Fold posture (NS-34 ticket 4) — `:app` only. `:core` must never see it,
    // and `checkNoAndroidDependency` is what enforces that.
    implementation(libs.androidx.window)

    debugImplementation(libs.compose.ui.tooling)

    // Robolectric — still no emulator. It runs Room against real SQLite for the
    // offline queue's durability (NS-22) and Compose itself for the charts'
    // degenerate datasets (NS-24).
    //
    // JUnit 4 rather than :core's JUnit 5: both the Robolectric runner and
    // Compose's test rule are JUnit 4, and pairing them with 5 costs an
    // extension for no benefit here.
    testImplementation(libs.junit4)
    testImplementation(libs.robolectric)
    testImplementation(libs.androidx.test.core)
    testImplementation(libs.kotlinx.coroutines.test)
    // Drives ApiClient without a server, so the form's track-name rule is
    // asserted against the bytes that would actually be sent.
    testImplementation(libs.ktor.client.mock)
    // Pairs with the debug-only car sources above: AutoRecordingTest lives in
    // src/testDebug, so a release unit-test compile never needs this.
    testDebugImplementation(libs.androidx.car.app.testing)
    testImplementation(platform(libs.compose.bom))
    testImplementation(libs.compose.ui.test.junit4)
    debugImplementation(libs.compose.ui.test.manifest)

    // ClipCutterTest (NS-45), on a device: the passthrough cut needs a real
    // MediaExtractor and MediaMuxer.
    androidTestImplementation(libs.androidx.test.runner)
    androidTestImplementation(libs.androidx.test.ext.junit)
    androidTestImplementation(libs.junit4)
    // AICoachDevServerTest (#320): the AI Coach's sheet on a device against
    // `wrangler dev` and its fake provider — Compose's rule, as the Robolectric
    // suite uses it (the test manifest is the debugImplementation above).
    androidTestImplementation(platform(libs.compose.bom))
    androidTestImplementation(libs.compose.ui.test.junit4)
    // Compose's rule pulls Espresso 3.5, whose input injection calls an
    // `InputManager.getInstance` that current Android no longer has; 3.6.1 is
    // the first that runs on the emulator images in use.
    androidTestImplementation(libs.androidx.test.espresso.core)
}

/**
 * A release build must not be an Android Auto app.
 *
 * Play rejected this app under the car app quality guidelines (`PF-1`) because
 * NS-20 declared the POI category for what is a lap timer, and there is no car
 * category a driving task fits. The car code still exists and is still tested,
 * but only in the `debug` source set — because the car review fires on any
 * submission carrying a car-compatible artifact while the Android Auto form
 * factor is opted in, and a failure in the production track rejects the *whole*
 * submission, freezing ordinary phone updates.
 *
 * That invariant is invisible: moving one <service> block back into
 * src/main/AndroidManifest.xml compiles, tests, and ships — and is only caught
 * weeks later by a store review. CI builds the debug variant only, so nothing
 * else would notice. Hence this, in the spirit of :core's
 * checkNoAndroidDependency.
 */
tasks.register("checkReleaseHasNoCarApp") {
    // Pure file I/O on purpose: nothing to resolve, so this behaves identically
    // with or without an Android SDK and cannot be broken by AGP creating its
    // variant configurations later than this script is evaluated.
    val mainManifest = layout.projectDirectory.file("src/main/AndroidManifest.xml").asFile
    val mainRes = layout.projectDirectory.dir("src/main/res").asFile
    val root = projectDir

    doLast {
        // Any one of these is enough to make the built artifact "Android Auto
        // compatible" as far as the Play review pipeline is concerned.
        val markers = listOf(
            "androidx.car.app.CarAppService",
            "androidx.car.app.category",
            "com.google.android.gms.car.application",
        )
        val sources = (listOf(mainManifest) + mainRes.walkTopDown().filter {
            it.isFile && it.extension == "xml"
        }).filter { it.exists() }

        val declaring = sources.mapNotNull { file ->
            markers.firstOrNull { file.readText().contains(it) }
                ?.let { "${file.relativeTo(root)} ($it)" }
        }
        check(declaring.isEmpty()) {
            "A release build must not declare an Android Auto app. Play rejects it " +
                "under car app quality PF-1, and a car rejection in the production " +
                "track blocks phone updates too. Move these to src/debug:\n  " +
                declaring.joinToString("\n  ")
        }

        // The other declaration a store review reads off the artifact. Nothing
        // in src/main requests "allow all the time" location — a recording
        // starts from the visible app and runs in a location foreground
        // service — and Play rejected the app for declaring it without a
        // prominent disclosure.
        check(!mainManifest.readText().contains("ACCESS_BACKGROUND" + "_LOCATION")) {
            "src/main/AndroidManifest.xml must not declare background location. " +
                "Play's Prominent Disclosure policy rejects it; the recorder does " +
                "not need it. Debug-only uses belong in src/debug."
        }
    }
}

tasks.named("check") { dependsOn("checkReleaseHasNoCarApp") }
