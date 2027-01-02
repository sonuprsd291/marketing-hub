/** Product pages: every product gets its turn, only what is wrong is rewritten, and a "no", an undo or a failed try is never lost. */
import test from "node:test";
import assert from "node:assert/strict";
import { all, draw, load, parts, real, words } from "./fixtures/screen.mjs";
import { memoryDb } from "./fixtures/memory-db.mjs";

const M = real("lib/product-seo-math.ts"), V = real("lib/onpage/verify.ts"), SITE = "https://fernhill.example", NOW = Date.parse("2027-01-02T08:00:00Z"), ago = (days) => new Date(NOW - days * 864e5);
const at = (slug) => `${SITE}/products/${slug}`, META = (x) => `${x} is a hand-thrown pot for indoor plants, glazed inside and out, with a drain hole and a saucer.`;
/** One product as it was read. Nothing is wrong with it unless said otherwise. */
const row = (slug, more = {}) => ({ url: at(slug), title: `${slug} pot for indoor plants – Fern Hill`, meta: META(slug), h1: `${slug} pot`, images: [], queries: [], readAt: ago(1).toISOString(), ...more });
const change = (slug, field, status, more = {}) => ({ id: `${slug}-${field}-${status}`, clientId: "c1", url: at(slug), field, target: {}, route: "shopify", source: "product_seo", sourceId: null, status, applied: {}, error: null, approvedBy: null, createdAt: ago(20), approvedAt: null, appliedAt: null, verifiedAt: null, rolledBackAt: null, ...more });
const list = (rows, changes = [], { frozen = new Map(), seen = null } = {}) => M.productList(rows, changes, frozen, seen, NOW), one = (r, changes, o) => list([r, row("Ash"), row("Birch"), row("Cedar")], changes, o).find((p) => p.row.url === r.url);
const says = (p) => p.open.map((x) => x.text);

// ─── Reading a page ─────────────────────────────────────
test("a page is read as Google sees it, and only pictures of the product count", () => {
  const p = M.readProduct(at("moss"), `<head><title>Moss &amp; Fern pot</title><meta content="Green pot" name="description"><meta property="og:image" content="/img/moss.jpg?v=2"></head><body><header><img src="/logo.png"></header><h1>Moss <span>pot</span></h1>
    <img src="data:image/gif;base64,R0" data-src="/img/moss_400x.jpg"><img src="/img/moss.jpg" alt="again"><img src="/img/silicone-base.jpg"><img src="/img/payment-icons.png"><img src="/t.gif" width="1"><img src="/img/side.jpg" alt="Side &amp; top"></body>`);
  assert.deepEqual([p.title, p.meta, p.h1, p.main], ["Moss & Fern pot", "Green pot", "Moss pot", `${SITE}/img/moss.jpg?v=2`]);
  assert.deepEqual(p.images, [{ src: `${SITE}/img/moss_400x.jpg`, alt: "" }, { src: `${SITE}/img/silicone-base.jpg`, alt: "" }, { src: `${SITE}/img/side.jpg`, alt: "Side & top" }], "a picture that loads later has its address in data-src, and “silicone” is no icon");
  assert.equal(M.productKey(`https://www.fernhill.example/en/collections/pots/products/moss?variant=3`), M.productKey(at("moss")), "one product under every address it has");
});
test("what is wrong is said in plain words, with the shop's name left out of the count", () => {
  const long = "Moss pot for indoor plants with a saucer, glazed inside and out by hand"; // 71 characters
  assert.deepEqual(says(one(row("Moss", { title: `${long} – Fern Hill` }))), [`Title of ${long.length} characters: Google cuts it off`]);
  const fits = "Moss pot for indoor plants with a saucer, glazed inside and out"; assert.ok(`${fits} – Fern Hill`.length > 65);
  assert.deepEqual(says(one(row("Moss", { title: `${fits} – Fern Hill` }))), [], "only the shop's name would be cut off");
  assert.deepEqual(says(one(row("Moss", { title: "Moss", meta: "Short." }))), ["Title very short", "Description very short"]); assert.deepEqual(says(one(row("Moss", { title: "", meta: "" }))), ["No title", "No description"]);
  assert.deepEqual(says(one(row("Moss", { title: "Ash pot for indoor plants", meta: META("Birch") }))), ["Same title as “Ash pot”", "Same description as “Birch pot”"]);
  assert.match(says(list([1, 2, 3].map((n) => row(`Twin${n}`, { title: "The same long title for each of them" })))[0])[0], /^Same title as 2 other products$/);
});
test("a picture that belongs to another product, or is only decoration, is not this product's to describe", () => {
  const img = (n) => ({ src: `${SITE}/img/${n}_300x.jpg`, alt: "" }), rows = [row("Moss", { main: `${SITE}/img/moss.jpg`, images: [img("moss"), img("fern"), img("both")] }), row("Fern", { main: `${SITE}/img/fern.jpg`, images: [img("both")] }), row("Ash"), row("Birch")];
  const of = (r) => list(rows.map((x) => ({ ...x, ...(x.h1 === "Moss pot" ? r : {}) }))).find((p) => p.name === "Moss pot"); assert.deepEqual(of({}).open.map((x) => [x.text, x.images]), [["1 image without a text", [`${SITE}/img/moss_300x.jpg`]]]);
  assert.deepEqual(says(of({ decorative: [M.picture(`${SITE}/img/moss.jpg`)] })), []);
});

