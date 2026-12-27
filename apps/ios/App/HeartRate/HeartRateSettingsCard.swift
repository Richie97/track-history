import SwiftUI
import TrackEvolutionKit

/// Settings → Heart rate (NS-63): the switch, what it does, the last session that
/// got a reading, and the ways to delete.
///
/// Off, it is one line and a door to the page that turns it on. The door is a
/// sheet on the card, so Settings' root keeps the presentations it has; and on the
/// card rather than its button, which goes when the switch turns on and would take
/// the page with it, before the page could say what went wrong.
struct HeartRateSettingsCard: View {
    @Environment(HeartRateController.self) private var heart
    @Environment(AuthController.self) private var auth

    @State private var settings: HeartRateSettings?
    @State private var couldNotLoad = false
    @State private var showingPage = false
    @State private var showingPast = false
    @State private var confirmingOff = false
    @State private var confirmingDelete = false
    @State private var working = false
    @State private var error: String?

    /// Nothing to offer on a device with no health store, unless there is a switch
    /// to turn off.
    static func isShown(available: Bool, on: Bool) -> Bool { available || on }

    var body: some View {
        TECard {
            VStack(alignment: .leading, spacing: 12) {
                if heart.isOn { onState } else { offState }
                if let error { TEErrorBanner(message: error) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .sheet(isPresented: $showingPage) { HeartRatePage() }
        .task(id: Load(on: heart.isOn, revision: heart.revision)) { await load() }
    }

    private struct Load: Hashable {
        var on: Bool
        var revision: Int
    }

    private var offState: some View {
        Group {
            Text("See your heart rate beside each lap you record, from the watch, ring or strap you already wear. Off until you turn it on.")
                .teStyle(.sm)
                .foregroundStyle(Color(.textMuted))
            Button("Set up heart rate") { showingPage = true }
                .buttonStyle(TEButtonStyle(kind: .quiet))
                .accessibilityIdentifier("heartRateSetUp")
        }
    }

    @ViewBuilder
    private var onState: some View {
        Text("On. The app adds the heart rate your watch, ring or strap recorded to laps you time with a phone, and to videos you import on this one whose file names have a date and time. Only you can see it.")
            .teStyle(.sm)
            .foregroundStyle(Color(.textBody))
            .accessibilityIdentifier("heartRateOn")
        if heart.isAvailable && !heart.phoneAsked {
            Text("This phone hasn't been asked yet, so sessions recorded with it get no heart rate.")
                .teStyle(.sm)
                .foregroundStyle(Color(.textMuted))
            Button("Let this phone read heart rate") { run { try await heart.allowOnThisPhone() } }
                .buttonStyle(TEButtonStyle(kind: .accent))
                .disabled(working)
                .accessibilityIdentifier("heartRateAllow")
        }
        Text(lastLine)
            .teStyle(.sm)
            .foregroundStyle(Color(.textMuted))
            .accessibilityIdentifier("heartRateLast")
        if !Entitlement.canViewHeartRate(auth.entitlement) {
            Text("It shows on your laps while you have Pro.")
                .teStyle(.sm)
                .foregroundStyle(Color(.textMuted))
        }
        if heart.isAvailable && heart.phoneAsked {
            Button("Sync rates") { showingPast = true }
                .buttonStyle(TEButtonStyle(kind: .accent))
                .disabled(working)
                .accessibilityIdentifier("heartRateSync")
                .accessibilityHint("Looks for heart rate in sessions you imported earlier")
                .sheet(isPresented: $showingPast) { HeartRatePastScreen() }
            Text("Finds heart rate for sessions you imported earlier, from the date and time in each recording's file name.")
                .teStyle(.xs)
                .foregroundStyle(Color(.textMuted))
        }
        Button("Turn off and delete") { confirmingOff = true }
            .buttonStyle(TEButtonStyle(kind: .quiet))
            .disabled(working)
            .accessibilityIdentifier("heartRateOff")
            .confirmationDialog("Turn heart rate off?", isPresented: $confirmingOff, titleVisibility: .visible) {
                Button("Turn off and delete", role: .destructive) { run { try await heart.turnOff() } }
                Button("Keep it on", role: .cancel) {}
            } message: {
                Text("This deletes every heart rate reading Track Evolution has stored. The originals stay in Apple Health or Health Connect.")
            }
        if settings?.last != nil || couldNotLoad {
            Button("Delete my heart rate data") { confirmingDelete = true }
                .buttonStyle(TEButtonStyle(kind: .quiet))
                .disabled(working)
                .accessibilityIdentifier("heartRateDelete")
                .confirmationDialog("Delete your heart rate data?", isPresented: $confirmingDelete, titleVisibility: .visible) {
                    Button("Delete", role: .destructive) { run { try await heart.deleteAll() } }
                    Button("Keep", role: .cancel) {}
                } message: {
                    Text("This deletes every heart rate reading Track Evolution has stored. Heart rate stays on for new sessions. The originals stay in Apple Health or Health Connect.")
                }
        }
    }

    private var lastLine: String {
        if couldNotLoad { return "Couldn't load the last reading." }
        guard let settings else { return "Loading…" }
        return Self.lastLine(settings.last)
    }

    static func lastLine(_ last: HeartRateSettings.Last?) -> String {
        guard let last else { return "No session has a reading yet." }
        return "Last reading: \(last.trackName), \(EventDates.fmtDate(last.startDate)), from \(last.source)."
    }

    private func load() async {
        guard heart.isOn else {
            settings = nil
            couldNotLoad = false
            return
        }
        do {
            settings = try await auth.api.heartRateSettings()
            couldNotLoad = false
        } catch is CancellationError {
            return
        } catch {
            guard !Task.isCancelled else { return }
            couldNotLoad = settings == nil
        }
    }

    private func run(_ action: @escaping @MainActor () async throws -> Void) {
        working = true
        error = nil
        Task {
            defer { working = false }
            do { try await action() } catch { self.error = heartRateFailure(error) }
        }
    }
}

/// What a failed change says. A dropped connection gets words a driver can act on;
/// everything else is the server's or the system's own.
@MainActor
func heartRateFailure(_ error: any Error) -> String {
    if let error = error as? APIError {
        if case .transport = error { return "Changing heart rate needs a connection. Nothing has changed." }
        return error.message
    }
    return error.localizedDescription
}

/// The page that turns heart rate on: what is read, where it is kept, who sees it
/// — then the system's own sheet. The one place the feature explains itself.
struct HeartRatePage: View {
    @Environment(HeartRateController.self) private var heart
    @Environment(AuthController.self) private var auth
    @Environment(\.dismiss) private var dismiss

    @State private var working = false
    @State private var error: String?

    private static let privacyURL = URL(string: "https://docs.trackevolution.app/docs/privacy.html#heart-rate")!

    var body: some View {
        NavigationStack {
            TEPage {
                Text("See your heart rate beside each lap you record with this phone.")
                    .teStyle(.body)
                    .foregroundStyle(Color(.textBody))
                TECard {
                    VStack(alignment: .leading, spacing: 16) {
                        fact("What the app reads", "Your heart rate from Apple Health, for the time your laps took. For a recording you import, and for past sessions in Sync rates, also the hours around it, so you can check the car's clock. Nothing else is read, and nothing is written there.")
                        fact("Where it's stored", "With your Track Evolution account, so you can see it on the web too. For laps you record, the time of day stays on this phone.")
                        fact("Who sees it", "Only you. Never a coach, a shared page, a leaderboard or an AI assistant.")
                        fact("Before you go out", "Start a workout on your watch, or an activity in your ring's app. Without one, most watches and rings read too rarely to say much about a lap.")
                    }
                }
                Text("You can turn it off any time. That deletes every reading we've stored.")
                    .teStyle(.sm)
                    .foregroundStyle(Color(.textMuted))
                Link("Privacy policy", destination: Self.privacyURL)
                    .teStyle(.sm)
                    .tint(Color(.accentInk))
                if !Entitlement.canViewHeartRate(auth.entitlement) {
                    Text("It shows on your laps while you have Pro.")
                        .teStyle(.sm)
                        .foregroundStyle(Color(.textMuted))
                }
                if let error { TEErrorBanner(message: error) }
                Button(working ? "Turning on…" : "Turn on heart rate") { turnOn() }
                    .buttonStyle(TEButtonStyle(kind: .accent))
                    .disabled(working)
                    .accessibilityIdentifier("heartRateTurnOn")
            }
            .background(Color(.bgPage))
            .navigationTitle("Heart rate")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Not now") { dismiss() }
                        .accessibilityIdentifier("heartRateNotNow")
                }
            }
        }
    }

    private func fact(_ title: String, _ words: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title)
                .teStyle(.bodyStrong)
                .foregroundStyle(Color(.textStrong))
            Text(words)
                .teStyle(.sm)
                .foregroundStyle(Color(.textMuted))
                .fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
    }

    private func turnOn() {
        working = true
        error = nil
        Task {
            defer { working = false }
            do {
                try await heart.turnOn()
                dismiss()
            } catch {
                self.error = heartRateFailure(error)
            }
        }
    }
}
