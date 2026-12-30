// Internal link rules, checked on a small made-up site with forwarded, removed and hidden pages.
import test from "node:test";
import assert from "node:assert/strict";
import { byTarget, findLinks, findWords, linkPhrase, pageBody, ideasForSource, samePage } from "../lib/internal-links-math.ts";

const S = "https://shop.test";
const page = (main, head = "") => ({ status: 200, html: `<html><head>${head}</head><body><header><nav><a href="/boxed-aqua/">Boxed Aqua</a></nav></header><main>${main}</main><footer><a href="/boxed-aqua/">Boxed Aqua</a></footer></body></html>` });
const p = (t) => `<p>${t}</p>`;
const FORWARDS = { "/old-article/": "/water-box-guide/", "/older-article/": "/water-box-guide/", "/oldest-article/": "/water-box-guide/", "/old-paper/": "/paper-water-guide/", "/spam/": "/", "/away/": "https://other.test/page/", "/old-boxed/": "/boxed-aqua/" };
const PAGES = {
  "/": page(p("Welcome to our shop, where every order ships in two days.")),
  "/water-box-guide/": page(`<h1>Boxed water guide</h1><h2>Why boxed water</h2>${p("A water box keeps well. Boxed water is easy to stack in a small kitchen.")}`),
  "/boxed-aqua/": page(`<h1>Boxed Aqua</h1>${p("Our boxed water comes in cartons. Read about paper water in our guide for buyers.")}`),
  "/paper-water-guide/": page(`<h1>Paper water</h1>${p("People search for paper water and mean many different things.")}`),
  "/paper-bottles-guide/": page(`<h2>Paper water</h2><table><tr><th>Paper water</th><td>boxed water</td></tr></table>${p("Most paper water bottles have a thin lining inside them.")}${p("A paper water box is another thing altogether for shoppers.")}<div class="product-card"><h3>Boxed Aqua</h3><p>Our boxed water in a one litre carton for home</p><a href="/boxed-aqua/">View product</a></div><div><h3>Paper water</h3><p>What paper water is and why people buy it in shops</p><a href="/paper-water-guide/">Read more</a></div>`),
  "/linked-already/": page(p('We like <a href="/old-boxed/">boxed water</a> a lot. Boxed water is good for travel and events.')),
  "/hidden/": page(p("This hidden page sells steel flasks to anyone who asks."), '<meta name="robots" content="noindex, follow">'),
  "/tag-forward/": { status: 200, html: '<meta http-equiv="refresh" content="0; url=/paper-water-guide/">' },
  "/flask-story/": page(p("We tried steel flasks for a month and gift hampers for a week.")),
};
const read = async (url) => {
  const u = new URL(url), to = FORWARDS[u.pathname];
  if (to?.startsWith("http")) return { url: to, ...page(p("Another website with its own words about boxed water.")) };
  const at = to ?? u.pathname;
  return PAGES[at] ? { url: S + at, ...PAGES[at] } : { url, status: 404, html: "" };
};
const row = (query, path, impressions = 100, position = 9) => ({ query, page: S + path, impressions, clicks: 1, position });
const owner = (phrase, path, main = true, sells = false) => ({ phrase, page: S + path, main, by: "map", sells });
const owners = [owner("boxed water", "/boxed-aqua/", true, true), owner("water box", "/water-box-guide/"), owner("paper water", "/old-paper/"), owner("steel flasks", "/hidden/", true, true), owner("gift hampers", "/removed-page/", true, true)];
const rows = [row("boxed water", "/old-article/", 900), row("water box", "/older-article/", 800), row("paper water", "/paper-bottles-guide/", 700), row("water lining", "/oldest-article/"), row("gift hampers", "/flask-story/", 500), row("x y", "/spam/"), row("x y z", "/away/"), row("paper bottles", "/tag-forward/")];
const scan = (over = {}) => findLinks({ site: S, brand: "Shop", rows, pages: ["/paper-bottles-guide/", "/linked-already/", "/flask-story/", "/boxed-aqua/"].map((x) => S + x), owners, read, ...over });

