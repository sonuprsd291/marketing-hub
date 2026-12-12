import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { GOOGLE_SCOPES, REQUESTED_SCOPES, parseGranted, missingGoogleScopes, storedGranted, isScopeError, scopeErrorText, scopeLabel, connectNote } from '../lib/google-scopes.ts';

const dependencyRequire = createRequire(import.meta.url);
const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const AUTH = 'https://www.googleapis.com/auth/';
const ALL = REQUESTED_SCOPES.join(' ');
const without = (...names) => REQUESTED_SCOPES.filter(s => !names.some(n => s === AUTH + n)).join(' ');

function load(file, mocks) {
  const exports = {};
  const source = ts.transpileModule(fs.readFileSync(path.join(scriptDirectory, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(source, { exports, require: id => id in mocks ? mocks[id] : dependencyRequire(id),
    Buffer, process: { env: {} }, URLSearchParams, Date, Map, Set, console, AbortSignal }, { filename: file });
  return exports;
}

class ApiError extends Error { constructor(service, status, message) { super(`[${service}] ${status}: ${message}`); this.service = service; this.status = status; } }

function harness() {
  let handler = async () => { throw Error('Unexpected API request'); };
  let integration = { refreshToken: 'refresh', accessToken: 'access', expiresAt: new Date(Date.now() + 60000), accountLabel: 'agency@example.com', data: {} };
  const google = load('lib/integrations/google.ts', {
    '../google-config': { getGoogleConfig: async () => ({ clientId: 'id.apps.googleusercontent.com', clientSecret: 'client-secret', accountEmail: 'agency@example.com', loginCustomerId: '' }) },
    '../settings': { getIntegration: async () => integration, saveIntegration: async (_, next) => { integration = { ...integration, ...next }; } },
    './http': { jsonFetch: (...args) => handler(...args), ApiError },
    '../google-scopes': load('lib/google-scopes.ts', {}),
  });
  return { google, handle: fn => { handler = fn; }, integration: () => integration, expire: () => { integration.expiresAt = new Date(0); } };
}
const PROFILE = { email: 'agency@example.com', email_verified: true };
const scopeDenied = service => new ApiError(service, 403, 'Request had insufficient authentication scopes.');

test('every checked permission has a plain label and is requested', () => {
  for (const s of GOOGLE_SCOPES) { assert.ok(REQUESTED_SCOPES.includes(s.scope)); assert.ok(s.label.length > 3); }
  assert.ok(REQUESTED_SCOPES.includes(AUTH + 'content') && REQUESTED_SCOPES.includes(AUTH + 'business.manage'));
});

test('granted scopes are parsed from Google\'s space-separated list', () => {
  assert.equal(parseGranted(undefined), null);
  assert.equal(parseGranted('  '), null);
  assert.deepEqual(parseGranted(` openid  email openid ${AUTH}adwords `), ['openid', 'email', `${AUTH}adwords`]);
});

test('missing permissions: none when all granted, unknown, or only sign-in scopes are absent', () => {
  assert.deepEqual(missingGoogleScopes(parseGranted(ALL)), []);
  assert.deepEqual(missingGoogleScopes(null), []);
  assert.deepEqual(missingGoogleScopes(undefined), []);
  assert.deepEqual(missingGoogleScopes(parseGranted(REQUESTED_SCOPES.filter(s => s !== 'openid' && s !== 'email').join(' '))), []);
});

test('missing permissions list exactly the unticked ones, by plain name', () => {
  assert.deepEqual(missingGoogleScopes(parseGranted(without('content', 'business.manage'))).map(m => m.label), ['Business Profile', 'Merchant Center']);
  assert.deepEqual(missingGoogleScopes(parseGranted(without('adwords'))).map(m => m.scope), [AUTH + 'adwords']);
});

test('Search Console full access counts as read-only access too', () => {
  assert.deepEqual(missingGoogleScopes(parseGranted(without('webmasters.readonly'))), []);
  assert.deepEqual(missingGoogleScopes(parseGranted(without('webmasters'))).map(m => m.label), ['Search Console sitemaps and indexing']);
});

test('stored grants are read only when they are a list of strings', () => {
  assert.deepEqual(storedGranted({ grantedScopes: ['a', 'b'] }), ['a', 'b']);
  for (const bad of [null, undefined, {}, { grantedScopes: 'a b' }, { grantedScopes: [1] }]) assert.equal(storedGranted(bad), null);
});

test('scope errors are recognised and other 403s are not', () => {
  for (const m of ['Request had insufficient authentication scopes.', 'ACCESS_TOKEN_SCOPE_INSUFFICIENT', 'insufficientPermissions', 'Insufficient Permission']) assert.ok(isScopeError(m), m);
  for (const m of ['The caller does not have permission', 'User does not have sufficient permissions for this property', 'PERMISSION_DENIED']) assert.ok(!isScopeError(m), m);
});

test('the 403 message names the permission and the fix in plain words', () => {
  assert.equal(scopeLabel('merchant'), 'Merchant Center');
  assert.equal(scopeLabel('google-business'), 'Business Profile');
  assert.equal(scopeLabel('ga4-admin'), 'Google Analytics');
  assert.equal(scopeLabel('google-ads-keyword-planner'), 'Google Ads');
  assert.equal(scopeLabel('unknown'), null);
  const text = scopeErrorText('merchant');
  assert.match(text, /Merchant Center/); assert.match(text, /Reconnect Google in Settings → Connections/);
  assert.doesNotMatch(text, /scope|403|OAuth/i);
  assert.match(scopeErrorText('unknown'), /tick every permission/);
});

test('the note after connecting lists missing permissions in a sentence', () => {
  assert.equal(connectNote([]), null);
  assert.equal(connectNote([{ label: 'Merchant Center' }]), "Google connected, but Merchant Center wasn't allowed. Those parts won't work until you reconnect and tick it on Google's permission screen.");
  assert.match(connectNote([{ label: 'A' }, { label: 'B' }, { label: 'C' }]), /but A, B and C weren't allowed.*tick them/);
});

test('connecting stores what Google granted and returns what is missing', async () => {
  const h = harness();
  h.handle(async (service) => service === 'google-profile' ? PROFILE
    : { access_token: 'new-access', refresh_token: 'new-refresh', expires_in: 3600, scope: without('content') });
  const missing = await h.google.exchangeGoogleCode('code');
  assert.deepEqual([...missing.map(m => m.label)], ['Merchant Center']);
  assert.ok(!h.integration().data.grantedScopes.includes(AUTH + 'content'));
  assert.ok(h.integration().data.scopesCheckedAt);
  assert.equal(JSON.stringify(h.integration().data).includes('new-access'), false);
});

test('connecting with every permission reports nothing missing; no scope field clears old grants', async () => {
  const h = harness();
  h.handle(async (service) => service === 'google-profile' ? PROFILE : { access_token: 'a', refresh_token: 'r', expires_in: 3600, scope: ALL });
  assert.equal((await h.google.exchangeGoogleCode('code')).length, 0);
  h.handle(async (service) => service === 'google-profile' ? PROFILE : { access_token: 'a', refresh_token: 'r', expires_in: 3600 });
  assert.equal((await h.google.exchangeGoogleCode('code')).length, 0);
  assert.equal(storedGranted(h.integration().data), null);
});

test('a token refresh records the current grants for older connections', async () => {
  const h = harness(); h.expire();
  h.integration().data = { other: 1 };
  h.handle(async (service) => { assert.equal(service, 'google-oauth'); return { access_token: 'fresh', expires_in: 3600, scope: without('business.manage') }; });
  assert.equal(await h.google.googleAccessToken(), 'fresh');
  assert.equal(h.integration().data.other, 1);
  assert.deepEqual(missingGoogleScopes(storedGranted(h.integration().data)).map(m => m.label), ['Business Profile']);
});

test('a scope 403 from a Google API becomes the plain fix, without the technical prefix', async () => {
  const h = harness();
  h.handle(async (service) => { throw scopeDenied(service); });
  await assert.rejects(h.google.gget('merchant', 'https://merchantapi.googleapis.com/x'), e => e.status === 403 && e.message === scopeErrorText('merchant'));
  await assert.rejects(h.google.googleAdsSearch('123-456-7890', 'SELECT customer.id FROM customer'), e => e.message === scopeErrorText('google-ads'));
  await assert.rejects(h.google.googleKeywordIdeas('1234567890', {}, 2356, 1000), e => e.message === scopeErrorText('google-ads-keyword-planner'));
});

test('other errors pass through unchanged', async () => {
  const h = harness();
  const denied = new ApiError('ga4', 403, 'User does not have sufficient permissions for this property.');
  h.handle(async () => { throw denied; });
  await assert.rejects(h.google.gget('ga4', 'https://analyticsdata.googleapis.com/x'), e => e === denied);
  const down = new ApiError('merchant', 500, 'insufficient authentication scopes');
  h.handle(async () => { throw down; });
  await assert.rejects(h.google.gget('merchant', 'https://merchantapi.googleapis.com/x'), e => e === down);
});
