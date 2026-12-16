// Resolving a day's setup sheet (NS-61). A sheet is no longer one stored row:
// it is the car's baseline active on the event's date, plus each day's own
// override, carried forward day to day. The server resolves it so every
// consumer — the event page, the track's setup-vs-lap-times table, the MCP
// tools, the export — still reads a complete sheet and never chases the chain.
//
// Mirrored in public/js/garage.js under the same names (the web resolves its
// offline cache with it, and the phones port it); contracts/logic/setups.json
// pins the behavior from the web implementation and test/unit/setups.test.ts
// holds this copy to that fixture.
import type { SetupSheet } from "./validate";

type Group = Record<string, number>;
type Sheet = Record<string, unknown>;

// What lives on the car: the things set in the garage and left alone.
export const BASELINE_KEYS = ["tp_cold", "camber", "toe", "caster", "rebound", "compression", "sway"] as const;
// What a day hands to the next: the baseline keys plus what is bolted on. Hot
// pressures, fuel and notes are that day's readings and never carry.
export const CARRY_KEYS = [...BASELINE_KEYS, "tires_id", "tires_f_id", "tires_r_id", "pads_f_id", "pads_r_id"] as const;

const isGroup = (v: unknown): v is Group => v != null && typeof v === "object";

function pickKeys(sheet: SetupSheet | null | undefined, keys: readonly string[]): SetupSheet | null {
  if (!sheet) return null;
  const out: Sheet = {};
  for (const k of keys) {
    const v = (sheet as Sheet)[k];
    if (v != null) out[k] = v;
  }
  return Object.keys(out).length ? (out as SetupSheet) : null;
}

// The part of a sheet a car's baseline keeps, or null when nothing is left.
export const baselineSheet = (sheet: SetupSheet | null | undefined) => pickKeys(sheet, BASELINE_KEYS);
// The part of a day's sheet the next day starts from.
export const carrySetup = (sheet: SetupSheet | null | undefined) => pickKeys(sheet, CARRY_KEYS);

// The baseline in force on a date: the latest entry at or before it.
export function activeBaseline<T extends { effective_on: string }>(baselines: T[] | null | undefined, date: string): T | null {
  let best: T | null = null;
  for (const b of baselines ?? []) {
    if (b.effective_on <= date && (best == null || b.effective_on > best.effective_on)) best = b;
  }
  return best;
}

// `over` laid on `base`, value by value: a group merges per corner / axle, so
// overriding the front camber keeps the inherited rear.
export function mergeSetup(base: SetupSheet | null | undefined, over: SetupSheet | null | undefined): SetupSheet | null {
  const out: Sheet = {};
  for (const [k, v] of Object.entries(base ?? {})) if (v != null) out[k] = isGroup(v) ? { ...v } : v;
  for (const [k, v] of Object.entries(over ?? {})) {
    if (v == null) continue;
    out[k] = isGroup(v) ? { ...(isGroup(out[k]) ? (out[k] as Group) : {}), ...v } : v;
  }
  return Object.keys(out).length ? (out as SetupSheet) : null;
}

// What `sheet` says that `carried` does not already: the stored override. A
// value equal to the inherited one is dropped, so it keeps following the car.
// A value the sheet leaves out is inherited too — a blank cannot override.
export function overrideOf(sheet: SetupSheet | null | undefined, carried: SetupSheet | null | undefined): SetupSheet | null {
  const out: Sheet = {};
  const base = (carried ?? {}) as Sheet;
  for (const [k, v] of Object.entries(sheet ?? {})) {
    if (v == null) continue;
    if (!isGroup(v)) {
      if (base[k] !== v) out[k] = v;
      continue;
    }
    const from = isGroup(base[k]) ? (base[k] as Group) : {};
    const group: Group = {};
    for (const [sub, val] of Object.entries(v)) if (val != null && from[sub] !== val) group[sub] = val;
    if (Object.keys(group).length) out[k] = group;
  }
  return Object.keys(out).length ? (out as SetupSheet) : null;
}

export type SetupRow = { day: number; data: SetupSheet };
export type ResolvedSetup = { day: number; data: SetupSheet; inherited: boolean };

// Every day's complete sheet. `baseline` is the car's sheet active on the
// event's date (or null), `rows` the stored overrides, `days` the event's
// length. A day with no override of its own is `inherited`; a day with
// nothing to show (no baseline, no earlier day) is left out, as before.
export function resolveSetups(baseline: SetupSheet | null | undefined, rows: SetupRow[] | null | undefined, days: number): ResolvedSetup[] {
  const own = new Map((rows ?? []).map((r) => [r.day, r.data]));
  const span = Math.min(14, Math.max(1, Math.ceil(Number.isFinite(days) ? days : 1), ...own.keys()));
  const out: ResolvedSetup[] = [];
  let carried = baselineSheet(baseline);
  for (let day = 1; day <= span; day++) {
    const data = mergeSetup(carried, own.get(day));
    if (!data) continue;
    out.push({ day, data, inherited: !own.has(day) });
    carried = carrySetup(data);
  }
  return out;
}

// What a day starts from before its own override: the day before's carry, or
// the baseline on day 1. This is what a write is diffed against.
export function carriedInto(baseline: SetupSheet | null | undefined, rows: SetupRow[] | null | undefined, day: number): SetupSheet | null {
  if (day <= 1) return baselineSheet(baseline);
  const earlier = (rows ?? []).filter((r) => r.day < day);
  const prev = resolveSetups(baseline, earlier, day - 1).pop();
  return prev ? carrySetup(prev.data) : baselineSheet(baseline);
}