test("a site with forwarded pages: no idea starts from or points to a forwarded, removed or hidden address", async () => {
  const r = await scan();
  assert.ok(r.items.length > 0);
  const bad = [...Object.keys(FORWARDS), "/tag-forward/", "/hidden/", "/removed-page/"];
  for (const i of r.items) for (const b of bad) { assert.ok(!samePage(i.source, S + b), `source ${b}`); assert.ok(!samePage(i.target, S + b), `target ${b}`); }
  assert.ok(r.items.some((i) => samePage(i.target, S + "/paper-water-guide/")), "a forwarded target is replaced by its final page");
  assert.equal(r.forwarded, 5); assert.equal(r.gone, 3);
});
test("old addresses that forward to one article are read as one page", async () => {
  const r = await scan();
  assert.equal(r.items.filter((i) => samePage(i.source, S + "/water-box-guide/")).length, 1);
  assert.equal(new Set(r.items.map((i) => i.id)).size, r.items.length);
});
test("an article that names a sales page's keyword gets the first idea, with the reason, even when the menu links there", async () => {
  const [first] = (await scan()).items;
  assert.equal(first.source, S + "/water-box-guide/"); assert.equal(first.target, S + "/boxed-aqua/");
  assert.equal(first.anchor, "Boxed water"); assert.equal(first.sells, true);
  assert.equal(first.why, "Main page for this keyword in your keyword map");
  assert.equal(first.snippet.slice(first.at, first.at + first.anchor.length), "Boxed water");
  assert.match(first.snippet, /easy to stack/, "the sentence is from the paragraph, not the heading");
});
test("the keyword map beats Search Console, and a mapped phrase whose page is gone is not linked elsewhere", async () => {
  const items = (await scan()).items;
  for (const i of items.filter((x) => /^paper water$/i.test(x.anchor))) assert.ok(samePage(i.target, S + "/paper-water-guide/"));
  assert.ok(!items.some((i) => /gift hampers|steel flasks/i.test(i.anchor)));
});
test("headings, tables, product cards, previews, parts of longer names and links already there give no idea", async () => {
  const items = (await scan()).items;
  assert.deepEqual(items.filter((i) => samePage(i.source, S + "/paper-bottles-guide/")), []);
  assert.ok(!items.some((i) => samePage(i.source, S + "/linked-already/")), "the page links there through an old address");
});
test("a page's own main keyword is never linked away from it", () => {
  const target = { page: S + "/b/", anchors: ["paper water bottles"], position: 8, impressions: 50, score: 1, by: "google" };
  const src = { url: S + "/a/", paras: ["We compare paper water bottles for you."], links: [] };
  assert.equal(ideasForSource(src, [target]).length, 1);
  assert.equal(ideasForSource({ ...src, own: "paper water bottle" }, [target]).length, 0);
});
test("without a keyword map the target comes from Search Console and says so", async () => {
  const items = (await scan({ owners: [], rows: [row("boxed water", "/old-boxed/", 900), row("water box", "/old-article/", 50)] })).items;
  assert.equal(items[0].target, S + "/boxed-aqua/"); assert.equal(items[0].by, "google"); assert.match(items[0].why, /Google shows this page for it \(position 9\)/);
});
test("whole phrases only", () => {
  const ok = (t, ph = "paper water") => linkPhrase(t, ph, "/x") !== null;
  for (const t of ["We sell paper water.", "Paper water is new", "Try paper water, or tea", "paper water and juice", "paper&nbsp;water in cartons", "<p>paper water</p><p>bottles</p>", "paper water packed in India"]) assert.ok(ok(t), t);
  for (const t of ["paper water bottles", "paper water box", "paper water <b>bottles</b>", "paper water <a href='/y'>bottles</a>", "paper water-box", "non-paper water", "paper water’s price", "paper</p><p>water", "<h2>Paper water</h2>", "<li>paper water</li>", "<table><tr><td>paper water</td></tr></table>"]) assert.ok(!ok(t), t);
});
test("only the place that was shown is linked, and entities stay as written", () => {
  const html = "<p>Tea &amp; paper water is one thing.</p><p>Later, paper water is another.</p>";
  assert.equal(linkPhrase(html, "paper water", "/x", "Later, paper water is another."), '<p>Tea &amp; paper water is one thing.</p><p>Later, <a href="/x">paper water</a> is another.</p>');
  assert.equal(linkPhrase(html, "paper water", "/x", "Tea & paper water is one thing."), '<p>Tea &amp; <a href="/x">paper water</a> is one thing.</p><p>Later, paper water is another.</p>');
  assert.equal(linkPhrase(html, "paper water", "/x", "A sentence that was changed since."), null);
});
test("a long article inside a card, or with a call to action, is still read", () => {
  const long = p("This is a normal paragraph with quite a few words in it, enough to read as real text.").repeat(6);
  assert.equal(pageBody(`<body><div class="card"><h1>Guide</h1>${long}<a href="/shop">Shop now</a></div></body>`).paras.length, 6);
  assert.equal(pageBody(`<body><div class="grid"><div class="post-card"><h3>A</h3><p>A short line about a post we wrote</p></div></div>${long}</body>`).paras.length, 6);
});

