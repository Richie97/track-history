import SwiftUI
import TrackEvolutionKit

/// One entry of the car's dated baseline setup (NS-61), added or edited from the
/// car page — the web's `carSetupFormHtml`, as a pushed page of its own and not
/// a sheet, as `SetupFormScreen` is. Android's `VehicleSetupFormScreen` is the
/// same form.
///
/// Built from `Garage.BASELINE_FIELDS` — the day form's fields narrowed to what
/// lives on a car: cold pressures, alignment, dampers and sway bars. Hot
/// pressures, fuel, notes and part refs are a day's readings and are not here.
///
/// The draft is the typed text, in the driver's units, held on the router like
/// `SetupFormScreen`'s (``AppRouter/heldFields``), plus two keys of its own:
/// `effective_on` (ISO) and `note`. Where it starts, in order: a held draft; the
/// entry being edited; the newest entry (an update copies the car forward); the
/// server's prefill from the car's last event sheet (a first entry).
///
/// Saving is a `PUT` keyed by the date, so it is idempotent. A moved date is a
/// `PUT` of the new one and then a `DELETE` of the old, in that order, so a
/// failure in between leaves the car with both rather than neither.
struct VehicleSetupFormScreen: View {
    let vehicleId: Int
    /// The entry being edited, nil for a new one.
    let date: String?

    @Environment(AuthController.self) private var auth
    @Environment(AppRouter.self) private var router
    @Environment(\.dismiss) private var dismiss

    @State private var model: VehicleSetupFormModel?
    @State private var confirmingDelete = false

    private var route: Route { .vehicleSetup(vehicleId: vehicleId, date: date) }

    static let dateKey = "effective_on"
    static let noteKey = "note"

    private func held(_ key: String) -> Binding<String> {
        Binding(
            get: { router.heldText(route, key) },
            set: { router.hold($0, key, route) }
        )
    }

    /// The date field as a `Date`, over the ISO text the draft holds.
    private var dateBinding: Binding<Date> {
        Binding(
            get: { EventDates.date(fromISO: router.heldText(route, Self.dateKey)) ?? Date() },
            set: { router.hold(EventDates.isoString(from: $0), Self.dateKey, route) }
        )
    }

    var body: some View {
        TELoadable(state: model?.state ?? .loading, retry: { await load() }) {
            if let model { form(model) }
        }
        .navigationTitle(date == nil ? "Car setup" : "Edit car setup")
        .navigationBarTitleDisplayMode(.inline)
        .task {
            if model == nil {
                model = VehicleSetupFormModel(api: auth.api, vehicleId: vehicleId, date: date)
                await load()
            }
        }
        .alert("Delete this setup?", isPresented: $confirmingDelete) {
            Button("Delete", role: .destructive) {
                Task {
                    if await model?.delete() == true { dismiss() }
                }
            }
            Button("Keep", role: .cancel) {}
        } message: {
            Text("Events since then fall back to the entry before it.")
        }
    }

    /// Load, and fill the draft from where it starts — unless it already holds
    /// the driver's typing.
    private func load() async {
        guard let model else { return }
        let needsStart = router.heldText(route, SetupFormScreen.hydratedKey).isEmpty
        guard let start = await model.load(needsStart: needsStart), needsStart else { return }
        for (key, text) in SetupFormModel.fields(from: start.sheet, units: auth.units) {
            router.hold(text, key, route)
        }
        router.hold(start.date, Self.dateKey, route)
        router.hold(start.note, Self.noteKey, route)
        router.hold("1", SetupFormScreen.hydratedKey, route)
    }

    private func form(_ model: VehicleSetupFormModel) -> some View {
        TEPage {
            if let source = model.source {
                Text(source)
                    .teStyle(.xs)
                    .foregroundStyle(Color(.textMuted))
            }

            TECard {
                VStack(alignment: .leading, spacing: 16) {
                    TEField(label: "In effect from") {
                        DatePicker("In effect from", selection: dateBinding, displayedComponents: .date)
                            .labelsHidden()
                            .datePickerStyle(.compact)
                            .accessibilityIdentifier("carSetupDate")
                    }
                    TEField(label: "What changed (optional)") {
                        TextField("Alignment, new coilovers…", text: held(Self.noteKey))
                            .teInput()
                            .accessibilityIdentifier("carSetupNote")
                    }
                    ForEach(Garage.BASELINE_FIELDS) { field in
                        fieldRow(field)
                    }
                    Text("Events on or after this date start from these values. Hot pressures, fuel and notes belong to a day at the track — log those on the event.")
                        .teStyle(.xs)
                        .foregroundStyle(Color(.textFaint))
                }
            }

            if let error = model.error {
                TEErrorBanner(message: error)
            }

            Button(model.isSaving ? "Saving…" : "Save car setup") {
                Task {
                    if await model.save(
                        values: router.heldFields[route] ?? [:], units: auth.units
                    ) {
                        Haptics.confirm()
                        dismiss()
                    }
                }
            }
            .buttonStyle(TEButtonStyle(kind: .accent))
            .disabled(model.isSaving)
            .accessibilityIdentifier("saveCarSetup")

            if date != nil {
                Button("Delete this setup") { confirmingDelete = true }
                    .buttonStyle(TEButtonStyle(kind: .quiet))
                    .disabled(model.isSaving)
                    .accessibilityIdentifier("deleteCarSetup")
            }
        }
        .scrollDismissesKeyboard(.interactively)
    }

