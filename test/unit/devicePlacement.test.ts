// NS-62 tickets 2 and 3: the pure half of placing a paired device's event
// and of recognising a session it has already sent.
import { describe, expect, it } from "vitest";
import {
  DATE_SLACK_DAYS,
  addDays,
  deviceDay,
  eventCoversDate,
  lapList,
  pickDuplicate,
  pickEventForDevice,
  sameLaps,
  type DuplicateCandidate,
  type PlacementCandidate,
} from "../../src/lib/devicePlacement";
import { DATE_SLACK_DAYS as IMPORT_SLACK, addDays as importAddDays } from "../../public/js/import/locate.js";

const ev = (id: number, start_date: string, days = 1, vehicle_id: number | null = null): PlacementCandidate => ({
  id,
  start_date,
  days,
  vehicle_id,
});

describe("the mirror of the importer's window", () => {
  it("uses the web importer's slack and day arithmetic", () => {
    expect(DATE_SLACK_DAYS).toBe(IMPORT_SLACK);
    for (const [d, n] of [["2026-03-20", 0], ["2026-03-31", 1], ["2026-03-01", -1], ["2024-02-28", 1], ["2026-03-08", 1]] as const)
      expect(addDays(d, n)).toBe(importAddDays(d, n));
  });
});

describe("deviceDay", () => {
  it("keeps a plain day and the day of a timestamp", () => {
    expect(deviceDay("2026-03-20")).toBe("2026-03-20");
    expect(deviceDay(" 2026-03-20T20:31:00Z")).toBe("2026-03-20");
  });
  it("is null for anything that isn't a real day", () => {
    for (const v of [undefined, null, 20260320, "", "March 20", "2026-02-30", "2026-13-01"]) expect(deviceDay(v), String(v)).toBeNull();
  });
});

describe("eventCoversDate", () => {
  const weekend = ev(1, "2026-03-16", 2); // Mon 16th and Tue 17th
  it("covers a two-day event's days and one day either side", () => {
    for (const d of ["2026-03-15", "2026-03-16", "2026-03-17", "2026-03-18"]) expect(eventCoversDate(weekend, d), d).toBe(true);
  });
  it("stops two days out", () => {
    expect(eventCoversDate(weekend, "2026-03-14")).toBe(false);
    expect(eventCoversDate(weekend, "2026-03-19")).toBe(false);
  });
  it("counts a half day as a day, and a missing one as one", () => {
    expect(eventCoversDate(ev(1, "2026-03-16", 0.5), "2026-03-17")).toBe(true);
    expect(eventCoversDate(ev(1, "2026-03-16", 0.5), "2026-03-18")).toBe(false);
    expect(eventCoversDate(ev(1, "2026-03-16", 2.5), "2026-03-18")).toBe(true);
    expect(eventCoversDate({ ...ev(1, "2026-03-16"), days: null }, "2026-03-17")).toBe(true);
  });
  it("crosses a month end", () => {
    expect(eventCoversDate(ev(1, "2026-03-31"), "2026-04-01")).toBe(true);
  });
});

describe("pickEventForDevice", () => {
  it("is null when no event's window covers the date", () => {
    expect(pickEventForDevice([ev(1, "2026-03-10"), ev(2, "2026-03-25")], "2026-03-20", null)).toBeNull();
    expect(pickEventForDevice([], "2026-03-20", null)).toBeNull();
  });
  it("prefers the event on the write's car", () => {
    const picked = pickEventForDevice([ev(1, "2026-03-20", 1, 7), ev(2, "2026-03-19", 2, 9)], "2026-03-20", 9);
    expect(picked?.id).toBe(2);
  });
  it("then the nearest start date", () => {
    expect(pickEventForDevice([ev(1, "2026-03-19", 2), ev(2, "2026-03-20")], "2026-03-20", null)?.id).toBe(2);
    // With no car to prefer, a car on the event is no reason to pick it.
    expect(pickEventForDevice([ev(1, "2026-03-19", 2, 7), ev(2, "2026-03-20")], "2026-03-20", null)?.id).toBe(2);
  });
  it("then the lowest id", () => {
    expect(pickEventForDevice([ev(5, "2026-03-20"), ev(3, "2026-03-20"), ev(4, "2026-03-20")], "2026-03-20", 1)?.id).toBe(3);
  });
});

describe("sameLaps", () => {
  it("matches equal lists of two or more laps", () => {
    expect(sameLaps([120800, 121400], [120800, 121400])).toBe(true);
    expect(sameLaps([120800, 121400, 122000], [120800, 121400, 122000])).toBe(true);
  });
  it("misses an extra lap, a different time or another order", () => {
    expect(sameLaps([120800, 121400], [120800, 121400, 122000])).toBe(false);
    expect(sameLaps([120800, 121400], [120800, 121401])).toBe(false);
    expect(sameLaps([120800, 121400], [121400, 120800])).toBe(false);
  });
  it("never matches a one-lap or empty list", () => {
    expect(sameLaps([120800], [120800])).toBe(false);
    expect(sameLaps([], [])).toBe(false);
  });
});

describe("lapList", () => {
  it("orders the query's lap_num:time_ms pairs by lap number", () => {
    expect(lapList("3:122000,1:120800,2:121400")).toEqual([120800, 121400, 122000]);
    expect(lapList("10:5,2:3,1:4")).toEqual([4, 3, 5]);
  });
  it("is empty for a session with no laps", () => {
    expect(lapList(null)).toEqual([]);
  });
});

describe("pickDuplicate", () => {
  const laps = [120800, 121400];
  const s = (id: number, event_id: number, list: string | null, bare = 1): DuplicateCandidate => ({ id, event_id, bare, laps: list });
  it("is null when no candidate has the same laps", () => {
    expect(pickDuplicate([s(1, 9, "1:120800,2:121401"), s(2, 9, null)], laps, 9)).toBeNull();
    expect(pickDuplicate([], laps, 9)).toBeNull();
  });
  it("prefers a match in the target event, then the lowest id", () => {
    const list = "2:121400,1:120800";
    expect(pickDuplicate([s(3, 8, list), s(5, 9, list), s(4, 9, list)], laps, 9)).toEqual({ id: 4, bare: true });
    expect(pickDuplicate([s(7, 8, list, 0), s(6, 7, list, 0)], laps, 9)).toEqual({ id: 6, bare: false });
  });
});