const sale = { page: S + "/boxed-aqua/", anchors: ["drinking water", "paper water bottles"], position: 8, impressions: 50, score: 1, by: "map", sells: true };
test("sentences about bans, warnings or another brand's product never link to a sales page", async () => {
  const { brandFinder } = await import("../lib/link-topic.ts"), brands = brandFinder(["Kevala Niru"], ["boxed aqua", "pet bottle"], ["Not A Pet Bottle"]);
  const n = (para, over = {}) => ideasForSource({ url: S + "/a/", paras: [para], links: [], ...over }, [sale], [], 3, brands).length;
  assert.equal(n("Packaged drinking water in PET bottles is banned in Sikkim."), 0);
  assert.equal(n("The new label warns that drinking water can hold microplastics."), 0);
  assert.equal(n("NotAPetBottle sells paper water bottles in three sizes."), 0);
  assert.equal(n("Not A Pet Bottle has drinking water in three sizes."), 0);
  assert.equal(n("Bisleri's drinking water comes in many sizes."), 0);
  assert.equal(n("Their paper water bottles come in three sizes.", { about: brands.ofPage(S + "/notapetbottle-review/", "A review") }), 0);
  for (const ok of ["This is not a PET bottle, but paper water bottles are easy to carry.", "Kevala Niru sells drinking water in cartons.", "India's drinking water is often sold in plastic.", "Boxed Aqua is drinking water in a carton."]) assert.equal(n(ok), 1, ok);
  assert.equal(n("PET bottles are banned there. We bring drinking water in cartons."), 1, "only the sentence itself counts");
  assert.equal(ideasForSource({ url: S + "/a/", paras: ["Packaged drinking water is banned."], links: [] }, [{ ...sale, sells: false }]).length, 1, "a link to an article is fine");
});
test("only the sentence with the words is quoted, without joined blocks", () => {
  const [i] = ideasForSource({ url: S + "/a/", paras: ["Ours come in a pack. How long does drinking water last? Ours keeps for nine months."], links: [] }, [sale]);
  assert.equal(i.snippet, "How long does drinking water last?"); assert.equal(i.snippet.slice(i.at, i.at + 14), "drinking water");
});
test("ideas from articles come first and repeats are grouped by target", async () => {
  const items = (await scan({ pages: ["/boxed-aqua/", "/paper-bottle-distributor-in-delhi-and-the-nearby-cities/", "/flask-story/"].map((x) => S + x), read: async (u) => (u.includes("distributor") ? { url: u, ...page(p("Our boxed water is in shops across the city every week.")) } : read(u)) })).items;
  assert.ok(items.some((i) => i.source.includes("distributor")));
  assert.ok(items.every((i, n) => n === 0 || Number(!!items[n - 1].article) >= Number(!!i.article)));
  assert.ok(items.filter((i) => i.source.includes("distributor")).every((i) => !i.article));
  const g = byTarget(items); assert.equal(new Set(g.map((x) => x.target)).size, g.length); assert.equal(g.flatMap((x) => x.items).length, items.length);
});
test("words a person chooses may be part of a longer name, but must be in a paragraph", () => {
  const paras = ["Each water box bottle is easy to pack."];
  assert.equal(findWords(paras, "Water Box").anchor, "water box"); assert.equal(findWords(paras, "water box bottle").at, 5);
  assert.equal(findWords(paras, "water box bottles").closest, "water box bottle"); assert.equal(findWords(paras, "water box flask").closest, "water box"); assert.equal(findWords(paras, "steel flask").closest, null);
  assert.match(linkPhrase(paras[0], "water box", "/x", undefined, true), /<a href="\/x">water box<\/a> bottle/);
});
