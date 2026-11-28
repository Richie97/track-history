import TrackEvolutionKit
import XCTest

@testable import TrackEvolution

/// The share link's preview image (#155): what `WrappedPreview` hands the
/// server has to be the one thing `wrappedImageError` accepts — a JPEG of
/// exactly 1200×630, under the size limit.
@MainActor
final class WrappedPreviewTests: XCTestCase {

    private func season(pro: Bool = true) throws -> Wrapped {
        let json = """
        {"year":2026,"years":[2026,2025],"through":null,"name":"Eric",
         "totals":{"events":9,"track_days":14,"tracks":6,"laps":1923,"hours":31.5,"miles":4281.4,"miles_tracks_counted":5},
         "most_driven":{"track_id":3,"track_name":"Virginia International Raceway (Full)","track_days":5,"laps":612,"best_ms":120030},
         "improvement":{"track_id":7,"track_name":"Summit Point (Main Circuit)","best_before":94120,"best_this_year":89290,"gain_ms":4830,"baseline":"prior_years"},
         "fastest":{"track_id":3,"track_name":"Virginia International Raceway (Full)","best_ms":120030,"event_id":41,"date":"2026-06-14"},
         "new_tracks":[],"hottest":null,
         "pro":\(pro ? #"{"tire":{"part_id":1,"vehicle_id":1,"vehicle_name":"Corvette C7","name":"Continental ExtremeContact Force","track_days":6,"hours":12},"top_speed":null}"# : "null")}
        """
        return try JSONDecoder().decode(Wrapped.self, from: Data(json.utf8))
    }

    func testThePreviewIsA1200By630JPEGUnderTheLimit() throws {
        let bytes = try XCTUnwrap(WrappedPreview.jpeg(try season(), .imperial))
        XCTAssertEqual(Array(bytes.prefix(2)), [0xFF, 0xD8], "a JPEG")
        XCTAssertLessThanOrEqual(bytes.count, WrappedPreview.maxBytes)
        let image = try XCTUnwrap(UIImage(data: bytes)?.cgImage)
        XCTAssertEqual(image.width, 1200)
        XCTAssertEqual(image.height, 630)
        // Kept for a look: the attachment is the picture a link would show.
        add(XCTAttachment(data: bytes, uniformTypeIdentifier: "public.jpeg"))
        if let dir = ProcessInfo.processInfo.environment["TE_PREVIEW_OUT"] {
            try bytes.write(to: URL(fileURLWithPath: dir).appendingPathComponent("ios-preview.jpg"))
        }
    }

    func testTheSignatureCarriesTheSlugAndNeverTheProTire() throws {
        let pro = WrappedPreview.signature(try season(), .imperial, slug: "eric")
        XCTAssertTrue(pro.hasPrefix("eric|{\"title\":\"Eric's 2026 Track Evolution\""))
        XCTAssertFalse(pro.contains("Continental"), "the public poster has no tire row")
        XCTAssertEqual(pro, WrappedPreview.signature(try season(pro: false), .imperial, slug: "eric"))
        XCTAssertNotEqual(pro, WrappedPreview.signature(try season(), .imperial, slug: "other"))
        XCTAssertNotEqual(pro, WrappedPreview.signature(try season(), .metric, slug: "eric"))
        XCTAssertEqual(WrappedPreview.key(2026), "th-wrapped-preview-2026")
    }
}
