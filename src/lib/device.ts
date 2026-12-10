// Pairing a device (RFC 8628, migration 0045): the pure rules — the codes'
// shape and lifetimes, and what a device may call itself. The endpoints are
// in routes/device.ts.

export const DEVICE_GRANT_TYPE = "urn:ietf:params:oauth:grant-type:device_code";
export const DEVICE_CODE_TTL_MS = 10 * 60 * 1000;
export const DEVICE_POLL_INTERVAL_S = 5;
// What `slow_down` adds to the interval (RFC 8628 §3.5).
export const DEVICE_SLOW_DOWN_S = 5;

// RFC 8628 §6.1's suggestion: twenty consonants, no vowels (no words), no
// digits (no 0/O, 1/I), case-insensitive. Eight of them is about 34 bits —
// with a ten-minute life and code entry rate-limited per account, unguessable.
export const USER_CODE_ALPHABET = "BCDFGHJKLMNPQRSTVWXZ";
export const USER_CODE_LENGTH = 8;

export function newUserCode(): string {
  let out = "";
  const n = USER_CODE_ALPHABET.length;
  // Rejection sampling: 256 isn't a multiple of 20, so bytes ≥ 240 would bias
  // the first sixteen letters.
  const limit = 256 - (256 % n);
  while (out.length < USER_CODE_LENGTH) {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    for (const b of bytes) {
      if (b < limit && out.length < USER_CODE_LENGTH) out += USER_CODE_ALPHABET[b % n];
    }
  }
  return out;
}

// "BCDFGHJK" → "BCDF-GHJK", the way the device shows it.
export const formatUserCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;

// What the driver typed, back to the stored form: case and anything that isn't
// a letter (the dash, spaces) ignored. null when it can't be a code at all.
export function normalizeUserCode(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 40) return null;
  const code = input.toUpperCase().replace(/[^A-Z]/g, "");
  if (code.length !== USER_CODE_LENGTH) return null;
  for (const ch of code) if (!USER_CODE_ALPHABET.includes(ch)) return null;
  return code;
}

// A device names itself with its client_id (public clients, no registration:
// a device can't keep a secret, and a hard-coded id must not be swept). It is
// what the approval page and Settings show, so it is kept to a plain label.
export const MAX_DEVICE_CLIENT_ID = 60;
export function sanitizeDeviceClientId(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const id = v.trim();
  if (!id || id.length > MAX_DEVICE_CLIENT_ID) return null;
  return /^[A-Za-z0-9][A-Za-z0-9 ._-]*$/.test(id) ? id : null;
}
