import SwiftUI
import TrackEvolutionKit

/// The share link's preview image (NS-36, #155): the wide poster, drawn here
/// and kept by the server as the og:image of `/share/<slug>/wrapped/<year>`.
///
/// The port of `previewBlob` and `sendWrappedPreview` on the web. The Worker
/// cannot rasterise text, so the picture comes from whichever of the driver's
/// clients opens the season — and a driver who only has the phone would
/// otherwise share a link that previews with the brand card for ever.
///
/// It is the *public* poster: the free card set only, in the third person
/// (`WrappedStory.previewLines`), and always dark, so the card under a link
/// doesn't depend on the appearance of whoever opened Wrapped last. Sent when
/// the owner opens a season that has a public page, and again only once what it
/// says has changed. Best effort and silent: a failure leaves the previous
/// image, or the brand card, and the next visit tries again.
@MainActor
enum WrappedPreview {
    /// `WRAPPED_IMAGE_MAX_BYTES` in `src/lib/wrappedImage.ts`.
    static let maxBytes = 400_000

    /// Where the last-sent signature is remembered — the web's localStorage key.
    static func key(_ year: Int) -> String { "th-wrapped-preview-\(year)" }

    /// The poster's words with the slug: a new share link is a new page, which
    /// has no image yet however little the season changed.
    static func signature(_ data: Wrapped, _ units: UnitSystem, slug: String) -> String {
        "\(slug)|\(WrappedStory.previewSignature(data, units))"
    }

    /// The 1200×630 JPEG the server accepts, or nil when it wouldn't draw. A
    /// JPEG because the gradient makes a PNG several times the size; the
    /// quality steps down only if a season somehow outgrows the limit.
    static func jpeg(_ data: Wrapped, _ units: UnitSystem) -> Data? {
        let poster = WrappedPosterImage(data: data, units: units, wide: true, lines: WrappedStory.previewLines(data, units))
            .environment(\.colorScheme, .dark)
        let renderer = ImageRenderer(content: poster)
        renderer.scale = 1
        renderer.isOpaque = true
        guard let image = renderer.uiImage else { return nil }
        for quality in [0.9, 0.75, 0.6] {
            if let bytes = image.jpegData(compressionQuality: quality), bytes.count <= maxBytes { return bytes }
        }
        return nil
    }

    static func send(
        _ data: Wrapped, units: UnitSystem, slug: String?, api: APIClient, defaults: UserDefaults = .standard
    ) async {
        guard let slug, !slug.isEmpty else { return }
        let key = key(data.year)
        let signature = signature(data, units, slug: slug)
        guard defaults.string(forKey: key) != signature, let jpeg = jpeg(data, units) else { return }
        do {
            try await api.putWrappedImage(year: data.year, jpeg: jpeg)
            defaults.set(signature, forKey: key)
        } catch {
            // Offline, or the server said no — try on the next visit.
        }
    }
}
