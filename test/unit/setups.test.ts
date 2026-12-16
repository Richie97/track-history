import { describe, expect, it } from "vitest";
import fixture from "../../contracts/logic/setups.json";
import {
  BASELINE_KEYS,
  CARRY_KEYS,
  activeBaseline,
  baselineSheet,
  carriedInto,
  carrySetup,
  mergeSetup,
  overrideOf,
  resolveSetups,
} from "../../src/lib/setups";
import type { SetupSheet } from "../../src/lib/validate";

// The server's resolver (NS-61) against the fixture generated from the web's
// copy in public/js/garage.js — the reference both ports are held to. The two
// share no code, so this is what keeps a resolved sheet from the server and
// one re-resolved in the offline cache the same sheet.
const f = fixture.inherit as any;
const sheet = (v: unknown) => v as SetupSheet | null;

describe("setup inheritance matches the web reference", () => {
  it("has the same key lists", () => {
    expect([...BASELINE_KEYS]).toEqual(f.BASELINE_KEYS);
    expect([...CARRY_KEYS]).toEqual(f.CARRY_KEYS);
  });

  it("narrows a sheet to the baseline and to what carries", () => {
    expect(baselineSheet(sheet(f.fullSheet))).toEqual(f.baselineOfFull);
    expect([baselineSheet(null), baselineSheet({ fuel: 4, notes: "x" })]).toEqual(f.baselineOfNothing);
    expect(carrySetup(sheet(f.fullSheet))).toEqual(f.carryOfFull);
  });

  it("picks the baseline in force on a date", () => {
    for (const [date, expected] of f.active) {
      expect(activeBaseline(f.baselines, date)?.effective_on ?? null, date).toBe(expected);
    }
    expect(activeBaseline(null, "2026-04-12")).toBe(f.activeOfNone);
  });

  it("merges and diffs value by value", () => {
    for (const [base, over, expected] of f.merge) expect(mergeSetup(sheet(base), sheet(over))).toEqual(expected);
    for (const [s, carried, expected] of f.override) expect(overrideOf(sheet(s), sheet(carried))).toEqual(expected);
  });

  it("resolves every day", () => {
    expect(resolveSetups(f.base, f.rows, 2)).toEqual(f.resolved);
    expect(resolveSetups(null, f.rows, 3)).toEqual(f.resolvedNoBaseline);
    expect(resolveSetups(f.base, [], 2.5)).toEqual(f.resolvedBaselineOnly);
    expect(resolveSetups(null, [], 2)).toEqual(f.resolvedNothing);
  });

  it("knows what a day starts from", () => {
    for (const [day, expected] of f.carriedInto) expect(carriedInto(f.base, f.rows, day), `day ${day}`).toEqual(expected);
    for (const [day, expected] of f.carriedIntoNoBaseline) expect(carriedInto(null, f.rows, day)).toEqual(expected);
  });

  it("round-trips: a resolved sheet written back stores the same override", () => {
    for (const r of f.resolved) {
      const own = f.rows.find((x: { day: number }) => x.day === r.day)?.data ?? null;
      expect(overrideOf(r.data, carriedInto(f.base, f.rows, r.day))).toEqual(own);
    }
  });
});
