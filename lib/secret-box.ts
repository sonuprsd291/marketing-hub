import "server-only";
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";

/**
 * Encryption for saved credentials (site logins, API keys, tokens). AES-256-GCM.
 *
 * v2 (current): keys come from CREDENTIALS_KEY, a secret used for nothing else, through HKDF with one sub-key per
 * purpose. Format: v2:<keyId>:<iv>:<tag>:<body>. The key id lets a new master key be added and old values re-sealed
 * (scripts/reseal-credentials.mjs) while CREDENTIALS_KEY_PREVIOUS still opens values sealed with the old one.
 *
 * v1 (legacy): a key derived from AUTH_SECRET, which also signs sessions. Still opened, so nothing breaks before the
 * re-seal; written only while CREDENTIALS_KEY is not set.
 *
 * Never log, return or put a decrypted value in an error message.
 */

const SALT = "marketing-hub/credentials/v2";
const MIN = 32;

type MasterKey = { id: string; ikm: Buffer };

function legacyKey(purpose: string) {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < MIN) throw new Error("AUTH_SECRET must contain at least 32 characters to save credentials.");
  return createHash("sha256").update(`marketing-hub:${purpose}:${secret}`).digest();
}

function master(raw: string, name: string): MasterKey {
  const value = raw.trim();
  if (value.length < MIN) throw new Error(`${name} must contain at least 32 characters.`);
  if (process.env.AUTH_SECRET && value === process.env.AUTH_SECRET.trim()) throw new Error(`${name} must be different from AUTH_SECRET.`);
  const ikm = Buffer.from(value, "utf8");
  // A short id that names the key without revealing anything about it.
  const id = Buffer.from(hkdfSync("sha256", ikm, SALT, "key-id", 6)).toString("hex");
  return { id, ikm };
}

/** The key new values are sealed with, or null while only AUTH_SECRET is set (v1). */
function currentKey(): MasterKey | null {
  const raw = process.env.CREDENTIALS_KEY;
  return raw && raw.trim() ? master(raw, "CREDENTIALS_KEY") : null;
}

/** Every key that can open a v2 value: the current one first, then CREDENTIALS_KEY_PREVIOUS (comma-separated). */
function knownKeys(): MasterKey[] {
  const previous = (process.env.CREDENTIALS_KEY_PREVIOUS ?? "").split(/[,\s]+/).filter(Boolean).map((k) => master(k, "CREDENTIALS_KEY_PREVIOUS"));
  const cur = currentKey();
  return cur ? [cur, ...previous] : previous;
}

const subKey = (k: MasterKey, purpose: string) => Buffer.from(hkdfSync("sha256", k.ikm, SALT, `purpose:${purpose}`, 32));
const aad = (keyId: string, purpose: string) => Buffer.from(`v2:${keyId}:${purpose}`, "utf8");

export function seal(purpose: string, plain: string) {
  const k = currentKey(), iv = randomBytes(12);
  if (!k) {
    const cipher = createCipheriv("aes-256-gcm", legacyKey(purpose), iv);
    const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), body.toString("base64")].join(":");
  }
  const cipher = createCipheriv("aes-256-gcm", subKey(k, purpose), iv);
  cipher.setAAD(aad(k.id, purpose));
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v2", k.id, iv.toString("base64"), cipher.getAuthTag().toString("base64"), body.toString("base64")].join(":");
}

export function open(purpose: string, sealed: string) {
  const parts = sealed.split(":");
  if (parts[0] === "v1" && parts.length === 4 && parts.every(Boolean)) {
    const [, iv, tag, body] = parts;
    const d = createDecipheriv("aes-256-gcm", legacyKey(purpose), Buffer.from(iv, "base64"));
    d.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([d.update(Buffer.from(body, "base64")), d.final()]).toString("utf8");
  }
  if (parts[0] === "v2" && parts.length === 5 && parts.every(Boolean)) {
    const [, keyId, iv, tag, body] = parts;
    const k = knownKeys().find((x) => x.id === keyId);
    if (!k) throw new Error(`Saved credential was sealed with a key this server doesn't have (key ${keyId}). Set CREDENTIALS_KEY, or CREDENTIALS_KEY_PREVIOUS while rotating.`);
    const d = createDecipheriv("aes-256-gcm", subKey(k, purpose), Buffer.from(iv, "base64"));
    d.setAAD(aad(k.id, purpose));
    d.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([d.update(Buffer.from(body, "base64")), d.final()]).toString("utf8");
  }
  throw new Error("Saved credential is invalid.");
}

/** Which key sealed a value: "v1" (AUTH_SECRET) or the v2 key id. Reads only the prefix; decrypts nothing. */
export function sealedWith(sealed: string): "v1" | { keyId: string } | null {
  const parts = sealed.split(":");
  if (parts[0] === "v1" && parts.length === 4) return "v1";
  if (parts[0] === "v2" && parts.length === 5 && parts[1]) return { keyId: parts[1] };
  return null;
}

/**
 * For columns that held plain text before they were encrypted (agency OAuth tokens): a sealed value is opened, an
 * unsealed one is returned as it is, so it keeps working until it is saved again or re-sealed. A sealed value that
 * fails to open is an error, never treated as plain text.
 */
export function openStored(purpose: string, stored: string | null | undefined): string | null {
  if (stored == null || stored === "") return stored ?? null;
  return sealedWith(stored) ? open(purpose, stored) : stored;
}

/** True when the value should be re-sealed with the current CREDENTIALS_KEY (v1, or an older v2 key). */
export function needsReseal(sealed: string) {
  const k = currentKey(), w = sealedWith(sealed);
  return Boolean(k && w && (w === "v1" || w.keyId !== k.id));
}

/** For status pages and scripts: whether CREDENTIALS_KEY is set, its id, and how many previous keys are kept. Never the key. */
export function credentialKeyInfo() {
  const k = currentKey();
  return { configured: Boolean(k), keyId: k?.id ?? null, previous: knownKeys().length - (k ? 1 : 0) };
}
