import Foundation

/// Whose logbook a screen is showing: your own, a student's that you coach
/// (NS-38) — read-only, through `/api/students/<id>` — or the sample (NS-64), a
/// made-up driver's, read-only through `/api/sample`.
///
/// The native counterpart of the web's three seams in `public/app.js`
/// (`viewing`, `L()` and `ent()`): the API client prefixes and refuses writes by
/// it (`APIClient.scoped(to:)`), the app's links keep a student's pages
/// inside their logbook by it, and the channel panel's tier gates read
/// ``channelEntitlement(viewer:)`` — **the student's tier, not the viewer's**,
/// because the student is the one who paid for it. A free coach of a Pro
/// student sees the full panel the server already sent; a coach of a free
/// student sees the free half, the same as the student does.
public enum LogbookOwner: Hashable, Sendable {
    case me
    /// `pro` is the student's own tier, from their `/me/profile` under the
    /// coach mount — the one tier fact a coach is given.
    case student(id: Int, name: String?, pro: Bool)
    /// The sample logbook (NS-64): files the server answers with no account
    /// behind them, in a student's shapes. Its driver has Pro, so every chart
    /// opens. There is nobody to comment to and no position on its laps, so a
    /// page shows neither comments nor the map viewer's button in it.
    case sample

    /// Whether writes are refused — every control that changes something hides.
    public var isReadOnly: Bool {
        switch self {
        case .me: false
        case .student, .sample: true
        }
    }

    public var studentId: Int? {
        if case .student(let id, _, _) = self { return id }
        return nil
    }

    /// What a page calls the driver whose logbook this is.
    public var displayName: String {
        if case .student(_, let name, _) = self, let name, !name.isEmpty { return name }
        return isReadOnly ? "This driver" : "You"
    }

    /// The path every read goes through: `/students/<id>` for a student,
    /// `/sample` for the sample, nothing for your own. Paired with the student's own cache keys, which is what keeps
    /// a coach's copy of a student's logbook apart from their own offline.
    public var apiPrefix: String {
        switch self {
        case .me: ""
        case .student(let id, _, _): Self.studentPrefix(id)
        case .sample: "/sample"
        }
    }

    public static func studentPrefix(_ id: Int) -> String { "/students/\(id)" }

    /// The entitlement a tier gate reads here: the viewer's own for their own
    /// logbook, the student's for a student's — `ent()` in `public/app.js`.
    public func channelEntitlement(viewer: Entitlement?) -> Entitlement? {
        switch self {
        case .me: viewer
        case .student(_, _, let pro): Entitlement(tier: pro ? .pro : .free)
        case .sample: Entitlement(tier: .pro)
        }
    }

    /// `Entitlement.canViewChannels` under this owner's tier.
    public func canViewChannels(viewer: Entitlement?) -> Bool {
        Entitlement.canViewChannels(channelEntitlement(viewer: viewer))
    }

    /// The one line above the sample's channel charts for a viewer without Pro,
    /// and nil everywhere else: a statement, with no price and no button.
    /// `sampleProNoteHtml` in `public/app.js`, word for word.
    public func sampleProNote(viewer: Entitlement?) -> String? {
        guard self == .sample, !Entitlement.isPro(viewer) else { return nil }
        return "This sample shows Pro. On the free plan you keep the speed, throttle and brake traces."
    }

    /// What a coach is told where the student's channels stop at the free half —
    /// in place of the paywall, which is the student's to answer, not theirs.
    /// `studentFreeNote` in `public/app.js`, word for word.
    public var studentFreeNote: String {
        "\(displayName) is on the free plan, so you see lap times, racing lines and the speed, throttle and brake traces. The rest shows once they have Pro."
    }
}
