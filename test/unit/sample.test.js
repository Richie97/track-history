// The sample logbook (NS-64): its dates, and the committed files themselves.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SAMPLE_BASE_DATE, SAMPLE_DAY_MS, sampleShiftDays, shiftSample } from "../../src/lib/sample.ts";
import { SAMPLE_EVENT_FILES, SAMPLE_FILES } from "../../src/routes/sample.ts";
import { comparableLaps } from "../../public/js/compare-laps.js";
import { sampleStarts } from "../../public/js/sample.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DIR = path.join(ROOT, "public/sample");
const read = (name) => JSON.parse(readFileSync(path.join(DIR, `${name}.json`), "utf8"));
const golden = (name) => JSON.parse(readFileSync(path.join(ROOT, `contracts/golden/${name}.json`), "utf8")).body;
const day = (iso) => new Date(iso).getUTCDay();
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / SAMPLE_DAY_MS);
const addDays = (iso, n) => new Date(Date.parse(iso) + n * SAMPLE_DAY_MS).toISOString().slice(0, 10);

const events = read("events");
const tracks = read("tracks");
const vehicles = read("vehicles");
const details = events.map((e) => read(`event-${e.id}`));

describe("shiftSample", () => {
  it("moves the event, track and series dates, and updated_at with them", () => {
    const body = [{ start_date: "2026-06-06", last_date: "2026-06-06", updated_at: 1000, best_ms: 5,
      series: [{ date: "2026-05-30", best_ms: 6 }] }];
    expect(shiftSample(body, 7)).toEqual([{ start_date: "2026-06-13", last_date: "2026-06-13",
      updated_at: 1000 + 7 * SAMPLE_DAY_MS, best_ms: 5, series: [{ date: "2026-06-06", best_ms: 6 }] }]);
    // The body it was given is left alone.
    expect(body[0].start_date).toBe("2026-06-06");
  });

  it("crosses a leap day and a year's end", () => {
    expect(shiftSample({ start_date: "2028-02-26" }, 7).start_date).toBe("2028-03-04");
    expect(shiftSample({ start_date: "2027-02-27" }, 7).start_date).toBe("2027-03-06");
    expect(shiftSample({ start_date: "2026-12-26" }, 7).start_date).toBe("2027-01-02");
    expect(shiftSample({ start_date: "2026-01-03" }, -7).start_date).toBe("2025-12-27");
  });

  it("changes nothing on the day itself, and keeps nulls and words", () => {
    const body = { start_date: "2026-06-06", last_date: null, notes: "2026-06-06", updated_at: 7 };
    expect(shiftSample(body, 0)).toEqual(body);
    expect(shiftSample(body, 7)).toMatchObject({ last_date: null, notes: "2026-06-06" });
  });

  it("leaves the telemetry alone", () => {
    const channels = { v: 1, laps: [{ speed: [1, 2] }], date: "2026-06-06" };
    expect(shiftSample({ sessions: [{ channels, trace: [[0, 0, 1]] }] }, 7).sessions[0]).toEqual({ channels, trace: [[0, 0, 1]] });
  });
});

describe("the sample's calendar", () => {
  const past = events.filter((e) => e.start_date <= SAMPLE_BASE_DATE);
  const upcoming = events.filter((e) => e.start_date > SAMPLE_BASE_DATE);

  it("starts from the newest past event, with one coming up three weeks later", () => {
    expect(past.map((e) => e.start_date).sort().at(-1)).toBe(SAMPLE_BASE_DATE);
    expect(upcoming).toHaveLength(1);
    expect(daysBetween(SAMPLE_BASE_DATE, upcoming[0].start_date)).toBe(21);
  });

  it("keeps the last event 8 to 14 days ago and one coming up, on every day for 400 days", () => {
    for (let n = 0; n < 400; n++) {
      const today = addDays("2026-12-01", n);
      const shift = sampleShiftDays(SAMPLE_BASE_DATE, today);
      expect(Math.abs(shift % 7)).toBe(0);
      const age = daysBetween(addDays(SAMPLE_BASE_DATE, shift), today);
      expect(age).toBeGreaterThanOrEqual(8);
      expect(age).toBeLessThanOrEqual(14);
      const ahead = daysBetween(today, addDays(upcoming[0].start_date, shift));
      expect(ahead).toBeGreaterThanOrEqual(7);
      expect(ahead).toBeLessThanOrEqual(13);
    }
  });

  it("keeps every event on its weekday, and they are all weekends", () => {
    const shifted = shiftSample(events, sampleShiftDays(SAMPLE_BASE_DATE, "2027-03-03"));
    shifted.forEach((e, i) => {
      expect(day(e.start_date)).toBe(day(events[i].start_date));
      expect([0, 6]).toContain(day(e.start_date));
    });
  });
});

