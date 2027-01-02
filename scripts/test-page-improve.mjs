import test from 'node:test';
import assert from 'node:assert/strict';
import { checkedText, improvementPlan } from '../lib/page-improve-rules.ts';
import { snippetChecks } from '../lib/page-workbench-rules.ts';

const page = 'https://brand.example/';
const evidence = { clicks: 4, prevClicks: 10, impressions: 600, ctr: 0.7, position: 6.1, ctrFix: true, expected: 5, ownFall: false, suggestions: ['Add a section or FAQ that answers “clay plant pot” directly.'] };
const base = { clientId: 'c1', page, homepage: true, openIssues: [], checks: [], analysis: null, evidence, schemaTool: true };
const analysis = { facts: { title: 'Welcome | Brand' }, ai: { gaps: ['No pot sizes listed'], actions: [] },
  coverage: [{ query: 'clay plant pot', position: 10.1, impressions: 24, inTitle: false, inH1: false, inHeadings: false, inBody: false, status: 'missing' }],
  findings: [{ severity: 'medium', area: 'search', text: 'No meta description.', fix: 'x' }, { severity: 'high', area: 'content', text: 'Only 180 words of main content.', fix: 'x' }, { severity: 'medium', area: 'links', text: 'Only 1 internal link in the main content.', fix: 'x' }, { severity: 'low', area: 'media', text: '2 of 3 images have no alt text.', fix: 'x' }, { severity: 'low', area: 'schema', text: 'No structured data (schema).', fix: 'Add Organization schema.' }] };
const clean = { facts: { title: 'Clay plant pot for balconies | Brand' }, ai: { gaps: [], actions: [] }, coverage: [{ query: 'clay plant pot', position: 2, impressions: 900, inTitle: true, inH1: true, inHeadings: true, inBody: true, status: 'strong' }], findings: [] };
const calm = { ...evidence, clicks: 90, prevClicks: 88, impressions: 900, ctr: 10, position: 2, ctrFix: false, suggestions: [] };
const facts = (o = {}) => ({ status: 200, finalUrl: page, hops: [], type: 'text/html', title: 'Clay plant pot for balconies and patios | Brand', description: 'Clay plant pots for balconies, patios and shops, made to your size. Ask for samples and prices for your own print.', h1: 'Clay plant pot', h1Count: 1, canonical: page, robots: '', noindex: false, words: 800, ms: 300, bytes: 40000, error: '', ...o });
const ids = (x) => improvementPlan({ ...base, ...x }).map((s) => s.id), step = (id, x) => improvementPlan({ ...base, ...x }).find((s) => s.id === id);

test('without an analysis the first step is to analyse', () => {
  const p = improvementPlan({ ...base, keyword: 'clay plant pot', keywordPosition: 10.1 });
  assert.equal(p[0].id, 'analyse');
  for (const id of ['snippet', 'keyword', 'content']) assert.ok(p.some((s) => s.id === id), id);
  assert.match(p.find((s) => s.id === 'snippet').why[0], /About 5% can be expected/);
});

test('with an analysis every area with a finding gets a step, its reasons and a place to do it', () => {
  const p = improvementPlan({ ...base, keyword: 'clay plant pot', keywordPosition: 18, keywordChange: -9.1, analysis, openIssues: [{ title: 'Canonical points to a different URL', severity: 'medium' }] });
  assert.ok(!p.some((s) => s.id === 'analyse'));
  const by = Object.fromEntries(p.map((s) => [s.id, s]));
  assert.ok(by.snippet.why.some((w) => /“clay plant pot” is not in the title/.test(w)) && by.snippet.href.includes('ctr-rewriter'));
  assert.equal(by.keyword.priority, 'high'); assert.ok(by.keyword.why.some((w) => w.includes('down 9.1')));
  assert.ok(by.dedicated, 'homepage ranking deep for a keyword suggests a dedicated page');
  assert.ok(by.content.why.includes('No pot sizes listed'));
  assert.ok(by.technical.why.includes('Canonical points to a different URL')); assert.equal(by.technical.href, '#page-problems');
  assert.match(by.schema.href, /\/seo\/schema/); assert.match(by.images.why[0], /2 of 3 images/);
  const order = { high: 0, medium: 1, low: 2 };
  for (let i = 1; i < p.length; i++) assert.ok(order[p[i - 1].priority] <= order[p[i].priority]);
});

