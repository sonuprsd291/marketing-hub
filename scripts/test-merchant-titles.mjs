import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as math from '../lib/product-growth-math.ts';

const load = (file, mocks) => { const exports = {}; vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports, require: (id) => { if (id in mocks) return mocks[id]; throw new Error(`no fake for ${id}`); }, Buffer, Set, Map, RegExp, Error, encodeURIComponent, Promise }); return exports; };
class ApiError extends Error { constructor(service, status, message) { super(message); this.status = status; } }

/** A tiny Merchant Center: one store feed, products, and whatever the Hub's feed overrides. */
function fakeGoogle({ order, failOn } = {}) {
  const g = { calls: [], sources: { 'accounts/1/dataSources/2': { name: 'accounts/1/dataSources/2', input: 'FILE', primaryProductDataSource: { defaultRule: { takeFromDataSources: order } } } }, store: { a: 'Whey', 'b/1': 'Bar' }, hub: {} };
  const plain = (part) => Buffer.from(part, 'base64url').toString();
  g.gget = async (_s, url, init = {}) => {
    const method = init.method ?? 'GET', u = new URL(url), p = u.pathname;
    g.calls.push(`${method} ${p}`);
    if (p.endsWith('/dataSources')) { if (method === 'GET') return { dataSources: Object.values(g.sources) }; const s = { ...init.json, name: 'accounts/1/dataSources/9', input: 'API' }; g.sources[s.name] = s; return s; }
    if (p.includes('/dataSources/')) { const name = p.replace('/datasources/v1/', ''); if (method === 'PATCH') { assert.equal(u.searchParams.get('updateMask'), 'primaryProductDataSource.defaultRule'); Object.assign(g.sources[name], JSON.parse(JSON.stringify(init.json))); } return g.sources[name]; }
    if (p.includes('/productInputs')) assert.equal(u.searchParams.get('dataSource'), 'accounts/1/dataSources/9', 'only the Hub feed is written');
    if (p.endsWith('/productInputs:insert')) { if (failOn === init.json.offerId) { throw new ApiError('merchant', 400, 'Bad title'); } g.hub[init.json.offerId] = init.json.productAttributes.title; return {}; }
    const [lang, label, id] = plain(p.split('/').pop()).split('~');
    assert.deepEqual([lang, label], ['en', 'IN']);
    if (method === 'DELETE') { if (!(id in g.hub)) throw new ApiError('merchant', 404, 'gone'); delete g.hub[id]; return null; }
    return { offerId: id, contentLanguage: lang, feedLabel: label, dataSource: 'accounts/1/dataSources/2', productAttributes: { title: g.hub[id] ?? g.store[id] } };
  };
  return g;
}
function setup(g, live = []) {
  const merchant = load('lib/integrations/google-merchant.ts', { 'server-only': {}, './google': { gget: g.gget }, '../google-config': {}, './http': { ApiError }, '../merchant-registration-rules': { explainMerchantError: (m) => m, isNotRegistered: () => false, isAlreadyRegistered: () => false }, '../product-growth-math': math });
  const chain = { from: () => chain, where: () => chain, orderBy: async () => live };
  return load('lib/merchant-titles.ts', { 'server-only': {}, 'drizzle-orm': { and() {}, desc() {}, eq() {}, ne() {} }, './db': { db: { select: () => chain }, adChanges: {} }, './client-integrations': { getLink: async () => ({ config: { accountId: '1' } }) }, './integrations/google-merchant': merchant, './product-growth-math': math });
}
const item = (offerId, before, after) => ({ offerId, language: 'en', feedLabel: 'IN', dataSource: 'accounts/1/dataSources/2', before, after });
const change = (items) => ({ id: 'x', target: { account: '1', items }, applied: {} });
const client = { id: 'c' };

test('titles go to the Hub feed, the store feed keeps its place, and undo brings the store title back', async () => {
  const other = { supplementalDataSourceName: 'accounts/1/dataSources/5' }, g = fakeGoogle({ order: [other, { self: true }] }), t = setup(g);
  const applied = await t.applyShoppingTitles(change([item('a', 'Whey', 'Acme Whey'), item('b/1', 'Bar', 'Acme Bar')]), client);
  assert.deepEqual(g.hub, { a: 'Acme Whey', 'b/1': 'Acme Bar' });
  assert.deepEqual(g.sources['accounts/1/dataSources/2'].primaryProductDataSource.defaultRule.takeFromDataSources, [{ supplementalDataSourceName: 'accounts/1/dataSources/9' }, other, { self: true }]);
  await t.undoShoppingTitles({ id: 'x', applied, appliedAt: new Date() }, client);
  assert.deepEqual(g.hub, {});
});
test('the Hub feed is made and linked once', async () => {
  const g = fakeGoogle(), t = setup(g);
  await t.applyShoppingTitles(change([item('a', 'Whey', 'Acme Whey')]), client);
  await t.applyShoppingTitles(change([item('b/1', 'Bar', 'Acme Bar')]), client);
  assert.equal(g.calls.filter((c) => c === 'POST /datasources/v1/accounts/1/dataSources').length, 1);
  assert.equal(g.calls.filter((c) => c.startsWith('PATCH')).length, 1);
});
test('a title that changed since the draft is left alone', async () => {
  const g = fakeGoogle();
  await assert.rejects(setup(g).applyShoppingTitles(change([item('a', 'Old name', 'Acme Whey')]), client), /different in Merchant Center now/);
  assert.ok(g.calls.every((c) => c.startsWith('GET')));
});
test('a failure halfway puts every title back', async () => {
  const g = fakeGoogle({ failOn: 'b/1' });
  await assert.rejects(setup(g).applyShoppingTitles(change([item('a', 'Whey', 'Acme Whey'), item('b/1', 'Bar', 'Acme Bar')]), client), /Nothing was changed.*Bad title/);
  assert.deepEqual(g.hub, {});
});
test('undo goes back to the earlier approved title, and refuses while a newer one is live', async () => {
  const g = fakeGoogle(), old = { appliedAt: new Date(1), applied: { items: [{ key: 'en~IN~a', title: 'Acme Whey', previous: null }] } };
  g.hub.a = 'Acme Whey';
  const t = setup(g, [old]), applied = await t.applyShoppingTitles(change([item('a', 'Acme Whey', 'Acme Whey - 1kg')]), client);
  await t.undoShoppingTitles({ id: 'x', applied, appliedAt: new Date(2) }, client);
  assert.equal(g.hub.a, 'Acme Whey');
  await assert.rejects(t.undoShoppingTitles({ id: 'x', applied, appliedAt: new Date(0) }, client), /Undo that one first/);
});
