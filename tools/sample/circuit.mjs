// Sample Raceway — an invented circuit, for the sample logbook (NS-64).
//
// The promo's demo logbook drives Circuit of the Americas, whose shape is
// OpenStreetMap-derived data under LGPL / ODbL terms: it is downloaded at
// build time and never committed (promo/demo/track.mjs). The sample's laps
// *are* committed, so they need a circuit that is nobody's: this one was drawn
// for the purpose and follows no real track.

import { buildTrack } from "../../promo/demo/track.mjs";

export const SAMPLE_RACEWAY = "Sample Raceway";

// Points along the racing line, in metres (x east, y north) from the
// start/finish line and driven counter-clockwise: the main straight, a fast
// left, uphill esses, a hairpin, the back straight, a long double-apex left and
// a last chicane.
const LINE = [
  [0, 0], [137, 0], [274, 0], [399, 7], [502, 41], [570, 109], [595, 196],
  [579, 285], [554, 367], [563, 454], [600, 536], [638, 621], [670, 698],
  [661, 746], [622, 752], [595, 714], [554, 645], [483, 593], [376, 568],
  [251, 572], [137, 597], [0, 620], [-148, 625], [-296, 616], [-422, 588],
  [-515, 527], [-559, 433], [-536, 342], [-554, 269], [-625, 235], [-684, 182],
  [-691, 103], [-650, 34], [-570, 5], [-456, 0], [-308, 0], [-148, 0],
];

// How far, in metres, a point is blended with its neighbours. A curve through
// points this far apart bends sharply at each one and hardly at all between
// them, and the simulated driver would brake for every one of those bends: a
// corner taken as three stabs at the pedals. Blended, a corner is one corner.
const SMOOTH_M = 28;

function smoothLine(points) {
  const { pts } = buildTrack(points); // every metre
  const reach = 3 * SMOOTH_M;
  const at = (i) => pts[((i % pts.length) + pts.length) % pts.length];
  const out = [];
  for (let i = 0; i < pts.length; i += 5) {
    let x = 0, y = 0, sum = 0;
    for (let k = -reach; k <= reach; k++) {
      const w = Math.exp((-k * k) / (2 * SMOOTH_M * SMOOTH_M));
      x += w * at(i + k).x;
      y += w * at(i + k).y;
      sum += w;
    }
    out.push([x / sum, y / sum]);
  }
  return out;
}

export function loadSampleRaceway() {
  return {
    ...buildTrack(smoothLine(LINE)),
    // Only the shape reaches the app (a trace is local metres), so the origin
    // is the middle of nowhere on purpose: 0°N 0°E.
    origin: { lat: 0, lon: 0 },
    elevationM: 23,
    // Where a lap might meet traffic: the start of each longer straight.
    traffic: [60, 1000, 1700, 3300],
  };
}
