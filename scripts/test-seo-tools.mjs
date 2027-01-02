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
test('daily rank is Google\'s own query position, not an average with lower pages; page is the one shown most', () => {
  const pageRows = [{ keys: ['2026-11-01', 'q', '/a'], clicks: 1, impressions: 30, position: 4 }, { keys: ['2026-11-01', 'q', '/b'], clicks: 0, impressions: 10, position: 40 }];
  const r = dailyRanks(pageRows, [{ keys: ['2026-11-01', 'q'], clicks: 1, impressions: 32, position: 3.8 }], [{ keys: ['2026-11-01', 'q', 'MOBILE'], clicks: 1, impressions: 25, position: 3.2 }, { keys: ['2026-11-01', 'q', 'DESKTOP'], clicks: 0, impressions: 7, position: 6 }]);
  assert.equal(r.length, 1); assert.equal(r[0].position, 3.8); assert.equal(r[0].page, '/a'); assert.equal(r[0].impressions, 32);
  assert.equal(r[0].mobile, 3.2); assert.equal(r[0].desktop, 6);
  // without query rows: the best page position (the old rule averaged to 13)
  assert.equal(dailyRanks(pageRows)[0].position, 4);
});
test('7-day average vs the week before; positive change = moved up', () => {
  const pts = [];
  for (let d = 1; d <= 14; d++) pts.push({ date: `2026-11-${String(d).padStart(2, '0')}`, position: d <= 7 ? 15 : 8, clicks: 1, impressions: 10, page: '/p' });
  const s = summarise(pts, '2026-11-14');
  assert.equal(s.current, 8); assert.equal(s.previous, 15); assert.equal(s.change, 7); assert.equal(s.best, 8);
  assert.equal(bucketOf(8), 'top10'); assert.equal(bucketOf(15), 'striking'); assert.equal(bucketOf(null), 'none');
  assert.equal(isBigDrop({ previous: 6, current: 12 }), true); assert.equal(isBigDrop({ previous: 30, current: 50 }), false); assert.equal(isBigDrop({ previous: 8, current: 9 }), false);
  assert.equal(s.prevImpressions, 70); assert.equal(s.impressions, 70);
});
test('rank alerts need real impressions; a page-1 keyword that stops showing is a drop', () => {
  assert.equal(isBigDrop({ previous: 6, current: 14, impressions: 5, prevImpressions: 40 }), false); // 5 impressions: chance
  assert.equal(isBigDrop({ previous: 6, current: 14, impressions: 40, prevImpressions: 8 }), false);
  assert.equal(isBigDrop({ previous: 6, current: 14, impressions: 40, prevImpressions: 40 }), true);
  assert.equal(isBigDrop({ previous: 4, current: null, impressions: 0, prevImpressions: 60 }), true);
  assert.equal(isBigDrop({ previous: 4, current: null, impressions: 0, prevImpressions: 3 }), false);
  assert.equal(isBigDrop({ previous: 15, current: null, impressions: 0, prevImpressions: 60 }), false);
});
test('internal links: targets rank 4–30, anchors already on the source page, never linked twice', () => {
  const rows = [
    { query: 'custom water bottles', page: 'https://x.com/custom/', impressions: 300, clicks: 3, position: 9 },
    { query: 'water', page: 'https://x.com/custom/', impressions: 900, clicks: 3, position: 9 },
    { query: 'acme water', page: 'https://x.com/', impressions: 900, clicks: 90, position: 1 },
  ];
  const t = linkTargets(rows, 'Acme');
  assert.equal(t.length, 1); assert.deepEqual(t[0].anchors, ['custom water bottles']);
  const ideas = ideasForSource({ url: 'https://x.com/blog/a', paras: ['We make Custom  Water Bottles for events.'], links: [] }, t);
  assert.equal(ideas.length, 1); assert.match(ideas[0].snippet, /Custom Water Bottles/);
  assert.equal(ideasForSource({ url: 'https://x.com/blog/a', paras: ['custom water bottles'], links: ['https://www.x.com/custom'] }, t).length, 0);
  assert.equal(samePage('https://www.x.com/custom/', 'http://x.com/custom'), true);
});
test('a link is added inside plain text only, never inside an existing link', () => {
  assert.equal(linkPhrase('<p>See <a href="/x">custom water bottles</a> and custom water bottles here.</p>', 'custom water bottles', '/c'), '<p>See <a href="/x">custom water bottles</a> and <a href="/c">custom water bottles</a> here.</p>');
  assert.equal(linkPhrase('<p>Nothing here</p>', 'custom water', '/c'), null);
  assert.equal(linkPhrase('<p>uncustom water</p>', 'custom water', '/c'), null);
  const b = pageBody('<header><a href="/menu">m</a></header><main><p>We sell <b>good</b> water in <a href="/box">boxes</a>.</p></main>');
  assert.deepEqual(b.paras, ['We sell <b>good</b> water in <a href="/box">boxes</a>.']); assert.deepEqual(b.links, ['/box'], 'menu links are on every page, so they do not count');
});
test('product pages are found and their search listings checked', () => {
  assert.deepEqual(productUrls(['https://s.com/products/a-b?variant=1', 'https://s.com/collections/x/products/a-b', 'https://w.com/product/kit', 'https://w.com/blog/x']), ['https://s.com/products/a-b', 'https://w.com/product/kit/']);
  const p = readProduct('u', '<head><title>Rose Soap</title></head><body><header><img src="/logo.png"></header><h1>Rose <span>Soap</span></h1><img src="https://cdn/rose_400x.jpg"><img src="https://cdn/rose.jpg" alt="x"><img src="/i/back.jpg"></body>');
  assert.equal(p.h1, 'Rose Soap'); assert.equal(p.images.length, 2); assert.equal(p.images[0].alt, 'x'); // the same photo in another size has it
  const issues = productIssues(p, [p, { ...p, url: 'v' }]);
  assert.ok(issues.includes('Title very short')); assert.ok(issues.includes('No meta description')); assert.ok(issues.includes('Same title as another product')); assert.ok(issues.includes('1 image without alt text'));
});

