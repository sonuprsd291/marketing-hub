import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createRequire } from "node:module";
import { NOT_REGISTERED_TEXT, isNotRegistered, isAlreadyRegistered, gcpProject, explainMerchantError, parseMerchantId, registerProblem, registrationStatus } from "../lib/merchant-registration-rules.ts";

const require = createRequire(import.meta.url);
const load = (file, mocks = {}) => { const exports = {}; vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL("../" + file, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports, require: (id) => (id in mocks ? mocks[id] : require(id)), Number, String, Boolean, Math, JSON, Promise, Error, encodeURIComponent, Map }); return exports; };

// The message the live Hub showed (project id and number as Google sent them).
const GOOGLE_401 = "[merchant] 401: GCP project with id galvanized-yeti-513005-s7 and number 89221104507 is not registered with the merchant account. Please follow these steps https://developers.google.com/merchant/api/guides/quickstart";

test("Google's not-registered error becomes the plain step, naming the project", () => {
  assert.ok(isNotRegistered(GOOGLE_401));
  assert.deepEqual({ ...gcpProject(GOOGLE_401) }, { id: "galvanized-yeti-513005-s7", number: "89221104507" });
  const plain = explainMerchantError(GOOGLE_401);
  assert.ok(plain.startsWith(NOT_REGISTERED_TEXT));
  assert.match(plain, /galvanized-yeti-513005-s7, number 89221104507/);
  assert.ok(isNotRegistered(plain), "the explained text is still recognised (to show the register form)");
  assert.equal(explainMerchantError(plain), plain, "explaining twice changes nothing");
  assert.ok(NOT_REGISTERED_TEXT.length < 190, "fits the 200-character error notes on the auto-link card");
});

test("other errors pass through unchanged", () => {
  for (const m of ["[merchant] 403: Request had insufficient authentication scopes.", "[merchant] 429: Quota exceeded", "[merchant] 500: backend error"]) {
    assert.ok(!isNotRegistered(m)); assert.equal(explainMerchantError(m), m);
  }
});

test("account IDs: plain number, accounts/N, or a Merchant Center address", () => {
  assert.equal(parseMerchantId(" 123456789 "), "123456789");
  assert.equal(parseMerchantId("accounts/123456789"), "123456789");
  assert.equal(parseMerchantId("https://merchants.google.com/mc/overview?a=5550001234&authuser=0"), "5550001234");
  assert.equal(parseMerchantId("https://merchants.google.com/mc/products?a=5550001234"), "5550001234");
  for (const bad of ["", "abc", "12", "123 456", "accounts/x1", "https://merchants.google.com/mc/overview?b=123456", "1234567890123456789012"]) assert.equal(parseMerchantId(bad), null, bad);
});

