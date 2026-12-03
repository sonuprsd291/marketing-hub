import test from 'node:test';
import assert from 'node:assert/strict';
import { outlinePage, queryCoverage, pageFindings, pageScore, mentions } from '../lib/page-analysis-rules.ts';

const html = `<html><head><title>Gable Top Cartons | Brand</title><meta name="description" content="Gable top cartons for milk and juice."><script type="application/ld+json">{"@type":"Organization"}</script></head>
<body><header><nav><a href="/menu">Menu</a></nav></header><main><h1>Gable top cartons</h1><p>We make gable top cartons for dairy and juice brands in India.</p>
<h2>Sizes</h2><p>From 200 ml to 2 litre packs.</p><a href="/products">Products</a><a href="https://other.example/x">Ext</a><img src="a.jpg"><img src="b.jpg" alt="carton"></main><footer>Footer text</footer></body></html>`;

test('outline reads main content only, links, images and schema', () => {
  const o = outlinePage(html, 'https://brand.example/');
  assert.equal(o.title, 'Gable Top Cartons | Brand');
  assert.deepEqual(o.h1, ['Gable top cartons']);
  assert.equal(o.headings.length, 2);
  assert.equal(o.internalLinks, 1);
  assert.equal(o.externalLinks, 1);
  assert.equal(o.imagesNoAlt, 1);
  assert.deepEqual(o.schemaTypes, ['Organization']);
  assert.ok(!o.text.includes('Footer text') && !o.text.includes('Menu'));
});

test('query coverage marks covered, mentioned and missing searches', () => {
  const o = outlinePage(html, 'https://brand.example/');
  const c = queryCoverage(o, [{ query: 'gable top cartons', clicks: 5, impressions: 100, position: 2 }, { query: 'juice brands', clicks: 0, impressions: 20, position: 9 }, { query: 'gable top container market', clicks: 0, impressions: 162, position: 15.9 }]);
  assert.deepEqual(c.map((x) => x.status), ['strong', 'partial', 'missing']);
  assert.ok(mentions('Gable top carton sizes', 'gable top cartons'));
});

test('findings name the fix, put serious issues first and lower the score', () => {
  const o = outlinePage(html, 'https://brand.example/');
  const c = queryCoverage(o, [{ query: 'gable top container market', clicks: 0, impressions: 162, position: 15.9 }, { query: 'what is a gable top carton', clicks: 0, impressions: 30, position: 12 }]);
  const f = pageFindings(o, c, 'home');
  assert.ok(f.every((x) => x.fix));
  assert.ok(f.some((x) => x.text.includes('gable top container market')));
  assert.ok(f.some((x) => x.text.includes('no FAQ')));
  assert.ok(f.some((x) => x.area === 'links'));
  assert.equal(f[0].severity, 'high');
  assert.ok(pageScore(f) < 100 && pageScore([]) === 100);
});

test('noindex and missing title are high severity', () => {
  const o = outlinePage('<html><head><meta name="robots" content="noindex"></head><body><main><p>x</p></main></body></html>', 'https://brand.example/a');
  const f = pageFindings(o, []);
  assert.ok(f.filter((x) => x.severity === 'high').length >= 2);
});
