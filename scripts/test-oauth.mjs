import test from 'node:test';
import assert from 'node:assert/strict';
import { allowedRedirect, redirectMatches, isCimdId } from '../lib/oauth.ts';

test('only Claude callbacks and loopback are allowed', () => {
  assert.ok(allowedRedirect('https://claude.ai/api/mcp/auth_callback'));
  assert.ok(allowedRedirect('https://claude.com/api/mcp/auth_callback'));
  assert.ok(allowedRedirect('http://localhost:3118/callback'));
  assert.ok(allowedRedirect('http://127.0.0.1:50211/callback'));
  for (const bad of ['https://evil.com/cb', 'https://claude.ai.evil.com/api/mcp/auth_callback', 'http://claude.ai/api/mcp/auth_callback', 'https://claude.ai/other', 'http://user:pw@localhost:3000/cb', 'javascript:alert(1)', 'http://10.0.0.1/cb'])
    assert.equal(allowedRedirect(bad), false, bad);
});

test('loopback redirects match on any port, others exactly', () => {
  assert.ok(redirectMatches(['http://localhost/callback'], 'http://localhost:3118/callback'));
  assert.equal(redirectMatches(['http://localhost/callback'], 'http://localhost:3118/other'), false);
  assert.ok(redirectMatches(['https://claude.ai/api/mcp/auth_callback'], 'https://claude.ai/api/mcp/auth_callback'));
  assert.equal(redirectMatches(['https://claude.ai/api/mcp/auth_callback'], 'https://claude.com/api/mcp/auth_callback'), false);
});

test('client metadata documents only from Claude domains', () => {
  assert.ok(isCimdId('https://claude.ai/oauth/claude-code-client-metadata'));
  assert.equal(isCimdId('https://evil.com/meta.json'), false);
  assert.equal(isCimdId('http://claude.ai/x'), false);
});

import { baseUrl, hasWrite } from '../lib/oauth.ts';
test('self-hosted address: APP_URL first, else the proxy headers', () => {
  const old = process.env.APP_URL;
  process.env.APP_URL = 'https://hub.agency-one.com/';
  assert.equal(baseUrl(new Headers({ host: 'other.com' })), 'https://hub.agency-one.com');
  delete process.env.APP_URL;
  assert.equal(baseUrl(new Headers({ host: 'hub.agency-two.in', 'x-forwarded-proto': 'https' })), 'https://hub.agency-two.in');
  assert.equal(baseUrl(new Request('http://localhost:3000/api/mcp', { headers: { host: 'hub.x.com', 'x-forwarded-proto': 'https' } })), 'https://hub.x.com');
  assert.throws(() => baseUrl(new Headers({ host: 'evil.com/<script>' })));
  if (old !== undefined) process.env.APP_URL = old;
  assert.ok(hasWrite('hub:read hub:write'));
  assert.equal(hasWrite('hub:read'), false);
});
