/**
 * Client login vault: encryption that runs in the person's browser. The server only ever stores what these
 * functions output, never a passphrase, a key or a plaintext login. Pure (WebCrypto + hash-wasm, no server
 * imports) so it runs in the browser and in scripts/test-vault-crypto.mjs.
 *
 * Keys:
 *   passphrase --Argon2id--> passphrase key --AES-GCM--> member private key (ECDH P-256)
 *   recovery key --HKDF--> recovery key' --AES-GCM--> the same private key (recovery kit)
 *   member public key --ECDH (one-time key) + HKDF--> wraps each folder key for that member
 *   folder key --AES-GCM--> each entry's own random key --AES-GCM--> the entry's fields (JSON)
 * Every encryption carries the ids it belongs to as additional data, so the server can't move an entry,
 * a folder key or a private key to another record without decryption failing.
 */
import { argon2id } from "hash-wasm";

export type Kdf = { alg: "argon2id"; m: number; t: number; p: number; salt: string };
/** Argon2id at 64 MiB, 3 passes (the Bitwarden default memory). About 0.2–1 s on a laptop or phone. */
export const DEFAULT_KDF: Omit<Kdf, "salt"> = { alg: "argon2id", m: 65536, t: 3, p: 1 };
export const MIN_PASSPHRASE = 14;
const V = "v1";
const subtle = () => globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();

export class VaultLockedError extends Error {
  constructor(message = "That passphrase didn't unlock the vault.") { super(message); this.name = "VaultLockedError"; }
}

// ---------- encoding ----------
export function randomBytes(n: number) { const b = new Uint8Array(n); globalThis.crypto.getRandomValues(b); return b; }
export function toB64(b: Uint8Array) { let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
export function fromB64(s: string) {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error("Bad encoding");
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out;
}
const copy = (b: Uint8Array) => { const out = new Uint8Array(b.length); out.set(b); return out; };

// ---------- AES-GCM blobs: "v1.<iv>.<ciphertext>" ----------
async function aesKey(raw: Uint8Array, extractable = false) { return subtle().importKey("raw", copy(raw), "AES-GCM", extractable, ["encrypt", "decrypt"]); }
async function seal(key: CryptoKey, data: Uint8Array, aad: string) {
  const iv = randomBytes(12);
  const ct = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(aad) }, key, copy(data)));
  return `${V}.${toB64(iv)}.${toB64(ct)}`;
}
async function unseal(key: CryptoKey, blob: string, aad: string) {
  const [v, iv, ct, extra] = blob.split(".");
  if (v !== V || !iv || !ct || extra !== undefined) throw new Error("Unknown vault data format");
  return new Uint8Array(await subtle().decrypt({ name: "AES-GCM", iv: fromB64(iv), additionalData: enc.encode(aad) }, key, fromB64(ct)));
}
const AAD = {
  identity: (userId: string) => `dbs-vault/${V}/identity/${userId}`,
  recovery: (userId: string) => `dbs-vault/${V}/recovery/${userId}`,
  folderKey: (folderId: string, userId: string, version: number) => `dbs-vault/${V}/folder-key/${folderId}/${userId}/${version}`,
  entryKey: (entryId: string, folderId: string, version: number) => `dbs-vault/${V}/entry-key/${entryId}/${folderId}/${version}`,
  entry: (entryId: string, folderId: string) => `dbs-vault/${V}/entry/${entryId}/${folderId}`,
};

