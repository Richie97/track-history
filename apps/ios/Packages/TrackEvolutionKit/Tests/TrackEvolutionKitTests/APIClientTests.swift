import Foundation
import Testing

@testable import TrackEvolutionKit

/// Request shaping and error mapping, against a stubbed transport. Mirrors what
/// `public/js/api.js` does — minus its offline routing, which is NS-21.
struct APIClientTests {
    private func client(
        tokens: any TokenProviding = StaticToken("tok_123"),
        baseURL: URL = URL(string: "https://example.test")!,
        respond: @escaping @Sendable (URLRequest) throws -> (Int, Data)
    ) -> APIClient {
        APIClient(baseURL: baseURL, tokens: tokens, session: StubProtocol.session(respond))
    }

    @Test func getsSendTheBearerTokenToTheApiPath() async throws {
        let seen = Recorder()
        let api = client { request in
            seen.record(request)
            return (200, try Goldens.body("me"))
        }
        _ = try await api.me()

        let request = try #require(seen.last)
        #expect(request.url?.absoluteString == "https://example.test/api/me")
        #expect(request.value(forHTTPHeaderField: "Authorization") == "Bearer tok_123")
        #expect(request.httpMethod == "GET")
    }

    @Test func trailingSlashesInTheServerUrlDoNotDoubleUp() async throws {
        let seen = Recorder()
        let api = client(baseURL: URL(string: "https://example.test/")!) { request in
            seen.record(request)
            return (200, try Goldens.body("tracks-list"))
        }
        _ = try await api.tracks()
        #expect(seen.last?.url?.absoluteString == "https://example.test/api/tracks")
    }

    @Test func theEventsListPassesTrackIdAsAQuery() async throws {
        let seen = Recorder()
        let api = client { request in
            seen.record(request)
            return (200, try Goldens.body("events-list"))
        }
        _ = try await api.events(trackId: 7)
        #expect(seen.last?.url?.absoluteString == "https://example.test/api/events?track_id=7")
    }

