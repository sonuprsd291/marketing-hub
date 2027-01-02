/** Health & security: hidden links on every page, one answer for all results, and a way to say a page is fine. */
import test from "node:test";
import assert from "node:assert/strict";
import * as rules from "../lib/hack-check-rules.ts";
import { spamResult } from "../lib/spam-rules.ts";
import { memoryDb } from "./fixtures/memory-db.mjs";
import { all, draw, load, parts, real, words } from "./fixtures/screen.mjs";

const { byHost, healthNext, healthSays, hiddenLinks, linkKey, pageKey, pagesWithHidden, savedHealth } = rules;
const PAGE = "https://www.garden.example/hedges/", found = (html, url = PAGE) => hiddenLinks(`<body>${html}</body>`, url);

test("links far off the screen or with spam words in a closed block are found, with the website they lead to", () => {
  for (const style of ["position:absolute;left:-9999px", "position: absolute; top: -5000px", "text-indent:-9999px", "left:-999em"]) assert.deepEqual(found(`<div style="${style}"><a href="https://www.plants-abroad.example/x">cheap</a></div>`), ["plants-abroad.example"], style);
  for (const style of ["display:none", "display: none !important", "visibility:hidden", "font-size:0px", "height:0;overflow:hidden", "position:absolute;width:1px"]) assert.deepEqual(found(`<p style='${style}'><a href="https://x1.example/">best online casino</a></p>`), ["x1.example"], style);
  assert.deepEqual(found(`<div style="display:none"><div></div><a href="https://onlinecasino88.example/">here</a></div>`), ["onlinecasino88.example"], "the address of the website gives it away, also after an empty block");
  assert.deepEqual(found(`<span style="display:none">${[1, 2, 3].map((n) => `<a href="https://site${n}.example/">x</a>`).join("")}</span>`), ["site1.example", "site2.example", "site3.example"], "a list of unknown websites");
  assert.deepEqual(found(`<a style="position:absolute;left:-9000px" href="https://x2.example/">x</a>`), ["x2.example"]);
});
test("menus, pop-ups, share buttons and text that is only small are not hidden links", () => {
  for (const html of [
    `<nav style="display:none"><a href="https://www.garden.example/a/">A</a><a href="https://shop.garden.example/">Shop</a><a href="https://facebook.com/garden">f</a><a href="https://wa.me/1">w</a><a href="https://www.google.co.in/maps">map</a></nav>`,
    `<div style="display:none"><a href="https://booking-engine.example/">Book a visit</a></div>`, `<div style="height:0;overflow:hidden">An answer with a <a href="https://growers.example/">source</a></div>`,
    `<p style="font-size:0.9em"><a href="https://casino.example/">casino</a></p>`, `<div style="left:-170px"><a href="https://a.example/">a</a></div>`, `<a href="https://plants-abroad.example/">visible</a>`,
    `<!-- <div style="display:none"><a href="https://casino.example/">casino</a></div> -->`, `<script>var t='<div style="display:none"><a href="https://casino.example/">casino</a></div>'</script>`,
  ]) assert.deepEqual(found(html), [], html);
});

