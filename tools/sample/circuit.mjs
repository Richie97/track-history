// Sample Raceway — an invented circuit, for the sample logbook (NS-64).
//
// The promo's demo logbook drives Circuit of the Americas, whose shape is
// OpenStreetMap-derived data under LGPL / ODbL terms: it is downloaded at
// build time and never committed (promo/demo/track.mjs). The sample's laps
// *are* committed, so they need a circuit that is nobody's: this one was drawn
// for the purpose and follows no real track.

import { buildTrack } from "../../promo/demo/track.mjs";

export const SAMPLE_RACEWAY = "Sample Raceway";

// The racing line, in metres (x east, y north) from the start/finish line and
// driven counter-clockwise: the main straight, a fast left, uphill esses, a
// hairpin, the back straight, a long double-apex left and a last chicane.
const LINE = [
  [0, 0], [120, 0], [240, 0], [350, 6], [440, 36], [500, 96], [522, 172],
  [508, 250], [486, 322], [494, 398], [536, 466], [566, 536], [552, 600],
  [500, 630], [446, 606], [414, 548], [370, 498], [300, 482], [220, 496],
  [120, 524], [0, 544], [-130, 548], [-260, 540], [-370, 516], [-452, 462],
  [-490, 380], [-488, 296], [-512, 220], [-566, 160], [-598, 96], [-576, 34],
  [-506, 6], [-400, 0], [-270, 0], [-130, 0],
];

export function loadSampleRaceway() {
  return {
    ...buildTrack(LINE),
    // Only the shape reaches the app (a trace is local metres), so the origin
    // is the middle of nowhere on purpose: 0°N 0°E.
    origin: { lat: 0, lon: 0 },
    elevationM: 23,
    // Where a lap might meet traffic: the start of each longer straight.
    traffic: [260, 1150, 1500, 2600],
  };
}
