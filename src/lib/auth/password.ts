/**
 * Edge-safe password hashing using native Web Crypto PBKDF2-SHA256.
 *
 * Pure-JS bcrypt (cost 12) burns 350-600ms of JS CPU per call, which immediately
 * exceeds Cloudflare Workers Free Tier's 10ms CPU limit (Error 1102).
 * `crypto.subtle.deriveBits` runs in native C++ (<1ms JS CPU) while preserving
 * full backward compatibility with legacy `$2a$`/`$2b$` bcrypt hashes stored in D1.
 */

const PBKDF2_PREFIX = "pbkdf2$";
const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const HASH_BITS = 256;

function toHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function fromHex(hex: string): Uint8Array | null {
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function derivePbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: salt as BufferSource,
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    HASH_BITS
  );
  return new Uint8Array(derived);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(SALT_BYTES);
  crypto.getRandomValues(salt);
  const hash = await derivePbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `${PBKDF2_PREFIX}${PBKDF2_ITERATIONS}$${toHex(salt)}$${toHex(hash)}`;
}

export function isLegacyBcryptHash(stored: string): boolean {
  return stored.startsWith("$2a$") || stored.startsWith("$2b$") || stored.startsWith("$2y$");
}

export async function verifyPassword(
  password: string,
  storedHash: string
): Promise<{ valid: boolean; needsUpgrade: boolean }> {
  if (!storedHash) return { valid: false, needsUpgrade: false };

  if (storedHash.startsWith(PBKDF2_PREFIX)) {
    const parts = storedHash.split("$");
    if (parts.length !== 4) return { valid: false, needsUpgrade: false };
    const iterations = parseInt(parts[1], 10);
    const salt = fromHex(parts[2]);
    const expected = fromHex(parts[3]);
    if (!salt || !expected || !iterations || iterations < 10_000 || iterations > 100_000) {
      return { valid: false, needsUpgrade: false };
    }
    const actual = await derivePbkdf2(password, salt, iterations);
    return { valid: timingSafeEqual(actual, expected), needsUpgrade: false };
  }

  // Legacy bcrypt-ts fallback for existing users (dynamically imported so cold auth
  // isolates don't even pay bcrypt module parse cost unless a legacy user logs in).
  if (isLegacyBcryptHash(storedHash)) {
    const { compare } = await import("bcrypt-ts");
    const valid = await compare(password, storedHash);
    return { valid, needsUpgrade: valid };
  }

  return { valid: false, needsUpgrade: false };
}
