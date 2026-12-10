import { describe, expect, it } from "vitest";
import {
  USER_CODE_ALPHABET,
  USER_CODE_LENGTH,
  formatUserCode,
  newUserCode,
  normalizeUserCode,
  sanitizeDeviceClientId,
} from "../../src/lib/device";

describe("user codes", () => {
  it("are eight letters from the twenty consonants", () => {
    for (let i = 0; i < 200; i++) {
      const code = newUserCode();
      expect(code).toHaveLength(USER_CODE_LENGTH);
      for (const ch of code) expect(USER_CODE_ALPHABET).toContain(ch);
    }
  });

  it("use every letter of the alphabet", () => {
    const seen = new Set(Array.from({ length: 400 }, newUserCode).join(""));
    expect(seen.size).toBe(USER_CODE_ALPHABET.length);
  });

  it("are shown with a dash and read back however they're typed", () => {
    expect(formatUserCode("BCDFGHJK")).toBe("BCDF-GHJK");
    for (const typed of ["BCDF-GHJK", "bcdf-ghjk", " bcdf ghjk ", "BCDFGHJK"]) expect(normalizeUserCode(typed)).toBe("BCDFGHJK");
  });

  it("refuse anything that can't be a code", () => {
    for (const typed of [undefined, null, 7, "", "BCDF-GHJ", "BCDF-GHJKL", "ABCD-EFGH", "BCDF-GHJ1", "x".repeat(41)])
      expect(normalizeUserCode(typed), String(typed)).toBeNull();
  });
});

describe("a device's client_id", () => {
  it("is a plain label of 1–60 characters", () => {
    expect(sanitizeDeviceClientId("  Catalyst Lap Sync ")).toBe("Catalyst Lap Sync");
    expect(sanitizeDeviceClientId("catalyst-lap-sync_v1.2")).toBe("catalyst-lap-sync_v1.2");
    for (const v of [undefined, "", "   ", "-leading", "<script>", "a/b", "x".repeat(61), 3])
      expect(sanitizeDeviceClientId(v), String(v)).toBeNull();
  });
});
