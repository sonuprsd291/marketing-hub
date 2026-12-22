import test from 'node:test';
import assert from 'node:assert/strict';
import { claudePrice, claudeMaxTokens, supportsServerFallback, toClaudeContent, CLAUDE_DEFAULT_MODEL } from '../lib/ai-anthropic-shared.ts';
import { costUsd, findPrice, isBilled } from '../lib/ai-usage-shared.ts';

test('claude: prices for the default model and unknown models', () => {
  assert.deepEqual(claudePrice(CLAUDE_DEFAULT_MODEL), { in: 4, out: 20 });
  assert.deepEqual(claudePrice('claude-haiku-5-5'), { in: 0.1, out: 0.5 });
  assert.equal(claudePrice('gpt-4o-mini'), null);
});

test('claude: max_tokens leaves room for thinking and stays bounded', () => {
  assert.equal(claudeMaxTokens(16), 8016);
  assert.equal(claudeMaxTokens(1500), 9500);
  assert.equal(claudeMaxTokens(100000), 32000);
  assert.equal(claudeMaxTokens(), 9500);
});

test('claude: server-side fallback only on models that accept it', () => {
  for (const m of ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5', 'claude-fable-5-2']) assert.equal(supportsServerFallback(m), true, m);
  for (const m of ['claude-haiku-5-5', 'claude-sonnet-5', 'claude-opus-4-8', 'claude-opus-5-5-x']) assert.equal(supportsServerFallback(m), false, m);
});

test('claude: OpenAI-style parts become Claude blocks; unsupported images are dropped', () => {
  assert.equal(toClaudeContent('hi'), 'hi');
  const out = toClaudeContent([
    { type: 'text', text: 'look' },
    { type: 'image_url', image_url: { url: 'data:image/PNG;base64,AAAA' } },
    { type: 'image_url', image_url: { url: 'data:image/svg+xml;base64,BBBB' } },
    { type: 'image_url', image_url: { url: 'https://example.com/x.png' } },
    { type: 'text', text: '' },
  ]);
  assert.deepEqual(out, [{ type: 'text', text: 'look' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }]);
});

test('claude: every model the Hub may offer has a real price, dated ids included', () => {
  assert.deepEqual(claudePrice('claude-opus-5-6'), { in: 4, out: 20 });
  assert.deepEqual(claudePrice('claude-sonnet-5-6'), { in: 2, out: 10 });
  assert.deepEqual(claudePrice('claude-haiku-4-5-20251001'), { in: 1, out: 5 });
  assert.deepEqual(claudePrice('claude-haiku-5-5', 100_000), { in: 0.1, out: 0.5 });
  assert.deepEqual(claudePrice('claude-haiku-5-5', 100_001), { in: 0.5, out: 2.5 }, 'long prompts cost more');
  assert.deepEqual(claudePrice('claude-opus-5-6', 500_000), { in: 4, out: 20 });
  assert.equal(claudePrice('toString'), null);
});

test('claude: cost counts even when it is set to be tried first; other free providers stay free', () => {
  const price = { priceIn: 4, priceOut: 20 };
  assert.equal(costUsd({ tier: 'free', preset: 'anthropic', ...price }, 1_000_000, 100_000), 6);
  assert.equal(costUsd({ tier: 'free', preset: 'gemini', ...price }, 1_000_000, 100_000), 0);
  assert.equal(isBilled({ tier: 'paid', preset: 'openai' }), true);
});

test('claude: a model newer than our list is found in the public price list', () => {
  const list = { 'anthropic/claude-opus-9.1': { in: 7, out: 35 }, 'anthropic/claude-nova-7': { in: 1, out: 2 } };
  assert.deepEqual(findPrice(list, 'anthropic', 'claude-opus-9-1'), { in: 7, out: 35 });
  assert.deepEqual(findPrice(list, 'anthropic', 'claude-opus-9-1-20270101'), { in: 7, out: 35 });
  assert.deepEqual(findPrice(list, 'anthropic', 'claude-nova-7'), { in: 1, out: 2 });
  assert.equal(findPrice(list, 'anthropic', 'claude-unknown-1'), null);
});
