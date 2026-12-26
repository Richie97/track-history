import Foundation
import Testing

@testable import TrackEvolutionKit

/// The sample logbook (NS-64): the server's own files decode with the models a
/// student's logbook does, and its owner reads through `/sample`, writes nothing
/// and opens every chart.
struct SampleLogbookTests {
    private func file<T: Decodable>(_ type: T.Type, _ name: String) throws -> T {
        let data = try Data(contentsOf: RepoRoot.path("public/sample/\(name).json"))
        return try JSONDecoder().decode(type, from: data)
    }

    private func client(_ respond: @escaping @Sendable (URLRequest) throws -> (Int, Data)) -> APIClient {
        APIClient(
            baseURL: URL(string: "https://example.test")!, tokens: StaticToken("tok"),
            session: StubProtocol.session(respond), offline: nil
        )
    }

    @Test func everyFileDecodesAsAStudentsLogbook() throws {
        let profile = try file(ProfileResponse.self, "profile")
        #expect(profile.pro)
        #expect(profile.name?.isEmpty == false)
        #expect(try !file([Track].self, "tracks").isEmpty)
        #expect(try !file([Vehicle].self, "vehicles").isEmpty)
        let events = try file([Event].self, "events")
        #expect(!events.isEmpty)
        for event in events {
            let detail = try file(EventDetail.self, "event-\(event.id)")
            #expect(detail.event.id == event.id)
            #expect(detail.sessions.allSatisfy { $0.traceGeo == nil }, "the circuit is nowhere")
        }
    }

    @Test func theFrontPageStartsAtTheTrackDrivenMostAndItsLatestTelemetry() throws {
        let tracks = try file([Track].self, "tracks")
        let events = try file([Event].self, "events")
        let past = events.filter { $0.lapCount > 0 || $0.bestMs != nil }
        let start = SampleLogbook.sampleStarts(tracks, past)
        let track = try #require(start.track)
        let event = try #require(start.event)
        #expect(track.eventCount == tracks.map(\.eventCount).max())
        #expect(event.trackId == track.id)
        let detail = try file(EventDetail.self, "event-\(event.id)")
        #expect(detail.sessions.contains { ($0.channels?.laps.count ?? 0) > 1 })
        #expect(SampleLogbook.sampleStarts([], []).track == nil)
        #expect(SampleLogbook.sampleStarts(tracks, []).event == nil)
    }

    @Test func itsReadsGoThroughItsPrefix() async throws {
        let seen = Recorder()
        let body = try Data(contentsOf: RepoRoot.path("public/sample/events.json"))
        let api = client { request in
            seen.record(request)
            return (200, body)
        }
        _ = try await api.scoped(to: .sample).events()
        #expect(seen.last?.url?.path == "/api/sample/events")
        #expect(api.scoped(to: .student(id: 7, name: nil, pro: false)).scoped(to: .sample).scopePrefix == "/sample")
    }

    @Test func aWriteInItIsRefusedBeforeItIsSent() async throws {
        let seen = Recorder()
        let api = client { request in
            seen.record(request)
            return (200, Data("{}".utf8))
        }.scoped(to: .sample)
        await #expect(throws: APIError.readOnly) { try await api.deleteEvent(id: 1) }
        await #expect(throws: APIError.readOnly) { try await api.deleteLap(id: 3) }
        #expect(seen.last == nil, "nothing reached the transport")
    }

    @Test func itOpensEveryChartAndSaysSoOnlyToAViewerWithoutPro() {
        let sample = LogbookOwner.sample
        #expect(sample.isReadOnly)
        #expect(sample.studentId == nil)
        #expect(sample.apiPrefix == "/sample")
        #expect(sample.canViewChannels(viewer: .free))
        #expect(sample.canViewChannels(viewer: nil))
        #expect(sample.sampleProNote(viewer: .free)?.hasPrefix("This sample shows Pro.") == true)
        #expect(sample.sampleProNote(viewer: Entitlement(tier: .pro)) == nil)
        #expect(LogbookOwner.me.sampleProNote(viewer: .free) == nil)
        #expect(LogbookOwner.student(id: 7, name: nil, pro: true).sampleProNote(viewer: .free) == nil)
    }
}