// ---------- passphrase and recovery keys ----------
export function passphraseProblem(p: string): string | null {
  if (p.length < MIN_PASSPHRASE) return `Use at least ${MIN_PASSPHRASE} characters. A few unrelated words work well.`;
  if (p.length > 256) return "Use at most 256 characters.";
  if (new Set(p).size < 6) return "Use more varied characters.";
  return null;
}
async function passphraseKey(passphrase: string, kdf: Kdf) {
  if (kdf.alg !== "argon2id" || kdf.m < 8192 || kdf.t < 1 || kdf.p < 1) throw new Error("Unsupported key settings");
  const raw = await argon2id({ password: passphrase.normalize("NFKC"), salt: fromB64(kdf.salt), memorySize: kdf.m, iterations: kdf.t, parallelism: kdf.p, hashLength: 32, outputType: "binary" });
  return aesKey(raw);
}
const B32 = "ABCDEFGHJKMNPQRSTVWXYZ0123456789"; // no I, L, O, U: easy to read back from paper
export function formatRecoveryKey(raw: Uint8Array) {
  let bits = 0, value = 0, out = "";
  for (const b of raw) { value = (value << 8) | b; bits += 8; while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out.match(/.{1,4}/g)!.join("-");
}
export function parseRecoveryKey(text: string) {
  const s = text.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  const out: number[] = []; let bits = 0, value = 0;
  for (const ch of s) { const i = B32.indexOf(ch); if (i < 0) throw new VaultLockedError("That recovery key has a character that doesn't belong."); value = ((value << 5) | i) & 0xffff; bits += 5; if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  if (out.length !== 32) throw new VaultLockedError("That recovery key is the wrong length. Check it against the printed kit.");
  return new Uint8Array(out);
}
async function recoveryKey(raw: Uint8Array, userId: string) {
  const base = await subtle().importKey("raw", copy(raw), "HKDF", false, ["deriveKey"]);
  return subtle().deriveKey({ name: "HKDF", hash: "SHA-256", salt: enc.encode("dbs-vault/recovery-kit"), info: enc.encode(AAD.recovery(userId)) }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

// ---------- member identity ----------
export type MemberRecord = { publicKey: string; wrappedPrivateKey: string; kdf: Kdf; recoveryWrappedPrivateKey: string };
export type Unlocked = { userId: string; privateKey: CryptoKey; publicKey: string };
const importPrivate = (pkcs8: Uint8Array) => subtle().importKey("pkcs8", copy(pkcs8), { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);

/** First-time setup. Returns what the server stores, the recovery key to print (shown once, never stored), and the unlocked identity. */
export async function createIdentity(userId: string, passphrase: string, kdfBase: Omit<Kdf, "salt"> = DEFAULT_KDF) {
  const problem = passphraseProblem(passphrase); if (problem) throw new Error(problem);
  const pair = await subtle().generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as CryptoKeyPair;
  const pkcs8 = new Uint8Array(await subtle().exportKey("pkcs8", pair.privateKey));
  const publicKey = toB64(new Uint8Array(await subtle().exportKey("spki", pair.publicKey)));
  const kdf: Kdf = { ...kdfBase, salt: toB64(randomBytes(16)) };
  const recoveryRaw = randomBytes(32);
  const record: MemberRecord = {
    publicKey, kdf,
    wrappedPrivateKey: await seal(await passphraseKey(passphrase, kdf), pkcs8, AAD.identity(userId)),
    recoveryWrappedPrivateKey: await seal(await recoveryKey(recoveryRaw, userId), pkcs8, AAD.recovery(userId)),
  };
  const unlocked: Unlocked = { userId, publicKey, privateKey: await importPrivate(pkcs8) };
  pkcs8.fill(0);
  return { record, recoveryKey: formatRecoveryKey(recoveryRaw), unlocked };
}

async function openWithPassphrase(m: MemberRecord, userId: string, passphrase: string) {
  try { return await unseal(await passphraseKey(passphrase, m.kdf), m.wrappedPrivateKey, AAD.identity(userId)); }
  catch (e) { if (e instanceof Error && e.message === "Unsupported key settings") throw e; throw new VaultLockedError(); }
}
export async function unlock(m: MemberRecord, userId: string, passphrase: string): Promise<Unlocked> {
  const pkcs8 = await openWithPassphrase(m, userId, passphrase);
  try { return { userId, publicKey: m.publicKey, privateKey: await importPrivate(pkcs8) }; } finally { pkcs8.fill(0); }
}
/** A new passphrase wrap for the same identity (change passphrase, or reset with the recovery key). Checked by opening it again. */
async function rewrap(pkcs8: Uint8Array, userId: string, passphrase: string, kdfBase: Omit<Kdf, "salt">) {
  const problem = passphraseProblem(passphrase); if (problem) throw new Error(problem);
  const kdf: Kdf = { ...kdfBase, salt: toB64(randomBytes(16)) };
  const wrappedPrivateKey = await seal(await passphraseKey(passphrase, kdf), pkcs8, AAD.identity(userId));
  const check = await unseal(await passphraseKey(passphrase, kdf), wrappedPrivateKey, AAD.identity(userId));
  if (toB64(check) !== toB64(pkcs8)) throw new Error("The new passphrase didn't check out. Nothing was changed.");
  return { wrappedPrivateKey, kdf };
}
export async function changePassphrase(m: MemberRecord, userId: string, current: string, next: string, kdfBase: Omit<Kdf, "salt"> = DEFAULT_KDF) {
  const pkcs8 = await openWithPassphrase(m, userId, current);
  try { return await rewrap(pkcs8, userId, next, kdfBase); } finally { pkcs8.fill(0); }
}
export async function resetWithRecoveryKey(m: MemberRecord, userId: string, recoveryText: string, next: string, kdfBase: Omit<Kdf, "salt"> = DEFAULT_KDF) {
  const raw = parseRecoveryKey(recoveryText);
  let pkcs8: Uint8Array;
  try { pkcs8 = await unseal(await recoveryKey(raw, userId), m.recoveryWrappedPrivateKey, AAD.recovery(userId)); }
  catch { throw new VaultLockedError("That recovery key didn't unlock the vault."); }
  try { return await rewrap(pkcs8, userId, next, kdfBase); } finally { pkcs8.fill(0); raw.fill(0); }
}

// ---------- folder keys (one per folder, wrapped for each member who has it) ----------
export type FolderRef = { folderId: string; userId: string; version: number };
export function newFolderKey() { return randomBytes(32); }
async function sharedKey(myPrivate: CryptoKey, theirPublic: CryptoKey, salt: Uint8Array, info: string) {
  const bits = new Uint8Array(await subtle().deriveBits({ name: "ECDH", public: theirPublic }, myPrivate, 256));
  const base = await subtle().importKey("raw", bits, "HKDF", false, ["deriveKey"]); bits.fill(0);
  return subtle().deriveKey({ name: "HKDF", hash: "SHA-256", salt: copy(salt), info: enc.encode(info) }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
/** Wraps a folder key for one member's public key: "v1.<one-time public key>.<iv>.<ciphertext>". */
export async function wrapFolderKey(memberPublicKey: string, folderKey: Uint8Array, ref: FolderRef) {
  const recipient = await subtle().importKey("spki", fromB64(memberPublicKey), { name: "ECDH", namedCurve: "P-256" }, false, []);
  const eph = await subtle().generateKey({ name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]) as CryptoKeyPair;
  const ephPub = new Uint8Array(await subtle().exportKey("raw", eph.publicKey));
  const info = AAD.folderKey(ref.folderId, ref.userId, ref.version);
  const inner = await seal(await sharedKey(eph.privateKey, recipient, ephPub, info), folderKey, info);
  return `${V}.${toB64(ephPub)}.${inner.slice(V.length + 1)}`;
}
export async function openFolderKey(me: Unlocked, wrapped: string, ref: FolderRef): Promise<CryptoKey> {
  const [v, ephPub, iv, ct, extra] = wrapped.split(".");
  if (v !== V || !ephPub || !iv || !ct || extra !== undefined) throw new Error("Unknown vault data format");
  const ephRaw = fromB64(ephPub);
  const eph = await subtle().importKey("raw", ephRaw, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const info = AAD.folderKey(ref.folderId, ref.userId, ref.version);
  const raw = await unseal(await sharedKey(me.privateKey, eph, ephRaw, info), `${V}.${iv}.${ct}`, info);
  try { return await aesKey(raw); } finally { raw.fill(0); }
}

// ---------- entries ----------
export type EntryRef = { entryId: string; folderId: string; version: number };
export type SealedEntry = { wrappedKey: string; ciphertext: string };
/** Encrypts an entry's fields with a fresh entry key (a new one on every save). */
export async function sealEntry(folderKey: CryptoKey, ref: EntryRef, fields: Record<string, string>): Promise<SealedEntry> {
  const raw = randomBytes(32);
  try {
    const ciphertext = await seal(await aesKey(raw), enc.encode(JSON.stringify(fields)), AAD.entry(ref.entryId, ref.folderId));
    const wrappedKey = await seal(folderKey, raw, AAD.entryKey(ref.entryId, ref.folderId, ref.version));
    return { wrappedKey, ciphertext };
  } finally { raw.fill(0); }
}
export async function openEntry(folderKey: CryptoKey, ref: EntryRef, sealed: SealedEntry): Promise<Record<string, string>> {
  const raw = await unseal(folderKey, sealed.wrappedKey, AAD.entryKey(ref.entryId, ref.folderId, ref.version));
  try {
    const parsed: unknown = JSON.parse(dec.decode(await unseal(await aesKey(raw), sealed.ciphertext, AAD.entry(ref.entryId, ref.folderId))));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Entry is not an object");
    return Object.fromEntries(Object.entries(parsed).filter(([, v]) => typeof v === "string")) as Record<string, string>;
  } finally { raw.fill(0); }
}

// ---------- helpers ----------
const SETS = { lower: "abcdefghijkmnopqrstuvwxyz", upper: "ABCDEFGHJKLMNPQRSTUVWXYZ", digit: "23456789", symbol: "!@#$%^&*-_=+?" };
/** A random password with at least one of each character kind (unbiased: rejection sampling). */
export function generatePassword(length = 20) {
  const n = Math.min(64, Math.max(12, Math.floor(length)));
  const all = Object.values(SETS).join("");
  const pick = (set: string) => { const lim = 256 - (256 % set.length); for (;;) { const [b] = randomBytes(1); if (b < lim) return set[b % set.length]; } };
  for (;;) {
    const out = Array.from({ length: n }, () => pick(all)).join("");
    if (Object.values(SETS).every((s) => [...out].some((c) => s.includes(c)))) return out;
  }
}
