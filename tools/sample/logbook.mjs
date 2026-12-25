// The sample logbook (NS-64): a made-up driver's two seasons, as a new driver
// finds it behind "See a sample logbook". Everything here is invented — the
// driver, the club, the notes, the lap times and the circuit with telemetry
// (circuit.mjs). The other two tracks are real names with typed-in times.
//
// The dates move with the calendar when it is served (src/lib/sample.ts), so a
// note never names a month or a season. It never names a real club, person or
// incident either.

import { SAMPLE_RACEWAY } from "./circuit.mjs";

export const DRIVER = { email: "jordan.reyes@example.com", name: "Jordan Reyes" };
export const COACH = { email: "sample.reader@example.com", name: "Sample reader" };

// The newest past event's start, a Saturday: SAMPLE_BASE_DATE in
// src/lib/sample.ts. Every other date is so many days before it (`back`).
export const BASE_DATE = "2026-06-06";
// The upcoming event starts this many days after it.
export const UPCOMING_DAYS = 21;

const ROAD_ATLANTA = "Road Atlanta";
const VIR = "Virginia International Raceway (Full)";
export const CLUB = "Sample Track Club";

export const S2000 = "2001 Honda S2000";
export const MIATA = "2019 Mazda MX-5 Miata";

// Specs are typed, not picked from the catalog, so no page needs the catalog.
export const VEHICLES = [
  {
    name: S2000, is_default: true, target_hot_psi: 34, wheelbase_mm: 2400, steering_ratio: 13.8,
    notes: "Coilovers and a track alignment\nTrack pads front and rear, high-temp brake fluid\n200-treadwear tires, 255 square\nRoll bar and fixed-back seat",
  },
  {
    name: MIATA, wheelbase_mm: 2310,
    notes: "Stock suspension\nTrack pads and high-temp brake fluid\nThe car I started in",
  },
];

// The S2000 as the simulator (promo/demo/sim.mjs) drives it.
export const S2000_SIM = {
  massKg: 1360, powerW: 160_000, cdA: 0.68, clA: 0.1,
  muLat: 1.2, muBrake: 1.15, muTraction: 1.15, rearWeight: 0.52,
  wheelbaseM: 2.4, steeringRatio: 13.8, understeerK: 0.0001,
  redline: 8900, kmhPer1000: [8, 12.2, 16.9, 21.5, 25.7, 30.8], topGear: 6,
};

// Oldest first, so ids run with the calendar. `best` is a typed best lap;
// `sessions` are recorded ones, with `skill` the driver's level (0..1) and
// `form` what each lap adds to it.
export const EVENTS = [
  { back: 469, days: 1, track: SAMPLE_RACEWAY, car: MIATA, group: "Novice", conditions: "dry", temp_f: 71, best: "1:39.4",
    notes: "First day here. Learning the line, and looking further ahead." },
  { back: 434, days: 2, track: VIR, car: MIATA, group: "Novice", conditions: "dry", temp_f: 78, best: "2:27.8",
    notes: "Long lap. The uphill esses are quicker than they look." },
  { back: 399, days: 1, track: SAMPLE_RACEWAY, car: S2000, group: "Novice", conditions: "wet", temp_f: 58, best: "1:46.9",
    notes: "Rain all day. Slow hands and early brakes, and no spins." },
  { back: 371, days: 1, track: ROAD_ATLANTA, car: S2000, group: "Intermediate", conditions: "dry", temp_f: 84, best: "1:47.6",
    notes: "First day in Intermediate. Traffic in every session." },
  { back: 336, days: 2, track: VIR, car: S2000, group: "Intermediate", conditions: "dry", temp_f: 66, best: "2:21.3",
    notes: "New track pads. Braking markers moved a long way." },
  { back: 154, days: 1, track: SAMPLE_RACEWAY, car: S2000, group: "Intermediate", conditions: "dry",
    notes: "First time recording laps. The data says I coast before the hairpin.",
    sessions: [
      { label: "Session 1", skill: 0.24, hour: 9.5, ambientC: 14, form: [0, -0.02, 0.05, -0.04, 0.03, 0.01],
        notes: "Cold tires for two laps." },
      { label: "Session 3", skill: 0.33, hour: 13.75, ambientC: 18, form: [-0.03, 0.02, -0.05, 0.04, 0.06, -0.02],
        notes: "Better. Less coasting before the hairpin." },
    ] },
  { back: 112, days: 1, track: ROAD_ATLANTA, car: S2000, group: "Intermediate", conditions: "dry", temp_f: 73, best: "1:44.2",
    notes: "Over three seconds quicker than last time here." },
  { back: 77, days: 1, track: SAMPLE_RACEWAY, car: S2000, group: "Intermediate", conditions: "dry", temp_f: 75, best: "1:28.9",
    notes: "Worked on one thing all day: eyes up through the fast left." },
  { back: 42, days: 2, track: VIR, car: S2000, group: "Advanced", conditions: "damp", temp_f: 62, best: "2:19.8",
    notes: "Damp first day, dry on the second. Moved up to Advanced." },
  { back: 0, days: 2, track: SAMPLE_RACEWAY, car: S2000, group: "Advanced", conditions: "dry",
    notes: "Best weekend yet. Braking later for the hairpin and back on the throttle sooner.",
    sessions: [
      { label: "Day 1, Session 2", skill: 0.5, hour: 11.25, ambientC: 21, form: [0, 0.03, -0.05, 0.02, 0.05, -0.03],
        notes: "Getting back up to speed." },
      { label: "Day 2, Session 1", skill: 0.6, hour: 9.25, ambientC: 17, form: [-0.02, 0.02, 0.06, 0, 0.09, -0.04],
        notes: "Cool air, clear track, new best." },
    ] },
];

export const UPCOMING = { days: 2, track: SAMPLE_RACEWAY, car: S2000, group: "Advanced" };

// What the driver is chasing at Sample Raceway, for the progress chart's line.
export const GOAL = { track: SAMPLE_RACEWAY, lap: "1:27.0" };


