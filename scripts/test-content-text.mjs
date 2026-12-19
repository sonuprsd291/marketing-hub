import test from "node:test";
import assert from "node:assert/strict";
import { contentText, contentPart, templateCounted, element } from "../lib/content-text.ts";
import { extract } from "../lib/tech-rules.ts";
import { outlinePage as outline } from "../lib/page-analysis-rules.ts";

const words = (n, w = "bottle") => Array.from({ length: n }, (_, i) => `${w}${i}`).join(" ");
const shared = `<main class="cta-band"><h2>Request a quote</h2><p>${words(70, "cta")}</p></main>`;
// A theme that uses <main> only for a shared call-to-action band and puts the post in .entry-content.
const post = (body) => `<html><head><title>T</title></head><body>
  <header><h1>Not A Pet Bottle</h1><nav>${words(40, "menu")}</nav></header>
  ${shared}
  <div class="site-content"><div class="entry-content"><h1>Alternatives to plastic water bottles</h1><div class="wp-block-group"><p>${body}</p></div><div><p>more</p></div></div></div>
  <aside>${words(30, "side")}</aside><footer>${words(50, "foot")}</footer></body></html>`;

test("the post body is counted, not a shared <main> template block", () => {
  const a = contentText(post(words(1200))), b = contentText(post(words(900)));
  assert.ok(a.words >= 1200 && a.words < 1210, String(a.words));
  assert.ok(b.words >= 900 && b.words < 910, String(b.words));
  assert.notEqual(a.hash, b.hash);
  assert.equal(extract(post(words(1200))).words, a.words);
});

test("page analysis reads the same block: headings and text come from the post", () => {
  const o = outline(post(words(500)), "https://x.com/post/");
  assert.ok(o.words >= 500, String(o.words));
  assert.ok(o.headings.some((h) => h.text === "Alternatives to plastic water bottles"));
});

test("when no block holds the content, the page text (without header, menus, footer) is used", () => {
  const html = `<body><header>${words(20, "h")}</header><main><p>${words(40, "tpl")}</p></main><div class="x"><p>${words(800)}</p></div><footer>${words(30, "f")}</footer></body>`;
  const t = contentText(html);
  assert.equal(t.source, "page");
  assert.ok(t.words >= 840 && t.words < 850, String(t.words));
});

test("a nearly empty page still reads as nearly empty (menu and footer don't count)", () => {
  const html = `<body><header><nav>${words(150, "m")}</nav></header><main><p>Coming soon</p></main><footer>${words(60, "f")}</footer></body>`;
  assert.equal(contentText(html).words, 2);
});

test("nested elements are matched whole", () => {
  const h = `<div class="entry-content"><div><div>a</div></div><p>b</p></div><p>after</p>`;
  assert.equal(element(h, 0), `<div class="entry-content"><div><div>a</div></div><p>b</p></div>`);
  assert.equal(contentPart(h).source, "content");
});

test("the same counted text on 3+ pages is flagged as a template count", () => {
  const t = contentText(`<main>${words(78, "tpl")}</main>`);
  const rows = ["/a/", "/b/", "/c/"].map((url) => ({ url, words: t.words, hash: t.hash }));
  assert.deepEqual([...templateCounted([...rows, { url: "/what-is-pla/", words: 3553, hash: "abcd1234" }])].sort(), ["/a/", "/b/", "/c/"]);
  assert.equal(templateCounted(rows.slice(0, 2)).size, 0);
});

test("older checks without a fingerprint: 5+ pages with exactly the same count are flagged", () => {
  const rows = Array.from({ length: 29 }, (_, i) => ({ url: `/p${i}/`, words: 78 }));
  assert.equal(templateCounted([...rows, { url: "/what-is-pla/", words: 3553 }]).size, 29);
  assert.equal(templateCounted(rows.slice(0, 4)).size, 0);
});