const own = { website: "https://garden.example", own: "garden hedges lawn care", languages: "English" }, AT = "2026-12-20T10:00:00.000Z";
const page = (path, more = {}) => ({ url: `https://garden.example${path}`, title: null, h1: null, status: 200, inSitemap: false, inReview: false, impressions: 0, ...more });
const spam = (pages) => spamResult(pages, own, { at: AT, opened: 1, notOpened: 0, searches: [], sources: { search: "ok", newest: "ok", sitemap: "ok" } });
const clean = [page("/")], audits = (pages, hidden = [], more = {}) => ({ health: { at: AT, spam: spam(pages), hidden: byHost(hidden), pagesRead: 12, pagesKnown: 20 }, ...more });
const view = (...x) => savedHealth(audits(...x));
test("one sentence for the whole result: hidden links are never under “nothing found”", () => {
  assert.equal(healthSays(null), "Not checked yet."); assert.equal(healthSays(view(clean)), "No spam and no hidden links found.");
  const links = view(clean, [{ url: PAGE, hosts: ["x1.example"] }]); assert.equal(healthSays(links), "No spam pages, but hidden links on 1 page."); assert.equal(pagesWithHidden(links), 1);
  assert.equal(healthSays(view([...clean, page("/online-casino/")], [{ url: PAGE, hosts: ["x1.example"] }])), "Spam found on the site. Hidden links on 1 page.");
  const older = savedHealth({ health: { at: AT, spam: spam(clean), hiddenLinks: 0, hiddenPages: [], pagesRead: 3 } }); assert.equal(pagesWithHidden(older), null, "a result of the older check says nothing about them"); assert.equal(healthSays(older), "No spam found.");
  assert.equal(savedHealth({ health: { spam: 3 } }), null); assert.match(healthSays(view([])), /Nothing could be checked|No spam|hidden/);
});
test("what a person calls fine is not listed again, until something else is found there", () => {
  const odd = page("/bar/", { title: "Slots" }), base = audits([...clean, odd], [{ url: PAGE, hosts: ["x1.example"] }, { url: `${PAGE}a/`, hosts: ["x1.example", "x2.example"] }]), why = base.health.spam.check[0].why, say = (key, w) => ({ key, why: w, at: AT, by: "Asha" });
  const fine = savedHealth({ ...base, healthFine: [say(pageKey(odd.url), why), say(linkKey("x1.example"), "")] });
  assert.deepEqual([fine.spam.check.length, fine.hidden.map((x) => x.host), pagesWithHidden(fine), fine.fine.length], [0, ["x2.example"], 1, 2]);
  assert.equal(savedHealth({ ...base, healthFine: [say(pageKey(odd.url), "Something else")] }).spam.check.length, 1, "another reason is a new finding");
  const jp = Array.from({ length: 6 }, (_, i) => page(`/n${i}/`, { title: "新製品のお知らせです" })), many = audits(jp); assert.equal(savedHealth(many).spam.foreign, 6);
  assert.equal(savedHealth({ ...many, healthFine: many.health.spam.check.slice(0, 2).map((p) => say(pageKey(p.url), p.why)) }).spam.foreign, 4, "the alert counts only what is left");
});
test("the most urgent thing comes first, and nothing is asked when all is done", () => {
  const live = page("/online-casino/"), x = { alerts: [], byHand: 2 }, next = (h, more = {}) => healthNext(h, { ...x, ...more })?.kind, hidden = [{ url: PAGE, hosts: ["x1.example"] }], alert = [{ title: "Check the new admin user", message: "1 new…" }];
  assert.equal(next(null), "first"); assert.equal(next(view([...clean, live], hidden), { alerts: alert }), "spam"); assert.equal(next(view(clean, hidden), { alerts: alert }), "links"); assert.equal(next(view(clean), { alerts: alert }), "alert");
  assert.equal(next(view([page("/", { title: "Online casino" })])), "words"); assert.equal(next(view([...clean, page("/bar/", { title: "Slots" })])), "look"); assert.equal(next(view(clean)), "people"); assert.equal(next(view(clean), { byHand: 0 }), undefined);
  assert.equal(next(savedHealth({ health: { at: AT, spam: spam([]), hidden: [], pagesRead: 0, pagesKnown: 0 } })), "connect", "no page known is not a pass");
});

// ─── The check ──────────────────────────────────────────
const C = "11111111-1111-4111-8111-111111111111", bad = `<div style="left:-9999px"><a href="https://x1.example/">x</a></div>`;
async function check(crawled, review, site) {
  const m = memoryDb({ indexStatus: crawled.map((r, i) => ({ id: `i${i}`, clientId: C, inSitemap: true, origin: "sitemap", crawledAt: new Date("2026-12-10"), ...r })), seoPages: review.map((p) => ({ clientId: C, ...p })) }, (sql, at) => { const r = at.indexStatus?.crawl; return /hiddenLinks/.test(sql) ? r?.hiddenLinks ?? null : /status/.test(sql) ? r?.status ?? null : undefined; });
  const saved = {}, opened = [];
  const api = load("lib/hack-check.ts", {
    "drizzle-orm": m.orm, "./db": { db: m.db, ...m.columns }, "./index-coverage": { tracked: () => true }, "./safe-fetch": { safeFetch: async (u) => { opened.push(u); const html = site[u]; if (html === undefined) throw new Error("no answer"); return { status: 200, text: async () => html }; } },
    "./seo-sop": { saveAudit: async (_, k, v) => { saved[k] = JSON.parse(JSON.stringify(v)); }, workflowRow: async () => ({ audits: saved }) }, "./hack-check-rules": rules, "./spam-check": { findSpam: async () => spam(clean) }, "./spam-rules": real("lib/spam-rules.ts"),
  });
  return { h: await api.healthCheck({ id: C }), saved, opened, api };
}
const url = (i) => `https://garden.example/p${i}/`, crawl = (i, hosts, status = 200) => ({ url: url(i), crawl: { status, ...(hosts ? { hiddenLinks: hosts } : {}) } });
test("every page that was read counts, the newest reading wins, and a page that had a link is read again", async () => {
  const r = await check([crawl(1, []), crawl(2, ["x1.example"]), crawl(3, null), crawl(4, ["x1.example"]), crawl(5, ["x9.example"], 404)], [{ url: `${url(1)}?`, audit: {} }, { url: "https://www.garden.example/p1", audit: { readAt: "2026-12-19T00:00:00Z", hidden: ["x2.example"] } }, { url: null, audit: {} }], { [url(2)]: "<p>clean now</p>", [url(4)]: bad });
  assert.deepEqual(r.h.hidden.map((x) => [x.host, x.pages]), [["x1.example", [url(4)]], ["x2.example", ["https://www.garden.example/p1"]]], "a page that gives no answer keeps its last reading");
  assert.deepEqual([r.h.pagesRead, r.h.pagesKnown], [3, 4]); assert.equal(r.opened.length, 3); assert.equal(r.saved.health.pagesRead, 3);
});
test("a link taken out of the footer is gone from all pages, also from those not opened again", async () => {
  const many = Array.from({ length: 60 }, (_, i) => crawl(i, ["x1.example"])), site = (html) => Object.fromEntries(many.map((r) => [r.url, html]));
  assert.deepEqual((await check(many, [], site("<p>clean</p>"))).h.hidden, []); const still = await check(many, [], { ...site("<p>clean</p>"), [url(3)]: bad }); assert.equal(still.opened.length, 40); assert.equal(still.h.hidden[0].n, 21, "one page still has it, so the rest is not taken for clean");
});
test("marking and taking it back", async () => {
  const { api, saved } = await check([], [], {}); await api.markFine(C, linkKey("x1.example"), "Ours", "Asha", true); await api.markFine(C, linkKey("x1.example"), "Ours", "Asha", true); assert.deepEqual(saved.healthFine.map((f) => [f.key, f.by]), [["link:x1.example", "Asha"]]);
  await api.markFine(C, linkKey("x1.example"), "", "Asha", false); assert.deepEqual(saved.healthFine, []); assert.ok(rules.isFineKey("link:x1.example") && !rules.isFineKey("health") && !rules.isFineKey("page:"));
});

