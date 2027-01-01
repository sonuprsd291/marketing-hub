import test from 'node:test';
import assert from 'node:assert/strict';
import { scorePosts, formatStats, bestSlots, whatWorksText, hookOf } from '../lib/social-insights-math.ts';
import { parseIcs, upcomingDays, risingQueries, parseRss } from '../lib/social-trends-math.ts';
import { cleanScores, ideaScore, pickDate } from '../lib/social-ideas-math.ts';

const post = (format, views, at, extra = {}) => ({ platform: 'instagram', format, caption: `Hook for ${format} ${views}\nbody`, permalink: null, postedAt: new Date(at), views, reach: views / 2, likes: 10, comments: 1, shares: 2, saves: 3, ...extra });

test('what works: compares posts with the usual result', () => {
  const posts = [post('reel', 4000, '2026-11-02T13:30:00Z'), post('image', 1000, '2026-11-03T13:30:00Z'), post('image', 1000, '2026-11-04T13:30:00Z'), post('carousel', 2000, '2026-11-05T13:30:00Z'), post('reel', 3000, '2026-11-09T13:30:00Z')];
  const s = scorePosts(posts);
  assert.equal(s.find((p) => p.views === 4000).times, 2);
  assert.equal(formatStats(posts)[0].format, 'reel');
  assert.match(whatWorksText(posts), /instagram reel, 2× usual \(4000 views, 3 saves, 2 shares\): /);
  const figures = (extra) => /2× usual \((.*?)\)/.exec(whatWorksText([post('reel', 4000, '2026-11-02T13:30:00Z', extra), ...posts.slice(1)]))[1];
  assert.equal(figures({ saves: null }), '4000 views, 2 shares', 'Meta gave no figure for saves: not a post nobody saved');
  assert.equal(figures({ saves: null, shares: null }), '4000 views');
  assert.equal(figures({ saves: 0, shares: 0 }), '4000 views, 0 saves, 0 shares', 'a real 0');
  assert.equal(hookOf('First line.\nSecond'), 'First line.');
  const many = Array.from({ length: 9 }, (_, i) => post('image', i < 3 ? 3000 : 1000, `2026-11-${String(2 + (i % 3) * 7).padStart(2, '0')}T${i < 3 ? '13' : '04'}:30:00Z`));
  assert.ok(bestSlots(many).hours.length >= 1);
});

test('festivals: ics parsing, fixed days, no duplicates', () => {
  const ics = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20261208\r\nSUMMARY:Test Festival\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20261225\r\nSUMMARY:Christmas\r\nEND:VEVENT\r\nEND:VCALENDAR';
  const days = upcomingDays(parseIcs(ics), new Date('2026-12-01T00:00:00Z'), 45);
  assert.deepEqual(days.filter((d) => d.date === '2026-12-25').length, 1);
  assert.ok(days.some((d) => d.name === 'Test Festival'));
  assert.ok(days.some((d) => d.name === 'Republic Day' && d.date === '2027-01-26') === false, 'outside 45 days');
  assert.ok(days.some((d) => d.date === '2026-12-31'));
});

test('searches and news', () => {
  const r = risingQueries([{ query: 'alkaline water', clicks: 20, prevClicks: 5, impressions: 500 }, { query: 'how much water to drink', clicks: 2, prevClicks: 2, impressions: 900 }, { query: 'flat', clicks: 10, prevClicks: 10, impressions: 100 }]);
  assert.deepEqual(r.rising.map((q) => q.query), ['alkaline water']);
  assert.deepEqual(r.questions.map((q) => q.query), ['how much water to drink']);
  const items = parseRss('<rss><item><title><![CDATA[Water prices rise - The Hindu]]></title><source url="x">The Hindu</source></item></rss>');
  assert.deepEqual(items, [{ title: 'Water prices rise', source: 'The Hindu' }]);
});

test('nothing is rising when Google has nothing for the period before', () => {
  const rising = (rows) => risingQueries(rows).rising.map((q) => q.query), now = [{ query: 'a', clicks: 20, prevClicks: 0, impressions: 500 }, { query: 'b', clicks: 9, prevClicks: 0, impressions: 90 }];
  assert.deepEqual(rising(now), []);
  assert.deepEqual(rising([...now, { query: 'c', clicks: 1, prevClicks: 0, prevPosition: 8, impressions: 50 }]), ['a', 'b'], 'another search was shown before, so 0 clicks is a real 0');
  assert.deepEqual(rising([...now, { query: 'c', clicks: 1, prevClicks: 3, impressions: 50 }]), ['a', 'b']);
});

test('idea scoring and dates', () => {
  assert.equal(ideaScore(cleanScores({ relevance: 5, trend: 5, hook: 5, shareability: 5, proof: 5, effort: 1 })), 100);
  assert.equal(ideaScore(cleanScores({ relevance: 5, trend: 5, hook: 5, shareability: 5, proof: 5, effort: 5 })), 80);
  assert.deepEqual(cleanScores({ relevance: 9, trend: 0 }).relevance, 5);
  assert.equal(pickDate('2026-12-10', '2026-12-01', new Set()), '2026-12-10');
  assert.equal(pickDate('2026-12-10', '2026-12-01', new Set(['2026-12-10'])), '2026-12-11');
  assert.equal(pickDate('2025-01-01', '2026-12-01', new Set(['2026-12-02'])), '2026-12-03');
});
