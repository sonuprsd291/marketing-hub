import test from 'node:test';
import assert from 'node:assert/strict';
import { plural, count, plainText } from '../lib/format.ts';
import { prettyDate } from '../lib/dates.ts';
import { selectedRange, DEFAULT_DAYS } from '../lib/date-range.ts';
import { settingsTab } from '../lib/settings-navigation.ts';

test('counts read naturally for one and many', () => {
  assert.equal(count(1, 'client'), '1 client');
  assert.equal(count(3, 'client'), '3 clients');
  assert.equal(plural(2, 'reply', 'replies'), 'replies');
});
test('Google Business drafts copy as plain text', () => {
  assert.equal(plainText('## Post 1\n**Post 1: What\'s New** we *launched* a [site](https://a.com)\n- one'), "Post 1\nPost 1: What's New we launched a site (https://a.com)\n• one");
});
test('date-only values show no made-up midnight time', () => {
  assert.equal(prettyDate('2026-11-25'), '25 Nov 2026');
  assert.match(prettyDate(new Date('2026-11-25T10:15:00')), /^25 Nov 2026, \d\d:\d\d$/);
});
test('every page opens on the same default period', () => {
  assert.equal(DEFAULT_DAYS, 30);
  assert.equal(selectedRange({}).days, 30);
  assert.equal(selectedRange({ range: '7' }).days, 7);
});
test('old Connected accounts links open the merged Connections tab', () => {
  assert.equal(settingsTab('accounts', true), 'connections');
});