import { altFromFilename, imagesWithoutAlt, altWithoutAi, humanAlt, cleanAlt, stuffedAlt, visionReady } from '../lib/alt-text.ts';
import { shouldAutoUndo, parseAutopilot, modeName } from '../lib/seo-autopilot-policy.ts';
test('alt text from meaningful file names; camera numbers, hashes and stock ids are rejected', () => {
  assert.equal(altFromFilename('https://x.com/wp-content/uploads/2025/01/gable-top-carton-500ml-300x200.jpg'), 'Gable top carton 500ml');
  assert.equal(altFromFilename('/files/Rose_Bath_Soap_400x.webp?v=12'), 'Rose bath soap');
  assert.equal(altFromFilename('https://x.com/IMG_20240512_123456.jpg'), null);
  assert.equal(altFromFilename('https://x.com/DSC0042.png'), null);
  assert.equal(altFromFilename('https://x.com/WhatsApp-Image-2024-05-01-at-10.32.11-AM.jpeg'), null);
  assert.equal(altFromFilename('https://x.com/a8f3c9d2e1b4.jpg'), null);
  assert.equal(altFromFilename('https://x.com/pexels-photo-1234567.jpeg'), null);
  assert.equal(altFromFilename('https://x.com/laptopScreenReplacement.png'), 'Laptop screen replacement');
});
test('images without alt keep their clues: caption first, then title, then file name; never the heading', () => {
  const html = '<h2>Our cartons</h2><figure><img src="/u/IMG_1.jpg"><figcaption>Branded 500 ml carton</figcaption></figure><img src="/u/x.jpg" alt="ok"><img src="/u/oil-carton-1l.jpg"><img src="/u/DSC9.jpg">';
  const imgs = imagesWithoutAlt(html, 'https://s.com/p');
  assert.equal(imgs.length, 3); assert.equal(imgs[0].heading, 'Our cartons');
  assert.equal(altWithoutAi(imgs[0]), 'Branded 500 ml carton');
  assert.equal(altWithoutAi(imgs[1]), 'Oil carton 1l');
  assert.equal(altWithoutAi(imgs[2]), null);
  // A camera-numbered image gets no text guess: it needs a model that sees it, or a person.
  assert.equal(humanAlt(imgs[2]), null);
});
test('a title attribute that is just the file name is not a description', () => {
  const base = { src: 'https://s.com/u/a.jpg', caption: '', heading: '', near: '' };
  assert.equal(humanAlt({ ...base, title: 'gable-top-carton-500ml' }), null);
  assert.deepEqual(humanAlt({ ...base, title: 'Filling line at our Pune plant' }), { alt: 'Filling line at our Pune plant', how: 'from its title' });
  assert.deepEqual(humanAlt({ ...base, title: 'x', caption: 'Branded 500 ml carton' }), { alt: 'Branded 500 ml carton', how: 'from its caption' });
});
test('AI alt text is tidied; keyword lists are refused; decorative stays empty', () => {
  assert.equal(cleanAlt('"Image of a white 500 ml gable top carton on a wooden table"'), 'A white 500 ml gable top carton on a wooden table');
  assert.equal(cleanAlt(''), '');
  assert.equal(cleanAlt('  '), '');
  assert.equal(cleanAlt('carton, gable top carton, carton supplier, carton manufacturer India'), null);
  assert.equal(cleanAlt('Carton carton cartons carton box'), null);
  assert.ok(stuffedAlt('water carton, water carton price, water carton supplier, best water carton'));
  assert.ok(!stuffedAlt('Two 1 litre water cartons with blue caps on a shelf'));
  const long = cleanAlt(Array.from({ length: 40 }, (_, i) => `word${i}`).join(' '));
  assert.ok(long.length <= 125 && !long.endsWith(' '));
});
test('only common image types up to 4 MB are sent to a vision model', () => {
  assert.ok(visionReady('image/jpeg', 200000)); assert.ok(visionReady('image/webp; charset=binary', 10));
  assert.ok(!visionReady('image/svg+xml', 2000)); assert.ok(!visionReady('image/png', 5_000_000)); assert.ok(!visionReady('text/html', 100));
});
test('automatic go-live is undone only on a real drop', () => {
  assert.equal(shouldAutoUndo({ clicks: 100 }, { clicks: 69 }), true);
  assert.equal(shouldAutoUndo({ clicks: 100 }, { clicks: 75 }), false);
  assert.equal(shouldAutoUndo({ clicks: 10 }, { clicks: 0 }), false);
  assert.equal(shouldAutoUndo({ clicks: 40 }, { clicks: 0 }), false); // under 50 clicks: too small to judge
  assert.equal(shouldAutoUndo({ clicks: 60 }, { clicks: 40 }), false); // 33% down but within chance
  assert.equal(modeName(parseAutopilot('{"modes":{"links":{"approve":true}}}').modes.links), 'approve');
});

