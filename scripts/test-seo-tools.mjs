import test from 'node:test';
import assert from 'node:assert/strict';
import { parseKeywords, keywordRegexes, dailyRanks, summarise, bucketOf, isBigDrop, normKeyword } from '../lib/rank-math.ts';
import { linkTargets, ideasForSource, linkPhrase, pageBody, samePage } from '../lib/internal-links-math.ts';
import { productUrls, readProduct, productIssues } from '../lib/product-seo-math.ts';

test('keywords are cleaned and split into Search Console regex filters', () => {
  assert.deepEqual(parseKeywords('Water in Carton\nwater  in carton, box water;x'), ['water in carton', 'box water']);
  const many = Array.from({ length: 400 }, (_, i) => `keyword number ${i} (x)`);
  const res = keywordRegexes(many);
  assert.ok(res.length > 1 && res.every((r) => r.length <= 3810));
  assert.ok(res[0].startsWith('^(') && res[0].includes('\\(x\\)'));
  assert.equal(normKeyword('  A  B '), 'a b');
});
test('daily rank is the impression-weighted position; page is the one shown most', () => {
  const r = dailyRanks([{ keys: ['2026-11-01', 'q', '/a'], clicks: 1, impressions: 30, position: 4 }, { keys: ['2026-11-01', 'q', '/b'], clicks: 0, impressions: 10, position: 12 }]);
  assert.equal(r.length, 1); assert.equal(r[0].position, 6); assert.equal(r[0].page, '/a'); assert.equal(r[0].impressions, 40);
});
test('7-day average vs the week before; positive change = moved up', () => {
  const pts = [];
  for (let d = 1; d <= 14; d++) pts.push({ date: `2026-11-${String(d).padStart(2, '0')}`, position: d <= 7 ? 15 : 8, clicks: 1, impressions: 10, page: '/p' });
  const s = summarise(pts, '2026-11-14');
  assert.equal(s.current, 8); assert.equal(s.previous, 15); assert.equal(s.change, 7); assert.equal(s.best, 8);
  assert.equal(bucketOf(8), 'top10'); assert.equal(bucketOf(15), 'striking'); assert.equal(bucketOf(null), 'none');
  assert.equal(isBigDrop({ previous: 6, current: 12 }), true); assert.equal(isBigDrop({ previous: 30, current: 50 }), false); assert.equal(isBigDrop({ previous: 8, current: 9 }), false);
});
test('internal links: targets rank 4–30, anchors already on the source page, never linked twice', () => {
  const rows = [
    { query: 'custom water bottles', page: 'https://x.com/custom/', impressions: 300, clicks: 3, position: 9 },
    { query: 'water', page: 'https://x.com/custom/', impressions: 900, clicks: 3, position: 9 },
    { query: 'acme water', page: 'https://x.com/', impressions: 900, clicks: 90, position: 1 },
  ];
  const t = linkTargets(rows, 'Acme');
  assert.equal(t.length, 1); assert.deepEqual(t[0].anchors, ['custom water bottles']);
  const ideas = ideasForSource({ url: 'https://x.com/blog/a', text: 'We make Custom  Water Bottles for events.', links: [] }, t);
  assert.equal(ideas.length, 1); assert.match(ideas[0].snippet, /Custom Water Bottles/);
  assert.equal(ideasForSource({ url: 'https://x.com/blog/a', text: 'custom water bottles', links: ['https://www.x.com/custom'] }, t).length, 0);
  assert.equal(samePage('https://www.x.com/custom/', 'http://x.com/custom'), true);
});
test('a link is added inside plain text only, never inside an existing link', () => {
  assert.equal(linkPhrase('<p>See <a href="/x">custom water bottles</a> and custom water bottles here.</p>', 'custom water bottles', '/c'), '<p>See <a href="/x">custom water bottles</a> and <a href="/c">custom water bottles</a> here.</p>');
  assert.equal(linkPhrase('<p>Nothing here</p>', 'custom water', '/c'), null);
  assert.equal(linkPhrase('<p>uncustom water</p>', 'custom water', '/c'), null);
  const b = pageBody('<header><a href="/menu">m</a></header><main><p>Hello <b>world</b></p></main>');
  assert.equal(b.text, 'Hello world .'); assert.deepEqual(b.links, ['/menu']);
});
test('product pages are found and their search listings checked', () => {
  assert.deepEqual(productUrls(['https://s.com/products/a-b?variant=1', 'https://s.com/collections/x/products/a-b', 'https://w.com/product/kit', 'https://w.com/blog/x']), ['https://s.com/products/a-b', 'https://w.com/product/kit/']);
  const p = readProduct('u', '<head><title>Rose Soap</title></head><body><header><img src="/logo.png"></header><h1>Rose <span>Soap</span></h1><img src="https://cdn/rose_400x.jpg"><img src="https://cdn/rose.jpg" alt="x"><img src="/i/back.jpg" alt="Back"></body>');
  assert.equal(p.h1, 'Rose Soap'); assert.equal(p.images.length, 2); assert.equal(p.images[0].alt, '');
  const issues = productIssues(p, [p, { ...p, url: 'v' }]);
  assert.ok(issues.includes('Title very short')); assert.ok(issues.includes('No meta description')); assert.ok(issues.includes('Same title as another product')); assert.ok(issues.includes('1 image without alt text'));
});