// ─── Where a product stands ─────────────────────────────
test("a rejected text brings the product back with the day; for 90 days only a person offers it again", () => {
  const r = row("Moss", { meta: "" }), no = (days) => change("Moss", "meta", "rejected", { applied: { rejectedAt: ago(days).toISOString() }, createdAt: ago(days + 1) });
  const fresh = one(r, [no(10)]); assert.deepEqual([fresh.group, fresh.rest, fresh.note], ["fix", true, "The last meta description was rejected on 23 Dec 2026."]); assert.deepEqual(M.offered([fresh]), []);
  assert.equal(M.offered([one(r, [no(91)])]).length, 1); assert.equal(one(r, [change("Moss", "meta", "rolled_back", { rolledBackAt: ago(3), appliedAt: ago(40), createdAt: ago(41) })]).note, "The last meta description was rolled back on 30 Dec 2026.");
  assert.equal(M.offered([one(r, [change("Moss", "meta", "rejected", { url: `${SITE}/products/fern` })])]).length, 1, "another product's no is not this one's");
});
test("a text that waits or went live since the page was read isn't asked for again, and says where it stands", () => {
  const r = row("Moss", { meta: "", title: "Moss" }), way = one(r, [change("Moss", "meta", "draft", { createdAt: ago(2) }), change("Moss", "title", "draft", { createdAt: ago(1) })]);
  assert.deepEqual([way.group, way.open.length, way.problems.map((x) => x.part), way.sent.map((s) => [s.state, s.changes.length])], ["way", 0, ["title", "meta"], [["draft", 2]]], "the Shopping list still shows what its waiting text solves");
  const half = one(r, [change("Moss", "meta", "draft")]); assert.deepEqual([half.group, says(half), half.sent.length], ["fix", ["Title very short"], 1]);
  const live = one(r, [change("Moss", "meta", "verified", { appliedAt: ago(0.5), verifiedAt: ago(0.5) }), change("Moss", "title", "verified", { appliedAt: ago(0.5), verifiedAt: ago(0.5) })]); assert.deepEqual([live.group, live.sent[0].state], ["way", "live"]);
  const back = one(r, [change("Moss", "meta", "verified", { appliedAt: ago(40), verifiedAt: ago(40) })]); assert.deepEqual([back.group, back.rest], ["fix", false], "the page was read after that and has no description again");
  const unseen = one(r, [change("Moss", "meta", "live", { appliedAt: ago(40) }), change("Moss", "title", "live", { appliedAt: ago(40) })]); assert.deepEqual([unseen.group, unseen.sent.map((s) => s.state)], ["way", ["not_seen"]], "a text the website never showed is not fine, however long ago it was sent");
  assert.equal(one(row("Moss"), [change("Moss", "meta", "verified", { appliedAt: ago(40), verifiedAt: ago(40) })]).group, "fine");
});
test("a page that changed lately, a title that works and a failed try each keep the Hub from writing at once", () => {
  const frozen = new Map([[real("lib/seo-safe-rules.ts").pageKeyOf(at("Moss")), { changedOn: "2026-12-20", freezeUntil: "2027-01-20", endedAt: null }]]), held = one(row("Moss", { title: "Moss" }), [], { frozen }); assert.equal(held.group, "way"); assert.match(held.wait, /^This page changed on 20 Dec and is frozen until 20 Jan/);
  const long = row("Moss", { title: "Moss pot for indoor plants with a saucer, glazed inside and out by hand – Fern Hill" }), seen = (clicks) => new Map([[M.productKey(at("Moss")), { impressions: 400, clicks, position: 4 }]]);
  assert.deepEqual(says(one(long, [], { seen: seen(12) })), [], "rewriting for length alone could cost its clicks"); assert.equal(says(one(long, [], { seen: seen(3) })).length, 1);
  const tried = (days) => one(row("Moss", { meta: "", tried: { at: ago(days).toISOString(), why: "The AI wrote no description." } })); assert.deepEqual([tried(5).rest, tried(5).note], [true, "Last try on 28 Dec 2026: The AI wrote no description."]); assert.deepEqual([tried(30).rest, tried(30).note], [false, null]);
});
test("the most seen product comes first, a resting one last; unknown figures are never a 0", () => {
  const rows = ["Moss", "Fern", "Oak"].map((s) => row(s, { meta: "" })), seen = new Map([["Fern", 90], ["Moss", 900]].map(([s, impressions]) => [M.productKey(at(s)), { impressions, clicks: 2, position: 8 }]));
  const l = list(rows, [change("Moss", "meta", "rejected", { applied: { rejectedAt: ago(3).toISOString() } })], { seen }); assert.deepEqual(l.map((p) => p.name), ["Fern pot", "Oak pot", "Moss pot"]);
  assert.deepEqual(l.map((p) => M.seenText(p.seen)), ["Seen 90 times in Google in 4 weeks, 2 clicks", "Not seen in Google in the last 4 weeks", "Seen 900 times in Google in 4 weeks, 2 clicks"]); assert.equal(list(rows)[0].seen, null); assert.equal(M.seenText(null), null);
});

