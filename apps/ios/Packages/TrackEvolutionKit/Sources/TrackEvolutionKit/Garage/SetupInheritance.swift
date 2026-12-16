import Foundation

/// The car's setup and what a day inherits (NS-61) — the second half of
/// `public/js/garage.js`'s setup helpers, under the JS names and pinned by the
/// `inherit` block of `contracts/logic/setups.json` (`SetupsTests`), the same
/// fixture Android's `:core` asserts against.
///
/// A day's sheet is the car's baseline active on the event's date plus the
/// day's own override, carried forward day to day. The server resolves it and
/// sends complete sheets; a phone needs the arithmetic for its **offline
/// mirrors** (an edit to day 1 must reach the inherited days after it) and to
/// keep a form's marks honest. Sheets are typed here, where the JS indexes a
/// plain object, so every walk goes through the flat keys of `SETUP_FIELDS`.
public extension Garage {
    /// What lives on the car: the things set in the garage and left alone.
    static let BASELINE_KEYS = ["tp_cold", "camber", "toe", "caster", "rebound", "compression", "sway"]
    /// What a day hands to the next: the baseline keys plus what is bolted on.
    /// Hot pressures, fuel and notes are that day's readings and never carry.
    static let CARRY_KEYS = BASELINE_KEYS + ["tires_id", "tires_f_id", "tires_r_id", "pads_f_id", "pads_r_id"]
    /// The form fields a car's baseline offers — `SETUP_FIELDS` narrowed to its keys.
    static let BASELINE_FIELDS = SETUP_FIELDS.filter { BASELINE_KEYS.contains($0.key) }

    /// The flat keys of a sheet's numbers and part refs, in spec order — every
    /// key `sheetValue` can answer.
    private static var allFlatKeys: [String] {
        SETUP_FIELDS.flatMap { flatKeys($0) } + PART_REFS.map(\.key)
    }

    private static func root(_ flatKey: String) -> String {
        flatKey.split(separator: ".", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) ?? flatKey
    }

    /// A sheet with nothing in it reads as nil, as the JS's empty object does.
    private static func orNil(_ sheet: SetupSheet) -> SetupSheet? {
        sheet == SetupSheet() ? nil : sheet
    }

    private static func pickKeys(_ sheet: SetupSheet?, _ keys: [String]) -> SetupSheet? {
        guard let sheet else { return nil }
        var out = SetupSheet()
        for key in allFlatKeys where keys.contains(root(key)) {
            if let v = sheetValue(sheet, key) { out = withSheetValue(out, key, v) }
        }
        return orNil(out)
    }

    /// The part of a sheet a car's baseline keeps, or nil when nothing is left.
    static func baselineSheet(_ sheet: SetupSheet?) -> SetupSheet? { pickKeys(sheet, BASELINE_KEYS) }

    /// The part of a day's sheet the next day starts from.
    static func carrySetup(_ sheet: SetupSheet?) -> SetupSheet? { pickKeys(sheet, CARRY_KEYS) }

    /// The baseline in force on a date: the latest entry at or before it.
    static func activeBaseline(_ baselines: [VehicleSetup]?, _ date: String) -> VehicleSetup? {
        var best: VehicleSetup?
        for b in baselines ?? [] where b.effectiveOn <= date {
            if best == nil || b.effectiveOn > best!.effectiveOn { best = b }
        }
        return best
    }

    /// `over` laid on `base`, value by value: a group merges per corner / axle,
    /// so overriding the front camber keeps the inherited rear.
    static func mergeSetup(_ base: SetupSheet?, _ over: SetupSheet?) -> SetupSheet? {
        var out = base ?? SetupSheet()
        if let over {
            for key in allFlatKeys {
                if let v = sheetValue(over, key) { out = withSheetValue(out, key, v) }
            }
            if let notes = over.notes { out.notes = notes }
        }
        return orNil(out)
    }

    /// What `sheet` says that `carried` does not already: the stored override.
    /// A value equal to the inherited one is dropped, so it keeps following the
    /// car. A value the sheet leaves out is inherited too — a blank cannot
    /// override.
    static func overrideOf(_ sheet: SetupSheet?, _ carried: SetupSheet?) -> SetupSheet? {
        guard let sheet else { return nil }
        var out = SetupSheet()
        for key in allFlatKeys {
            if let v = sheetValue(sheet, key), sheetValue(carried, key) != v {
                out = withSheetValue(out, key, v)
            }
        }
        if let notes = sheet.notes, notes != carried?.notes { out.notes = notes }
        return orNil(out)
    }

    /// Every day's complete sheet. `baseline` is the car's sheet active on the
    /// event's date (or nil), `rows` the stored overrides (`Setup.data` is the
    /// override; `inherited` is ignored), `days` the event's length. A day with
    /// no override of its own is `inherited`; a day with nothing to show is
    /// left out.
    static func resolveSetups(_ baseline: SetupSheet?, _ rows: [Setup]?, _ days: Double) -> [Setup] {
        var own: [Int: SetupSheet] = [:]
        for r in rows ?? [] { own[r.day] = r.data }
        let want = days.isFinite ? Int(days.rounded(.up)) : 1
        let span = min(14, max(1, want, own.keys.max() ?? 1))
        var out: [Setup] = []
        var carried = baselineSheet(baseline)
        for day in 1...span {
            guard let data = mergeSetup(carried, own[day]) else { continue }
            out.append(Setup(day: day, data: data, inherited: own[day] == nil))
            carried = carrySetup(data)
        }
        return out
    }

    /// What a day starts from before its own override: the day before's carry,
    /// or the baseline on day 1.
    static func carriedInto(_ baseline: SetupSheet?, _ rows: [Setup]?, _ day: Int) -> SetupSheet? {
        if day <= 1 { return baselineSheet(baseline) }
        let earlier = (rows ?? []).filter { $0.day < day }
        if let prev = resolveSetups(baseline, earlier, Double(day - 1)).last { return carrySetup(prev.data) }
        return baselineSheet(baseline)
    }

    /// The offline mirror of a setup write on a cached event detail: `setups`
    /// is the detail's resolved list, `sheet` the PUT body (the complete
    /// sheet), or nil for a DELETE. The cache holds resolved sheets, not the
    /// stored overrides, so a day with its own sheet stands in for its override
    /// in full — exact for what the driver sees, and the next online read
    /// replaces it.
    static func mirrorSetupWrite(
        _ setups: [Setup]?, _ baseline: SetupSheet?, _ days: Double, _ day: Int, _ sheet: SetupSheet?
    ) -> [Setup] {
        var own = (setups ?? []).filter { !$0.inherited && $0.day != day }
        if let sheet { own.append(Setup(day: day, data: sheet)) }
        return resolveSetups(baseline, own, days)
    }

    /// What a day's sheet is marked against on the event page: the day before,
    /// or on day 1 the car's baseline — so the marks read "what I changed at
    /// the track".
    static func comparisonSheet(_ setups: [Setup]?, _ baseline: SetupSheet?, _ day: Int) -> SetupSheet? {
        previousSheet(setups, day) ?? baseline
    }
}
