import test from 'node:test';
import assert from 'node:assert/strict';
import { claudePrice, claudeMaxTokens, supportsServerFallback, toClaudeContent, CLAUDE_DEFAULT_MODEL } from '../lib/ai-anthropic-shared.ts';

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
  for (const m of ['claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5', 'claude-fable-5-2']) assert.equal(supportsServerFallback(m), true, m);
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