    @Test func aSeasonsWrappedIsFetchedByYearAndAnEmptyYearIsA404() async throws {
        let seen = Recorder()
        let api = client { request in
            seen.record(request)
            if request.url?.path.hasSuffix("/2026") == true { return (200, try Goldens.body("wrapped")) }
            return (404, Data(#"{"error":"no events in 1999"}"#.utf8))
        }
        let season = try await api.wrapped(year: 2026)
        #expect(seen.last?.url?.absoluteString == "https://example.test/api/wrapped/2026")
        #expect(season.year == 2026)
        do {
            _ = try await api.wrapped(year: 1999)
            Issue.record("a year with no track days must throw")
        } catch let error as APIError {
            #expect(error.status == 404)
            #expect(error.message == "no events in 1999")
        }
    }

    @Test func theSeasonsLinkPreviewImageIsSentAsAJPEG() async throws {
        let seen = Recorder()
        let api = client { request in
            seen.record(request)
            if request.url?.path.hasSuffix("/2026/image") == true { return (200, Data(#"{"ok":true}"#.utf8)) }
            return (404, Data(#"{"error":"no events in 1999"}"#.utf8))
        }
        try await api.putWrappedImage(year: 2026, jpeg: Data([0xFF, 0xD8, 1, 2, 3]))
        #expect(seen.last?.httpMethod == "PUT")
        #expect(seen.last?.url?.absoluteString == "https://example.test/api/wrapped/2026/image")
        #expect(seen.last?.value(forHTTPHeaderField: "Content-Type") == "image/jpeg")
        #expect(seen.last?.value(forHTTPHeaderField: "Authorization") != nil)
        do {
            try await api.putWrappedImage(year: 1999, jpeg: Data([0xFF, 0xD8]))
            Issue.record("a year with no track days must throw")
        } catch let error as APIError {
            #expect(error.status == 404)
        }
    }

    @Test func thePublicSharePageIsFetchedWithoutAToken() async throws {
        let seen = Recorder()
        let api = client { request in
            seen.record(request)
            return (200, try Goldens.body("share-public"))
        }
        _ = try await api.sharedLogbook(slug: "abc")
        #expect(seen.last?.url?.absoluteString == "https://example.test/api/share/abc")
        #expect(seen.last?.value(forHTTPHeaderField: "Authorization") == nil)
    }

    @Test func aCreateReturnsTheNewIdAndPostsJson() async throws {
        let seen = Recorder()
        let api = client { request in
            seen.record(request)
            return (201, try Goldens.body("event-create"))
        }
        var draft = EventDraft(startDate: "2026-08-01", trackName: "Summit Point")
        draft.days = 2
        let id = try await api.createEvent(draft)

        #expect(id == 1)
        let request = try #require(seen.last)
        #expect(request.httpMethod == "POST")
        #expect(request.value(forHTTPHeaderField: "Content-Type") == "application/json")
        let body = try #require(seen.lastBody)
        let json = try #require(JSONSerialization.jsonObject(with: body) as? [String: Any])
        #expect(json["start_date"] as? String == "2026-08-01")
        #expect(json["track_name"] as? String == "Summit Point")
        #expect(json["days"] as? Int == 2)
        #expect(json["club"] == nil, "absent fields are omitted, not nulled")
    }

    @Test func a401BecomesTheUnauthorizedCaseCarryingTheServerMessage() async throws {
        let api = client { _ in (401, try Goldens.body("error-401")) }
        await #expect(throws: APIError.unauthorized("unauthorized")) {
            try await api.me()
        }
    }

    @Test func otherFailuresKeepTheirStatusAndMessage() async throws {
        let api = client { _ in (400, try Goldens.body("error-400")) }
        do {
            _ = try await api.createEvent(EventDraft(startDate: ""))
            Issue.record("expected a 400")
        } catch let error as APIError {
            #expect(error == .server(status: 400, message: "start_date required"))
            #expect(error.message == "start_date required")
            #expect(!error.isUnauthorized)
        }
    }

    @Test func anEmptyErrorBodyFallsBackToAGenericMessage() {
        let error = APIError.from(status: 500, body: Data("<html>oops</html>".utf8))
        #expect(error == .server(status: 500, message: "Request failed (500)"))
    }

    /// NS-32 rule 5: a Pro read from a free account is its own case, the way 401 is,
    /// so a screen can answer it with the paywall rather than a generic error.
    @Test func a402BecomesTheProRequiredCase() async throws {
        let api = client { _ in (402, Data(#"{"error":"pro required"}"#.utf8)) }
        do {
            _ = try await api.garage()
            Issue.record("expected a 402")
        } catch let error as APIError {
            #expect(error == .proRequired("pro required"))
            #expect(error.status == 402)
            #expect(error.message == "pro required")
            #expect(error.isProRequired)
            #expect(!error.isUnauthorized, "a paywall is not a sign-out")
        }
    }

    /// Corner trends (NS-59): the car rides the query, and no query at all is
    /// the server's default car.
    @Test func cornerTrendsAskForACarByQuery() async throws {
        let seen = Recorder()
        let api = client { request in
            seen.record(request)
            return (200, try Goldens.body("track-corners"))
        }
        let trends = try await api.cornerTrends(trackId: 3)
        #expect(seen.last?.url?.absoluteString == "https://example.test/api/tracks/3/corners")
        #expect(trends.corners.count == 2)
        _ = try await api.cornerTrends(trackId: 3, vehicleId: .vehicle(2))
        #expect(seen.last?.url?.absoluteString == "https://example.test/api/tracks/3/corners?vehicle_id=2")
        _ = try await api.cornerTrends(trackId: 3, vehicleId: .unlinked)
        #expect(seen.last?.url?.absoluteString == "https://example.test/api/tracks/3/corners?vehicle_id=none")
    }

    /// A free account's answer is the Pro case, which the card draws as the
    /// offer in place — never a generic error.
    @Test func cornerTrendsFromAFreeAccountAreThePaywallCase() async throws {
        let api = client { _ in (402, try Goldens.body("error-402")) }
        do {
            _ = try await api.cornerTrends(trackId: 3)
            Issue.record("expected a 402")
        } catch let error as APIError {
            #expect(error.isProRequired)
        }
    }

    // MARK: - Billing (NS-32)

    @Test func aVerifiedAppleTransactionIsPostedWithItsRenewalInfo() async throws {
        let seen = Recorder()
        let api = client { request in
            seen.record(request)
            return (200, try Goldens.body("billing-legacy-claim"))
        }
        let response = try await api.verifyAppleTransaction(jws: "eyJ.tx.sig", renewalJws: "eyJ.renewal.sig")

        #expect(response.ok)
        #expect(response.entitlement.tier == .pro)
        let request = try #require(seen.last)
        #expect(request.url?.absoluteString == "https://example.test/api/billing/apple")
        #expect(request.httpMethod == "POST")
        #expect(request.value(forHTTPHeaderField: "Authorization") == "Bearer tok_123")
        let body = try #require(seen.lastBody)
        let json = try #require(JSONSerialization.jsonObject(with: body) as? [String: Any])
        #expect(json["jws"] as? String == "eyJ.tx.sig")
        #expect(json["renewal_jws"] as? String == "eyJ.renewal.sig")
    }

    @Test func aTransactionWithoutRenewalInfoOmitsTheKey() async throws {
        let seen = Recorder()
        let api = client { request in
            seen.record(request)
            return (200, try Goldens.body("billing-legacy-claim"))
        }
        _ = try await api.verifyAppleTransaction(jws: "eyJ.tx.sig")
        let body = try #require(seen.lastBody)
        let json = try #require(JSONSerialization.jsonObject(with: body) as? [String: Any])
        #expect(json.keys.sorted() == ["jws"], "renewal_jws is optional server-side; absent, not null")
    }

    @Test func theLegacyClaimPostsTheAppTransactionJws() async throws {
        let seen = Recorder()
        let api = client { request in
            seen.record(request)
            return (200, try Goldens.body("billing-legacy-claim"))
        }
        let response = try await api.claimAppleLegacy(jws: "eyJ.app.sig")

        #expect(response.entitlement.source == .legacy)
        #expect(seen.last?.url?.absoluteString == "https://example.test/api/billing/apple/legacy")
        let body = try #require(seen.lastBody)
        let json = try #require(JSONSerialization.jsonObject(with: body) as? [String: Any])
        #expect(json["jws"] as? String == "eyJ.app.sig")
    }

    @Test func aPurchaseBoundToAnotherAccountIsA409WithTheServersWords() async throws {
        let api = client { _ in (409, Data(#"{"error":"purchase belongs to another account"}"#.utf8)) }
        await #expect(throws: APIError.server(status: 409, message: "purchase belongs to another account")) {
            try await api.verifyAppleTransaction(jws: "eyJ.tx.sig")
        }
    }

    @Test func aTransportFailureIsDistinctFromAServerError() async throws {
        let api = client { _ in throw URLError(.notConnectedToInternet) }
        do {
            _ = try await api.me()
            Issue.record("expected a transport failure")
        } catch let error as APIError {
            #expect(error.status == nil, "no status: the server never answered")
            if case .transport = error {} else { Issue.record("expected .transport, got \(error)") }
        }
    }

    @Test func aBodyThatDoesNotMatchTheModelIsADecodingError() async throws {
        let api = client { _ in (200, Data(#"{"user":{"id":"one"}}"#.utf8)) }
        do {
            _ = try await api.me()
            Issue.record("expected a decoding failure")
        } catch let error as APIError {
            if case .decoding = error {} else { Issue.record("expected .decoding, got \(error)") }
        }
    }

    // MARK: - Update bodies

    @Test func anUnchangedPatchFieldIsOmittedAndAnExplicitNullClears() throws {
        var patch = EventPatch()
        patch.notes = .set("Rained after lunch")
        patch.club = .set(nil)

        let encoded = try JSONEncoder().encode(patch)
        let json = try #require(JSONSerialization.jsonObject(with: encoded) as? [String: Any])
        #expect(json["notes"] as? String == "Rained after lunch")
        #expect(json["club"] is NSNull, "an explicit null is what clears a column")
        #expect(json.keys.sorted() == ["club", "notes"], "untouched fields must not be sent")
    }

    @Test func vehiclePatchSendsOnlyWhatChangedAndAnExplicitNullToClear() throws {
        var patch = VehiclePatch()
        patch.targetHotPsi = .set(34.5)
        let encoded = try JSONEncoder().encode(patch)
        let json = try #require(JSONSerialization.jsonObject(with: encoded) as? [String: Any])
        // The server writes only the columns present, so an unchanged field must
        // not be sent at all — and the new key has to be the server's spelling.
        #expect(json.keys.sorted() == ["target_hot_psi"])
        #expect(json["target_hot_psi"] as? Double == 34.5)

        var clearing = VehiclePatch()
        clearing.targetHotPsi = .set(nil)
        let cleared = try JSONEncoder().encode(clearing)
        #expect(String(decoding: cleared, as: UTF8.self) == #"{"target_hot_psi":null}"#)
    }

    @Test func vehicleGeometryAndCatalogPickUseTheServersKeys() throws {
        // A pick sends only catalog_id — the server pre-fills both numbers — and
        // an unlink is an explicit null, which the server distinguishes from an
        // absent key.
        var pick = VehiclePatch()
        pick.catalogId = .set(7)
        let picked = try #require(JSONSerialization.jsonObject(with: JSONEncoder().encode(pick)) as? [String: Any])
        #expect(picked.keys.sorted() == ["catalog_id"])
        #expect(picked["catalog_id"] as? Int == 7)

        var correcting = VehiclePatch()
        correcting.wheelbaseMm = .set(2710)
        correcting.steeringRatio = .set(nil)
        correcting.catalogId = .set(nil)
        let json = try #require(JSONSerialization.jsonObject(with: JSONEncoder().encode(correcting)) as? [String: Any])
        #expect(json.keys.sorted() == ["catalog_id", "steering_ratio", "wheelbase_mm"])
        #expect(json["wheelbase_mm"] as? Int == 2710)
        #expect(json["steering_ratio"] is NSNull)
        #expect(json["catalog_id"] is NSNull)

        // A draft omits what it does not set: on a create an absent geometry key
        // means "fill from the catalog", a null one means "clear".
        let draft = VehicleDraft(name: "Betty", catalogId: 7)
        let drafted = try #require(JSONSerialization.jsonObject(with: JSONEncoder().encode(draft)) as? [String: Any])
        #expect(drafted.keys.sorted() == ["catalog_id", "name"])
    }

    @Test func aSessionPatchSendsOnlyTheKeysItChanges() throws {
        // The route writes only the keys present (NS-40): a rename must not
        // carry a `notes` key, or it would clear the notes.
        let renamed = try JSONEncoder().encode(SessionPatch(label: .set("Session 4")))
        let json = try #require(JSONSerialization.jsonObject(with: renamed) as? [String: Any])
        #expect(json.keys.sorted() == ["label"])
        #expect(json["label"] as? String == "Session 4")

        let cleared = try JSONEncoder().encode(SessionPatch(notes: .set(nil)))
        let clearedJson = try #require(JSONSerialization.jsonObject(with: cleared) as? [String: Any])
        #expect(clearedJson.keys.sorted() == ["notes"])
        #expect(clearedJson["notes"] is NSNull)
        #expect(SessionPatch().isEmpty)
    }

    @Test func aTrackRenameNeverSendsANullName() throws {
        var patch = TrackPatch()
        patch.goalMs = .set(120_000)
        let encoded = try JSONEncoder().encode(patch)
        let json = try #require(JSONSerialization.jsonObject(with: encoded) as? [String: Any])
        #expect(json.keys.sorted() == ["goal_ms"])
        #expect(json["goal_ms"] as? Int == 120_000)
    }

    @Test func setupSheetsArePrefilledPutAndDeletedByDay() async throws {
        let seen = Recorder()
        let api = client { request in
            seen.record(request)
            let golden = switch request.httpMethod {
            case "GET": "event-setups-prefill"
            case "DELETE": "setup-delete"
            default: "setup-upsert"
            }
            return (200, try Goldens.body(golden))
        }
        _ = try await api.setupPrefill(eventId: 4, day: 2)
        #expect(seen.last?.url?.absoluteString == "https://example.test/api/events/4/setups/prefill?day=2")

        var sheet = SetupSheet()
        sheet.tpCold = CornerValues(fl: 27.56)
        sheet.tiresFId = 7
        try await api.putSetup(eventId: 4, day: 2, sheet)
        #expect(seen.last?.httpMethod == "PUT")
        #expect(seen.last?.url?.absoluteString == "https://example.test/api/events/4/setups/2")
        let body = try #require(seen.lastBody)
        let json = try #require(JSONSerialization.jsonObject(with: body) as? [String: Any])
        // Only what the sheet carries: an absent key is an unrecorded value.
        #expect(json.keys.sorted() == ["tires_f_id", "tp_cold"])
        #expect((json["tp_cold"] as? [String: Any])?["fl"] as? Double == 27.56)

        try await api.deleteSetup(eventId: 4, day: 2)
        #expect(seen.last?.httpMethod == "DELETE")
        #expect(seen.last?.url?.absoluteString == "https://example.test/api/events/4/setups/2")
    }

    @Test func theCarsSetupIsPrefilledPutAndDeletedByDate() async throws {
        let seen = Recorder()
        let api = client { request in
            seen.record(request)
            let golden = switch request.httpMethod {
            case "GET": "vehicle-setups-prefill"
            case "DELETE": "vehicle-setup-delete"
            default: "vehicle-setup-upsert"
            }
            return (200, try Goldens.body(golden))
        }
        let prefill = try await api.vehicleSetupPrefill(vehicleId: 3)
        #expect(seen.last?.url?.absoluteString == "https://example.test/api/vehicles/3/setups/prefill")
        #expect(prefill?.camber == AxleValues(f: -3.5, r: -2.1))

        var sheet = SetupSheet()
        sheet.camber = AxleValues(f: -3.2, r: -2.1)
        try await api.putVehicleSetup(vehicleId: 3, date: "2026-04-12", sheet, note: "Alignment")
        #expect(seen.last?.httpMethod == "PUT")
        #expect(seen.last?.url?.absoluteString == "https://example.test/api/vehicles/3/setups/2026-04-12")
        let body = try #require(seen.lastBody)
        let json = try #require(JSONSerialization.jsonObject(with: body) as? [String: Any])
        #expect(json["note"] as? String == "Alignment")
        #expect((json["data"] as? [String: Any])?.keys.sorted() == ["camber"])

        try await api.deleteVehicleSetup(vehicleId: 3, date: "2026-04-12")
        #expect(seen.last?.httpMethod == "DELETE")
        #expect(seen.last?.url?.absoluteString == "https://example.test/api/vehicles/3/setups/2026-04-12")
    }

    @Test func recordedLapsAreSentAsMilliseconds() async throws {
        let seen = Recorder()
        let api = client { request in
            seen.record(request)
            return (201, try Goldens.body("session-create"))
        }
        _ = try await api.createSession(
            eventId: 3,
            SessionDraft(label: "Session 1", laps: [121_500, 120_900])
        )
        #expect(seen.last?.url?.absoluteString == "https://example.test/api/events/3/sessions")
        let body = try #require(seen.lastBody)
        let json = try #require(JSONSerialization.jsonObject(with: body) as? [String: Any])
        #expect(json["laps"] as? [Int] == [121_500, 120_900])
    }
}

/// Captures the requests the client made. `URLProtocol` strips `httpBody` from
/// the request it hands back, so the body is read from the stream instead.
final class Recorder: @unchecked Sendable {
    private let lock = NSLock()
    private var requests: [(URLRequest, Data?)] = []

    func record(_ request: URLRequest) {
        let body = request.httpBody ?? request.httpBodyStream.map { stream in
            stream.open()
            defer { stream.close() }
            var data = Data()
            let size = 4096
            let buffer = UnsafeMutablePointer<UInt8>.allocate(capacity: size)
            defer { buffer.deallocate() }
            while stream.hasBytesAvailable {
                let read = stream.read(buffer, maxLength: size)
                if read <= 0 { break }
                data.append(buffer, count: read)
            }
            return data
        }
        lock.withLock { requests.append((request, body)) }
    }

    var last: URLRequest? { lock.withLock { requests.last?.0 } }
    var lastBody: Data? { lock.withLock { requests.last?.1 } }
}

/// A `URLProtocol` that answers from a closure, so client tests never touch the
/// network.
///
/// `URLProtocol` subclasses are registered process-wide, so a single shared
/// handler would let concurrent tests answer each other's requests. Each session
/// therefore gets an id, carried in a request header, and its own handler —
/// which keeps the suites running in parallel.
final class StubProtocol: URLProtocol {
    typealias Handler = @Sendable (URLRequest) throws -> (Int, Data)

    static let headerName = "X-Stub-Session"

    private static let lock = NSLock()
    nonisolated(unsafe) private static var handlers: [String: Handler] = [:]
    nonisolated(unsafe) private static var nextID = 0

    /// A `URLSession` wired to `respond`, tagged so only its own requests reach it.
    static func session(_ respond: @escaping Handler) -> URLSession {
        let id = lock.withLock {
            nextID += 1
            let id = "stub-\(nextID)"
            handlers[id] = respond
            return id
        }
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        config.httpAdditionalHeaders = [headerName: id]
        return URLSession(configuration: config)
    }

    private static func handler(for request: URLRequest) -> Handler? {
        guard let id = request.value(forHTTPHeaderField: headerName) else { return nil }
        return lock.withLock { handlers[id] }
    }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        guard let respond = Self.handler(for: request) else {
            client?.urlProtocol(self, didFailWithError: URLError(.unsupportedURL))
            return
        }
        do {
            let (status, data) = try respond(request)
            let response = HTTPURLResponse(
                url: request.url!, statusCode: status, httpVersion: "HTTP/1.1",
                headerFields: ["Content-Type": "application/json"]
            )!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: data)
            client?.urlProtocolDidFinishLoading(self)
        } catch {
            client?.urlProtocol(self, didFailWithError: error)
        }
    }

    override func stopLoading() {}
}
