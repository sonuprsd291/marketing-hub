import test from 'node:test';
import assert from 'node:assert/strict';
import { shoppingTitle, titleChanges, missingSearches, productFindings, averageCostPerSale, growthScore, linkedOrder, lastSent, draftMessage, openFindings, approvedTitles, filterCounts, isUnread, sumViews, FILTERS, hasPromo, isShouting } from '../lib/product-growth-math.ts';
import { parseLimits, weeklyCap, DEFAULT_LIMITS } from '../lib/paid-limits.ts';

const offer = (o = {}) => ({ offerId: 'a1', language: 'en', feedLabel: 'IN', dataSource: 'accounts/1/dataSources/2', title: 'Acme Whey Isolate 1kg', description: 'x'.repeat(200), link: 'https://s.in/products/whey', brand: 'Acme', color: '', size: '', material: '', gtin: true, image: '', status: 'ELIGIBLE', issues: [], clicks: 5, impressions: 100, ads: null, ...o });
const seo = (o = {}) => ({ issues: [], impressions: 100, clicks: 5, position: 4, queries: [], ...o });
const texts = (f) => f.map((x) => x.text).join(' | ');

test('shopping title uses only store facts and typed words', () => {
  assert.equal(shoppingTitle(offer({ title: 'Whey  Isolate 1kg', color: 'Chocolate' })), 'Acme Whey Isolate 1kg - Chocolate');
  assert.equal(shoppingTitle(offer({ title: 'Whey Isolate' }), 'Protein Powder'), 'Acme Whey Isolate - Protein Powder');
  assert.equal(shoppingTitle(offer()), 'Acme Whey Isolate 1kg');
});
test('offer text and capitals are cleaned, sizes and pack counts stay', () => {
  assert.equal(shoppingTitle(offer({ title: 'ACME COTTON SHIRT XL - Free Shipping!' })), 'Acme Cotton Shirt XL');
  assert.equal(shoppingTitle(offer({ title: 'Acme Soap Pack of 3 (20% off)' })), 'Acme Soap Pack of 3');
  assert.equal(shoppingTitle(offer({ title: 'Acme 100% Cotton Shirt' })), 'Acme 100% Cotton Shirt');
  assert.ok(hasPromo('Shirt FREE DELIVERY') && !hasPromo('Gluten free biscuits'));
  assert.ok(isShouting('BLUE COTTON SHIRT') && !isShouting('USB LED lamp') && !isShouting('नीली सूती कमीज़ बड़ी'));
  assert.equal(shoppingTitle(offer({ title: 'Free Shipping', brand: '' })), 'Free Shipping');
});
test('titles never pass 150 characters and are never cut', () => {
  const long = `Acme ${'word '.repeat(28)}`.trim();
  assert.equal(shoppingTitle(offer({ title: long, color: 'Midnight Blue' })), long);
});
test('only items that change are drafted, each with its own size', () => {
  const x = titleChanges([offer(), offer({ offerId: 'b', title: 'Whey', size: '1kg' }), offer({ offerId: 'c', title: 'Whey', size: '2kg' })]);
  assert.deepEqual(x.map((i) => [i.offerId, i.after]), [['b', 'Acme Whey - 1kg'], ['c', 'Acme Whey - 2kg']]);
});
test('missing searches ignore filler and plurals', () => {
  assert.deepEqual(missingSearches('Acme Cotton Shirt', ['buy cotton shirts online', 'linen shirt', 'acme shirt price']), ['linen shirt']);
});
test('ad spend without sales is judged against the shop average', () => {
  const ads = (spend, clicks, conversions) => ({ spend, clicks, conversions, value: 0 });
  assert.equal(averageCostPerSale([offer({ ads: ads(900, 90, 3) }), offer({ ads: ads(100, 10, 1) })]), 250);
  assert.match(texts(productFindings([offer({ ads: ads(400, 9, 0) })], null, 250)), /no sales in 30 days/);
  assert.doesNotMatch(texts(productFindings([offer({ ads: ads(300, 60, 0) })], null, 250)), /no sales/);
  assert.match(texts(productFindings([offer({ ads: ads(300, 60, 0) })], null, null)), /no sales/);
});
test('shopping and SEO inform each other', () => {
  const sells = offer({ ads: { spend: 100, clicks: 20, conversions: 4, value: 900 } });
  assert.match(texts(productFindings([sells], seo({ position: 18 }), 25)), /Sells through ads, but sits at position 18/);
  assert.match(texts(productFindings([offer({ impressions: 0 })], seo({ clicks: 50 }), null)), /no views in Shopping/);
  assert.doesNotMatch(texts(productFindings([offer({ clicks: null, impressions: null })], seo({ clicks: 50 }), null)), /no views in Shopping/, "the linked account was not read yet: unknown, not none");
  assert.equal(productFindings([offer()], seo({ issues: ['No meta description'] }), null)[0].fix, 'hub');
});
test('blocked products come first', () => {
  const row = (o, s = null) => { const offers = [offer(o)]; return { offers, seo: s, findings: productFindings(offers, s, null) }; };
  assert.ok(growthScore(row({ status: 'NOT_ELIGIBLE_OR_DISAPPROVED' })) > growthScore(row({ gtin: false })));
  assert.equal(growthScore(row({})), 0);
  assert.equal(growthScore(row({ gtin: false, clicks: null, impressions: null })), growthScore(row({ gtin: false, clicks: 0, impressions: 0 })), "unknown views count for nothing in the order");
});
test('which products are not showing is unknown until the linked account was read, and the rest is counted', () => {
  const row = (o) => { const offers = [offer(o)]; return { offers, findings: productFindings(offers, null, null) }; }, count = (rows) => { const { all, blocked, titles } = filterCounts(rows); return [all, blocked, titles]; };
  const title = { title: 'WHEY ISOLATE 1KG TUB' }, unread = { status: null, clicks: null, impressions: null };
  assert.deepEqual(count([row({ status: 'NOT_ELIGIBLE_OR_DISAPPROVED' }), row(title), row({})]), [2, 1, 1]);
  assert.deepEqual(count([row(title), row({ clicks: 0, impressions: 0 })]), [1, 0, 1], 'read, and every product shows: a real 0');
  assert.deepEqual(count([row({ ...title, ...unread }), row(unread)]), [1, null, 1]);
  assert.deepEqual([isUnread([row(unread)]), isUnread([row({ clicks: 0 })]), isUnread([])], [true, false, false]);
  const unseen = { clicks: null, impressions: null };
  assert.deepEqual(count([row({ status: 'NOT_ELIGIBLE_OR_DISAPPROVED', ...unseen }), row({ ...title, ...unseen })]), [2, 1, 1], "their clicks are unknown, the status is not");
  assert.deepEqual(count([row(title), row(unread)]), [1, 0, 1], 'Google has no status for one of them yet');
});
test('clicks and views of a product with several items are unknown when one item\'s are', () => {
  assert.deepEqual(sumViews([offer(), offer({ clicks: 2, impressions: 30 })]), { clicks: 7, impressions: 130 });
  assert.deepEqual(sumViews([offer({ clicks: 0, impressions: 0 })]), { clicks: 0, impressions: 0 });
  const unknown = offer({ clicks: null, impressions: null });
  assert.deepEqual([sumViews([offer(), unknown]), sumViews([unknown, offer()])], [null, null]);
  assert.doesNotMatch(texts(productFindings([offer({ clicks: 0, impressions: 0 }), unknown], seo({ clicks: 50 }), null)), /no views in Shopping/);
});
test('linking the Hub feed keeps the existing order and the store feed', () => {
  const hub = 'accounts/1/dataSources/9', other = { supplementalDataSourceName: 'accounts/1/dataSources/5' };
  assert.deepEqual(linkedOrder(undefined, hub), [{ supplementalDataSourceName: hub }, { self: true }]);
  assert.deepEqual(linkedOrder([other, { self: true }], hub), [{ supplementalDataSourceName: hub }, other, { self: true }]);
  assert.equal(linkedOrder([{ supplementalDataSourceName: hub }, { self: true }], hub), null);
});
test('undo returns to the last title the Hub sent, else the store title', () => {
  const live = [{ items: [{ key: 'k', title: 'new', previous: 'old' }] }, { items: [{ key: 'k', title: 'old', previous: null }] }];
  assert.equal(lastSent(live, 'k'), 'new'); assert.equal(lastSent(live, 'z'), null);
});
test('shopping titles always wait for a person and have a weekly cap', () => {
  const l = parseLimits(JSON.stringify({ maxShoppingTitlesPerWeek: 3, modes: { shopping_title: { approve: true, live: true } } }));
  assert.deepEqual(l.modes.shopping_title, { approve: false, live: false });
  assert.equal(weeklyCap(l, 'shopping_title'), 3); assert.equal(weeklyCap(DEFAULT_LIMITS, 'shopping_title'), 50);
});
test('message says when nothing was drafted', () => {
  assert.ok(draftMessage({ products: 1, shopping: 0, seo: 0, notes: [] }).error);
  assert.match(draftMessage({ products: 2, shopping: 1, seo: 3, notes: [] }).ok, /1 Shopping title, 3 page fixes/);
});
test('drafted fixes leave the list, a person\'s jobs stay', () => {
  const row = { findings: [{ area: 'shopping', fix: 'hub', text: 'a' }, { area: 'seo', fix: 'hub', text: 'b' }, { area: 'ads', fix: 'person', text: 'c' }] };
  assert.equal(texts(openFindings(row, { title: true, page: true })), 'c');
  assert.equal(texts(openFindings(row, { title: false, page: true })), 'a | c');
});
test('the title a person typed is what gets approved', () => {
  assert.equal(approvedTitles([offer({ title: 'Whey' })], '  My own  title ')[0].after, 'My own title');
  assert.deepEqual(approvedTitles([offer()], 'Acme Whey Isolate 1kg'), []);
  assert.throws(() => approvedTitles([offer()], '  '), /empty/); assert.throws(() => approvedTitles([offer()], 'x'.repeat(151)), /too long/);
  assert.deepEqual(approvedTitles([offer({ title: 'Whey', size: '1kg' }), offer({ offerId: 'b', title: 'Whey', size: '2kg' })], 'ignored').map((x) => x.after), ['Acme Whey - 1kg', 'Acme Whey - 2kg']);
});
test('filters pick the right products', () => {
  const by = (findings) => FILTERS.filter((f) => f.test({ findings })).map((f) => f.key);
  assert.deepEqual(by(productFindings([offer({ status: 'NOT_ELIGIBLE_OR_DISAPPROVED' })], null, null)), ['all', 'blocked']);
  assert.deepEqual(by(productFindings([offer({ title: 'Whey' })], seo({ issues: ['No meta description'] }), null)), ['all', 'titles', 'pages']);
  assert.deepEqual(by([]), []);
});
