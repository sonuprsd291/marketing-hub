import test from "node:test";
import assert from "node:assert/strict";
import { ENTRY_TYPES, entryType, cleanFields, canUseVault, BLOB, FOLDER_KEY_BLOB, UUID, CLIENT_EVENTS, VAULT_EVENTS, EVENT_LABEL, folderLabel, matches, LOCK_AFTER_MS, HIDE_AFTER_MS, CLEAR_CLIPBOARD_AFTER_MS } from "../lib/vault/vault-rules.ts";

test("every entry type has a name field and unique field keys", () => {
  const ids = new Set();
  for (const t of ENTRY_TYPES) {
    assert.ok(!ids.has(t.id)); ids.add(t.id);
    assert.equal(t.fields[0].key, "title");
    assert.equal(new Set(t.fields.map((f) => f.key)).size, t.fields.length, t.id);
  }
  for (const id of ["website", "hosting", "domain", "email", "google", "meta", "tool", "note"]) assert.ok(ids.has(id), id);
  assert.equal(entryType("nope").id, "note");
});

test("hosting, domains, email, website and notes are high sensitivity", () => {
  for (const id of ["website", "hosting", "domain", "email", "note"]) assert.equal(entryType(id).sensitivity, "high");
  for (const id of ["google", "meta", "tool"]) assert.equal(entryType(id).sensitivity, "medium");
});

test("cleanFields keeps only the type's fields, trims text and keeps secrets as typed", () => {
  const { fields, problem } = cleanFields("website", { title: "  Main site ", url: "https://a.in/wp-admin", username: " admin ", password: "  pa ss  ", renewal: "2027-01-01", junk: "x", notes: 5 });
  assert.equal(problem, null);
  assert.deepEqual({ ...fields }, { title: "Main site", url: "https://a.in/wp-admin", username: "admin", password: "  pa ss  " });
  assert.match(cleanFields("website", { url: "https://a.in" }).problem, /name/);
  assert.match(cleanFields("website", { title: "x", url: "javascript:alert(1)" }).problem, /https/);
  assert.match(cleanFields("tool", { title: "x", password: "p".repeat(1001) }).problem, /too long/);
  assert.equal(cleanFields("note", { title: "FTP", notes: "host: x\npass: y" }).problem, null);
});

test("only owners use the vault for now", () => {
  assert.equal(canUseVault("owner"), true);
  for (const r of ["admin", "editor", "viewer", ""]) assert.equal(canUseVault(r), false);
});

test("the server accepts encrypted blobs only, in the expected shapes", () => {
  assert.match("v1.abc_-.DEF123", BLOB);
  for (const bad of ["v2.a.b", "v1.a", "v1.a.b.c", "plain text password", "v1.a b.c", '{"password":"x"}']) assert.doesNotMatch(bad, BLOB, bad);
  assert.match("v1.eph.iv.ct", FOLDER_KEY_BLOB);
  assert.doesNotMatch("v1.iv.ct", FOLDER_KEY_BLOB);
  assert.match("44444444-4444-4444-8444-444444444444", UUID);
  assert.doesNotMatch("not-a-uuid", UUID);
});

test("events: browser-reported ones are a known subset, and all have labels", () => {
  for (const e of CLIENT_EVENTS) assert.ok(VAULT_EVENTS.includes(e));
  for (const e of ["setup", "entry_created", "entry_deleted", "passphrase_changed"]) assert.ok(!CLIENT_EVENTS.includes(e), e);
  for (const e of VAULT_EVENTS) assert.ok(EVENT_LABEL[e]);
});

test("timings match the plan: 15 min lock, 20 s reveal, 30 s clipboard", () => {
  assert.equal(LOCK_AFTER_MS, 900000); assert.equal(HIDE_AFTER_MS, 20000); assert.equal(CLEAR_CLIPBOARD_AFTER_MS, 30000);
});

test("folder labels and search", () => {
  assert.equal(folderLabel({ name: "Old name", clientName: "Kevala Niru" }), "Kevala Niru");
  assert.equal(folderLabel({ name: "Agency accounts", clientName: null }), "Agency accounts");
  const e = { fields: { title: "Hostinger", url: "https://hpanel.hostinger.com", username: "ops@x.in", password: "secret-word" }, folder: "Toyo Springs" };
  assert.ok(matches("", e)); assert.ok(matches("hostinger", e)); assert.ok(matches("toyo", e)); assert.ok(matches("OPS@", e));
  assert.ok(!matches("secret-word", e), "search never matches on the password");
});
