import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const dependencyRequire = createRequire(import.meta.url);
const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));

function load(file, mocks, env = {}) {
  const exports = {};
  const source = ts.transpileModule(fs.readFileSync(path.join(scriptDirectory, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(source, { exports, require: id => id in mocks ? mocks[id] : dependencyRequire(id),
    Buffer, process: { env }, URLSearchParams, Date, Map, console, AbortSignal }, { filename: file });
  return exports;
}

function setup() {
  const values = new Map();
  const env = { AUTH_SECRET: 'test-only-secret-with-more-than-32-characters', GOOGLE_CLIENT_ID: 'env.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'env-secret' };
  const settings = { getSetting: async key => values.get(key) ?? null, setSetting: async (key, value) => values.set(key, value) };
  const config = load('lib/google-config.ts', { 'server-only': {}, './settings': settings, './secret-box': load('lib/secret-box.ts', { 'server-only': {} }, env) }, env);
  return { values, env, config };
}

const saved = { clientId: 'saved.apps.googleusercontent.com', clientSecret: 'secret-to-encrypt', developerToken: 'developer-token', loginCustomerId: '1234567890', accountEmail: 'agency@example.com' };

class ApiError extends Error { constructor(service, status, message) { super(`[${service}] ${status}: ${message}`); this.service = service; this.status = status; } }

function googleHarness(config) {
  let handler = async () => { throw Error('Unexpected API request'); };
  let integration = { refreshToken: 'refresh', accessToken: 'access', expiresAt: new Date(Date.now() + 60000), accountLabel: saved.accountEmail };
  let saves = 0;
  const google = load('lib/integrations/google.ts', {
    '../google-config': config,
    '../settings': { getIntegration: async () => integration, saveIntegration: async (_, next) => { saves++; integration = { ...integration, ...next }; } },
    './http': { jsonFetch: (...args) => handler(...args), ApiError },
    '../google-scopes': load('lib/google-scopes.ts', {}),
  });
  return { google, handle: fn => { handler = fn; }, saves: () => saves };
}

test('credentials round-trip encrypted and reject tampering', async () => {
  const h = setup();
  assert.equal((await h.config.getGoogleConfig()).clientId, h.env.GOOGLE_CLIENT_ID);
  await h.config.saveGoogleConfig(saved);
  const raw = h.values.get('google_connection_config');
  assert.ok(!raw.includes(saved.clientSecret) && !raw.includes(saved.developerToken));
  assert.equal(JSON.stringify(await h.config.getGoogleConfig()), JSON.stringify(saved));
  const parts = raw.split(':');
  const body = Buffer.from(parts[3], 'base64'); body[0] ^= 1; parts[3] = body.toString('base64');
  h.values.set('google_connection_config', parts.join(':'));
  await assert.rejects(h.config.getGoogleConfig());
});

test('sign-in uses saved client, agency account, offline access and all three scopes', async () => {
  const h = setup(); await h.config.saveGoogleConfig(saved);
  const { google } = googleHarness(h.config);
  const url = new URL(await google.googleAuthUrl('state-token'));
  assert.equal(url.searchParams.get('client_id'), saved.clientId);
  assert.equal(url.searchParams.get('login_hint'), saved.accountEmail);
  assert.equal(url.searchParams.get('state'), 'state-token');
  assert.equal(url.searchParams.get('access_type'), 'offline');
  for (const scope of ['webmasters.readonly', 'analytics.readonly', 'adwords']) assert.ok(url.searchParams.get('scope').includes(scope));
});

test('wrong Google account is rejected before replacing agency tokens', async () => {
  const h = setup(); await h.config.saveGoogleConfig(saved);
  const g = googleHarness(h.config);
  g.handle(async service => service === 'google-oauth' ? { access_token: 'new', refresh_token: 'new-refresh', expires_in: 3600 } : { email: 'other@example.com', email_verified: true });
  await assert.rejects(g.google.exchangeGoogleCode('code'), /Connect using agency@example\.com/);
  assert.equal(g.saves(), 0);
});

test('correct Google account connects with the saved OAuth client secret', async () => {
  const h = setup(); await h.config.saveGoogleConfig(saved);
  const g = googleHarness(h.config);
  g.handle(async (service, url, init) => {
    if (service === 'google-oauth') {
      assert.equal(init.body.get('client_id'), saved.clientId);
      assert.equal(init.body.get('client_secret'), saved.clientSecret);
      return { access_token: 'new', refresh_token: 'new-refresh', expires_in: 3600 };
    }
    return { email: saved.accountEmail, email_verified: true };
  });
  await g.google.exchangeGoogleCode('code');
  assert.equal(g.saves(), 1);
});

test('GA4 discovery follows account-summary pagination', async () => {
  const h = setup(); await h.config.saveGoogleConfig(saved);
  const g = googleHarness(h.config); let calls = 0;
  g.handle(async (_, url) => {
    calls++;
    if (calls === 1) return { accountSummaries: [{ account: 'accounts/1', displayName: 'Agency', propertySummaries: [{ property: 'properties/101', displayName: 'Client A' }] }], nextPageToken: 'next' };
    assert.equal(new URL(url).searchParams.get('pageToken'), 'next');
    return { accountSummaries: [{ account: 'accounts/2', propertySummaries: [{ property: 'properties/202', displayName: 'Client B' }] }] };
  });
  const properties = await g.google.ga4ListProperties();
  assert.equal(properties.map(p => p.id).join(','), '101,202');
});

test('Ads discovery includes MCC descendants without sending a legacy developer token', async () => {
  const h = setup(); await h.config.saveGoogleConfig(saved);
  const g = googleHarness(h.config);
  g.handle(async (_, url, init) => {
    assert.ok(!('developer-token' in init.headers));
    if (url.includes('listAccessibleCustomers')) return { resourceNames: ['customers/1234567890'] };
    assert.equal(init.headers['login-customer-id'], saved.loginCustomerId);
    if (!init.json.query.includes('customer_client')) return { results: [{ customer: { id: '1234567890', manager: true } }] };
    assert.ok(init.json.query.includes('customer_client'));
    return { results: [{ customerClient: { id: '1234567890', manager: true } }, { customerClient: { id: '2222222222', manager: false, descriptiveName: 'Client', currencyCode: 'INR' } }] };
  });
  const result = await g.google.googleAdsListAccounts();
  assert.equal(result.accounts.length, 2);
  assert.equal(result.accounts.find(a => !a.manager).name, 'Client');
});


test('direct advertiser accounts do not need an MCC hierarchy query', async () => {
  const h = setup(); await h.config.saveGoogleConfig({ ...saved, loginCustomerId: '' });
  const g = googleHarness(h.config);
  g.handle(async (_, url, init) => {
    if (url.includes('listAccessibleCustomers')) return { resourceNames: ['customers/2222222222'] };
    assert.ok(!init.json.query.includes('customer_client'));
    return { results: [{ customer: { id: '2222222222', manager: false, descriptiveName: 'Direct client', currencyCode: 'INR' } }] };
  });
  const result = await g.google.googleAdsListAccounts();
  assert.equal(result.accounts[0].name, 'Direct client');
  assert.equal(result.errors.length, 0);
});


test('Ads discovery works when no developer token is configured', async () => {
  const h = setup(); await h.config.saveGoogleConfig({ ...saved, developerToken: '', loginCustomerId: '' });
  const g = googleHarness(h.config);
  g.handle(async (_, url, init) => {
    assert.ok(!('developer-token' in init.headers));
    if (url.includes('listAccessibleCustomers')) return { resourceNames: ['customers/2222222222'] };
    return { results: [{ customer: { id: '2222222222', manager: false, descriptiveName: 'Production client' } }] };
  });
  const result = await g.google.googleAdsListAccounts();
  assert.equal(result.accounts[0].name, 'Production client');
  assert.equal(result.errors.length, 0);
});
