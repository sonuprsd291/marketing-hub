import test from "node:test";
import assert from "node:assert/strict";
import {
  createIdentity, unlock, changePassphrase, resetWithRecoveryKey, newFolderKey, wrapFolderKey, openFolderKey, sealEntry, openEntry,
  formatRecoveryKey, parseRecoveryKey, generatePassword, passphraseProblem, toB64, fromB64, randomBytes, VaultLockedError, DEFAULT_KDF,
} from "../lib/vault/vault-crypto.ts";

// Small Argon2 settings keep the suite fast; DEFAULT_KDF is checked separately.
const FAST = { alg: "argon2id", m: 8192, t: 1, p: 1 };
const USER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const FOLDER = "33333333-3333-4333-8333-333333333333";
const ENTRY = "44444444-4444-4444-8444-444444444444";
const PASS = "lamp river cotton seventy";
const LOGIN = { title: "Main site", url: "https://shop.example/wp-admin", username: "dbs-admin", password: "S3cret-pa55word!" };

async function setup() {
  const made = await createIdentity(USER, PASS, FAST);
  const raw = newFolderKey();
  const wrapped = await wrapFolderKey(made.record.publicKey, raw, { folderId: FOLDER, userId: USER, version: 1 });
  const folderKey = await openFolderKey(made.unlocked, wrapped, { folderId: FOLDER, userId: USER, version: 1 });
  const sealed = await sealEntry(folderKey, { entryId: ENTRY, folderId: FOLDER, version: 1 }, LOGIN);
  return { made, wrapped, folderKey, sealed };
}
const rejectsLocked = (p) => assert.rejects(p, VaultLockedError);

test("default key settings are strong (Argon2id, 64 MiB, 3 passes)", () => {
  assert.deepEqual(DEFAULT_KDF, { alg: "argon2id", m: 65536, t: 3, p: 1 });
});

test("setup, unlock, folder key and entry round-trip", async () => {
  const { made, wrapped, sealed } = await setup();
  const me = await unlock(made.record, USER, PASS);
  const key = await openFolderKey(me, wrapped, { folderId: FOLDER, userId: USER, version: 1 });
  assert.deepEqual({ ...await openEntry(key, { entryId: ENTRY, folderId: FOLDER, version: 1 }, sealed) }, LOGIN);
});

test("what the server stores holds no plaintext, passphrase or recovery key", async () => {
  const { made, wrapped, sealed } = await setup();
  const stored = JSON.stringify({ ...made.record, wrapped, ...sealed });
  for (const secret of [PASS, LOGIN.password, LOGIN.username, LOGIN.title, "shop.example", made.recoveryKey, made.recoveryKey.replace(/-/g, "")]) assert.ok(!stored.includes(secret), `stored data contains ${secret}`);
  assert.equal(made.unlocked.privateKey.extractable, false);
});

test("a wrong passphrase doesn't unlock", async () => {
  const { made } = await setup();
  await rejectsLocked(unlock(made.record, USER, "lamp river cotton seventy-one"));
  // The private key is bound to its owner: the same record under another user id doesn't open.
  await rejectsLocked(unlock(made.record, OTHER, PASS));
});

test("each encryption is bound to its ids, so records can't be swapped", async () => {
  const { made, wrapped, folderKey, sealed } = await setup();
  await assert.rejects(openFolderKey(made.unlocked, wrapped, { folderId: FOLDER, userId: OTHER, version: 1 }));
  await assert.rejects(openFolderKey(made.unlocked, wrapped, { folderId: FOLDER, userId: USER, version: 2 }));
  await assert.rejects(openEntry(folderKey, { entryId: OTHER, folderId: FOLDER, version: 1 }, sealed));
  await assert.rejects(openEntry(folderKey, { entryId: ENTRY, folderId: OTHER, version: 1 }, sealed));
  const second = await sealEntry(folderKey, { entryId: OTHER, folderId: FOLDER, version: 1 }, { title: "Other" });
  await assert.rejects(openEntry(folderKey, { entryId: ENTRY, folderId: FOLDER, version: 1 }, { wrappedKey: sealed.wrappedKey, ciphertext: second.ciphertext }));
});