test('no step without a reason: a page in order gets an empty list, and the line says what was checked', () => {
  assert.deepEqual(ids({ evidence: calm, analysis: clean, checks: snippetChecks(page, facts()), keyword: 'clay plant pot', keywordPosition: 2 }), []);
  assert.deepEqual(checkedText({ page: '30 Dec 2026', links: '28 Dec 2026', search: true }), { complete: true, text: 'Checked: title, description and heading (30 Dec 2026), its searches and links (28 Dec 2026).' });
  const some = checkedText({ page: null, links: null, search: true });
  assert.equal(some.complete, false); assert.match(some.text, /Checked: its searches\. Not checked yet: title, description and heading and links\./);
  for (const x of [{}, { analysis }, { analysis, keyword: 'clay plant pot', keywordPosition: 18 }]) for (const s of improvementPlan({ ...base, ...x })) assert.ok(s.why.length && !/optional|no content gaps/i.test([s.title, ...s.why].join(' ')), s.id);
});

test('lost clicks are named only when the page lost them on its own', () => {
  assert.ok(!step('content', { evidence: { ...calm, prevClicks: 200 }, analysis: clean }));
  assert.match(step('content', { evidence: { ...calm, prevClicks: 200, ownFall: true }, analysis: clean }).why[0], /Clicks fell from 200 to 90, more than on the rest of the site/);
});

test('a page nobody can open, that moved or is hidden from Google comes before everything else', () => {
  const at = (o) => ({ checks: snippetChecks(page, facts(o)) });
  const gone = improvementPlan({ ...base, analysis, ...at({ status: 404 }) });
  assert.deepEqual(gone.map((s) => s.id), ['blocked']); assert.match(gone[0].title, /send its visitors to another page/); assert.equal(gone[0].href, '#page-checks');
  const down = improvementPlan({ ...base, analysis, ...at({ status: 503 }) });
  assert.deepEqual(down.map((s) => s.id), ['blocked']); assert.doesNotMatch(down[0].title, /send its visitors/, 'a server that is down is no reason to forward the page');
  assert.match(improvementPlan({ ...base, ...at({ status: 0, error: 'timeout' }) })[0].title, /Check that the page opens/);
  const moved = improvementPlan({ ...base, analysis, ...at({ hops: [{ url: page, status: 301 }], finalUrl: 'https://brand.example/new/' }) });
  assert.deepEqual(moved.map((s) => s.id), ['blocked']); assert.match(moved[0].href, /page-improve\?client=c1&page=https%3A%2F%2Fbrand\.example%2Fnew%2F/);
  const hidden = improvementPlan({ ...base, analysis, ...at({ noindex: true }) });
  assert.equal(hidden[0].id, 'blocked'); assert.match(hidden[0].title, /Let Google show this page/); assert.ok(hidden.length > 1, 'the rest still stands');
  assert.match(improvementPlan({ ...base, analysis, ...at({ canonical: 'https://brand.example/other' }) })[0].title, /main one/);
});

