import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createRequire } from "node:module";
import { KEY_ROTATE_DAYS, keyAge, keyFields, keyAgeText, cleanError, loginAlert, keyAgeAlert, alertType } from "../lib/site-health-rules.ts";

const require = createRequire(import.meta.url);
const load = (file, mocks = {}) => { const exports = {}; vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL("../" + file, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports, require: (id) => (id in mocks ? mocks[id] : require(id)), Date, Map, Set, Number, String, Boolean, Math, JSON, Promise, Error, process: { env: {} } }); return exports; };
const NOW = new Date("2026-12-12T06:00:00Z");
const daysBefore = (n) => new Date(NOW.getTime() - n * 86400000).toISOString();

test("key age: counted from when the key was typed, due at 180 days, unknown for old saves", () => {
  assert.deepEqual(keyAge({ keySetAt: daysBefore(45), keySetBy: "Asha" }, NOW), { days: 45, due: false, setAt: daysBefore(45), setBy: "Asha" });
  assert.equal(keyAge({ keySetAt: daysBefore(KEY_ROTATE_DAYS) }, NOW).due, true);
  assert.equal(keyAge({ keySetAt: daysBefore(KEY_ROTATE_DAYS - 1) }, NOW).due, false);
  assert.deepEqual(keyAge({}, NOW), { days: null, due: false, setAt: null, setBy: null });
  assert.equal(keyAge({ keySetAt: "not a date" }, NOW).days, null);
  assert.equal(keyAge(null, NOW).days, null);
});

test("saving: a new key restarts the age, keeping the saved key keeps its date", () => {
  assert.deepEqual(keyFields(true, { keySetAt: daysBefore(300), keySetBy: "Old" }, "Asha", NOW), { keySetAt: NOW.toISOString(), keySetBy: "Asha" });
  assert.deepEqual(keyFields(false, { keySetAt: daysBefore(300), keySetBy: "Old" }, "Asha", NOW), { keySetAt: daysBefore(300), keySetBy: "Old" });
  assert.deepEqual(keyFields(false, {}, "Asha", NOW), { keySetAt: null, keySetBy: null }, "no invented date for keys saved before tracking");
});

test("card text", () => {
  const d = (iso) => iso.slice(0, 10);
  assert.equal(keyAgeText(keyAge({ keySetAt: daysBefore(45), keySetBy: "Asha" }, NOW), d), "45 days old · set 2026-10-28 by Asha");
  assert.equal(keyAgeText(keyAge({ keySetAt: NOW.toISOString() }, NOW), d), "Set today · set 2026-12-12");
  assert.match(keyAgeText(keyAge({}, NOW), d), /unknown/);
});

test("alerts: per provider, critical for a broken login, plain steps to fix", () => {
  const a = loginAlert("wordpress", "https://kevala.example", "WordPress 401: Sorry, you are not allowed");
  assert.equal(a.type, alertType("site_login", "wordpress"));
  assert.notEqual(a.type, alertType("site_login", "shopify"));
  assert.equal(a.severity, "critical");
  assert.match(a.message, /not allowed\. Check the Application Password/);
  const k = keyAgeAlert("wordpress", "https://kevala.example", 200);
  assert.equal(k.severity, "warning");
  assert.match(k.message, /200 days old.*revoke the old one in WordPress/);
});

test("errors are cleaned: no credentials in URLs, one line, capped", () => {
  assert.equal(cleanError("GET https://user:pass@site.com/wp-json failed\n  401"), "GET https://site.com/wp-json failed 401");
  assert.equal(cleanError("x".repeat(500)).length, 300);
  assert.equal(cleanError("  "), "Unknown error");
});