// ─── The screen ─────────────────────────────────────────
async function screen(a, { ticks = {}, open = [], client = { id: C, name: "Garden", website: "https://garden.example", websiteType: "wordpress", gscSiteUrl: "x" }, wp = { siteUrl: "https://garden.example/" }, seen = null } = {}) {
  const m = memoryDb({ alerts: open.map((x) => ({ clientId: C, resolved: false, createdAt: new Date(), ...x })) });
  const s = load("components/hack-check.tsx", {
    ...parts, "drizzle-orm": m.orm, "@/lib/db": { db: m.db, ...m.columns }, "@/lib/alert-recheck-rules": real("lib/alert-recheck-rules.ts"), "@/lib/dates": real("lib/dates.ts"), "@/lib/format": real("lib/format.ts"), "@/lib/seo-pages": real("lib/seo-pages.ts"), "@/lib/website-type": real("lib/website-type.ts"), "@/lib/hack-check-rules": rules,
    "@/lib/queries": { findClient: async () => client, selectedClientId: async () => client?.id }, "@/lib/seo-sop": { workflowRow: async () => ({ audits: a, ticks }) }, "@/lib/settings": { getSetting: async () => (seen ? JSON.stringify(seen) : null) }, "@/lib/site-connections": { getConnection: async (_, kind) => (kind === "wordpress" ? wp : null) },
    "@/app/(app)/seo/sop-actions/actions": { healthCheck: "check", markHealthFine: "fine", tickItem: "tick" },
  });
  return draw(await s.SiteHealth({ searchParams: Promise.resolve({}) }));
}
const folds = (t) => all(t, "details").filter((d) => d.props.open !== undefined || d.props.id).map((d) => `${words(all(d, "summary")[0])}${d.props.open ? " *" : ""}`);
test("hidden links without a spam page are the one thing to do, and the box for them is open", async () => {
  const t = await screen(audits(clean, [{ url: PAGE, hosts: ["x1.example"] }])); assert.match(words(t), /Do this next: Take the hidden links out of 1 page/);
  assert.deepEqual(folds(t).slice(0, 2), ["Spam pages | None on 1 page", "Hidden links | On 1 page *"]); assert.match(words(t), /x1\.example is linked where no visitor sees it, on 1 page:/); assert.match(words(t), /Checked on 20 Dec 2026, 15:30/); assert.ok(!/UTC|No spam and no hidden/.test(words(t)));
  assert.match(words(t), /8 pages not read yet/, "what was not read is said");
});
test("never checked, nothing known and all done are three different screens", async () => {
  const never = words(await screen({})); assert.match(never, /Run the first check/); assert.ok(!/None on/.test(never));
  const none = words(await screen({ health: { at: AT, spam: spam([]), hidden: [], pagesRead: 0, pagesKnown: 0 } })); assert.match(none, /Nothing could be checked/); assert.match(none, /Not checked: no page is known yet/);
  const tick = { at: "2026-12-01T10:00:00.000Z", by: "Asha" }, done = await screen(audits(clean), { ticks: { "health.plugins": tick, "health.files": tick } }); assert.ok(!/Do this next/.test(words(done))); assert.match(words(done), /No spam and no hidden links found\. Checked on/); assert.match(words(done), /✓ Checked by Asha on 1 Dec 2026/);
});
test("an open alert about logins comes before the checks by hand, with what the Hub knows", async () => {
  const seen = { at: AT, published: null, leftPublished: null, admins: [{ id: 1, since: "2024-01-05T00:00:00" }, { id: 2, since: "2026-12-18T00:00:00" }], plugins: [{ plugin: "forms/forms.php", active: false, version: "1.2" }] };
  const w = words(await screen(audits(clean), { open: [{ type: "wp_new_admin", message: "1 new administrator account on the website." }], seen }));
  assert.match(w, /Do this next: Check the new admin user\. 1 new administrator account on the website\. Open the alert/); assert.match(w, /2 admin users, the newest since 18 Dec 2026/); assert.match(w, /forms 1\.2 \(off\)/); assert.match(w, /Admin users ↗/);
});
