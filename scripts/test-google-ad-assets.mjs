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

import { normalizeMeta, metaSections, metaBrief } from '../lib/meta-ad-assets.ts';
test('normalises every Meta asset type safely and checks limits', () => {
  const a = normalizeMeta({
    primaryTexts: ['Short text', 'x'.repeat(501)], headlines: ['A headline that is definitely longer than forty chars'],
    descriptions: ['Bulk orders welcome'], cta: 'get quote', ctaAlt: 'Buy it', displayLink: 'https://example.com/shop',
    hooks: ['Still buying cartons the slow way?'], carousel: [{ headline: '500 ml', description: 'For milk and juice too long', url: 'ftp://x' }],
    creatives: [{ format: 'Reel', idea: 'Filling line close-up', onImageText: 'Food-grade cartons' }],
    leadForm: { headline: 'Get a quote', description: 'Tell us your volume', questions: ['Full name', 'Phone number'], thankYouHeadline: 'Thanks', thankYouText: 'We reply in a day' },
    message: { greeting: 'Hi! How can we help?', questions: ['What sizes?'] }, audiences: ['Dairy plant owners'],
  });
  assert.equal(a.cta, 'GET_QUOTE');
  assert.equal(a.ctaAlt, '', 'unknown CTA dropped');
  assert.equal(a.displayLink, 'example.com');
  assert.equal(a.carousel[0].url, '');
  const titles = metaSections(a).map((s) => s.title);
  for (const t of ['Primary text', 'Headlines', 'Descriptions', 'Call-to-action button', 'Display link', 'Video and Reel hooks', 'Carousel cards', 'Creative ideas', 'Instant form (lead ads)', 'WhatsApp / Messenger', 'Audience ideas']) assert.ok(titles.includes(t), t);
  assert.match(metaBrief(a), /Call-to-action button:\n- Get quote/);
  const problems = checkAdCopy(a, 'meta').map((i) => i.problem).join('\n');
  assert.match(problems, /Primary text is 501 characters \(max 500\)/);
  assert.match(problems, /Headline is \d+ characters \(max 40\)/);
  assert.match(problems, /Carousel description is 27 characters \(max 20\)/);
});