    /// A corner group's four fields in a row, an axle's two — the unit in the
    /// label, in the driver's system, as the day form's rows are.
    private func fieldRow(_ field: Garage.SetupField) -> some View {
        let unit = Garage.setupUnit(field, auth.units)
        return TEField(label: unit.isEmpty ? field.label : "\(field.label) (\(unit))") {
            HStack(spacing: 6) {
                ForEach(Garage.flatKeys(field), id: \.self) { key in
                    let sub = SetupFormScreen.subLabel(key, of: field)
                    VStack(alignment: .leading, spacing: 2) {
                        if !sub.isEmpty {
                            Text(sub)
                                .teStyle(.xxs)
                                .foregroundStyle(Color(.textMuted))
                        }
                        TextField(sub.isEmpty ? field.label : sub, text: held(key))
                            .teInput()
                            .keyboardType(.numbersAndPunctuation)
                            .autocorrectionDisabled()
                            .accessibilityLabel(Garage.flatLabel(key))
                            .accessibilityIdentifier("carSetupField-\(key)")
                    }
                }
            }
        }
    }
}

/// The form's loads and writes; the draft itself lives on the router.
@MainActor
@Observable
final class VehicleSetupFormModel {
    private let api: APIClient
    let vehicleId: Int
    /// The entry being edited, nil for a new one.
    let date: String?

    private(set) var state: LoadState = .loading
    /// Where the draft came from, said above the form.
    private(set) var source: String?
    var error: String?
    private(set) var isSaving = false

    init(api: APIClient, vehicleId: Int, date: String?) {
        self.api = api
        self.vehicleId = vehicleId
        self.date = date
    }

    /// Where the draft starts: the sheet, the date and the note as typed text.
    struct Start {
        let sheet: SetupSheet?
        let date: String
        let note: String
    }

    /// Load the car's entries. Returns where the draft starts when
    /// `needsStart`, else nil; a failure sets `state`.
    func load(needsStart: Bool) async -> Start? {
        do {
            let entries = try await api.garage().first { $0.id == vehicleId }?.setups ?? []
            var start: Start?
            if needsStart {
                let today = EventDates.todayISO()
                if let date, let entry = entries.first(where: { $0.effectiveOn == date }) {
                    start = Start(sheet: entry.data, date: entry.effectiveOn, note: entry.note ?? "")
                } else if let latest = entries.first {
                    source = "Starts from the current setup — change what you changed on the car."
                    start = Start(sheet: latest.data, date: today, note: "")
                } else {
                    // A car's first entry: what it ran at its last event with a
                    // sheet. Offline, or with nothing to copy, a blank form.
                    let prefill = try? await api.vehicleSetupPrefill(vehicleId: vehicleId)
                    if prefill != nil {
                        source = "Pre-filled from this car's last event sheet — check it is what the car runs."
                    }
                    start = Start(sheet: prefill, date: today, note: "")
                }
            }
            state = .ready
            return start
        } catch let error as APIError {
            state = .failed(error.message)
        } catch {
            state = .failed(error.localizedDescription)
        }
        return nil
    }

    /// What a draft saves as: the sheet narrowed to what lives on a car, or the
    /// error to show. The form has no hot, fuel, part or notes fields, so the
    /// narrowing only guards against a held draft from another form.
    static func baseline(from values: [String: String], units: UnitSystem) -> Result<SetupSheet, SetupFormError> {
        switch SetupFormModel.sheet(from: values, units: units) {
        case .failure(let failure): .failure(failure)
        case .success(let sheet):
            if let narrowed = Garage.baselineSheet(sheet) { .success(narrowed) } else {
                .failure(SetupFormError(message: "Nothing filled in yet."))
            }
        }
    }

    func save(values: [String: String], units: UnitSystem) async -> Bool {
        error = nil
        let sheet: SetupSheet
        switch Self.baseline(from: values, units: units) {
        case .success(let built): sheet = built
        case .failure(let failure):
            error = failure.message
            return false
        }
        let newDate = values[VehicleSetupFormScreen.dateKey] ?? ""
        guard EventDates.date(fromISO: newDate) != nil else {
            error = "Pick the date it takes effect."
            return false
        }
        let note = (values[VehicleSetupFormScreen.noteKey] ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return await write {
            try await self.api.putVehicleSetup(
                vehicleId: self.vehicleId, date: newDate, sheet, note: note.isEmpty ? nil : note)
            // A changed date moves the entry: the old one goes once the new is in.
            if let old = self.date, old != newDate {
                try await self.api.deleteVehicleSetup(vehicleId: self.vehicleId, date: old)
            }
        }
    }

    func delete() async -> Bool {
        guard let date else { return false }
        return await write { try await self.api.deleteVehicleSetup(vehicleId: self.vehicleId, date: date) }
    }

    private func write(_ body: () async throws -> Void) async -> Bool {
        error = nil
        isSaving = true
        defer { isSaving = false }
        do {
            try await body()
            return true
        } catch let error as APIError {
            self.error = error.message
        } catch {
            self.error = error.localizedDescription
        }
        return false
    }
}
