import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeGoogle, googleSections, googleBrief } from '../lib/google-ad-assets.ts';
import { checkAdCopy } from '../lib/ad-copy-check.ts';

const raw = {
  headlines: ['Gable Top Cartons', 'A headline that is far too long for Google'],
  longHeadlines: ['Food-grade gable top cartons for dairy and juice brands'],
  descriptions: ['Short one under sixty characters.', 'Longer description here.'],
  paths: ['Bulk Orders', 'Cartons'],
  sitelinks: [{ text: 'Request a Quote', line1: 'Reply within a day', line2: 'Bulk pricing', url: 'javascript:alert(1)' }, { text: '' }],
  callouts: ['Since 2012'],
  snippets: [{ header: 'Made up', values: ['200 ml', '500 ml', '1 L'] }, { header: 'Types', values: ['one'] }],
  call: '', prices: [], promotion: null,
  keywords: ['gable top cartons'], negativeKeywords: ['jobs'],
};

test('normalises every Google asset type safely', () => {
  const a = normalizeGoogle(raw);
  assert.equal(a.paths[0], 'Bulk-Orders');
  assert.equal(a.sitelinks.length, 1);
  assert.equal(a.sitelinks[0].url, '', 'non-http URLs are dropped');
  assert.equal(a.snippets.length, 1);
  assert.equal(a.snippets[0].header, 'Types', 'unknown header falls back to an allowed one');
  const titles = googleSections(a).map((s) => s.title);
  for (const t of ['Headlines', 'Long headlines', 'Descriptions', 'Display path', 'Sitelinks', 'Callouts', 'Structured snippets', 'Keywords', 'Negative keywords']) assert.ok(titles.includes(t), t);
  assert.ok(!titles.includes('Call') && !titles.includes('Promotion'), 'empty assets are hidden');
  assert.match(googleBrief(a), /Sitelinks:\n- Request a Quote \| Reply within a day/);
});

test('checks limits for every Google asset type', () => {
  const issues = checkAdCopy({ ...normalizeGoogle(raw), descriptions: ['x'.repeat(61)], callouts: ['x'.repeat(26)] }, 'google');
  const problems = issues.map((i) => i.problem).join('\n');
  assert.match(problems, /Headline is 42 characters \(max 30\)/);
  assert.match(problems, /Short description is 61 characters \(max 60\)/);
  assert.match(problems, /Callout is 26 characters \(max 25\)/);
});
