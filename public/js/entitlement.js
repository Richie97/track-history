// The tier predicates (NS-32 requirement 8), the one place the client-side
// half of the tier table lives. Every decision a client makes from
// `entitlement` on GET /api/me goes through these, and the iOS Kit and Android
// :core carry ports under the same names, pinned to
// contracts/logic/entitlement.json — so add a predicate here first.
//
// Offline, the cached /api/me answer stands: a driver who was Pro at the last
// sync records (rule 5). That is why these take the entitlement object and
// never consult the clock — expiry is the server's call, made when it answered.

// Free: what the logbook is today. Pro: the analysis. The web and both apps
// gate at the point of use, never on a write.
export const FREE_ENTITLEMENT = Object.freeze({
  tier: "free",
  source: null,
  expires_at: null,
  auto_renew: null,
});

// An entitlement object, or nothing at all (not signed in, never fetched) —
// the latter is free, never Pro.
export function isPro(entitlement) {
  return !!entitlement && entitlement.tier === "pro";
}

// The GPS lap recorder, live timing and predictive delta (native only).
export const canRecord = (entitlement) => isPro(entitlement);

// Telemetry import is **free** on every client and has no predicate, on
// purpose: there is no decision to make, and a `canImport` that always answered
// true would read as a gate that had been forgotten. What an import yields for
// free is lap times, the racing line and the car metrics; the per-lap channel
// arrays it also writes are the Pro half, and the server is what withholds them
// (`stripProFields`) — see canViewChannels.

// The three traces a free account keeps (#264): speed, throttle and brake —
// the ones any driver can read at a glance. The server enforces this
// (`FREE_CHANNELS` in src/lib/entitlement.ts strips every other gridded
// channel and every per-lap scalar for a free account); the client-side
// predicate only decides what to *say* about a channel that isn't there.
export const FREE_CHANNELS = Object.freeze(["speed", "throttle", "brake"]);
export const canViewChannel = (entitlement, key) => FREE_CHANNELS.includes(key) || isPro(entitlement);

// The Pro half of the channel panel: every channel beyond FREE_CHANNELS
// (steering, RPM, lateral G, yaw, gear, the limit marks, the Car tab), the
// lap delta chart, sector splits and the two-lap compare. The server strips
// the channels themselves (rule 4); the delta and the sectors derive from the
// free speed trace, so for those this predicate is the gate, and it is also
// what decides whether the panel carries the locked note.
export const canViewChannels = (entitlement) => isPro(entitlement);

// Garage consumables, the setup notebook and year in review.
export const canUseGarage = (entitlement) => isPro(entitlement);
export const canUseSetups = (entitlement) => isPro(entitlement);
export const canViewYearInReview = (entitlement) => isPro(entitlement);

// Cost roll-ups across events (NS-37): a track's "$N spent", a car's spend, a
// season's. Entering the line items stays free — it is a write, and no write
// is gated — and so does one event's own total, which is only the driver's
// typing added up. The line items are free data on /events, so this is a
// client-side gate on a convenience, not a protected field; the per-car sums
// ride on the Pro GET /api/garage besides.
export const canViewSpend = (entitlement) => isPro(entitlement);

// The two-event lap overlay — one track, two events, lap by lap. Separate from
// canViewChannels because it reads no channel data at all, only lap times, so
// the two would move independently if the tier boundary ever did.
export const canCompareEvents = (entitlement) => isPro(entitlement);

// Saving a best-lap video from a video import (NS-45): the review's
// *Save best-lap video* row, and playing or downloading a clip. Pro because
// video is the one Pro feature with a real storage cost behind it. Deleting a
// clip is never gated, and the server enforces the rest (requireEntitlement on
// create, url and download) — this decides what the review and the lap page
// draw: the switch or the locked offer, the player or the locked one.
export const canSaveLapVideo = (entitlement) => isPro(entitlement);

// The AI Coach (#314): an in-app debrief on the driver's own Anthropic,
// OpenAI or Google Gemini account. The server enforces it (requireEntitlement on
// POST /api/ai/coach and its verify) — this decides what Settings and the
// drawer draw: the key block and the conversation, or the Pro offer in place.
// Always "AI Coach": a bare "coach" is a person here (NS-38).
export const canUseAICoach = (entitlement) => isPro(entitlement);

// Corner trends across events (NS-59): the track page's Corners panel. The
// server enforces it (requireEntitlement on GET /api/tracks/:id/corners), so
// this decides whether a client calls the route and draws the panel, or draws
// the Pro offer in its place without calling at all.
export const canViewCornerTrends = (entitlement) => isPro(entitlement);

// Heart rate on laps (NS-63), like every trace beyond the free three. The
// server enforces it (requireEntitlement on GET /api/events/:id/heart-rate), so
// this decides whether a client calls the route at all. Turning it on or off,
// storing it, deleting it and exporting it are never gated.
export const canViewHeartRate = (entitlement) => isPro(entitlement);

// Where "Manage subscription" goes, by the store that sold it. Legacy has no
// subscription to manage; free has nothing yet — both return null. So does a
// web subscription (`stripe`, NS-49): its portal is a session the server mints
// per visit (POST /api/billing/stripe/portal), not a constant URL, and Settings
// draws its own *Manage billing* button for it. The phones never see `stripe`
// — the server reports it to them as `source: null` — so the ports need no case.
export const APPLE_MANAGE_URL = "https://apps.apple.com/account/subscriptions";
export const GOOGLE_MANAGE_URL =
  "https://play.google.com/store/account/subscriptions?package=app.trackevolution";

export function manageUrl(entitlement) {
  if (!entitlement) return null;
  if (entitlement.source === "apple") return APPLE_MANAGE_URL;
  if (entitlement.source === "google") return GOOGLE_MANAGE_URL;
  return null;
}

// One line for Settings: "Pro · renews Mar 4, 2027", "Pro · ends Mar 4, 2027",
// "Pro · lifetime", "Free". `fmtDate` is injected so the module stays free of
// locale/Intl and the ports can pin the shape without the date text.
export function entitlementSummary(entitlement, fmtDate = (ms) => new Date(ms).toISOString().slice(0, 10)) {
  if (!isPro(entitlement)) return "Free";
  if (entitlement.source === "legacy" || entitlement.expires_at == null) return "Pro · lifetime";
  const when = fmtDate(entitlement.expires_at);
  return entitlement.auto_renew === false ? `Pro · ends ${when}` : `Pro · renews ${when}`;
}
