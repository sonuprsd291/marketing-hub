import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const env = { AUTH_SECRET: "auth-secret-for-tests-0123456789abcdef", CREDENTIALS_KEY: "credentials-key-for-tests-0123456789abcdef" };
const load = (file, mocks = {}) => { const exports = {}; vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL("../" + file, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports, require: (id) => (id in mocks ? mocks[id] : require(id)), Buffer, Date, process: { env } }); return exports; };

/** lib/settings.ts over an in-memory integrations table. */
function harness(rows = {}) {
  const box = load("lib/secret-box.ts", { "server-only": {} });
  const db = {
    query: { integrations: { findFirst: async ({ where }) => (rows[where.v] ? { ...rows[where.v] } : undefined) } },
    insert: () => ({ values: (v) => ({ onConflictDoUpdate: async ({ set }) => { rows[v.provider] = rows[v.provider] ? { ...rows[v.provider], ...set } : { ...v }; } }) }),
  };
  const api = load("lib/settings.ts", { react: { cache: (f) => f }, "drizzle-orm": { eq: (f, v) => ({ f, v }) }, "./db": { db, settings: {}, integrations: { provider: "provider" } }, "./secret-box": box });
  return { api, rows, box };
}

test("tokens saved before encryption still work", async () => {
  const h = harness({ google: { provider: "google", accessToken: "ya29.plain-access", refreshToken: "1//plain-refresh", accountLabel: "agency@example.com" }, meta: { provider: "meta", accessToken: "EAAplain" } });
  const g = await h.api.getIntegration("google");
  assert.equal(g.accessToken, "ya29.plain-access");
  assert.equal(g.refreshToken, "1//plain-refresh");
  assert.equal(g.accountLabel, "agency@example.com");
  assert.equal((await h.api.getIntegration("meta")).accessToken, "EAAplain");
  assert.equal(await h.api.getIntegration("google").then(() => h.api.getIntegration("nope")), undefined);
});

test("new tokens are saved encrypted and read back as the token", async () => {
  const h = harness();
  await h.api.saveIntegration("google", { accessToken: "ya29.new", refreshToken: "1//new-refresh", accountLabel: "agency@example.com", expiresAt: new Date() });
  const stored = h.rows.google;
  assert.match(stored.accessToken, /^v2:/);
  assert.match(stored.refreshToken, /^v2:/);
  assert.ok(!JSON.stringify(stored).includes("ya29.new") && !JSON.stringify(stored).includes("1//new-refresh"));
  assert.equal(stored.accountLabel, "agency@example.com", "only the token columns are encrypted");
  const g = await h.api.getIntegration("google");
  assert.deepEqual([g.accessToken, g.refreshToken], ["ya29.new", "1//new-refresh"]);
});

test("an access-token refresh keeps the saved refresh token; disconnect clears both", async () => {
  const h = harness();
  await h.api.saveIntegration("google", { accessToken: "ya29.a", refreshToken: "1//r" });
  await h.api.saveIntegration("google", { accessToken: "ya29.b", expiresAt: new Date() });
  assert.deepEqual(await h.api.getIntegration("google").then((g) => [g.accessToken, g.refreshToken]), ["ya29.b", "1//r"]);
  await h.api.saveIntegration("google", { accessToken: null, refreshToken: null, expiresAt: null, accountLabel: null });
  const g = await h.api.getIntegration("google");
  assert.deepEqual([g.accessToken, g.refreshToken], [null, null]);
});

test("a Google token can't be read as Meta's, and a damaged token fails loudly instead of being sent", async () => {
  const h = harness();
  await h.api.saveIntegration("google", { accessToken: "ya29.google-only" });
  h.rows.meta = { provider: "meta", accessToken: h.rows.google.accessToken };
  await assert.rejects(() => h.api.getIntegration("meta"));
  h.rows.google.accessToken = h.rows.google.accessToken.slice(0, -4) + "AAAA";
  await assert.rejects(() => h.api.getIntegration("google"));
});