test("tampered or foreign data fails", async () => {
  const { made, wrapped, folderKey, sealed } = await setup();
  const flip = (blob) => { const parts = blob.split("."); const b = fromB64(parts.at(-1)); b[0] ^= 1; parts[parts.length - 1] = toB64(b); return parts.join("."); };
  await assert.rejects(openEntry(folderKey, { entryId: ENTRY, folderId: FOLDER, version: 1 }, { ...sealed, ciphertext: flip(sealed.ciphertext) }));
  await assert.rejects(openEntry(folderKey, { entryId: ENTRY, folderId: FOLDER, version: 1 }, { ...sealed, wrappedKey: flip(sealed.wrappedKey) }));
  await assert.rejects(openFolderKey(made.unlocked, flip(wrapped), { folderId: FOLDER, userId: USER, version: 1 }));
  await rejectsLocked(unlock({ ...made.record, wrappedPrivateKey: flip(made.record.wrappedPrivateKey) }, USER, PASS));
  // Someone else's identity can't open a folder key wrapped for this one.
  const other = await createIdentity(OTHER, PASS, FAST);
  await assert.rejects(openFolderKey(other.unlocked, wrapped, { folderId: FOLDER, userId: USER, version: 1 }));
  await assert.rejects(openEntry(folderKey, { entryId: ENTRY, folderId: FOLDER, version: 1 }, { ...sealed, ciphertext: "v2.AAAA.BBBB" }), /format/);
});

test("every save uses a fresh entry key and IV", async () => {
  const { folderKey, sealed } = await setup();
  const again = await sealEntry(folderKey, { entryId: ENTRY, folderId: FOLDER, version: 1 }, LOGIN);
  assert.notEqual(again.wrappedKey, sealed.wrappedKey);
  assert.notEqual(again.ciphertext, sealed.ciphertext);
});

test("changing the passphrase keeps the same identity; the old one stops working", async () => {
  const { made, wrapped } = await setup();
  const next = "copper window seven parade";
  await rejectsLocked(changePassphrase(made.record, USER, "not the passphrase at all", next, FAST));
  const wrap = await changePassphrase(made.record, USER, PASS, next, FAST);
  assert.notEqual(wrap.kdf.salt, made.record.kdf.salt);
  const record = { ...made.record, ...wrap };
  await rejectsLocked(unlock(record, USER, PASS));
  const me = await unlock(record, USER, next);
  await openFolderKey(me, wrapped, { folderId: FOLDER, userId: USER, version: 1 });
  await assert.rejects(changePassphrase(made.record, USER, PASS, "short", FAST), /at least 14/);
});

test("the recovery key resets the passphrase and still opens folders", async () => {
  const { made, wrapped } = await setup();
  const next = "orange ladder fifteen harbour";
  const typed = made.recoveryKey.toLowerCase().replace(/-/g, " ").replace(/0/g, "o");
  const wrap = await resetWithRecoveryKey(made.record, USER, typed, next, FAST);
  const me = await unlock({ ...made.record, ...wrap }, USER, next);
  await openFolderKey(me, wrapped, { folderId: FOLDER, userId: USER, version: 1 });
  const wrong = formatRecoveryKey(randomBytes(32));
  await rejectsLocked(resetWithRecoveryKey(made.record, USER, wrong, next, FAST));
  await rejectsLocked(resetWithRecoveryKey(made.record, OTHER, made.recoveryKey, next, FAST));
});

test("recovery keys are 52 readable characters and parse back exactly", () => {
  for (let i = 0; i < 50; i++) {
    const raw = randomBytes(32);
    const text = formatRecoveryKey(raw);
    assert.match(text, /^([A-HJKMNP-TV-Z0-9]{4}-){12}[A-HJKMNP-TV-Z0-9]{4}$/);
    assert.deepEqual([...parseRecoveryKey(text)], [...raw]);
  }
  assert.throws(() => parseRecoveryKey("ABCD-EFGH"), /wrong length/);
  assert.throws(() => parseRecoveryKey("ABCD-EFGU"), /doesn't belong/);
});

test("passphrase rules", () => {
  assert.match(passphraseProblem("short one"), /at least 14/);
  assert.match(passphraseProblem("aaaaaaaaaaaaaaaa"), /varied/);
  assert.equal(passphraseProblem(PASS), null);
  assert.match(passphraseProblem("x".repeat(100) + "abcdefg" + "y".repeat(200)), /at most 256/);
});

test("generated passwords are long, mixed and different", () => {
  const seen = new Set();
  for (let i = 0; i < 200; i++) {
    const p = generatePassword(20);
    assert.equal(p.length, 20);
    assert.match(p, /[a-z]/); assert.match(p, /[A-Z]/); assert.match(p, /[2-9]/); assert.match(p, /[!@#$%^&*\-_=+?]/);
    assert.doesNotMatch(p, /[lIO01]/);
    seen.add(p);
  }
  assert.equal(seen.size, 200);
  assert.equal(generatePassword(4).length, 12);
  assert.equal(generatePassword(500).length, 64);
});
