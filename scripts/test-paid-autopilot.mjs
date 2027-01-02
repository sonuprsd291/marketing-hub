import test from 'node:test';
import assert from 'node:assert/strict';
import { pacing, weekChecks, tiredAds, searchTermFindings, bridge } from '../lib/paid-math.ts';

test('budget pacing flags over and under spend only outside ±10%', () => {
  assert.equal(pacing(10000, 30000, 10, 30), null);
  assert.match(pacing(15000, 30000, 10, 30).title, /overspend/);
  assert.match(pacing(5000, 30000, 10, 30).title, /underspend/);
  assert.equal(pacing(5000, 0, 10, 30), null);
});
test('week checks: CPL jump, spend with no leads, CTR drop', () => {
  const f = weekChecks('Meta Ads', { spend: 10000, leads: 10, clicks: 100, impressions: 10000 }, { spend: 10000, leads: 20, clicks: 200, impressions: 10000 });
  assert.deepEqual(f.map((x) => x.type).sort(), ['cpl', 'ctr']);
  assert.equal(weekChecks('X', { spend: 2000, leads: 0, clicks: 10, impressions: 100 }, { spend: 2000, leads: 4, clicks: 10, impressions: 100 })[0].type, 'no_leads');
});
test('tired ads need frequency 3+ and a 25% CTR drop', () => {
  const cur = [{ id: 'a', name: 'A', campaign: 'C', impressions: 5000, clicks: 25, frequency: 3.4, spend: 900 }, { id: 'b', name: 'B', campaign: 'C', impressions: 5000, clicks: 25, frequency: 1.5, spend: 900 }];
  const prev = [{ id: 'a', name: 'A', campaign: 'C', impressions: 5000, clicks: 60, frequency: 2.5, spend: 900 }, { id: 'b', name: 'B', campaign: 'C', impressions: 5000, clicks: 60, frequency: 1.2, spend: 900 }];
  assert.deepEqual(tiredAds(cur, prev).map((x) => x.data.adId), ['a']);
});
test('search terms: negatives for spend without conversions, keywords for converting terms', () => {
  const rows = [
    { term: 'free water', status: 'NONE', clicks: 20, cost: 4000, conversions: 0, campaign: 'S' },
    { term: 'carton water supplier', status: 'NONE', clicks: 30, cost: 2000, conversions: 4, campaign: 'S' },
    { term: 'already excluded', status: 'EXCLUDED', clicks: 20, cost: 5000, conversions: 0, campaign: 'S' },
  ];
  const f = searchTermFindings(rows);
  assert.deepEqual(f.find((x) => x.type === 'negatives').data.terms, ['free water']);
  assert.deepEqual(f.find((x) => x.type === 'keywords').data.terms, ['carton water supplier']);
});
test('SEO bridge: top-3 organic overlap and converting terms with no organic ranking', () => {
  const terms = [{ term: 'gable top carton', status: 'NONE', clicks: 10, cost: 800, conversions: 0, campaign: 'S' }, { term: 'water carton price', status: 'NONE', clicks: 10, cost: 800, conversions: 2, campaign: 'S' }];
  const f = bridge(terms, [{ query: 'gable top carton', position: 2, clicks: 40, impressions: 500 }]);
  assert.deepEqual(f.map((x) => x.type), ['organic_overlap', 'seo_topic']);
  assert.equal(f[1].data.keyword, 'water carton price');
});