describe("the sample's files", () => {
  it("are the ones the routes name, and none is over 200 KB", () => {
    const named = [...Object.values(SAMPLE_FILES), ...SAMPLE_EVENT_FILES.values()].map((f) => path.basename(f)).sort();
    const files = readdirSync(DIR).sort();
    expect(files).toEqual(named);
    expect(events.map((e) => String(e.id)).sort()).toEqual([...SAMPLE_EVENT_FILES.keys()].sort());
    const sizes = files.map((f) => statSync(path.join(DIR, f)).size);
    expect(Math.max(...sizes)).toBeLessThan(200 * 1024);
    expect(sizes.reduce((a, b) => a + b, 0)).toBeLessThan(500 * 1024);
  });

  // The shapes a coach reads (contracts/golden/student-*), so the clients'
  // coach-view models are the sample's models too.
  const keys = (o) => Object.keys(o).sort();
  it("have the coach view's fields, no more and no fewer", () => {
    const [ge] = golden("student-events");
    for (const e of events) expect(keys(e)).toEqual(keys(ge));
    const [gt] = golden("student-tracks");
    for (const t of tracks) expect(keys(t)).toEqual(keys(gt));
    const [gv] = golden("student-vehicles");
    for (const v of vehicles) expect(keys(v)).toEqual(keys(gv));
    expect(keys(read("profile"))).toEqual(keys(golden("student-profile")));
    const gd = golden("student-event-detail");
    const gs = gd.sessions[0];
    for (const d of details) {
      expect(keys(d)).toEqual(keys(gd));
      for (const s of d.sessions) {
        expect(keys(s)).toEqual(keys(gs));
        for (const l of s.laps) expect(keys(l)).toEqual(keys(gs.laps[0]));
      }
    }
  });

  it("agree with each other: the lists, the details, the tracks and the garage", () => {
    for (const d of details) {
      const { sessions, setups, setup_baseline, ...head } = d;
      expect(head).toEqual(events.find((e) => e.id === d.id));
      expect(setups).toEqual([]);
      expect(setup_baseline).toBeNull();
      expect(tracks.map((t) => t.id)).toContain(d.track_id);
      expect(vehicles.map((v) => v.id)).toContain(d.vehicle_id);
    }
    // The upcoming event isn't a track day yet, so the totals leave it out.
    const past = events.filter((e) => e.start_date <= SAMPLE_BASE_DATE);
    expect(tracks.reduce((n, t) => n + t.event_count, 0)).toBe(past.length);
  });

  it("hold nothing a coach isn't sent, except the notes, and no position", () => {
    expect(events.every((e) => e.checklist === null && e.cost_cents === null)).toBe(true);
    expect(events.filter((e) => e.start_date <= SAMPLE_BASE_DATE).every((e) => e.notes)).toBe(true);
    for (const d of details) for (const s of d.sessions) expect(s.trace_geo).toBeNull();
    expect(vehicles.every((v) => v.catalog_id === null)).toBe(true);
    expect(read("profile")).toEqual({ id: 0, name: "Jordan Reyes", picture: null, pro: true, profile: null });
  });

  // The dates move, so a month or a season in a note would be wrong most of
  // the year.
  it("name no month, season or year in a note", () => {
    const words = /\b(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sept?(ember)?|oct(ober)?|nov(ember)?|dec(ember)?)\b|\b(spring|summer|autumn|fall|winter|season)\b|\b20\d\d\b/i;
    const notes = details.flatMap((d) => [d.notes, ...d.sessions.map((s) => s.notes)]).filter(Boolean);
    for (const n of notes) expect(n).not.toMatch(words);
  });
});

describe("the sample's story", () => {
  const { track, event } = sampleStarts(tracks, events.filter((e) => e.start_date <= SAMPLE_BASE_DATE));

  it("starts at the track with the most visits and its latest day with laps", () => {
    expect(track.name).toBe("Sample Raceway");
    expect(track.event_count).toBe(5);
    expect(event.start_date).toBe(SAMPLE_BASE_DATE);
  });

  it("gets quicker on every dry visit, with one wet one for Dry only", () => {
    const visits = events.filter((e) => e.track_id === track.id && e.best_ms != null).sort((a, b) => a.start_date.localeCompare(b.start_date));
    expect(visits.filter((e) => e.conditions !== "dry").map((e) => e.conditions)).toEqual(["wet"]);
    const dry = visits.filter((e) => e.conditions === "dry").map((e) => e.best_ms);
    expect([...dry].sort((a, b) => b - a)).toEqual(dry);
    expect(dry.at(-1)).toBeGreaterThan(track.goal_ms);
  });

  it("has two events of two six-lap sessions with every channel, to compare", () => {
    const recorded = details.filter((d) => d.sessions.length);
    expect(recorded.map((d) => d.sessions.map((s) => s.laps.length))).toEqual([[6, 6], [6, 6]]);
    expect(comparableLaps(recorded)).toHaveLength(24);
    const lap = recorded[0].sessions[0].channels.laps[0];
    for (const c of ["speed", "throttle", "brake", "steering", "rpm", "latG", "longG", "yaw", "gear"]) expect(lap[c]?.length).toBeGreaterThan(100);
  });
});

// Real driving is a brake zone, a corner and a drive out of it. A circuit whose
// curve ripples makes the simulated driver stab at the pedals mid-corner, and
// the traces zigzag.
describe("the sample's driving", () => {
  // Runs of the brake pedal, and swings of over 5 km/h in the speed.
  const zones = (brake) => brake.filter((b, i) => b > 8 && !(brake[i - 1] > 8)).length;
  function swings(speed) {
    let n = 0, dir = 0, end = speed[0];
    for (const v of speed) {
      if (dir >= 0 && v < end - 5) { dir = -1; end = v; n++; }
      else if (dir <= 0 && v > end + 5) { dir = 1; end = v; n++; }
      else if (dir >= 0 ? v > end : v < end) end = v;
    }
    return n;
  }

  it("brakes once for a corner, and the speed follows", () => {
    const laps = details.flatMap((d) => d.sessions).flatMap((s) => s.channels.laps);
    expect(laps).toHaveLength(24);
    for (const lap of laps) {
      expect(zones(lap.brake)).toBeLessThanOrEqual(9);
      expect(swings(lap.speed)).toBeLessThanOrEqual(14);
    }
  });
});

describe("sampleStarts", () => {
  it("answers null for an empty logbook", () => {
    expect(sampleStarts([], [])).toEqual({ track: null, event: null });
  });
});
