import test from 'node:test';
import assert from 'node:assert/strict';
import { improvementPlan } from '../lib/page-improve-rules.ts';

const base = { clientId: 'c1', page: 'https://brand.example/', homepage: true, openIssues: [], evidence: { clicks: 4, prevClicks: 10, impressions: 600, ctr: 0.7, position: 10.1, ctrFix: true, reasons: [], suggestions: ['Add a section or FAQ that answers “gable top pack” directly.'] } };
const analysis = { facts: { title: 'Welcome | Brand', description: '', words: 180, internalLinks: 1, imagesNoAlt: 2, schema: [], faq: false }, ai: { gaps: ['No carton sizes listed'], actions: [] },
  coverage: [{ query: 'gable top pack', position: 10.1, impressions: 24, inTitle: false, inH1: false, inHeadings: false, inBody: false, status: 'missing' }],
  findings: [{ severity: 'medium', area: 'search', text: 'No meta description.', fix: 'x' }, { severity: 'high', area: 'content', text: 'Only 180 words of main content.', fix: 'x' }, { severity: 'medium', area: 'links', text: 'Only 1 internal link in the main content.', fix: 'x' }, { severity: 'low', area: 'media', text: '2 of 3 images have no alt text.', fix: 'x' }, { severity: 'low', area: 'schema', text: 'No structured data (schema).', fix: 'Add Organization schema.' }] };

test('without analysis the first step is to analyse, and the plan covers more than the snippet', () => {
  const p = improvementPlan({ ...base, keyword: 'gable top pack', keywordPosition: 10.1, analysis: null });
  assert.equal(p[0].id, 'analyse');
  for (const id of ['snippet', 'keyword', 'content', 'links', 'measure']) assert.ok(p.some((s) => s.id === id), id);
});

test('with analysis every area gets a step with its evidence and a tool', () => {
  const p = improvementPlan({ ...base, keyword: 'gable top pack', keywordPosition: 18, keywordChange: -9.1, analysis, openIssues: [{ title: 'Canonical points to a different URL', severity: 'medium' }] });
  assert.ok(!p.some((s) => s.id === 'analyse'));
  const by = Object.fromEntries(p.map((s) => [s.id, s]));
  assert.ok(by.snippet.why.some((w) => w.includes('does not contain')) && by.snippet.href.includes('ctr-rewriter'));
  assert.equal(by.keyword.priority, 'high');
  assert.ok(by.keyword.why.some((w) => w.includes('down 9.1')));
  assert.ok(by.dedicated, 'homepage ranking deep for a keyword suggests a dedicated page');
  assert.ok(by.content.why.includes('No carton sizes listed'));
  assert.ok(by.technical.why.includes('Canonical points to a different URL'));
  assert.ok(by.schema && by.links.href.includes('internal-links'));
  const order = { high: 0, medium: 1, low: 2 };
  for (let i = 1; i < p.length; i++) assert.ok(order[p[i - 1].priority] <= order[p[i].priority]);
});

test('stale numbers come first, and a search that belongs to another page opens the form that adds the link', () => {
  const p = improvementPlan({ ...base, analysis, here: '/seo/page-improve?client=c1&page=x', linkTo: [{ phrase: 'boxed water', page: 'https://brand.example/boxed-aqua/' }], behind: { changed: '2026-12-24', visit: '2026-12-04' }, inspect: 'https://search.google.com/x' });
  assert.equal(p[0].id, 'index'); assert.match(p[0].why[0], /Google may not have read this version yet: the page changed on 24 December/);
  const l = p.find((s) => s.id === 'links'); assert.equal(l.label, 'Add this link'); assert.match(l.href, /words=boxed\+water&to=.*#add-link$/);
});