/** checkSiteConnections with an in-memory database. */
function harness(conns, { openAlerts = [], probe = {}, failSave = null, shopScopes = async () => ["read_products", "write_products"] } = {}) {
  const updates = [], inserted = [], resolved = [];
  const alerts = { clientId: "clientId", type: "type", resolved: "resolved", day: "day", id: "id" };
  const drizzle = { and: (...c) => ({ and: c }), eq: (f, v) => ({ f, v }), inArray: () => ({}), lt: (f, v) => ({ lt: v }) };
  const fieldOf = (where) => Object.fromEntries((where?.and ?? []).filter((c) => c.f).map((c) => [c.f, c.v]));
  const db = {
    select: () => ({ from: (t) => ({ where: (w) => (t === alerts ? { limit: async () => openAlerts.filter((a) => a.type === fieldOf(w).type && a.clientId === fieldOf(w).clientId) } : Promise.resolve(conns)) }) }),
    insert: () => ({ values: (v) => ({ onConflictDoNothing: () => ({ returning: async () => { inserted.push(v); return [{ id: `a${inserted.length}`, ...v }]; } }) }) }),
    update: (t) => ({ set: (s) => ({ where: async (w) => { if (t === alerts) resolved.push(fieldOf(w).type); else if (w.v === failSave) throw new Error("database is down"); else updates.push({ id: w.v, ...s }); } }) }),
  };
  const wp = (c) => ({ me: async () => { if (probe[c.id] instanceof Error) throw probe[c.id]; return { name: "dbs-hub" }; }, dbsStatus: async () => ({ version: "1.6.0", engine: "rankmath", admin: true }) });
  const api = load("lib/site-health.ts", {
    "server-only": {}, "drizzle-orm": drizzle,
    "./db": { db, alerts, siteConnections: { id: "id", clientId: "clientId" } },
    "./alert-recheck-rules": { emptyChecked: () => ({ found: [], gone: new Map(), still: new Set(), items: new Map() }) },
    // The saving itself is tested against a real database in e2e-alerts.mjs.
    "./alert-store": {
      latestAlerts: async (clientId, types) => new Map(openAlerts.filter((a) => a.clientId === clientId && types.includes(a.type)).map((a) => [a.type, a])),
      saveCheck: async (clientId, day, rows, x) => { resolved.push(...x.gone.keys()); return x.found.map((f) => { const alert = { ...f, clientId, day }; if (!rows.has(f.type)) inserted.push(alert); return { alert, fresh: !rows.has(f.type) }; }); },
    },
    "./site-connections": { wordpressFor: wp, shopifyFor: () => ({ shop: async () => ({ name: "Shop" }), scopes: shopScopes }) },
    "./dates": { today: () => "2026-12-12" },
    "./site-health-rules": load("lib/site-health-rules.ts"),
  });
  return { api, updates, inserted, resolved };
}
const clients = [{ id: "c1", name: "Kevala Niru" }, { id: "c2", name: "Gable Top Pak" }];
const conn = (id, clientId, data = {}) => ({ id, clientId, provider: "wordpress", siteUrl: `https://${id}.example`, secret: "v2:sealed-value-never-shown", data });

test("daily check: a working login is marked ok and clears its alert; a broken one raises a critical alert", async () => {
  const h = harness([conn("w1", "c1", { keySetAt: new Date().toISOString() }), conn("w2", "c2")], { probe: { w2: new Error("WordPress 401: incorrect_password") } });
  const r = JSON.parse(JSON.stringify(await h.api.checkSiteConnections(clients)));
  assert.equal(r.checked, 2);
  assert.deepEqual(r.failed, ["Gable Top Pak (wordpress)"]);
  assert.equal(h.updates.find((u) => u.id === "w1").status, "ok");
  assert.equal(h.updates.find((u) => u.id === "w1").data.dbsPlugin.version, "1.6.0");
  const bad = h.updates.find((u) => u.id === "w2");
  assert.equal(bad.status, "error");
  assert.match(bad.lastError, /incorrect_password/);
  assert.deepEqual(r.alerts.map((a) => [a.client, a.alert.type, a.alert.severity]), [["Gable Top Pak", "site_login:wordpress", "critical"]]);
  assert.ok(h.resolved.includes("site_login:wordpress"), "the working site's old login alert is cleared");
  assert.ok(!JSON.stringify([r, h.updates, h.inserted]).includes("sealed-value-never-shown"), "the saved key never leaves the connection row");
});

test("daily check: an old key warns once, not every day", async () => {
  const old = conn("w1", "c1", { keySetAt: new Date(Date.now() - 200 * 86400000).toISOString() });
  const first = harness([old]);
  assert.deepEqual([...(await first.api.checkSiteConnections(clients)).alerts.map((a) => a.alert.type)], ["site_key_age:wordpress"]);
  const again = harness([old], { openAlerts: [{ clientId: "c1", type: "site_key_age:wordpress" }] });
  assert.equal((await again.api.checkSiteConnections(clients)).alerts.length, 0);
});

test("daily check: one site failing unexpectedly doesn't stop the others", async () => {
  const h = harness([conn("w1", "c1"), conn("w2", "c2")], { failSave: "w1" });
  const r = await h.api.checkSiteConnections(clients);
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0], /^Kevala Niru\/wordpress check: database is down/);
  assert.deepEqual(h.updates.map((u) => [u.id, u.status]), [["w2", "ok"]]);
});

test("daily check: Shopify permissions are re-read, and a failed read keeps the old list without failing the login", async () => {
  const shop = { ...conn("s1", "c1", { scopes: ["read_products"], scopesCheckedAt: "2026-11-28T00:00:00Z" }), provider: "shopify", siteUrl: "lass.myshopify.com" };
  const h = harness([shop]);
  await h.api.checkSiteConnections(clients);
  const u = h.updates.find((x) => x.id === "s1");
  assert.equal(u.status, "ok");
  assert.deepEqual([...u.data.scopes], ["read_products", "write_products"]);
  assert.notEqual(u.data.scopesCheckedAt, "2026-11-28T00:00:00Z");
  const f = harness([shop], { shopScopes: async () => { throw new Error("[shopify] 500"); } });
  await f.api.checkSiteConnections(clients);
  const v = f.updates.find((x) => x.id === "s1");
  assert.equal(v.status, "ok");
  assert.deepEqual([...v.data.scopes], ["read_products"]);
  assert.equal(v.data.scopesCheckedAt, "2026-11-28T00:00:00Z");
});