import { isWordpressPart } from '../lib/website-type.ts';
test('hybrid sites: exact addresses from a WordPress sitemap route to WordPress; others stay custom', () => {
  const parts = ['/blog/', '=https://gabletoppak.com/how-gable-top-cartons-are-made/', 'https://gabletoppak.com/post-sitemap.xml'];
  assert.equal(isWordpressPart('https://www.gabletoppak.com/how-gable-top-cartons-are-made', parts), true);
  assert.equal(isWordpressPart('https://gabletoppak.com/blog/x/', parts), true);
  assert.equal(isWordpressPart('https://gabletoppak.com/services/', parts), false);
  assert.equal(isWordpressPart('https://gabletoppak.com/post-sitemap.xml', ['https://gabletoppak.com/post-sitemap.xml']), false);
});

import { themeImages, extract } from '../lib/tech-rules.ts';
test('auto-undo allows for a site-wide quiet week', () => {
  assert.equal(shouldAutoUndo({ clicks: 100 }, { clicks: 60 }, { before: 1000, after: 600 }), false); // whole site fell 40%
  assert.equal(shouldAutoUndo({ clicks: 100 }, { clicks: 60 }, { before: 1000, after: 1000 }), true);
});
test('images missing alt on many pages are theme images, reported once', () => {
  const e = extract('<img src="https://s.com/wp-content/uploads/logo-300x100.png"><img src="/a.jpg" alt="ok"><img src="/own.jpg">');
  assert.deepEqual(e.noAltSrcs.sort(), ['/own.jpg', '/wp-content/uploads/logo.png']);
  const pages = Array.from({ length: 10 }, (_, i) => ({ url: `/p${i}`, noAlt: ['/logo.png', ...(i < 2 ? ['/own.jpg'] : [])] }));
  assert.deepEqual([...themeImages(pages)], ['/logo.png']);
});
