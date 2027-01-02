import test from "node:test";
import assert from "node:assert/strict";
import { retryAfterMs, scanPace } from "../lib/scan-pace.ts";
import { crawlVerdict } from "../lib/crawl-math.ts";
import { altAudit, imageKey, imagesWithoutAlt } from "../lib/alt-text.ts";
import { altIssues, extract, kindAdvice, KIND_LABEL } from "../lib/tech-rules.ts";
import { articleChecks, articleLength } from "../lib/editorial-policy.ts";
import { ga4FinalFrom } from "../lib/dates.ts";

test("Retry-After is read as seconds or a date", () => {
  assert.equal(retryAfterMs("7"), 7000);
  assert.equal(retryAfterMs("Sat, 02 Jan 2027 10:00:05 GMT", Date.parse("2027-01-02T10:00:00Z")), 5000);
  assert.equal(retryAfterMs(null), null); assert.equal(retryAfterMs("soon"), null);
});
test("a scan runs at full speed until refused, then waits, spaces its requests and gives up in time", async () => {
  let t = 0; const waits = [], pace = scanPace(20_000, { now: () => t, sleep: async (ms) => { waits.push(ms); t += ms; } });
  await pace.turn(); await pace.turn(); assert.deepEqual(waits, []);
  assert.equal(pace.refused("3"), true);
  await pace.turn(); await pace.turn(); assert.deepEqual(waits, [3000, 500]);
  let tries = 0; while (pace.refused(null) && tries < 50) { await pace.turn(); tries++; }
  assert.ok(tries > 0 && tries < 10); assert.ok(t <= 25_000);
});
test("429 never makes a page broken, with or without a redirect", () => {
  const c = { status: 429, finalUrl: "https://s.com/products/a", hops: [], error: "", noindex: false, canonical: "" };
  assert.equal(crawlVerdict(c.finalUrl, c), "unreachable");
  assert.equal(crawlVerdict("https://s.com/a", { ...c, hops: [{ url: "https://s.com/a", status: 301 }] }), "unreachable");
  assert.equal(crawlVerdict(c.finalUrl, { ...c, status: 404 }), "broken");
});

const shop = "https://s.com/cdn/shop/files/Steamer";
test("one photo in several sizes, hosts and lazy-load forms is one photo", () => {
  for (const u of [`${shop}_600x.jpg?v=1`, `${shop}_{width}x.jpg`, `${shop}_300x300_crop_center.jpg`, "//cdn.shopify.com/s/files/1/0123/4567/files/Steamer.jpg?v=2"]) assert.equal(imageKey(u), "/files/steamer.jpg", u);
});
test("a photo has alt text when any copy of it does; quotes, > and unquoted values are read right", () => {
  const html = `<img src="${shop}.jpg" alt="Steel steamer"><img src="${shop}_100x.jpg" alt=""><img data-src="${shop}_{width}x.jpg" src="data:image/gif;base64,x">
    <img alt="Lid > base" src="/a.jpg"><img alt=Lid src="/b.jpg"><img data-alt="no" src="/c.jpg">`;
  const a = altAudit(html);
  assert.equal(a.total, 4); assert.deepEqual(a.missing.map((m) => m.key), ["/c.jpg"]);
  assert.deepEqual(imagesWithoutAlt(html, "https://s.com/p").map((i) => i.src), ["https://s.com/c.jpg"]);
});
test("tracking pixels, hidden images, decoration and unseen markup are skipped", () => {
  assert.equal(altAudit(`<img src="https://www.facebook.com/tr?id=1" width="1" height="1"><img src="/h.jpg" style="display:none"><img src="/d.jpg" role="presentation"><img src="/e.jpg" aria-hidden="true"><!-- <img src="/x.jpg"> --><template><img src="/t.jpg"></template><script>var a='<img src="/s.jpg">'</script>`).total, 0);
});
test("issues name their images; theme images and alt text the theme leaves out are told apart", () => {
  const page = (i) => { const e = extract(`<img src="/files/icon.png"><img src="/files/own${i}.jpg"><img src="/files/saved${i}.jpg">`); return { url: `https://s.com/p${i}`, total: e.imagesTotal, noAlt: e.noAltPhotos }; };
  const pages = Array.from({ length: 6 }, (_, i) => page(i)), out = altIssues(pages, new Set(["/files/saved0.jpg", "/files/saved1.jpg"]), "https://s.com/");
  const of = (k) => out.filter((o) => o.found.kind === k);
  assert.equal(of("images_no_alt").length, 6);
  assert.equal(of("images_no_alt")[0].found.title, "1 of 3 images have no alt text (plus 1 theme image)");
  assert.deepEqual(of("images_no_alt")[0].found.detail.files, [{ src: "https://s.com/files/own0.jpg", pages: 1, example: "https://s.com/p0" }]);
  const [theme] = of("theme_images_no_alt");
  assert.equal(theme.found.title, "1 theme image without alt text, repeated on 6 pages");
  assert.deepEqual(theme.found.detail.files, [{ src: "https://s.com/files/icon.png", pages: 6, example: "https://s.com/p0" }]);
  assert.equal(of("alt_not_shown")[0].found.detail.files.length, 2);
  assert.ok(KIND_LABEL.alt_not_shown && kindAdvice("alt_not_shown", "shopify"));
});
test("articles aim for 1,500 words unless another length is chosen", () => {
  assert.equal(articleLength(undefined), 1500); assert.equal(articleLength("2500"), 2500); assert.equal(articleLength("9"), 1500);
  const check = (n) => articleChecks("word ".repeat(n), "", "", 1500).find((c) => /words$/.test(c.label));
  assert.equal(check(650).pass, false); assert.equal(check(1300).pass, true); assert.equal(check(650).label, "At least 1,275 words");
});
test("Google Analytics figures of December are final from 3 January", () => assert.equal(ga4FinalFrom("2026-12-31"), "2027-01-03"));
