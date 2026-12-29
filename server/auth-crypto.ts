import crypto from "crypto";
import { hash as argon2Hash, verify as argon2Verify } from "@node-rs/argon2";

// In-memory fallback prevents hardcoded secrets when AUTH_ENCRYPTION_KEY is unset in dev.
const FALLBACK_KEY = crypto.randomBytes(32);

function getEncryptionKey(): Buffer {
  const raw = process.env.AUTH_ENCRYPTION_KEY?.trim() || process.env.SESSION_SECRET?.trim();
  if (!raw) return FALLBACK_KEY;
  return crypto.createHash("sha256").update(raw, "utf8").digest();
}

export async function hashPassword(password: string): Promise<string> {
  // Argon2id (type 2) with OWASP-aligned memory/time parameters.
  return argon2Hash(password, {
    algorithm: 2,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await argon2Verify(passwordHash, password);
  } catch {
    return false;
  }
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

export function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function generateNumericOtp(digits = 6): string {
  const max = 10 ** digits;
  return crypto.randomInt(0, max).toString().padStart(digits, "0");
}

export function hashOtpCode(challengeId: string, code: string): string {
  return crypto
    .createHash("sha256")
    .update(`${challengeId}:${code.trim()}`, "utf8")
    .digest("hex");
}

export function encryptSecret(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptSecret(encoded: string): string | null {
  try {
    const [ivB64, tagB64, dataB64] = encoded.split(".");
    if (!ivB64 || !tagB64 || !dataB64) return null;
    const key = getEncryptionKey();
    const iv = Buffer.from(ivB64, "base64url");
    const tag = Buffer.from(tagB64, "base64url");
    const data = Buffer.from(dataB64, "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

// ── RFC 4648 Base32 & RFC 6238 TOTP (Zero External Library) ──────────────────

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function generateTotpSecret(bytes = 20): string {
  const buf = crypto.randomBytes(bytes);
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function decodeBase32(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function computeTotpCode(secretBase32: string, timestampMs = Date.now(), stepSeconds = 30): string {
  const key = decodeBase32(secretBase32);
  const counter = Math.floor(timestampMs / 1000 / stepSeconds);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac("sha1", key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return (binary % 1_000_000).toString().padStart(6, "0");
}

export function verifyTotpCode(secretBase32: string, candidate: string, windowSteps = 1): boolean {
  const normalized = candidate.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(normalized)) return false;
  const now = Date.now();
  const candidateHash = sha256Hex(normalized);
  for (let delta = -windowSteps; delta <= windowSteps; delta += 1) {
    const code = computeTotpCode(secretBase32, now + delta * 30_000);
    if (safeEqualHex(sha256Hex(code), candidateHash)) return true;
  }
  return false;
}

export function buildTotpUri(secretBase32: string, accountLabel: string, issuer = "POLYMATHISIAN"): string {
  const label = encodeURIComponent(`${issuer}:${accountLabel}`);
  return `otpauth://totp/${label}?secret=${encodeURIComponent(secretBase32)}&issuer=${encodeURIComponent(
    issuer
  )}&algorithm=SHA1&digits=6&period=30`;
}

// ── Identifier Normalization, Masking & Password Policy ──────────────────────

export interface NormalizedIdentifier {
  channel: "email" | "whatsapp";
  value: string;
}

export function normalizeIdentifier(raw: string): NormalizedIdentifier | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.includes("@")) {
    const email = trimmed.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 254) {
      return null;
    }
    return { channel: "email", value: email };
  }

  // Strip spaces, dashes, parentheses for E.164 normalization.
  let digits = trimmed.replace(/[\s\-().]/g, "");
  if (digits.startsWith("00")) {
    digits = `+${digits.slice(2)}`;
  }
  if (/^\d{10}$/.test(digits)) {
    // Default bare 10-digit numbers to India (+91) only if user didn't pass country code.
    digits = `+91${digits}`;
  } else if (/^\d{11,15}$/.test(digits)) {
    digits = `+${digits}`;
  }
  if (!/^\+[1-9]\d{7,14}$/.test(digits)) {
    return null;
  }
  return { channel: "whatsapp", value: digits };
}

export function maskIdentifier(channel: "email" | "whatsapp", value: string): string {
  if (channel === "email") {
    const [local, domain] = value.split("@");
    if (!local || !domain) return "***";
    const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
    return `${visible}***@${domain}`;
  }
  if (value.length <= 4) return "****";
  return `${value.slice(0, 3)}****${value.slice(-3)}`;
}

export function validatePasswordStrength(password: string): string | null {
  if (password.length < 10) return "Password must be at least 10 characters long.";
  if (password.length > 128) return "Password must be 128 characters or fewer.";
  if (!/[a-z]/.test(password)) return "Password must include at least one lowercase letter.";
  if (!/[A-Z]/.test(password)) return "Password must include at least one uppercase letter.";
  if (!/\d/.test(password)) return "Password must include at least one number.";
  if (!/[^A-Za-z0-9]/.test(password)) return "Password must include at least one special character.";
  return null;
}
