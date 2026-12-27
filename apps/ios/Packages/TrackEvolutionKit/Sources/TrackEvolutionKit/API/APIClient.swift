import Foundation

/// The HTTP client for the Worker's `/api` surface. One method per endpoint,
/// typed to the models; `public/js/api.js` is the reference for request shaping
/// and error handling.
///
/// An `actor` because the base URL is mutable at runtime (the server-settings
/// panel, for pointing a dev build at `wrangler dev`) and every screen shares
/// one instance.
///
/// Deliberately not in scope here: caching, the offline write queue (NS-21), and
/// obtaining a token (NS-08 — this layer only asks `TokenProviding` for one).
public actor APIClient {
    private var baseURL: URL
    private let tokens: any TokenProviding
    private let session: URLSession
    private let decoder = JSONDecoder()
    private let encoder = JSONEncoder()
    /// The offline layer (NS-21). When present, every `/api` request routes through
    /// it: reads are network-first with a cache fallback, and queueable writes are
    /// stored and replayed. When nil the client talks straight to the server, which
    /// is what the contract tests want.
    private let offline: OfflineStore?

    /// Where somebody else's logbook is read, when this client is a read-only
    /// view of one: `/students/<id>` for a coach (NS-38), `/sample` for the sample
    /// (NS-64). Every request is sent by `parent` under it, and a write is refused
    /// before it is sent. Nil for the ordinary client.
    public nonisolated let scopePrefix: String?
    private let parent: APIClient?

    public init(
        baseURL: URL = TrackEvolutionKit.defaultBaseURL,
        tokens: any TokenProviding = NoToken(),
        session: URLSession = .shared,
        offline: OfflineStore? = nil
    ) {
        self.baseURL = Self.normalize(baseURL)
        self.tokens = tokens
        self.session = session
        self.offline = offline
        self.scopePrefix = nil
        self.parent = nil
    }

    private init(parent: APIClient, scopePrefix: String) {
        // Never used to send: a scoped client hands every request to `parent`,
        // which owns the server URL, the token and the offline store.
        self.baseURL = TrackEvolutionKit.defaultBaseURL
        self.tokens = NoToken()
        self.session = .shared
        self.offline = nil
        self.scopePrefix = scopePrefix
        self.parent = parent
    }

    /// The same client, reading a student's logbook instead of your own (NS-38):
    /// the web's `api()` under `viewing`. Every method answers exactly what it
    /// does for the student, because the server runs the ordinary routes as the
    /// student under `/api/students/<id>` — so a screen needs nothing but this
    /// client to show someone else's logbook read-only.
    ///
    /// Three things follow, each of which the tests pin:
    /// - reads go to `/students/<id>/…`, cached under that key, so a coach's copy
    ///   of a student's logbook never mixes with their own offline;
    /// - **any write throws `APIError.readOnly` before a request is built** — it is
    ///   never sent and never queued, whatever the offline layer would have done
    ///   with the same path unprefixed;
    /// - nothing it does flushes the queue or warms the cache: those are the
    ///   owner's.
    public nonisolated func scoped(toStudent id: Int) -> APIClient {
        APIClient(parent: parent ?? self, scopePrefix: LogbookOwner.studentPrefix(id))
    }

    /// The client for whoever's logbook this is: a read-only one under their
    /// prefix, as ``scoped(toStudent:)`` describes, or this one for your own.
    public nonisolated func scoped(to owner: LogbookOwner) -> APIClient {
        guard owner.isReadOnly else { return parent ?? self }
        return APIClient(parent: parent ?? self, scopePrefix: owner.apiPrefix)
    }

    /// Replay anything queued. Safe to call often — it no-ops on an empty queue.
    @discardableResult
    public func flushQueue() async -> OfflineStore.SyncStatus? {
        guard let offline, await offline.pendingCount() > 0 else { return nil }
        return try? await offline.flush { [weak self] method, path, body in
            guard let self else { throw APIError.transport("client went away") }
            let response = try await self.rawSend(
                method, path, query: nil, body: body, authenticated: true, prefix: "/api"
            )
            return (status: response.status, body: response.data)
        }
    }

    public func syncStatus() async -> OfflineStore.SyncStatus? {
        await offline?.syncStatus()
    }

    /// Acknowledge dropped writes, so the banner stops reporting them.
    public func clearSyncFailures() async {
        await offline?.clearFailed()
    }

    /// Sign-out: drop the cached logbook and any unsent writes.
    public func clearOffline() async {
        try? await offline?.clear()
    }

    /// The real id a row created offline was given, once its create flushed. Screens
    /// parked on a temp id follow it here rather than 404ing against the server.
    public func resolveTempId(_ id: Int) async -> Int? {
        guard let offline else { return nil }
        return try? await offline.resolveId(id)
    }

    /// Pull every event's detail into the cache, so an event you never opened still
    /// reads in the paddock. The counterpart to `public/js/prefetch.js`, and the
    /// difference between "offline works" and "offline works for the two events you
    /// happened to tap": signal is gone *before* you need the data.
    ///
    /// Cheap on repeat visits — a row whose cached copy is already at the server's
    /// `updated_at` (migration 0011, trigger-maintained) is skipped without a
    /// request. Failures are ignored: this is a warm-up, not a load.
    public func warmCache(for events: [Event]) async {
        guard let offline else { return }
        for row in events where !OfflineStore.isTemp(row.id) {
            if let cached = try? await offline.cachedGet("/events/\(row.id)"),
               let detail = try? decoder.decode(EventDetail.self, from: cached),
               detail.event.updatedAt == row.updatedAt {
                continue
            }
            _ = try? await event(id: row.id)
        }
    }

    /// Trailing slashes would double up when paths are appended.
    private static func normalize(_ url: URL) -> URL {
        guard url.absoluteString.hasSuffix("/") else { return url }
        return URL(string: String(url.absoluteString.dropLast())) ?? url
    }

    public var serverURL: URL { baseURL }

    /// Point the client at another instance — the hosted app, a self-hosted
    /// deploy, or `wrangler dev` on the LAN.
    public func setServerURL(_ url: URL) {
        baseURL = Self.normalize(url)
    }

    // MARK: - Account

    public func me() async throws -> Me {
        try await get("/me", as: Me.self)
    }

    /// Replace the prep-checklist template. An empty list clears it, putting the
    /// user back on `EventDates.DEFAULT_CHECKLIST` rather than leaving them with
    /// nothing to start a checklist from — the server treats `[]` and null alike.
    public func updateChecklistTemplate(_ items: [String]) async throws {
        _ = try await send(
            "PUT", "/me/checklist-template",
            body: ChecklistTemplateDraft(checklistTemplate: items.isEmpty ? nil : items),
            as: OKResponse.self
        )
    }

    /// Choose the unit system the logbook is shown in. Display-only — nothing
    /// stored changes — so there is no "clear": the server always answers one of
    /// the two, imperial for an account that never chose.
    public func setUnits(_ units: UnitSystem) async throws {
        _ = try await send("PUT", "/me/units", body: UnitsDraft(units: units), as: OKResponse.self)
    }

    // MARK: - Events

    public func events(trackId: Int? = nil) async throws -> [Event] {
        let query = trackId.map { [URLQueryItem(name: "track_id", value: String($0))] }
        return try await get("/events", query: query, as: [Event].self)
    }

    public func event(id: Int) async throws -> EventDetail {
        try await get("/events/\(id)", as: EventDetail.self)
    }

    /// Returns the new event's id.
    @discardableResult
    public func createEvent(_ draft: EventDraft) async throws -> Int {
        try await send("POST", "/events", body: draft, as: CreatedID.self).id
    }

    public func updateEvent(id: Int, _ patch: EventPatch) async throws {
        _ = try await send("PUT", "/events/\(id)", body: patch, as: OKResponse.self)
    }

    public func deleteEvent(id: Int) async throws {
        _ = try await send("DELETE", "/events/\(id)", body: NoBody?.none, as: OKResponse.self)
    }

    // MARK: - Sessions and laps

    /// Returns the new session's id. Laps, trace and channels can all ride along
    /// in the same request — this is what the recorder saves.
    @discardableResult
    public func createSession(eventId: Int, _ draft: SessionDraft) async throws -> Int {
        try await send("POST", "/events/\(eventId)/sessions", body: draft, as: CreatedID.self).id
    }

    public func updateSession(id: Int, _ patch: SessionPatch) async throws {
        _ = try await send("PUT", "/sessions/\(id)", body: patch, as: OKResponse.self)
    }

    public func deleteSession(id: Int) async throws {
        _ = try await send("DELETE", "/sessions/\(id)", body: NoBody?.none, as: OKResponse.self)
    }

    /// Append laps to an existing session. Lap numbers continue from the last
    /// one stored.
    public func appendLaps(sessionId: Int, laps: [Int]) async throws {
        _ = try await send(
            "POST", "/sessions/\(sessionId)/laps",
            body: LapsBody(laps: laps), as: OKResponse.self
        )
    }

    public func deleteLap(id: Int) async throws {
        _ = try await send("DELETE", "/laps/\(id)", body: NoBody?.none, as: OKResponse.self)
    }

    private struct LapsBody: Encodable {
        var laps: [Int]
    }

    // MARK: - Setup sheets (NS-40)

    /// The copy-forward prefill for a blank day's form: the latest earlier
    /// day's sheet, else the car's last event's — nil when there is nothing to
    /// copy. Pro on the server, like every setup route.
    public func setupPrefill(eventId: Int, day: Int) async throws -> SetupSheet? {
        try await get(
            "/events/\(eventId)/setups/prefill",
            query: [URLQueryItem(name: "day", value: String(day))],
            as: SetupPrefill.self
        ).data
    }

    /// Writes one day's sheet, replacing whatever was there. Queues offline,
    /// like the web's (`QUEUEABLE`), and the queued write patches the cached
    /// event so the notebook shows it at once.
    public func putSetup(eventId: Int, day: Int, _ sheet: SetupSheet) async throws {
        _ = try await send("PUT", "/events/\(eventId)/setups/\(day)", body: sheet, as: OKResponse.self)
    }

    public func deleteSetup(eventId: Int, day: Int) async throws {
        _ = try await send("DELETE", "/events/\(eventId)/setups/\(day)", body: NoBody?.none, as: OKResponse.self)
    }

    // MARK: - The car's setup (NS-61)

    /// `PUT /vehicles/:id/setups/:date` body.
    private struct VehicleSetupBody: Encodable {
        var data: SetupSheet
        var note: String?
    }

    /// What a car's first baseline form starts from: its last event's sheet
    /// narrowed to the baseline keys — nil when it has none. Later entries copy
    /// the entry before them, which `garage()` already carries. Pro.
    public func vehicleSetupPrefill(vehicleId: Int) async throws -> SetupSheet? {
        try await get("/vehicles/\(vehicleId)/setups/prefill", as: SetupPrefill.self).data
    }

    /// Upserts the car's entry for a date (idempotent: keyed by `effective_on`).
    /// Live only, like every garage write — a baseline is set at home, and the
    /// server refuses a sheet with no baseline key. Pro.
    public func putVehicleSetup(vehicleId: Int, date: String, _ sheet: SetupSheet, note: String?) async throws {
        _ = try await send(
            "PUT", "/vehicles/\(vehicleId)/setups/\(date)",
            body: VehicleSetupBody(data: sheet, note: note), as: OKResponse.self)
    }

    public func deleteVehicleSetup(vehicleId: Int, date: String) async throws {
        _ = try await send(
            "DELETE", "/vehicles/\(vehicleId)/setups/\(date)", body: NoBody?.none, as: OKResponse.self)
    }

    /// Stand-in body type for requests that don't have one.
    private struct NoBody: Encodable {}

    /// Toggle the per-track leaderboard opt-in, and optionally the lap-sharing
    /// consent stacked on it (NS-35). Deliberately a live write, never queued
    /// offline: publishing your name — still less your telemetry — is not
    /// something to replay silently later. Passing nil for `shareLaps` leaves
    /// the stored value alone.
    public func setLeaderboardOptIn(_ optIn: Bool, shareLaps: Bool? = nil) async throws {
        _ = try await send(
            "PUT", "/me/leaderboard",
            body: LeaderboardOptInDraft(optIn: optIn, shareLaps: shareLaps),
            as: OKResponse.self
        )
    }

    // MARK: - Tracks

    public func tracks() async throws -> [Track] {
        try await get("/tracks", as: [Track].self)
    }

    /// The per-track community leaderboard: opted-in users' best laps at the same
    /// catalog track. `catalogId` nil means the catalog doesn't know this track —
    /// no cross-user identity, so no leaderboard.
    public func trackLeaderboard(id: Int) async throws -> TrackLeaderboard {
        try await get("/tracks/\(id)/leaderboard", as: TrackLeaderboard.self)
    }

    /// Corner trends across events (NS-59): one lap per telemetry event here for
    /// one car, cut into one corner list. Pro — a free account gets a 402, so
    /// ask `Entitlement.canViewCornerTrends` first and draw the offer instead.
    /// A plain cached read: each car's answer is its own cache entry, and the
    /// card reads offline from whichever were fetched.
    public func cornerTrends(
        trackId: Int, vehicleId: CornerTrends.VehicleChoice = .latest
    ) async throws -> CornerTrends {
        let query = vehicleId.queryValue.map { [URLQueryItem(name: "vehicle_id", value: $0)] }
        return try await get("/tracks/\(trackId)/corners", query: query, as: CornerTrends.self)
    }

    /// Season Wrapped (NS-36): one calendar year's numbers, computed by the
    /// server. A year with no past events is a 404 (`APIError` with status 404),
    /// which the story shows as "No track days in <year> — yet" rather than as
    /// an error. `pro` is nil for a free account.
    public func wrapped(year: Int) async throws -> Wrapped {
        try await get("/wrapped/\(year)", as: Wrapped.self)
    }

    /// The season's link-preview image (#155): the 1200×630 poster as a JPEG,
    /// which the share page then names as its `og:image`. Free, like the share.
    /// Straight to the transport, past the offline layer: a picture is not
    /// something to queue and replay — the next visit to the story sends it —
    /// and never for a coach reading a student, whose share link it isn't.
    public func putWrappedImage(year: Int, jpeg: Data) async throws {
        guard scopePrefix == nil else { throw APIError.readOnly }
        let response: (status: Int, data: Data)
        do {
            response = try await rawSend(
                "PUT", "/wrapped/\(year)/image", query: nil, body: jpeg, authenticated: true, prefix: "/api",
                contentType: "image/jpeg"
            )
        } catch {
            throw APIError.transport(error.localizedDescription)
        }
        guard (200..<300).contains(response.status) else {
            throw APIError.from(status: response.status, body: response.data)
        }
    }

    /// One shared leaderboard lap, opened from a row whose `lapId` is non-nil
    /// (NS-35). `id` is the viewer's own track — a lap is only reachable from a
    /// track the viewer actually has — and the server re-checks every condition,
    /// answering 404 rather than 403 for anything it will not publish.
    public func leaderboardLap(trackId: Int, lapId: Int) async throws -> LeaderboardLap {
        try await get("/tracks/\(trackId)/leaderboard/laps/\(lapId)", as: LeaderboardLap.self)
    }

    /// The seeded canonical catalog behind the event form's name suggestions.
    public func catalog() async throws -> [CatalogTrack] {
        try await get("/catalog", as: [CatalogTrack].self)
    }

    /// The seeded car catalog (#221): every generation with its wheelbase,
    /// steering ratio and provenance, ordered for a picker. Small enough to
    /// ship whole, so it reads offline from the response cache.
    public func carCatalog() async throws -> [CatalogCar] {
        try await get("/car-catalog", as: [CatalogCar].self)
    }

    public func updateTrack(id: Int, _ patch: TrackPatch) async throws {
        _ = try await send("PUT", "/tracks/\(id)", body: patch, as: OKResponse.self)
    }

    public func deleteTrack(id: Int) async throws {
        _ = try await send("DELETE", "/tracks/\(id)", body: NoBody?.none, as: OKResponse.self)
    }

    // MARK: - Garage

    /// The user's vehicles — enough to pre-fill an event's car from the default.
    public func vehicles() async throws -> [Vehicle] {
        try await get("/vehicles", as: [Vehicle].self)
    }

    /// The whole garage in one payload: every vehicle with its accrued track
    /// hours and its parts, each carrying measurements and a server-computed wear
    /// estimate. One round trip backs both the garage page and the dashboard's
    /// maintenance strip.
    ///
    /// **Reads cache, writes don't queue.** This GET falls back to the offline
    /// cache like any other, so the garage is readable in the paddock — but every
    /// mutation below needs a live server and fails offline with its normal
    /// error, because their effects (defaulted expected life, the retire-and-
    /// replace of a refresh, the recomputed wear on every other part) can't be
    /// mirrored locally. See the queueable whitelist in `OfflineStore`.
    public func garage() async throws -> [GarageVehicle] {
        try await get("/garage", as: [GarageVehicle].self)
    }

    /// The per-session steering fits behind the vehicle form's measured-ratio
    /// line (#223). Its own read rather than a field on the garage, because the
    /// server fits the car's recent session blobs to answer it — worth doing
    /// when the form is open, not on every dashboard load. Pro, like the garage.
    public func steeringFits(vehicleId: Int) async throws -> SteeringFits {
        try await get("/vehicles/\(vehicleId)/steering-fit", as: SteeringFits.self)
    }

    public func createVehicle(_ draft: VehicleDraft) async throws -> Vehicle {
        try await send("POST", "/vehicles", body: draft, as: Vehicle.self)
    }

    public func updateVehicle(id: Int, _ patch: VehiclePatch) async throws {
        _ = try await send("PUT", "/vehicles/\(id)", body: patch, as: OKResponse.self)
    }

    /// Deleting a vehicle takes its parts and measurements with it. Events keep
    /// their free-text car name and simply stop being linked.
    public func deleteVehicle(id: Int) async throws {
        _ = try await send("DELETE", "/vehicles/\(id)", body: NoBody?.none, as: OKResponse.self)
    }

    public func createPart(vehicleId: Int, _ draft: PartDraft) async throws -> Int {
        try await send("POST", "/vehicles/\(vehicleId)/parts", body: draft, as: CreatedID.self).id
    }

    public func updatePart(id: Int, _ patch: PartPatch) async throws {
        _ = try await send("PUT", "/parts/\(id)", body: patch, as: OKResponse.self)
    }

    /// Deletes the part **and its measurements**. Retiring keeps the history;
    /// this doesn't.
    public func deletePart(id: Int) async throws {
        _ = try await send("DELETE", "/parts/\(id)", body: NoBody?.none, as: OKResponse.self)
    }

    /// One-tap replacement: retires this part as of the swap date and installs a
    /// same-spec successor, so accrued hours reset without re-entering the part.
    public func refreshPart(id: Int, _ draft: PartRefreshDraft = PartRefreshDraft()) async throws -> PartRefresh {
        try await send("POST", "/parts/\(id)/refresh", body: draft, as: PartRefresh.self)
    }

    /// Puts a spare back on the car (migration 0029), taking off whatever shares
    /// its place; answers the ids it took off. Live only, like every garage write.
    public func equipPart(id: Int, _ draft: PartEquipDraft = PartEquipDraft()) async throws -> PartEquip {
        try await send("POST", "/parts/\(id)/equip", body: draft, as: PartEquip.self)
    }

    /// When the part last went on the car, edited after the fact (migration
    /// 0030): moves its latest mount's start, and whatever came off the car at
    /// the old point with it. Answers the ids that moved.
    public func editPartMount(id: Int, _ draft: PartMountDraft) async throws -> PartMountEdit {
        try await send("PUT", "/parts/\(id)/mount", body: draft, as: PartMountEdit.self)
    }

    /// Takes a part off the car without retiring it — it goes to the shelf.
    public func unequipPart(id: Int, _ draft: PartEquipDraft = PartEquipDraft()) async throws {
        _ = try await send("POST", "/parts/\(id)/unequip", body: draft, as: OKResponse.self)
    }

    public func addMeasurement(partId: Int, _ draft: MeasurementDraft) async throws -> Int {
        try await send("POST", "/parts/\(partId)/measurements", body: draft, as: CreatedID.self).id
    }

    public func deleteMeasurement(partId: Int, id: Int) async throws {
        _ = try await send(
            "DELETE", "/parts/\(partId)/measurements/\(id)", body: NoBody?.none, as: OKResponse.self
        )
    }

    // MARK: - Billing (NS-32)

    /// Hand a verified StoreKit transaction to the server, which verifies the JWS
    /// itself and upserts the subscription row. **The caller finishes the
    /// transaction only after this returns** — a `finish()` before the server has
    /// the row is how a paying user ends up free. Every billing route answers with
    /// the fresh entitlement so the UI can update without a second round trip.
    ///
    /// Never queued offline: a purchase the server hasn't seen is redelivered by
    /// StoreKit (`Transaction.updates`, `Transaction.unfinished`) until it is
    /// finished, which is a better queue than ours — it survives reinstalls.
    public func verifyAppleTransaction(jws: String, renewalJws: String? = nil) async throws -> BillingResponse {
        try await send(
            "POST", "/billing/apple",
            body: AppleTransactionBody(jws: jws, renewalJws: renewalJws), as: BillingResponse.self
        )
    }

    /// The paid-app grandfather claim: the `AppTransaction` JWS, once per account.
    /// A 409 means the app transaction is already bound to another account, which
    /// the caller treats as done rather than retrying.
    public func claimAppleLegacy(jws: String) async throws -> BillingResponse {
        try await send("POST", "/billing/apple/legacy", body: AppleLegacyBody(jws: jws), as: BillingResponse.self)
    }

    // MARK: - Sharing

    public func shareSlug(_ slug: String) async throws -> String {
        try await send("PUT", "/share", body: SlugBody(slug: slug), as: ShareSlug.self).slug
    }

    public func clearShare() async throws {
        _ = try await send("DELETE", "/share", body: NoBody?.none, as: OKResponse.self)
    }

    /// The public share page. Unauthenticated on purpose — no token is sent.
    public func sharedLogbook(slug: String) async throws -> ShareData {
        try await get("/share/\(slug)", authenticated: false, as: ShareData.self)
    }

    private struct SlugBody: Encodable {
        var slug: String
    }

    // MARK: - Push notifications (NS-54)

    /// Register this app session's phone for coach-comment notifications.
    /// Re-registering replaces the session's row, and a token another account
    /// held moves here. Live, **never queued**: a registration replayed later
    /// could land on a session that has since signed out.
    public func registerPushDevice(platform: PushPlatform, token: String) async throws {
        _ = try await send(
            "PUT", "/push/device", body: PushDeviceDraft(platform: platform, token: token), as: OKResponse.self
        )
    }

    /// Stop notifying this phone (Settings' toggle). Idempotent, and live.
    /// Signing out unregisters on its own — the server deletes the device
    /// with the session — so this is only the toggle's.
    public func unregisterPushDevice() async throws {
        _ = try await send("DELETE", "/push/device", body: NoBody?.none, as: OKResponse.self)
    }

    // MARK: - Sharing one event, session, lap or comparison (NS-48, NS-56)

    /// Share an event, a session, a lap or two laps compared: the existing link
    /// if there is one (200), else a new one (201). Free. A live write, **never
    /// queued**: a link minted later by a replay would be a link nobody was
    /// shown — the sheet says *Sharing needs a connection* instead.
    public func createItemShare(_ target: ItemShareTarget) async throws -> ItemShareLink {
        try await send("POST", target.ownerPath, body: NoBody?.none, as: ItemShareLink.self)
    }

    /// The item's link, or nil when it isn't shared (the server's 404
    /// `not shared`). Read past the cache: a link that was stopped elsewhere
    /// must not come back from an offline copy.
    public func itemShare(_ target: ItemShareTarget) async throws -> ItemShareLink? {
        do {
            return try await get(target.ownerPath, cached: false, as: ItemShareLink.self)
        } catch let error as APIError where error.status == 404 {
            return nil
        }
    }

    /// *Stop sharing*: the link answers 404 from now on. Live, never queued.
    public func deleteItemShare(_ target: ItemShareTarget) async throws {
        _ = try await send("DELETE", target.ownerPath, body: NoBody?.none, as: OKResponse.self)
    }

    /// What a `/share/e/<token>`, `/share/s/<token>` or `/share/l/<token>` link
    /// shows (a comparison is ``sharedCompare(token:)``). Unauthenticated
    /// — no token is sent — and read past the cache like the coach invite's
    /// preview, since the path carries the link's whole permission and a copy
    /// kept offline would outlive *Stop sharing*.
    public func sharedItem(kind: ItemShareKind, token: String) async throws -> SharedItem {
        if let parent { return try await parent.sharedItem(kind: kind, token: token) }
        return try await get(
            "/share/\(kind.pathLetter)/\(Self.pathSegment(token))",
            authenticated: false, cached: false, as: SharedItem.self
        )
    }

    /// What a `/share/c/<token>` link shows (NS-56): two laps, A against B.
    /// Unauthenticated and read past the cache, like ``sharedItem(kind:token:)``.
    public func sharedCompare(token: String) async throws -> SharedCompare {
        if let parent { return try await parent.sharedCompare(token: token) }
        return try await get(
            "/share/\(ItemShareKind.compare.pathLetter)/\(Self.pathSegment(token))",
            authenticated: false, cached: false, as: SharedCompare.self
        )
    }

    /// A signed URL for a best-lap video on a shared item, for an hour — present
    /// only while the owner has Pro. Unauthenticated and uncached, as above.
    public func sharedClipURL(kind: ItemShareKind, token: String, clipId: Int) async throws -> ClipURL {
        if let parent { return try await parent.sharedClipURL(kind: kind, token: token, clipId: clipId) }
        return try await get(
            "/share/\(kind.pathLetter)/\(Self.pathSegment(token))/clips/\(clipId)/url",
            authenticated: false, cached: false, as: ClipURL.self
        )
    }

    // MARK: - Coaching (NS-38)

    /// Both directions of the grant in one read: the coaches reading your
    /// logbook, the students whose logbooks you read, and your open invites.
    public func coaching() async throws -> Coaching {
        try await get("/coaching", as: Coaching.self)
    }

    /// Mint a single-use, 7-day invite link (Pro — a 402 for a free account).
    /// The link is in this answer and nowhere else: the server keeps its hash.
    public func createCoachInvite() async throws -> CoachInvite {
        try await send("POST", "/coaching/invites", body: NoBody?.none, as: CoachInvite.self)
    }

    public func withdrawCoachInvite(id: Int) async throws {
        _ = try await send("DELETE", "/coaching/invites/\(id)", body: NoBody?.none, as: OKResponse.self)
    }

    /// The accept screen's preview. **Never cached**: the path carries the
    /// token, and a stale answer about a single-use link would be wrong anyway —
    /// the web reads past its offline layer for the same reason.
    public func coachInvitePreview(token: String) async throws -> InvitePreview {
        try await get("/coaching/invites/\(Self.pathSegment(token))", cached: false, as: InvitePreview.self)
    }

    public func acceptCoachInvite(token: String) async throws -> InviteAccepted {
        try await send(
            "POST", "/coaching/invites/\(Self.pathSegment(token))/accept",
            body: NoBody?.none, as: InviteAccepted.self
        )
    }

    /// The student stops sharing with a coach.
    public func removeCoach(id: Int) async throws {
        _ = try await send("DELETE", "/coaching/coaches/\(id)", body: NoBody?.none, as: OKResponse.self)
    }

    /// The coach stops coaching a student — and forgets what this device kept of
    /// their logbook, which the grant no longer covers.
    public func leaveStudent(id: Int) async throws {
        _ = try await send("DELETE", "/coaching/students/\(id)", body: NoBody?.none, as: OKResponse.self)
        await forgetStudent(id)
    }

    /// Drop every cached response of a student's logbook — `forgetStudent` in
    /// `public/app.js`. Called when the grant is gone (a 404 from their profile
    /// under the mount) or when the coach leaves.
    public func forgetStudent(_ id: Int) async {
        if let parent { return await parent.forgetStudent(id) }
        try? await offline?.removeCachedPrefix(LogbookOwner.studentPrefix(id) + "/")
        // …and the coach's own comment thread on them (NS-52), which is read
        // through the coach's routes rather than the mount.
        try? await offline?.removeCachedPrefix(Self.commentsBase(studentId: id) + "/")
    }

    // MARK: - Coach comments (NS-52)

    // The one exception to the read-only seam: a coach comments on a student's
    // logbook through the coach's **own** routes, `/coaching/students/<id>/…`,
    // where the server checks the grant in the statement. So every method here
    // goes to the unscoped client — a scoped one hands the call to its parent
    // rather than prefixing it or refusing the write — and every write is
    // live, absent from the queueable whitelist: *"Commenting needs a
    // connection."* The reads are ordinary cached GETs.

    /// Where an owner's comment routes live: nothing for your own logbook,
    /// `/coaching/students/<id>` for a student's.
    static func commentsBase(studentId: Int?) -> String {
        studentId.map { "/coaching/students/\($0)" } ?? ""
    }

    /// The comments on an event: every thread with `coaches` on your own, your
    /// own thread on a student's.
    public func eventComments(eventId: Int, owner: LogbookOwner) async throws -> EventComments {
        if let parent { return try await parent.eventComments(eventId: eventId, owner: owner) }
        return try await get(
            "\(Self.commentsBase(studentId: owner.studentId))/events/\(eventId)/comments", as: EventComments.self
        )
    }

    /// Write a comment on a session, a lap of it, or a place on that lap. On a
    /// student's logbook it starts or continues the caller's own thread; on
    /// your own it is a reply into `coachId`'s.
    public func postComment(
        sessionId: Int, owner: LogbookOwner, coachId: Int?, body: String, lapId: Int?, distM: Int?
    ) async throws -> CoachComment {
        if let parent {
            return try await parent.postComment(
                sessionId: sessionId, owner: owner, coachId: coachId, body: body, lapId: lapId, distM: distM
            )
        }
        let payload = NewComment(
            coachId: owner.isReadOnly ? nil : coachId, body: body, lapId: lapId, distM: lapId == nil ? nil : distM
        )
        return try await send(
            "POST", "\(Self.commentsBase(studentId: owner.studentId))/sessions/\(sessionId)/comments",
            body: payload, as: CommentSaved.self
        ).comment
    }

    /// Mark the event's comments the caller didn't write as read.
    public func markCommentsSeen(eventId: Int, owner: LogbookOwner) async throws -> CommentsSeen {
        if let parent { return try await parent.markCommentsSeen(eventId: eventId, owner: owner) }
        return try await send(
            "POST", "\(Self.commentsBase(studentId: owner.studentId))/events/\(eventId)/comments/seen",
            body: NoBody?.none, as: CommentsSeen.self
        )
    }

    /// Edit your own comment.
    public func updateComment(id: Int, body: String) async throws -> CoachComment {
        if let parent { return try await parent.updateComment(id: id, body: body) }
        return try await send("PUT", "/comments/\(id)", body: EditedComment(body: body), as: CommentSaved.self).comment
    }

    /// Delete your own comment, or — as the owner — any comment in your logbook.
    public func deleteComment(id: Int) async throws {
        if let parent { return try await parent.deleteComment(id: id) }
        _ = try await send("DELETE", "/comments/\(id)", body: NoBody?.none, as: OKResponse.self)
    }

    /// What was said to the caller, both roles at once, newest first.
    public func commentFeed() async throws -> CommentFeed {
        if let parent { return try await parent.commentFeed() }
        return try await get("/coaching/comments", as: CommentFeed.self)
    }

    struct NewComment: Encodable {
        var coachId: Int?
        var body: String
        var lapId: Int?
        var distM: Int?
        enum CodingKeys: String, CodingKey {
            case body
            case coachId = "coach_id"
            case lapId = "lap_id"
            case distM = "dist_m"
        }
    }

    private struct EditedComment: Encodable {
        var body: String
    }

    /// Your driver profile — or, on a client scoped to a student, theirs, with
    /// their tier in `pro`. A 404 there means the grant is gone.
    public func profile() async throws -> ProfileResponse {
        try await get("/me/profile", as: ProfileResponse.self)
    }

    /// Save the driver profile; nil clears it. Answers the profile as stored,
    /// trimmed, or a 400 naming the rule that failed. A live write, never
    /// queued — like the other `/me` preferences.
    @discardableResult
    public func saveProfile(_ profile: DriverProfile?) async throws -> DriverProfile? {
        try await send("PUT", "/me/profile", body: ProfileBody(profile: profile), as: ProfileSaved.self).profile
    }

    /// Encodes `profile` even when nil, since null is how the server hears "clear".
    private struct ProfileBody: Encodable {
        var profile: DriverProfile?

        func encode(to encoder: any Encoder) throws {
            var container = encoder.container(keyedBy: CodingKeys.self)
            try container.encode(profile, forKey: .profile)
        }

        enum CodingKeys: String, CodingKey { case profile }
    }

    // MARK: - Best-lap video (NS-45)

    /// Start — or resume — the upload of a session's best-lap clip. Pro (a 402
    /// for a free account); a 409 says *clip storage full* or *lap already has a
    /// clip*. Never queued: `ClipUploadQueue` is the clip's queue, and it waits
    /// for a temp session id to become real before it gets here.
    public func createClip(sessionId: Int, _ body: ClipCreateBody) async throws -> ClipUploadStart {
        try await send("POST", "/sessions/\(sessionId)/clip", body: body, as: ClipUploadStart.self)
    }

    /// Stitch the parts. A 409 because parts are missing is thrown as
    /// ``ClipMissingParts`` carrying the server's list, so exactly those go up
    /// again; a clip already ready answers itself, so a retry is harmless.
    public func completeClip(id: Int) async throws -> LapClip {
        guard scopePrefix == nil else { throw APIError.readOnly }
        let response = try await rawSend(
            "POST", "/clips/\(id)/complete", query: nil, body: nil, authenticated: true, prefix: "/api"
        )
        if response.status == 409,
           let body = try? decoder.decode(ClipMissingPartsBody.self, from: response.data),
           let missing = body.missing {
            throw ClipMissingParts(missing: missing)
        }
        guard (200..<300).contains(response.status) else {
            throw APIError.from(status: response.status, body: response.data)
        }
        do {
            return try decoder.decode(LapClip.self, from: response.data)
        } catch {
            throw APIError.decoding("/clips/\(id)/complete: \(error)")
        }
    }

    /// Free, always: a lapsed driver can remove their video. Live, never queued
    /// — an offline delete would leave the lap page offering a clip the server
    /// still holds.
    public func deleteClip(id: Int) async throws {
        _ = try await send("DELETE", "/clips/\(id)", body: NoBody?.none, as: OKResponse.self)
    }

    /// A URL that plays for an hour. Read past the cache — a signed URL cached
    /// offline would be an expired one by the time it was read back — and, under
    /// a coach's scoped client, the student's clip with the student's tier.
    public func clipURL(id: Int) async throws -> ClipURL {
        try await get("/clips/\(id)/url", cached: false, as: ClipURL.self)
    }

    // MARK: - Heart rate on laps (NS-63)
    //
    // The driver's own, so a student's client refuses every call here before it
    // is sent, and live only: no answer is cached on the device, and no write
    // waits in the offline queue (a reading not sent is still in the health
    // store next time).

    /// Turn it on or off. Off deletes every reading the server has stored.
    public func setHeartRate(on: Bool) async throws {
        guard scopePrefix == nil else { throw APIError.readOnly }
        _ = try await send("PUT", "/me/heart-rate", body: HeartRateSwitch(on: on), cached: false, as: OKResponse.self)
    }

    /// What Settings shows: the switch, and the latest session with a reading.
    public func heartRateSettings() async throws -> HeartRateSettings {
        guard scopePrefix == nil else { throw APIError.readOnly }
        return try await get("/me/heart-rate", cached: false, as: HeartRateSettings.self)
    }

    /// Delete every stored reading, leaving the switch as it is.
    public func deleteHeartRate() async throws {
        guard scopePrefix == nil else { throw APIError.readOnly }
        _ = try await send("DELETE", "/me/heart-rate", body: NoBody?.none, cached: false, as: OKResponse.self)
    }

    /// Store a session's readings, replacing what it had. 409 when the switch is
    /// off, or when the driver has deleted this session's (`again`); 404 when the
    /// session is gone. Either way the phone stops looking.
    public func putHeartRate(sessionId: Int, _ body: SessionHeartRate) async throws -> HeartRateStored {
        guard scopePrefix == nil else { throw APIError.readOnly }
        return try await send("PUT", "/sessions/\(sessionId)/heart-rate", body: body, cached: false, as: HeartRateStored.self)
    }

    /// Delete one session's readings.
    public func deleteHeartRate(sessionId: Int) async throws {
        guard scopePrefix == nil else { throw APIError.readOnly }
        _ = try await send("DELETE", "/sessions/\(sessionId)/heart-rate", body: NoBody?.none, cached: false, as: OKResponse.self)
    }

    /// An event's laps that have readings (Pro).
    public func eventHeartRate(eventId: Int) async throws -> EventHeartRate {
        guard scopePrefix == nil else { throw APIError.readOnly }
        return try await get("/events/\(eventId)/heart-rate", cached: false, as: EventHeartRate.self)
    }

    /// Imported sessions whose recording's file name carries a date and time, for
    /// *Sync rates*.
    public func pastHeartRateSessions() async throws -> HeartRatePastSessions {
        guard scopePrefix == nil else { throw APIError.readOnly }
        return try await get("/me/heart-rate/past", cached: false, as: HeartRatePastSessions.self)
    }

    /// Store where in its recording each of a session's laps began.
    public func putLapStarts(sessionId: Int, _ laps: [HeartRatePast.LapStart]) async throws -> HeartRateStored {
        guard scopePrefix == nil else { throw APIError.readOnly }
        return try await send("PUT", "/sessions/\(sessionId)/lap-starts", body: LapStartsBody(laps: laps), cached: false, as: HeartRateStored.self)
    }

    private struct LapStartsBody: Encodable { let laps: [HeartRatePast.LapStart] }
    private struct HeartRateSwitch: Encodable { let on: Bool }

    // MARK: - Publish to YouTube (NS-46)

    /// A single-use, 5-minute address to open in the system browser: the phone
    /// can't hand its bearer token to one, so the server mints a ticket. 404
    /// while the feature isn't available to this account.
    public func youTubeConnectURL() async throws -> URL {
        try await send("POST", "/youtube/connect", body: NoBody?.none, as: YouTubeConnect.self).url
    }

    /// Revoke the grant at Google and forget it. Free, always; videos already
    /// uploaded stay on YouTube.
    public func disconnectYouTube() async throws {
        _ = try await send("DELETE", "/youtube", body: NoBody?.none, as: OKResponse.self)
    }

    /// The form's pre-filled title, description and visibility (Pro). Past the
    /// cache: a draft read back offline would offer a form that can't be sent.
    public func youTubeDraft(clipId: Int) async throws -> YouTubeDraft {
        guard scopePrefix == nil else { throw APIError.readOnly }
        return try await get("/clips/\(clipId)/youtube/draft", cached: false, as: YouTubeDraft.self)
    }

    /// Queue the upload (Pro; the server does the copying). Live, never queued
    /// offline — publishing is not something to replay silently later.
    public func startYouTubeUpload(clipId: Int, _ body: YouTubeUploadBody) async throws -> YouTubeUpload {
        try await send("POST", "/clips/\(clipId)/youtube", body: body, as: YouTubeUpload.self)
    }

    /// Where an upload has got to — the lap page's status line, polled.
    public func youTubeUpload(clipId: Int) async throws -> YouTubeUpload {
        guard scopePrefix == nil else { throw APIError.readOnly }
        return try await get("/clips/\(clipId)/youtube", cached: false, as: YouTubeUpload.self)
    }

    private struct YouTubeConnect: Decodable { let url: URL }

    // MARK: - The AI Coach (#320, NS-58)

    /// The two headers every AI Coach request carries. The key is the driver's
    /// own, sent per request and never stored by the server.
    private static func aiCoachHeaders(_ credential: AICoachCredential) -> [String: String] {
        var headers = ["X-TE-AI-Provider": credential.provider]
        if let key = credential.key, !key.isEmpty { headers["X-TE-AI-Key"] = key }
        return headers
    }

    /// `POST /api/ai/coach`, read as it streams: `.text` and `.tool` as they
    /// arrive, then exactly one `.finished` with how it ended — the web's
    /// `streamCoach`. Cancelling the consuming task cancels the request and
    /// ends the stream with no `.finished`.
    ///
    /// **Off the offline layer**: never cached, never queued, straight to the
    /// transport — and never on a student's client (the AI Coach is for your
    /// own logbook only; `/api/students/:id/ai/coach` is a 404 anyway).
    public func aiCoach(_ body: AICoachRequest, credential: AICoachCredential) -> AsyncStream<AICoachStreamEvent> {
        let prepared: Result<URLRequest, APIError>
        if scopePrefix != nil {
            prepared = .failure(.readOnly)
        } else {
            prepared = Result {
                var request = URLRequest(url: try url(for: "/ai/coach", query: nil, prefix: "/api"))
                request.httpMethod = "POST"
                request.httpBody = try encoder.encode(body)
                request.setValue("application/json", forHTTPHeaderField: "Content-Type")
                request.setValue("text/event-stream", forHTTPHeaderField: "Accept")
                for (name, value) in Self.aiCoachHeaders(credential) { request.setValue(value, forHTTPHeaderField: name) }
                return request
            }.mapError { $0 as? APIError ?? .transport("\($0)") }
        }
        let tokens = tokens
        let session = session
        return AsyncStream { continuation in
            let task = Task {
                guard case .success(var request) = prepared else {
                    continuation.yield(.finished(.error(status: 404, error: APIError.readOnly.message)))
                    continuation.finish()
                    return
                }
                if let token = await tokens.currentToken() {
                    request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
                }
                let outcome = await Self.readCoachStream(request, session: session) { continuation.yield($0) }
                if let outcome { continuation.yield(.finished(outcome)) }
                continuation.finish()
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }

    /// The transport half of ``aiCoach(_:credential:)``: nil when cancelled.
    private static func readCoachStream(
        _ request: URLRequest,
        session: URLSession,
        yield: (AICoachStreamEvent) -> Void
    ) async -> AICoachOutcome? {
        let bytes: URLSession.AsyncBytes
        let response: URLResponse
        do {
            (bytes, response) = try await session.bytes(for: request)
        } catch {
            return Task.isCancelled ? nil : .offline
        }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 401 { return .unauthorized }
        if status == 402 { return .paywall }
        guard (200..<300).contains(status) else {
            var data = Data()
            do { for try await b in bytes { data.append(b) } } catch {}
            return .error(status: status, error: APIError.from(status: status, body: data).message)
        }
        var parser = AICoach.createSseParser()
        var chunk: [UInt8] = []
        chunk.reserveCapacity(1024)
        func deliver(_ events: [SseEvent]) -> AICoachOutcome? {
            for e in events {
                guard let element = AICoach.streamEvent(e) else { continue }
                if case .finished(let outcome) = element { return outcome }
                yield(element)
            }
            return nil
        }
        do {
            for try await b in bytes {
                chunk.append(b)
                // An event ends at a line break: hand each line over as it lands.
                if b == 10 || chunk.count >= 1024 {
                    if let outcome = deliver(parser.push(chunk)) { return outcome }
                    chunk.removeAll(keepingCapacity: true)
                }
            }
            if let outcome = deliver(parser.push(chunk) + parser.end()) { return outcome }
        } catch {
            return Task.isCancelled ? nil : .error(status: 502, error: AICoach.DROPPED)
        }
        if Task.isCancelled { return nil }
        // A stream that just ended, with neither `done` nor `error`, was cut off.
        return .error(status: 502, error: AICoach.DROPPED)
    }

    /// `POST /api/ai/coach/verify`: one call to the provider's models API,
    /// which proves the key and lists the models the driver's account can use.
    /// Live, never cached or queued; a refusal comes back as the sentence to
    /// show (``AICoach/coachErrorText(_:_:_:)``).
    public func verifyAICoachKey(provider: String, key: String?) async -> AICoachVerifyResult {
        guard scopePrefix == nil else { return .failed(status: 0, error: APIError.readOnly.message) }
        let response: (status: Int, data: Data)
        do {
            response = try await rawSend(
                "POST", "/ai/coach/verify", query: nil, body: nil, authenticated: true, prefix: "/api",
                headers: Self.aiCoachHeaders(AICoachCredential(provider: provider, key: key))
            )
        } catch {
            return .failed(status: 0, error: "Checking a key \(AICoach.COACH_OFFLINE).")
        }
        guard (200..<300).contains(response.status) else {
            let error = APIError.from(status: response.status, body: response.data).message
            return .failed(status: response.status, error: AICoach.coachErrorText(response.status, error, provider))
        }
        guard let verify = try? decoder.decode(AICoachVerify.self, from: response.data) else {
            return .failed(status: 502, error: AICoach.coachErrorText(502, nil, provider))
        }
        return .ok(verify)
    }


    /// An authenticated request for an `/api` path, built but not sent — for the
    /// transfers that can't go through this actor: a clip part sent by a
    /// background `URLSession` that outlives the app, and a clip download.
    public func authorizedRequest(_ method: String, _ path: String) async throws -> URLRequest {
        guard scopePrefix == nil else { throw APIError.readOnly }
        var request = URLRequest(url: try url(for: path, query: nil, prefix: "/api"))
        request.httpMethod = method
        if let token = await tokens.currentToken() {
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        return request
    }

    /// Where a temp id stands, for the clip queue: the real id once its create
    /// flushed, and whether a create for it is still queued. A temp id with
    /// neither was dropped by the server and will never resolve.
    ///
    /// The queue is read **before** the id map. A flush writes the map and only
    /// then deletes the queued create, so whichever side of a flush the first
    /// read lands on, the pair can't come back as neither — which would drop a
    /// clip whose session saved a moment ago.
    public func tempIdState(_ id: Int) async -> (mapped: Int?, queued: Bool) {
        guard let offline else { return (nil, false) }
        let queued = (try? await offline.hasQueuedCreate(tempId: id)) ?? false
        let mapped = (try? await offline.resolveId(id)) ?? nil
        return (mapped, queued)
    }

    /// One path segment, percent-encoded — an invite token is opaque.
    private static func pathSegment(_ raw: String) -> String {
        var allowed = CharacterSet.urlPathAllowed
        allowed.remove(charactersIn: "/?#")
        return raw.addingPercentEncoding(withAllowedCharacters: allowed) ?? raw
    }

    // MARK: - Plumbing

    private func get<Response: Decodable>(
        _ path: String,
        query: [URLQueryItem]? = nil,
        authenticated: Bool = true,
        cached: Bool = true,
        as type: Response.Type
    ) async throws -> Response {
        try await send(
            "GET", path, query: query, body: NoBody?.none,
            authenticated: authenticated, cached: cached, as: type
        )
    }

    /// `/auth/*` rather than `/api/*` — the sign-in flow (NS-08) lives outside the
    /// API surface and is unauthenticated until the token exists.
    func authGet<Response: Decodable>(_ path: String, as type: Response.Type) async throws -> Response {
        try await send("GET", path, body: NoBody?.none, authenticated: false, prefix: "/auth", as: type)
    }

    func authPost<Body: Encodable, Response: Decodable>(
        _ path: String, body: Body, as type: Response.Type
    ) async throws -> Response {
        // Authenticated: /auth/logout needs the bearer token; /auth/exchange
        // ignores it harmlessly (it has no token yet).
        try await send("POST", path, body: body, authenticated: true, prefix: "/auth", as: type)
    }

    private func send<Body: Encodable, Response: Decodable>(
        _ method: String,
        _ path: String,
        query: [URLQueryItem]? = nil,
        body: Body?,
        authenticated: Bool = true,
        prefix: String = "/api",
        cached: Bool = true,
        as type: Response.Type
    ) async throws -> Response {
        let encodedBody = try body.map { try encoder.encode($0) }
        let data = try await route(
            method, path, query: query, body: encodedBody,
            authenticated: authenticated, prefix: prefix, cached: cached
        )
        do {
            return try decoder.decode(Response.self, from: data)
        } catch {
            throw APIError.decoding("\(path): \(error)")
        }
    }

    /// One request, with the offline layer in the middle when there is one.
    /// Mirrors `api()` in `public/js/api.js`.
    private func route(
        _ method: String,
        _ path: String,
        query: [URLQueryItem]?,
        body: Data?,
        authenticated: Bool,
        prefix: String,
        cached: Bool = true
    ) async throws -> Data {
        // Somebody else's logbook: reads only, sent by the owner's client under
        // its prefix. A write stops here — before a request exists — so
        // it can neither reach the server nor sit in the queue.
        if let parent, let scopePrefix {
            guard method == "GET", prefix == "/api" else { throw APIError.readOnly }
            return try await parent.route(
                method, scopePrefix + path, query: query, body: nil,
                authenticated: authenticated, prefix: prefix, cached: cached
            )
        }
        // Auth and the public share endpoint never touch the cache, and nor does
        // a read the caller asked to keep out of it.
        guard let offline, prefix == "/api", cached else {
            let response = try await rawSend(
                method, path, query: query, body: body, authenticated: authenticated, prefix: prefix
            )
            guard (200..<300).contains(response.status) else {
                throw APIError.from(status: response.status, body: response.data)
            }
            return response.data
        }

        let cacheKey = Self.cacheKey(path: path, query: query)
        if method == "GET" {
            // A row created offline exists only in the cache: the server would 404
            // its temp id.
            if OfflineStore.isTempPath(cacheKey), let cached = try? await offline.cachedGet(cacheKey) {
                return cached
            }
            let response: (status: Int, data: Data)
            do {
                response = try await rawSend(
                    method, path, query: query, body: body, authenticated: authenticated, prefix: prefix
                )
            } catch {
                // Network gone: a cached copy is better than an error. An `APIError`
                // from the server is not a network failure and must not fall back.
                await offline.noteOffline()
                if let cached = try? await offline.cachedGet(cacheKey) { return cached }
                // Nothing saved for this read either: say so, in the words every
                // client uses, rather than the system's for a dropped connection.
                if let apiError = error as? APIError, case .transport = apiError {
                    throw APIError.transport(APIError.OFFLINE_UNCACHED)
                }
                throw error
            }
            await offline.noteOnline()
            guard (200..<300).contains(response.status) else {
                throw APIError.from(status: response.status, body: response.data)
            }
            try? await offline.cachePut(cacheKey, body: response.data)
            if await offline.pendingCount() > 0 {
                // Fresh server state predates the queued writes — re-patch it so they
                // stay visible until the flush lands.
                try? await offline.reapplyQueue()
                if let patched = try? await offline.cachedGet(cacheKey) { return patched }
            }
            return response.data
        }

        // While writes are queued, a later queueable write has to queue too: sending
        // it directly would reorder it ahead of the queue.
        let queueable = OfflineStore.isQueueable(method: method, path: path)
        if queueable, await offline.pendingCount() > 0 {
            let result = try await offline.enqueue(method: method, path: path, body: body)
            Task { await flushQueue() }
            return Self.synthetic(result)
        }

        let response: (status: Int, data: Data)
        do {
            response = try await rawSend(
                method, path, query: query, body: body, authenticated: authenticated, prefix: prefix
            )
        } catch {
            await offline.noteOffline()
            guard queueable else { throw error }
            return Self.synthetic(try await offline.enqueue(method: method, path: path, body: body))
        }
        await offline.noteOnline()
        guard (200..<300).contains(response.status) else {
            throw APIError.from(status: response.status, body: response.data)
        }
        return response.data
    }

    /// The response a queued write stands in for, in the server's own shape.
    private static func synthetic(_ result: OfflineStore.QueuedResult) -> Data {
        switch result {
        case .created(let id): Data(#"{"id":\#(id)}"#.utf8)
        case .ok: Data(#"{"ok":true}"#.utf8)
        }
    }

    /// The cache is keyed by the path the web app uses, query string included, so
    /// `/events?track_id=7` is a distinct entry the store knows how to derive.
    private static func cacheKey(path: String, query: [URLQueryItem]?) -> String {
        guard let query, !query.isEmpty else { return path }
        let encoded = query.map { "\($0.name)=\($0.value ?? "")" }.joined(separator: "&")
        return "\(path)?\(encoded)"
    }

    /// The transport, with no offline behavior and no error mapping: throws only
    /// when the network failed.
    private func rawSend(
        _ method: String,
        _ path: String,
        query: [URLQueryItem]?,
        body: Data?,
        authenticated: Bool,
        prefix: String,
        headers: [String: String] = [:],
        contentType: String = "application/json"
    ) async throws -> (status: Int, data: Data) {
        var request = URLRequest(url: try url(for: path, query: query, prefix: prefix))
        request.httpMethod = method
        for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }
        if let body {
            request.httpBody = body
            request.setValue(contentType, forHTTPHeaderField: "Content-Type")
        }
        if authenticated, let token = await tokens.currentToken() {
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: request)
        } catch {
            throw APIError.transport(error.localizedDescription)
        }
        guard let http = response as? HTTPURLResponse else {
            throw APIError.transport("Malformed response")
        }
        return (http.statusCode, data)
    }

    private func url(for path: String, query: [URLQueryItem]?, prefix: String) throws -> URL {
        guard var components = URLComponents(string: baseURL.absoluteString + prefix + path) else {
            throw APIError.transport("Invalid server URL")
        }
        if let query, !query.isEmpty { components.queryItems = query }
        guard let url = components.url else {
            throw APIError.transport("Invalid server URL")
        }
        return url
    }
}