// ─── A new text ─────────────────────────────────────────
test("a new text fits, is never cut in the middle of a word and solves the problem", () => {
  assert.equal(M.fitTitle("Moss pot for indoor plants, glazed inside and out | Fern Hill Pottery"), "Moss pot for indoor plants, glazed inside and out"); assert.equal(M.fitTitle("Moss | Fern Hill"), "Moss | Fern Hill");
  const words = M.fitTitle("Moss pot for indoor plants with a saucer that is glazed inside and out by hand"); assert.ok(words.length <= 65); assert.match(words, /^Moss pot .*glazed inside$/);
  assert.equal(M.withoutEnding("Moss pot | Fern Hill", " – Fern Hill"), "Moss pot"); assert.equal(M.withoutEnding("Moss pot – large", " – Fern Hill"), "Moss pot – large"); assert.equal(M.withoutEnding("Moss pot | Fern Hill", ""), "Moss pot | Fern Hill");
  const two = `${"A sentence that is long enough to stand alone as a description for a pot. "}${"A second one that is far too long to fit in as well, because it goes on and on about the glaze."}`; assert.equal(M.fitMeta(two), "A sentence that is long enough to stand alone as a description for a pot."); assert.match(M.fitMeta("word ".repeat(50)), /^(word )+word…$/); assert.ok(M.fitMeta("word ".repeat(50)).length <= 160);
  const rows = [row("Moss"), row("Ash"), row("Birch"), row("Cedar")]; assert.equal(M.stillWrong(rows, at("Moss"), "title", "Ash pot for indoor plants"), "same title as “Ash pot”"); assert.equal(M.stillWrong(rows, at("Moss"), "meta", "Nice."), "description very short"); assert.equal(M.stillWrong(rows, at("Moss"), "meta", META("New")), null);
});
test("the message names what was made, what wasn't, and why", () => {
  const left = (n) => Array.from({ length: n }, (_, i) => ({ url: "u", name: `Pot ${i + 1}`, why: "Its page didn't open." }));
  assert.deepEqual(M.writtenText({ made: 3, products: 2, left: [] }), { ok: "New texts for 2 products wait for approval." }); assert.deepEqual(M.writtenText({ made: 1, products: 1, left: left(1) }, 2), { ok: "New texts for 1 product wait for approval. 2 ticked products are left for the next time. Not everything could be written. Pot 1: Its page didn't open." });
  assert.match(M.writtenText({ made: 0, products: 0, left: left(5) }).error, /^No new text was written\. Pot 1: .* Pot 3: Its page didn't open\. 2 more: see the list\.$/);
});

// ─── On the page ────────────────────────────────────────
test("a title counts as live when the theme prints the shop's name after it, and a password page is not a move", () => {
  const page = (title) => `<head><title>${title}</title><meta property="og:site_name" content="Fern Hill"></head>`, live = (t) => V.isLive(page(t), "title", "Moss pot for plants");
  assert.deepEqual([live("Moss pot for plants"), live("Moss pot for plants – Fern Hill"), live("Moss pot for plants | Fern Hill"), live("Moss pot for plants – Large"), live("Old pot – Fern Hill")], [true, true, true, false, false]);
  assert.equal(V.behindWall(at("moss"), `${SITE}/password`), true); assert.equal(V.behindWall(at("moss"), at("moss")), false); assert.equal(V.movedTo(at("moss"), `${SITE}/password`), null);
  assert.equal(V.extractField('<img src="/small.gif" data-src="/img/moss.jpg" alt="Green pot">', "alt", { src: `${SITE}/img/moss.jpg` }), "Green pot", "a picture that loads later is found by its real address");
});

// ─── The screen ─────────────────────────────────────────
const files = (...names) => Object.fromEntries(names.map((f) => [`@/lib/${f}`, real(`lib/${f}.ts`)]));
async function screen({ rows = [], changes = [], total = rows.length, seen = null, google = seen ? "known" : "off", ai = true, client = {}, none = false, merchant = null }) {
  const c = { id: "c1", name: "Fern Hill", website: SITE, gscSiteUrl: google === "off" ? null : "sc-domain:fernhill.example", websiteType: "shopify", ...client }, view = { at: ago(1).toISOString(), total, list: list(rows, changes, { seen }), unread: total - rows.length, google, changes };
  const { ProductSeo } = load("components/product-seo.tsx", { ...parts, ...files("seo-pages", "dates", "format", "change-history-rules", "product-seo-math"), "@/lib/queries": { findClient: async () => (none ? null : c), selectedClientId: async () => "c1" }, "@/lib/product-seo": { productView: async () => (rows.length ? view : null) }, "@/lib/client-integrations": { getLink: async () => merchant && { config: { accountId: merchant } } }, "@/lib/settings": { isConfigured: { ai: async () => ai } }, "@/app/(app)/seo/product-actions/actions": { checkProducts: "read", fixProducts: "write" } });
  const page = await draw({ type: ProductSeo, props: { searchParams: Promise.resolve({}) } }), next = all(page, (n) => n.props?.role === "next")[0], ids = (n) => all(n, (x) => x.type === "input" && x.props.name === "product").map((x) => x.props.value);
  return { text: words(page), next: words(next), box: ids(next), ticks: all(page, (n) => n.type === "input" && n.props.type === "checkbox"), links: all(page, "a").map((a) => a.props.href), folds: all(page, (n) => n.type === "details" && n.props.id).map(words), buttons: all(page, "button").map(words) };
}
const many = (n, more = {}) => Array.from({ length: n }, (_, i) => row(`Pot${i + 1}`, { meta: "", ...more })), SEEN = (rows) => new Map(rows.map((r, i) => [M.productKey(r.url), { impressions: 500 - i, clicks: 1, position: 9 }]));

test("the screen starts with one box, and its button writes for the products it names", async () => {
  const rows = [...many(12), row("Ash"), row("Gone", { shut: "It is no longer on the website, but still in the sitemap." })], s = await screen({ rows, seen: SEEN(rows), total: 20 });
  assert.equal(s.next, "Do this next: Write new texts for the 10 products people see most. Pot1 pot, Pot2 pot, Pot3 pot and 7 more. Only what is wrong gets a new text, and nothing changes on the website until you approve it. Write new texts"); assert.deepEqual(s.box, rows.slice(0, 10).map((r) => r.url));
  assert.equal(s.ticks.length, 12); assert.ok(s.ticks.every((t) => !t.props.defaultChecked), "nothing is ticked for you"); assert.match(s.text, /12 products to improve/); assert.match(s.text, /Show 2 more/); assert.match(s.text, /Pot1 pot ?No description ?Seen 500 times in Google in 4 weeks, 1 click Its texts now Title: Pot1 pot for indoor plants – Fern Hill Description: none/);
  assert.match(s.text, /20 products in the sitemap: 12 to improve · 1 fine · 1 can't be read · 6 not read yet\. Last read on 1 Jan 2027\./, "the numbers add up"); assert.ok(s.buttons.includes("Read 6 more")); assert.match(s.folds[0], /^Can't be read \| 1 product Gone pot ?It is no longer on the website, but still in the sitemap\. Open the page ↗ Everything about it$/); assert.ok(s.links.includes(`/seo/page-improve?client=c1&page=${encodeURIComponent(at("Gone"))}`));
});
test("texts that wait for approval come before new ones, then the products nobody read yet, then nothing", async () => {
  const rows = many(3), waits = await screen({ rows, changes: [change("Pot1", "meta", "draft")] }); assert.match(waits.next, /^Do this next: New texts for 1 product wait for approval\. After that, 2 products can get new texts\. Open Approvals$/); assert.ok(waits.links.includes("/inbox?tab=website&client=c1")); assert.match(waits.folds[0], /^Sent or live lately \| 1 product Pot1 pot ?Meta description: waits for approval since 13 Dec 2026 Open the page ↗ Everything about it$/, "nothing was live yet, so there is no result to look at");
  assert.match((await screen({ rows: [row("Ash")], total: 400 })).next, /^Do this next: Read the next 300 products\. 1 of 400 are read so far\. Read them$/); const done = await screen({ rows: [row("Ash")] }); assert.match(done.next, /^Nothing to do now: Every product has the texts it needs\./); assert.ok(done.buttons.includes("Read again"));
  const no = await screen({ rows: many(1), changes: [change("Pot1", "meta", "rejected", { applied: { rejectedAt: ago(3).toISOString() } })] }); assert.match(no.next, /^Nothing to do now: No product is waiting for a new text\. 1 product on the list had a text rejected, or the AI couldn't write one\. Tick them to try again\.$/); assert.match(no.text, /The last meta description was rejected on 30 Dec 2026\./);
});
test("what is missing is said, and is never shown as a 0", async () => {
  const off = await screen({ rows: many(2) }); assert.match(off.text, /Search Console isn't connected, so the Hub doesn't know which products people see most\./); assert.match(off.next, /Write new texts for 2 products\./); assert.doesNotMatch(off.text, /Not seen in Google|0 times/);
  assert.match((await screen({ rows: many(2), google: "empty" })).text, /Google has sent no figures for this website yet\./); const dumb = await screen({ rows: many(2), ai: false }); assert.match(dumb.text, /The AI isn't set up, so the Hub shows what is wrong but can't write new texts\./); assert.ok(!dumb.buttons.some((b) => /^Write/.test(b))); assert.match(dumb.next, /Set up the AI to write the new texts\./);
  assert.match((await screen({})).next, /^Do this next: Read the product pages\. .* It changes nothing\. Read product pages$/); assert.match((await screen({ client: { website: null } })).next, /^Do this next: Add the shop's website\./); assert.match((await screen({ none: true })).text, /Pick a client\./); assert.ok((await screen({ rows: many(1), merchant: "7" })).links.includes("/ads/shopping?client=c1#improve-products"));
});

// ─── Reading the shop and writing ───────────────────────
const doc = (r, body = "") => `<html><head>${r.noindex ? '<meta name="robots" content="noindex">' : ""}<title>${r.title ?? ""}</title><meta name="description" content="${r.meta ?? ""}">${r.main ? `<meta property="og:image" content="${r.main}">` : ""}</head><body><main><h1>${r.h1 ?? ""}</h1><p>${META(r.h1 ?? "It")}</p>${body}</main></body></html>`;
/** A made-up shop. `pages`: what the website answers, by product: its HTML, a number, or the address it leads to. */
function shop({ pages, sitemap = Object.keys(pages).map(at), saved = null, changes = [], stats = [], searches = [], gsc = true, ai = () => ({ products: [] }), pictures = {}, refuse = {}, skip = [] }) {
  const store = { value: saved && JSON.stringify(saved) }, asked = [], opened = [], prompts = [];
  const { db, orm, columns, rows } = memoryDb({ seoChanges: changes, pageStats: stats }, undefined, { seoChanges: { target: {}, applied: {}, error: null, approvedBy: null, approvedAt: null, appliedAt: null, verifiedAt: null, rolledBackAt: null, sourceId: null, status: "draft", route: "shopify" } });
  const L = load("lib/product-seo.ts", { "drizzle-orm": orm, "./db": { db, ...columns }, ...Object.fromEntries(["alt-text", "content-text", "dates", "format", "tech-rules", "product-seo-math", "onpage/verify"].map((f) => [`./${f}`, real(`lib/${f}.ts`)])),
    "./advice": { adviceOf: async () => ({ keyword: (q) => (skip.includes(q) ? "Left out" : null) }) }, "./ai": { brandContext: () => "Brand: Fern Hill", aiJson: async (system, user) => { prompts.push({ system, user }); const items = user.split("Products:\n")[1].split("\n").map((l) => JSON.parse(l)); asked.push(items); return ai(items); } }, "./ai-learning": { learnedContext: async () => "" },
    "./integrations/google": { gscQuery: async () => searches }, "./onpage/changes": { proposeChange: async (x) => { const no = refuse[x.field]; if (no) throw Error(no); return (await db.insert(columns.seoChanges).values({ ...x, target: x.target ?? {} }).returning())[0]; } },
    "./onpage/proposals": { altTexts: async (_c, _p, imgs) => ({ alts: new Map(imgs.filter((i) => pictures[i.src]).map((i) => [i.src, { alt: pictures[i.src], how: "The AI described it from the picture itself; check that it matches." }])), decorative: imgs.filter((i) => pictures[i.src] === "").map((i) => i.src) }) },
    "./safe-fetch": { safeFetch: async (url) => { const slug = decodeURIComponent(url.split("/").pop()), p = pages[slug]; opened.push(slug); if (p === undefined) throw Error("fetch failed"); const to = typeof p === "string" && /^https?:/.test(p), status = typeof p === "number" ? p : 200; return { url: to ? p : url, status, ok: status < 400, headers: new Headers(), text: async () => (to ? "<html></html>" : String(p)) }; } },
    "./seo-safe": { frozenPages: async () => new Map() }, "./settings": { getSetting: async () => store.value, setSetting: async (_k, v) => { store.value = v; } }, "./sitemap": { fetchSitemapUrls: async () => sitemap } });
  const c = { id: "c1", name: "Fern Hill", website: SITE, websiteType: "shopify", gscSiteUrl: gsc ? "sc-domain:fernhill.example" : null };
  return { L, c, asked, opened, prompts, drafts: () => rows.seoChanges.filter((r) => r.status === "draft").map((r) => [r.url.split("/").pop(), r.field, r.after]), rows, now: () => JSON.parse(store.value) };
}
const good = (slug) => doc(row(slug)), bad = (slug, more = {}, body = "") => doc(row(slug, { meta: "", ...more }), body);

test("every product gets its turn: the unread ones first, the most seen of them before the others, then the ones read longest ago", async () => {
  const pages = Object.fromEntries(["Ash", "Birch", "Cedar", "Oak"].map((s) => [s, good(s)])), stats = [{ clientId: "c1", page: `${at("Cedar")}?variant=2`, clicks: 3, impressions: 800, position: 5 }, { clientId: "c1", page: `${SITE}/collections/pots/products/Cedar`, clicks: 1, impressions: 200, position: 10 }];
  const s = shop({ pages, stats, saved: { at: ago(9).toISOString(), total: 2, rows: [row("Ash", { readAt: ago(2).toISOString() }), row("Oak", { readAt: ago(9).toISOString() })] } });
  const a = await s.L.auditProducts(s.c, { most: 3 }); assert.deepEqual(s.opened, ["Cedar", "Birch", "Oak"]); assert.deepEqual([a.read, a.total, a.rows.length], [3, 4, 4]);
  const v = await s.L.productView(s.c); assert.deepEqual(v.list.find((p) => p.name === "Cedar pot").seen, { impressions: 1000, clicks: 4, position: 6 }, "one product under two addresses"); assert.deepEqual([v.unread, v.google], [0, "known"]); await s.L.auditProducts(s.c, { most: 1 }); assert.equal(s.opened.at(-1), "Ash");
});
test("a page that is gone, moved or hidden is named; one that doesn't answer today keeps what was read before", async () => {
  const pages = { Ash: 404, Birch: `${SITE}/`, Cedar: doc({ ...row("Cedar"), noindex: true }), Oak: 503, Elm: 503, Fir: good("Fir"), Yew: `${SITE}/password` }, s = shop({ pages, gsc: false, saved: { at: ago(9).toISOString(), total: 1, rows: [row("Oak", { meta: "" })] } });
  await s.L.auditProducts(s.c); const v = await s.L.productView(s.c), by = (n) => v.list.find((p) => p.row.url === at(n)); assert.deepEqual(["Ash", "Birch", "Cedar", "Elm", "Yew"].map((n) => by(n).row.shut), ["It is no longer on the website, but still in the sitemap.", "It leads to the home page now.", "It is hidden from Google (noindex).", "The website answered 503.", "The website asks for a password."]);
  assert.deepEqual([by("Oak").group, by("Oak").row.readAt, !!by("Oak").row.missedAt, by("Fir").group, v.google], ["fix", ago(1).toISOString(), true, "fine", "off"]);
});
test("when nothing opens the last list stays, and a page that never answers can't keep the others from their turn", async () => {
  const names = Array.from({ length: 20 }, (_, i) => `Shut${i + 1}`), saved = { at: ago(9).toISOString(), total: 21, rows: [...names.map((n) => row(n, { readAt: ago(9).toISOString() })), row("Open", { meta: "", readAt: ago(5).toISOString() })] }, s = shop({ pages: { ...Object.fromEntries(names.map((n) => [n, 500])), Open: good("Open") }, saved });
  await assert.rejects(s.L.auditProducts(s.c), /^Error: No product page could be read\. The website answered 500\. The last list stays as it is\.$/); assert.deepEqual([s.now().at, s.now().rows.length, s.now().rows[20].meta], [saved.at, 21, ""]); await s.L.auditProducts(s.c); assert.equal(s.now().rows[20].meta, META("Open"));
  await assert.rejects(shop({ pages: {}, sitemap: [] }).L.auditProducts(s.c), /sitemap can't be read/); await assert.rejects(shop({ pages: {}, sitemap: [`${SITE}/blog/a`] }).L.auditProducts(s.c), /no product pages in the sitemap/);
});
test("only what is wrong is rewritten, from the page as it is now, and two products never get the same text", async () => {
  const pages = { Ash: bad("Ash"), Birch: bad("Birch", { title: "Birch" }), Cedar: good("Cedar"), Oak: good("Oak") }, old = (n) => row(n, { meta: "", readAt: ago(3).toISOString(), queries: ["clay pot", "cheap pot"] });
  const s = shop({ pages, skip: ["cheap pot"], saved: { at: ago(3).toISOString(), total: 4, rows: [old("Ash"), old("Birch"), old("Cedar"), row("Oak")] }, ai: (items) => ({ products: items.map((i) => ({ id: String(i.id), title: "Birch pot for balconies and terraces – Fern Hill", description: i.name === "Ash pot" ? META("Oak") : META("Brand new") })) }) });
  const r = await s.L.writeProductFixes(s.c, ["Ash", "Birch", "Cedar"].map(at)); assert.deepEqual(s.asked[0].map((i) => [i.name, i.write, i.wrong, i.peopleSearch]), [["Birch pot", ["title", "description"], "Title very short; No description", ["clay pot"]], ["Ash pot", ["description"], "No description", ["clay pot"]]]);
  assert.match(s.prompts[0].system, /Leave the shop's name out/); assert.deepEqual(s.drafts(), [["Birch", "title", "Birch pot for balconies and terraces"], ["Birch", "meta", META("Brand new")]], "the theme adds the shop's name itself"); assert.deepEqual([r.made, r.products], [2, 1]); assert.deepEqual(s.rows.seoChanges.map((x) => x.reason), ["Title very short. The website adds “– Fern Hill” to it by itself. People find this page with: clay pot.", "No description. People find this page with: clay pot."]);
  assert.deepEqual(r.left.map((x) => [x.name, x.why]), [["Ash pot", "The AI's new description was no better: same description as “Oak pot”."], ["Cedar pot", "Nothing is wrong with it any more."]]); const v = await s.L.productView(s.c), ash = v.list.find((p) => p.name === "Ash pot"); assert.deepEqual([ash.group, ash.rest], ["fix", true]); assert.match(ash.note, /no better: same description/); assert.equal(s.rows.seoChanges[0].before, "Birch");
  const wait = await s.L.writeProductFixes(s.c, [at("Birch")]); assert.deepEqual([wait.made, wait.left[0].why], [0, "Its new text is already on its way."]);
});
test("a text a rule forbids is named and the product rests; when the AI doesn't answer, it can be tried again at once", async () => {
  const pages = { Ash: bad("Ash"), Birch: good("Birch") }, saved = { at: ago(3).toISOString(), total: 2, rows: [row("Ash", { meta: "" }), row("Birch")] }, text = (items) => ({ products: items.map((i) => ({ id: i.id, description: META("Brand new") })) });
  const no = shop({ pages, saved, ai: text, refuse: { meta: "“hand-thrown” is a word this client avoids." } }), r = await no.L.writeProductFixes(no.c, [at("Ash")]); assert.deepEqual([r.made, r.left[0].why], [0, "“hand-thrown” is a word this client avoids."]); assert.equal((await no.L.productView(no.c)).list.find((p) => p.name === "Ash pot").rest, true);
  const down = shop({ pages, saved, ai: () => { throw Error("The AI didn't answer in time."); } }), d = await down.L.writeProductFixes(down.c, [at("Ash")]); assert.equal(d.left[0].why, "The AI didn't answer in time."); assert.equal((await down.L.productView(down.c)).list.find((p) => p.name === "Ash pot").rest, false);
  await assert.rejects(down.L.writeProductFixes(down.c, [`${SITE}/products/other`]), /Tick at least one product/); const closed = shop({ pages: { Ash: 503 }, saved }); assert.equal((await closed.L.writeProductFixes(closed.c, [at("Ash")])).left[0].why, "The website answered 503.");
});
test("pictures are described from the picture; decoration is remembered and never asked about again", async () => {
  const pic = (n) => `${SITE}/img/${n}.jpg`, body = ["green", "line", "wall"].map((n) => `<img src="/img/${n}.jpg">`).join(""), pages = { Ash: doc(row("Ash"), body), Birch: good("Birch") }, saved = { at: ago(3).toISOString(), total: 2, rows: [row("Ash"), row("Birch")] };
  const s = shop({ pages, saved, pictures: { [pic("green")]: "Green clay pot on a shelf", [pic("line")]: "" } }); await s.L.auditProducts(s.c); assert.deepEqual(says((await s.L.productView(s.c)).list[0]), ["3 images without a text"]);
  const r = await s.L.writeProductFixes(s.c, [at("Ash")]); assert.equal(s.asked.length, 0, "no title or description was asked for"); assert.deepEqual(s.drafts(), [["Ash", "alt", "Green clay pot on a shelf"]]); assert.match(r.left[0].why, /^1 image couldn't be described: the AI can't see pictures and the file name says nothing\. Write it by hand/);
  await s.L.auditProducts(s.c); const p = (await s.L.productView(s.c)).list.find((x) => x.name === "Ash pot"); assert.deepEqual([says(p), p.problems[0].text, p.rest], [["1 image without a text"], "2 images without a text", true]);
});

// ─── The weekly run and the Shopping list ───────────────
test("the weekly run reads the next products and writes only for the ones nobody said no to", async () => {
  const rows = [...many(13), row("No", { meta: "" }), row("Ash")], view = { list: list(rows, [change("No", "meta", "rejected", { applied: { rejectedAt: ago(3).toISOString() } })], { seen: SEEN(rows) }) }, calls = [];
  const week = (v) => load("lib/seo-autopilot.ts", { "./product-seo": { auditProducts: async (_c, o) => { calls.push(o); }, productView: async () => v, writeProductFixes: async (_c, urls) => { calls.push(urls); return { made: 2, rows: [] }; } }, "./product-seo-math": M, "./autopilot-advance": { advanceChanges: async () => {} } }, { loose: true }).productsWeekly;
  assert.equal(await week(view)({ id: "c1", websiteType: "shopify" }), true); assert.deepEqual(calls, [{ most: 40, seconds: 60 }, rows.slice(0, 10).map((r) => r.url)]); calls.length = 0;
  assert.equal(await week({ list: list([row("Ash")]) })({ id: "c1", websiteType: "woocommerce" }), false); assert.equal(calls.length, 1); assert.equal(await week(view)({ id: "c1", websiteType: "wordpress" }), false); assert.equal(calls.length, 1);
});
test("the Shopping list shows the same problems and figures, also while a new text waits, and says why one wasn't written", async () => {
  const rows = [row("Moss", { meta: "", queries: ["clay pot"] }), row("Ash", { meta: "" }), row("Gone", { shut: "It is hidden from Google (noindex)." })], changes = [change("Moss", "meta", "draft")], store = {};
  const grow = (seen, fail) => load("lib/product-growth.ts", { ...Object.fromEntries(["product-growth-math", "dates", "internal-links-math"].map((f) => [`./${f}`, real(`lib/${f}.ts`)])), "./client-integrations": { getLink: async () => ({ config: { accountId: "7" }, lastSyncAt: null }) }, "./settings": { getSetting: async (k) => store[k] ?? null, setSetting: async (k, v) => { store[k] = v; } }, "./integrations/google-merchant": { merchantOffers: async () => ["Moss", "Ash", "Gone"].map((n) => ({ offerId: n, title: `${n} pot`, description: "", link: at(n), brand: "", color: "", size: "", material: "", gtin: false, image: "", language: "en", feedLabel: "IN", dataSource: "" })) }, "./merchant": { issueLabel: (x) => x, syncMerchant: async () => { throw Error("No answer"); } }, "./db": { db: { select: () => ({ from: () => ({ where: async () => [] }) }) }, adChanges: {}, seoChanges: {}, merchantProducts: {} },
    "./product-seo": { auditProducts: async () => { if (fail) throw Error("No product page could be read."); }, productView: async () => ({ list: list(rows, changes, { seen }) }), writeProductFixes: async () => ({ made: 0, left: [{ name: "Ash pot", why: "The AI wrote no description." }] }) } }, { loose: true });
  const c = { id: "c1", currency: "INR" }, off = await grow(null).checkGrowth(c), of = (g, n) => g.rows.find((r) => r.url === at(n)).seo; assert.deepEqual(of(off, "Moss"), { issues: ["No description"], impressions: null, clicks: null, position: null, queries: ["clay pot"] }, "unknown, not 0"); assert.equal(of(off, "Gone"), null);
  const known = await grow(new Map([[M.productKey(at("Moss")), { impressions: 90, clicks: 4, position: 6 }]]), true).checkGrowth(c); assert.deepEqual([of(known, "Moss").clicks, of(known, "Ash").impressions], [4, 0]); assert.ok(known.notes.includes("Product pages could not be read: No product page could be read.")); assert.match(JSON.stringify(known.rows[0].findings), /No description/);
  const r = await grow(null).draftGrowth(c, [{ url: at("Ash") }], true, "pages"); assert.deepEqual([r.seo, r.notes], [0, ["Ash pot: The AI wrote no description."]]);
});