test("registerGcp failures in plain words", () => {
  assert.match(registerProblem("[merchant] 400: The caller account must have a verified website"), /verified website/);
  assert.match(registerProblem("[merchant] 400: Test accounts are not eligible for registration"), /test Merchant Center account/);
  assert.match(registerProblem("[merchant] 400: Registering for subaccounts is not supported"), /added directly/);
  assert.match(registerProblem("[merchant] 403: The caller does not have permission"), /Admin access/);
  assert.match(registerProblem("[merchant] 404: Requested entity was not found."), /couldn't find/);
  assert.match(registerProblem("[merchant] 401: Request had insufficient authentication scopes."), /Reconnect Google/);
  assert.match(registerProblem("[merchant] 500: something odd"), /^Google said: \[merchant\] 500/);
});

test("registration status line", () => {
  assert.equal(registrationStatus("accounts/123456"), "Registered with Merchant Center account 123456.");
  assert.equal(registrationStatus(null), "Not registered yet.");
  assert.match(registrationStatus(undefined), /Couldn't check/);
});

function merchantWith(gget) {
  class ApiError extends Error { constructor(service, status, message) { super(`[${service}] ${status}: ${message}`); this.status = status; } }
  const calls = [];
  const mod = load("lib/integrations/google-merchant.ts", {
    "server-only": {},
    "./google": { gget: async (service, url, init = {}) => { calls.push({ url, method: init.method ?? "GET", json: init.json }); return gget(url, init, ApiError); } },
    "../google-config": { getGoogleConfig: async () => ({ accountEmail: "agency@example.com" }) },
    "./http": { ApiError },
    "../merchant-registration-rules": { explainMerchantError, isNotRegistered, isAlreadyRegistered },
    "../product-growth-math": {},
  });
  return { mod, calls, ApiError };
}

test("registerGcp is called on the right account with the chosen developer email", async () => {
  const { mod, calls } = merchantWith(async () => ({ name: "accounts/123456/developerRegistration", gcpIds: ["89221104507"] }));
  await mod.merchantRegister("123456", "admin@client.example");
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [{ url: "https://merchantapi.googleapis.com/accounts/v1/accounts/123456/developerRegistration:registerGcp", method: "POST", json: { developerEmail: "admin@client.example" } }]);
  await mod.merchantRegister("123456");
  assert.equal(calls[1].json.developerEmail, "agency@example.com", "defaults to the agency's Google login");
  await assert.rejects(mod.merchantRegister("12/../x"), /Invalid/);
  assert.equal(calls.length, 2, "a bad account ID never reaches Google");
});

test("listing accounts while unregistered gives the plain step", async () => {
  const { mod } = merchantWith(async (url, init, ApiError) => { throw new ApiError("merchant", 401, GOOGLE_401.replace("[merchant] 401: ", "")); });
  await assert.rejects(mod.merchantListAccounts(), (e) => e.message.startsWith(NOT_REGISTERED_TEXT) && /galvanized-yeti/.test(e.message));
});

test("registration status from Google", async () => {
  assert.equal(await merchantWith(async () => ({ name: "accounts/987654" })).mod.merchantRegisteredAccount(), "987654");
  assert.equal(await merchantWith(async (u, i, ApiError) => { throw new ApiError("merchant", 401, "GCP project with id x-y-z-1 and number 1234567 is not registered with the merchant account."); }).mod.merchantRegisteredAccount(), null);
  assert.equal(await merchantWith(async (u, i, ApiError) => { throw new ApiError("merchant", 404, "Not found"); }).mod.merchantRegisteredAccount(), null);
  assert.equal(await merchantWith(async (u, i, ApiError) => { throw new ApiError("merchant", 500, "boom"); }).mod.merchantRegisteredAccount(), undefined);
});

test("a report query still registers automatically once, then explains if Google still refuses", async () => {
  let n = 0;
  const { mod, calls } = merchantWith(async (url, init, ApiError) => {
    if (url.endsWith(":registerGcp")) return {};
    n++; if (n === 1) throw new ApiError("merchant", 401, "GCP project with id x-y-z-1 and number 1234567 is not registered with the merchant account.");
    return { results: [{ productView: { offerId: "A1" } }] };
  });
  assert.equal((await mod.merchantSearch("123456", "SELECT offer_id FROM product_view", 1)).length, 1);
  assert.equal(calls.filter((c) => c.url.endsWith(":registerGcp")).length, 1);

  const refused = merchantWith(async (url, init, ApiError) => { throw new ApiError("merchant", 401, "GCP project with id x-y-z-1 and number 1234567 is not registered with the merchant account."); });
  await assert.rejects(refused.mod.merchantSearch("123456", "SELECT offer_id FROM product_view", 1), (e) => e.message.startsWith(NOT_REGISTERED_TEXT));
});

// The error the live Hub showed when linking an account.
const PRODUCT_VIEW_400 = "query from table 'product_view' is expected to have any of ['product_view.id', PRODUCTS_COUNT] fields in SELECT clause";
const productViewRule = (url, init, ApiError) => {
  const q = init.json?.query ?? "";
  const select = q.split(/\bFROM\b/i)[0].replace(/\w+_id\b/g, "");
  if (/FROM product_view\b/.test(q) && !/\b(?:product_view\.)?id\b|PRODUCTS_COUNT/.test(select)) throw new ApiError("merchant", 400, `[query] Error in query: ${PRODUCT_VIEW_400}`);
  return { results: [{ productView: { id: "online~en~IN~A1", offerId: "A1", title: "Laptop battery", availability: "IN_STOCK", price: { amountMicros: "1500000000" }, aggregatedReportingContextStatus: "ELIGIBLE", itemIssues: [] } }] };
};

test("every product_view query selects product_view.id, as Google requires", () => {
  const src = fs.readFileSync(new URL("../lib/integrations/google-merchant.ts", import.meta.url), "utf8") + fs.readFileSync(new URL("../app/(app)/clients/link-actions/actions.ts", import.meta.url), "utf8");
  const queries = [...src.matchAll(/"(SELECT [^"]*FROM product_view[^"]*)"/g)].map((m) => m[1]);
  assert.ok(queries.length >= 2);
  for (const q of queries) assert.match(q, /^SELECT id\b/, q);
  assert.doesNotMatch(src, /merchantSearch\([^)]*product_view/, "product_view queries go through the shared constants");
});

test("linking an account: the access check passes Google's product_view rule", async () => {
  const { mod, calls } = merchantWith(productViewRule);
  await mod.merchantCheckAccess("123456");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://merchantapi.googleapis.com/reports/v1/accounts/123456/reports:search");
  assert.equal(calls[0].json.query, mod.PRODUCT_ACCESS_QUERY);
  // The old query is what Google rejected.
  await assert.rejects(mod.merchantSearch("123456", "SELECT offer_id FROM product_view LIMIT 1", 1), /product_view\.id/);
});

test("product status sync passes Google's product_view rule and still reads each product", async () => {
  const { mod } = merchantWith(productViewRule);
  const [p] = await mod.merchantProductStatus("123456");
  assert.deepEqual(JSON.parse(JSON.stringify(p)), { offerId: "A1", title: "Laptop battery", status: "ELIGIBLE", availability: "IN_STOCK", price: 1500, issues: [] });
});

test("registerGcp's 409 'already registered' counts as done", async () => {
  assert.ok(isAlreadyRegistered(409, "anything"));
  assert.ok(isAlreadyRegistered(undefined, "[merchant] 409: GCP project is already registered with the merchant account."));
  assert.ok(isAlreadyRegistered(undefined, "ALREADY_EXISTS"));
  assert.ok(!isAlreadyRegistered(403, "[merchant] 403: The caller does not have permission"));
  assert.ok(!isAlreadyRegistered(400, "[merchant] 400: The caller account must have a verified website"));

  const ok = merchantWith(async (url, init, ApiError) => { throw new ApiError("merchant", 409, "GCP project is already registered with the merchant account."); });
  await ok.mod.merchantRegister("123456", "admin@client.example");
  const refused = merchantWith(async (url, init, ApiError) => { throw new ApiError("merchant", 403, "The caller does not have permission"); });
  await assert.rejects(refused.mod.merchantRegister("123456", "admin@client.example"), /403/);
});

test("auto-registration that finds the project already registered still runs the query", async () => {
  let n = 0;
  const { mod, calls } = merchantWith(async (url, init, ApiError) => {
    if (url.endsWith(":registerGcp")) throw new ApiError("merchant", 409, "already registered");
    n++; if (n === 1) throw new ApiError("merchant", 401, "GCP project with id x-y-z-1 and number 1234567 is not registered with the merchant account.");
    return productViewRule(url, init, ApiError);
  });
  await mod.merchantCheckAccess("123456");
  assert.equal(calls.filter((c) => c.url.endsWith(":registerGcp")).length, 1);
  assert.equal(n, 2);
});