test('what already waits for someone comes first and is not suggested again', () => {
  const waiting = { approve: [{ field: 'title', label: 'SEO title' }], byHand: [], draft: false };
  const p = improvementPlan({ ...base, analysis, waiting });
  assert.equal(p[0].id, 'approve'); assert.match(p[0].title, /^Check the change that waits for approval$/); assert.match(p[0].href, /^\/inbox\?tab=website&client=c1$/);
  assert.ok(!p.some((s) => s.id === 'snippet')); assert.ok(p.some((s) => s.id === 'content'));
  const draft = improvementPlan({ ...base, analysis: null, keyword: 'clay plant pot', keywordPosition: 12, waiting: { approve: [], byHand: [{ field: 'meta', label: 'Meta description' }], draft: true } });
  assert.deepEqual(draft.slice(0, 2).map((s) => s.id), ['by-hand', 'draft']);
  for (const id of ['analyse', 'content', 'keyword', 'snippet']) assert.ok(!draft.some((s) => s.id === id), id);
  const held = improvementPlan({ ...base, analysis, waiting: { approve: [], held: [{ field: 'title', label: 'SEO title' }, { field: 'meta', label: 'Meta description' }], byHand: [], draft: false } });
  assert.equal(held[0].title, 'Put the 2 approved changes live'); assert.ok(!held.some((s) => s.id === 'snippet'));
  const sent = ids({ analysis, waiting: { approve: [], byHand: [], sent: [{ field: 'content', label: 'Page text' }], draft: false } });
  assert.ok(!sent.includes('content') && sent.includes('snippet'), 'on its way: nothing to do, and not suggested again');
});

test('a page that changed a short while ago is left alone, except a missing title or description and links', () => {
  const frozen = { changed: '2026-12-20', until: '2027-01-17' }, p = (o) => ids({ analysis, frozen, keyword: 'clay plant pot', keywordPosition: 18, checks: snippetChecks(page, facts(o)), linkIdeas: { in: 2, out: 0 } });
  for (const id of ['snippet', 'keyword', 'content']) assert.ok(!p({}).includes(id), id);
  assert.ok(p({}).includes('link-ideas')); assert.ok(p({ title: '' }).includes('snippet'));
  assert.ok(!ids({ frozen }).includes('analyse'));
});

test('stale numbers come first, and a search that belongs to another page opens the form that adds the link', () => {
  const p = improvementPlan({ ...base, analysis, here: '/seo/page-improve?client=c1&page=x', linkTo: [{ phrase: 'hanging basket', page: 'https://brand.example/hanging-baskets/' }], behind: { changed: '2026-12-24', visit: '2026-12-04' }, inspect: 'https://search.google.com/x' });
  assert.equal(p[0].id, 'index'); assert.match(p[0].why[0], /Google may not have read this version yet: the page changed on 24 December/);
  const l = p.find((s) => s.id === 'links'); assert.equal(l.label, 'Add this link'); assert.match(l.href, /words=hanging\+basket&to=.*#add-link$/);
});

test('a search the map gives to another page, or the client leaves out, is never worked into this page', () => {
  const kw = { keyword: 'hanging basket', keywordPosition: 14, analysis };
  const theirs = improvementPlan({ ...base, ...kw, here: '/x?', linkTo: [{ phrase: 'other', page: 'https://brand.example/a/' }, { phrase: 'Hanging Basket', page: 'https://brand.example/hanging-baskets/' }] });
  assert.ok(!theirs.some((s) => s.id === 'keyword')); assert.match(theirs.find((s) => s.id === 'links').title, /Link “Hanging Basket” to \/hanging-baskets\//);
  assert.ok(!ids({ ...kw, keywordOut: true }).includes('keyword')); assert.ok(ids(kw).includes('keyword'));
});

test('without Search Console there is nothing to analyse, and what the page itself shows still counts', () => {
  const p = improvementPlan({ ...base, evidence: null, checks: snippetChecks(page, facts({ description: '' })), openIssues: [{ title: '3 images without alt text', severity: 'low' }] });
  assert.deepEqual(p.map((s) => s.id).sort(), ['snippet', 'technical']); assert.match(p.find((s) => s.id === 'snippet').why[0], /Meta description: none/);
});

test('a page that changed after its analysis is analysed again first', () => {
  const p = improvementPlan({ ...base, outdated: '2026-12-28' });
  assert.equal(p[0].id, 'analyse'); assert.match(p[0].title, /new version/); assert.match(p[0].why[0], /28 December/);
});

test('schema opens its tool only for pages that tool lists', () => { assert.ok(ids({ analysis }).includes('schema')); assert.ok(!ids({ analysis, schemaTool: false }).includes('schema')); });
