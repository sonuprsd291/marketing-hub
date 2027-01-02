/** Approve, Go live, Roll back and Back to Approvals, on a made-up website: newer text is never lost without a question, and nothing is said that the page doesn't show. */
import test from "node:test";
import assert from "node:assert/strict";
import { adviceFor } from "../lib/advice-rules.ts";
import { memoryDb } from "./fixtures/memory-db.mjs";
import { load, real } from "./fixtures/screen.mjs";

const DAY = 864e5, WP = "11111111-1111-4111-8111-111111111111", HAND = "22222222-2222-4222-8222-222222222222", PAGE = "https://garden.example/hedges/";
let n = 0;
const change = (more = {}) => ({
  id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(++n).padStart(12, "0")}`, clientId: WP, url: PAGE, field: "title", target: {}, before: "Hedges", after: "Hedge trimming in Testabad", reason: "", source: "ctr", sourceId: null, route: "wordpress", status: "draft", applied: {}, error: null,
  createdAt: new Date(Date.now() - 5 * DAY), approvedAt: null, approvedBy: null, appliedAt: null, verifiedAt: null, rolledBackAt: null, ...more,
});
const live = (more = {}) => change({ status: "verified", appliedAt: new Date(Date.now() - 2 * DAY), verifiedAt: new Date(Date.now() - 2 * DAY), approvedAt: new Date(Date.now() - 2 * DAY), approvedBy: "a@x.example", applied: { provider: "wordpress", before: "Hedges" }, ...more });

/** The Hub with these changes, in front of a small website the test can edit. */
function hub(changes, { avoid = "", page = { title: "Hedges", meta: "We cut hedges.", h1: "Hedges" } } = {}) {
  const site = { pages: { [PAGE]: { ...page } }, down: false, stuck: false, refuse: null, sent: 0 }, learnt = [], released = [], undone = [];
  const mem = memoryDb({ seoChanges: changes, clients: [{ id: WP, name: "Garden", website: "https://garden.example", websiteType: "wordpress", sitemapUrl: null, gscSiteUrl: "sc-domain:garden.example" }, { id: HAND, name: "Handmade", website: "https://hand.example", websiteType: "custom", sitemapUrl: null, gscSiteUrl: null }], contentIdeas: [], seoIssues: [], siteConnections: [], seoWorkflow: [], seoPages: [] });
  const key = (u) => { const x = new URL(u); x.search = ""; return x.href; };
  const html = (p) => `<html><head><title>${p.title ?? ""}</title><meta name="description" content="${p.meta ?? ""}">${p.robots ? `<meta name="robots" content="${p.robots}">` : ""}${p.canonical ? `<link rel="canonical" href="${p.canonical}">` : ""}</head><body><h1>${p.h1 ?? ""}</h1>${p.body ?? ""}</body></html>`;
  const safeFetch = async (u) => { const p = site.pages[key(u)]; if (site.down) throw new Error("no answer"); return { ok: !!p && !p.status, status: p ? p.status ?? 200 : 404, url: p?.to ?? key(u), headers: new Headers(p?.location ? { location: p.location } : {}), text: async () => html(p ?? {}), body: null }; };
  const wordpressFor = () => ({ dbsApply: async ({ url, field, value }) => { if (site.refuse) throw new Error(site.refuse); site.sent++; const p = site.pages[key(url)], name = field === "noindex" ? "robots" : field, before = p[name] ?? ""; if (!site.stuck) p[name] = value; return { before, object: {}, engine: "yoast" }; } });
  const rules = adviceFor({ name: "Garden", website: null, profile: { avoid }, services: [], rules: [], keywords: [] });
  const api = load("lib/onpage/changes.ts", {
    ...Object.fromEntries(["fields", "verify", "live-rules", "code-edit", "blocks"].map((f) => [`./${f}`, real(`lib/onpage/${f}.ts`)])), ...Object.fromEntries(["advice-rules", "ai-learning-rules", "tech-rules", "shopify-scopes", "seo-sop-site", "schema-plan"].map((f) => [`../${f}`, real(`lib/${f}.ts`)])),
    "drizzle-orm": mem.orm, "../db": { db: mem.db, ...mem.columns }, "../advice": { adviceOf: async () => rules }, "../ai-learning": { recordFeedback: async (f) => learnt.push(f) }, "../sitemap": { sitemapList: () => [], fetchSitemapUrls: async () => [] },
    "../wp-plugin": {}, "../tech-fix": { submitUrlsToBing: async () => {}, submitSitemapToGoogle: async () => {} }, "../settings": { getSetting: async () => null, setSetting: async () => {} }, "../safe-fetch": { safeFetch },
    "../site-connections": { getConnection: async (id, kind) => (id === WP && kind === "wordpress" ? { id: "c", siteUrl: "https://garden.example" } : null), publicView: () => ({ data: { dbsPlugin: { version: "9.0.0", engine: "yoast" } } }), wordpressFor, shopifyFor: () => ({}), refreshWpPlugin: async () => null, refreshShopifyScopes: async () => null },
    "./repos": { getRepo: async () => null, repoClient: () => ({}) }, "../seo-safe": { freezeReason: async () => null, recordRelease: async (r) => { released.push(r.id); }, riskFor: async () => ({ level: "none", text: "" }), undoRelease: async (r) => { undone.push(r.id); } },
  });
  return { ...api, site, at: site.pages[PAGE], row: (id) => mem.rows.seoChanges.find((r) => r.id === id), rows: mem.rows.seoChanges, learnt, released, undone };
}
const ME = "me@x.example";

test("approve: the page still says what the draft replaces, so it goes live at once", async () => {
  const d = change(), h = hub([d]), r = await h.approveChange(d.id, ME);
  assert.equal(r.status, "verified"); assert.equal(h.at.title, d.after); assert.equal(r.applied.before, "Hedges"); assert.equal(r.approvedBy, ME);
  assert.deepEqual(h.learnt.map((f) => f.outcome), ["approved"]); assert.deepEqual([...new Set(h.released)], [d.id]);
});
test("approve: somebody changed the page since, so the first click only says what is there now", async () => {
  const d = change(), h = hub([d], { page: { title: "Hedges and lawns, since May", h1: "Hedges" } });
  await assert.rejects(h.approveChange(d.id, ME), (e) => e instanceof h.PageChanged && /not the one this draft was written for any more\. It now says “Hedges and lawns, since May”/.test(e.message));
  assert.equal(h.site.sent, 0); assert.equal(h.row(d.id).status, "draft"); assert.equal(h.row(d.id).before, "Hedges and lawns, since May", "the card shows today's text"); assert.ok(h.row(d.id).applied.pageChangedAt);
  const r = await h.approveChange(d.id, ME);
  assert.equal(r.status, "verified"); assert.equal(r.applied.before, "Hedges and lawns, since May"); assert.equal(r.applied.pageChangedAt, undefined);
  await h.rollbackChange(d.id, ME);
  assert.equal(h.at.title, "Hedges and lawns, since May", "the undo brings back the newer text, not the one from before the draft");
});
test("approve: changed once more after the question, or a day later, it asks again", async () => {
  const d = change(), h = hub([d], { page: { title: "Newer" } });
  await assert.rejects(h.approveChange(d.id, ME), h.PageChanged);
  h.row(d.id).applied.pageChangedAt = new Date(Date.now() - DAY).toISOString(); h.at.title = "Newer still";
  await assert.rejects(h.approveChange(d.id, ME), /It now says “Newer still”/); assert.equal(h.site.sent, 0);
});
test("approve: the autopilot never answers the question for a person", async () => {
  const d = change(), h = hub([d], { page: { title: "Newer" } });
  for (let i = 0; i < 3; i++) await assert.rejects(h.approveChange(d.id, h.AUTOPILOT), h.PageChanged);
  assert.equal(h.at.title, "Newer"); assert.equal(h.site.sent, 0);
});
test("approve: nothing is asked when nothing would be lost", async () => {
  for (const [name, page, more] of [
    ["the page already says it", { title: "Hedge trimming in Testabad" }], ["only the spelling of a space or a quote differs", { title: "  HEDGES " }],
    ["the page has none", { title: "" }], ["the page can't be read", { title: "Just a moment..." , body: "Checking your browser before accessing" }],
    ["a page that says nothing about Google is no news", { title: "Hedges" }, { field: "noindex", before: "", after: "noindex" }],
    ["the address is written in another way", { canonical: "https://www.garden.example/hedges" }, { field: "canonical", before: PAGE, after: "https://garden.example/all-hedges/" }],
  ]) { const d = change(more), h = hub([d], { page }); assert.ok(["verified", "live"].includes((await h.approveChange(d.id, ME)).status), name); }
  const d = change(), h = hub([d]); h.site.down = true;
  assert.equal((await h.approveChange(d.id, ME)).status, "live", "the website doesn't answer the Hub, but the plugin took it");
});
test("approve: typed text is never lost", async () => {
  const d = change({ field: "h1", before: "Hedges", after: "Hedge trimming" }), h = hub([d]), long = "Hedge ".repeat(50).trim();
  await assert.rejects(h.approveChange(d.id, ME, long), /too long/);
  assert.equal(h.row(d.id).applied.typed, long); assert.equal(h.row(d.id).after, "Hedge trimming", "the draft itself stays"); assert.equal(h.row(d.id).status, "draft");
  const r = await h.approveChange(d.id, ME, "Hedges, trimmed by hand");
  assert.equal(h.at.h1, "Hedges, trimmed by hand"); assert.equal(r.applied.typed, undefined);
  assert.equal(h.learnt[0].aiText, "h1: Hedge trimming"); assert.equal(h.learnt[0].finalText, "h1: Hedges, trimmed by hand");
});
test("approve: text that breaks the client's rules stays in the box, and the Hub still learns from the first version", async () => {
  const d = change(), h = hub([d], { avoid: "Never use the word cheap." });
  await assert.rejects(h.approveChange(d.id, ME, "Cheap hedge trimming"), /breaks the client's rules/);
  assert.equal(h.row(d.id).after, "Cheap hedge trimming"); assert.equal(h.row(d.id).applied.suggested, d.after); assert.equal(h.site.sent, 0);
  const r = await h.approveChange(d.id, ME, "Cheap hedge trimming", true);
  assert.equal(r.status, "verified"); assert.equal(r.applied.rulesAccepted, true); assert.equal(h.learnt[0].aiText, `title: ${d.after}`);
});
test("approve: the website refuses it, and its answer is said in words", async () => {
  const d = change(), h = hub([d]); h.site.refuse = '[wordpress] 403: {"code":"rest_forbidden","message":"Sorry, you are not allowed to do that."}';
  const r = await h.approveChange(d.id, ME);
  assert.equal(r.status, "failed"); assert.equal(r.error, "WordPress answered 403: Sorry, you are not allowed to do that.");
  h.site.refuse = null; assert.equal((await h.approveChange(d.id, ME)).status, "verified", "and it can be approved again");
});
test("go live: a change the autopilot approved is held back the same way", async () => {
  const d = change({ status: "approved", applied: { held: true }, approvedBy: "Autopilot" }), h = hub([d], { page: { title: "Newer" } });
  await assert.rejects(h.releaseChange(d.id, ME), /press Go live/); assert.equal(h.row(d.id).applied.held, true, "it still waits"); assert.equal(h.site.sent, 0);
  const r = await h.releaseChange(d.id, ME);
  assert.equal(r.status, "verified"); assert.equal(r.approvedBy, `Autopilot, released by ${ME}`); assert.equal(r.applied.held, undefined); assert.equal(r.applied.before, "Newer");
});

test("roll back: an older change can't be undone while a newer one is live", async () => {
  const old = live({ appliedAt: new Date(Date.now() - 9 * DAY), after: "First try" }), next = live({ applied: { before: "First try" }, before: "First try", after: "Second try" }), h = hub([old, next], { page: { title: "Second try" } });
  await assert.rejects(h.rollbackChange(old.id, ME), (e) => e instanceof h.NewerLive && /a newer SEO title went live on .+ Roll that one back first/.test(e.message));
  assert.equal(h.at.title, "Second try");
  await h.rollbackChange(next.id, ME); assert.equal(h.at.title, "First try");
  const r = await h.rollbackChange(old.id, ME); assert.equal(h.at.title, "Hedges"); assert.equal(r.applied.undoSeen, true); assert.equal(r.applied.undoneBy, ME); assert.deepEqual(h.undone, [next.id, old.id]);
});
test("roll back: somebody edited the page after it went live, so it asks once", async () => {
  const d = live(), h = hub([d], { page: { title: "Written by the owner" } });
  await assert.rejects(h.rollbackChange(d.id, ME), /someone changed the SEO title after this went live\. It now says “Written by the owner”/);
  assert.equal(h.at.title, "Written by the owner"); assert.equal(h.row(d.id).status, "verified");
  await h.rollbackChange(d.id, ME); assert.equal(h.at.title, "Hedges");
});
test("roll back: a theme that prints the shop's name around the title is no edit", async () => {
  const d = live(), h = hub([d], { page: { title: "Hedge trimming in Testabad - Garden" } });
  assert.equal((await h.rollbackChange(d.id, ME)).status, "rolled_back");
});
test("roll back: it says so when the live page still shows the newer text, and nothing when the page can't be read", async () => {
  const d = live(), h = hub([d], { page: { title: d.after } }); h.site.stuck = true;
  assert.equal((await h.rollbackChange(d.id, ME)).applied.undoSeen, false);
  const e = live(), g = hub([e]); g.site.down = true;
  assert.equal("undoSeen" in (await g.rollbackChange(e.id, ME)).applied, false);
});
test("roll back: what was made by hand is undone by hand", async () => {
  const d = live({ clientId: HAND, route: "manual", appliedAt: null }), h = hub([d]);
  await assert.rejects(h.rollbackChange(d.id, ME), /made by hand, so it has to be undone on the website by hand/);
});

test("back to Approvals: a rejected one keeps its text, one that was live starts again", async () => {
  const no = change({ status: "rejected", applied: { rejectedBy: ME, rejectedAt: "2026-12-01T00:00:00Z", riskAccepted: true } }), h = hub([no]);
  const r = await h.reopenChange(no.id);
  assert.equal(r.status, "draft"); assert.deepEqual(r.applied, { riskAccepted: true }); assert.ok(Date.now() - r.createdAt < 5000, "it waits since now");
  const was = live({ status: "rolled_back", rolledBackAt: new Date(), applied: { before: "Hedges", outcome28: {}, undoneBy: ME } }), g = hub([was]), s = await g.reopenChange(was.id);
  assert.deepEqual([s.status, s.before, s.applied, s.appliedAt, s.verifiedAt, s.approvedBy], ["draft", "Hedges", {}, null, null, null]);
});
test("back to Approvals: not while a newer one for the same spot waits, and not while its undo is a pull request", async () => {
  const no = change({ status: "rejected" }), open = change({ after: "Another idea" }), h = hub([no, open]);
  await assert.rejects(h.reopenChange(no.id), /A newer change for this is already waiting/);
  const meta = change({ status: "rejected", field: "meta" }), g = hub([meta, open]); assert.equal((await g.reopenChange(meta.id)).status, "draft", "another field of the page is another spot");
  const pr = live({ status: "rolled_back", applied: { revertPrUrl: "https://github.com/x/y/pull/1" } }), f = hub([pr]); await assert.rejects(f.reopenChange(pr.id), /pull request of its own/);
});
test("a draft that is written anew waits since now", async () => {
  const d = change(), h = hub([d]), r = await h.proposeChange({ clientId: WP, url: PAGE, field: "title", after: "Hedges cut in a day", source: "manual" });
  assert.equal(r.id, d.id); assert.equal(h.rows.length, 1); assert.ok(Date.now() - r.createdAt < 5000); assert.equal(r.before, "Hedges");
});
test("structured data typed by hand: only the Hub's own block is replaced, and nothing in it is lost", async () => {
  const ld = (v, cls) => `<script type="application/ld+json"${cls ? ` class="${cls}"` : ""}>${JSON.stringify(v)}</script>`, crumbs = { "@type": "BreadcrumbList" }, kinds = (r) => JSON.parse(r.after)["@graph"].map((x) => x["@type"]);
  const h = hub([], { page: { title: "Hedges", body: ld({ "@type": "Organization" }) + ld({ "@context": "https://schema.org", "@graph": [crumbs] }, "dbs-seo-schema") } }), typed = JSON.stringify({ "@context": "https://schema.org", "@type": "VideoObject", name: "Tour" });
  const r = await h.proposeChange({ clientId: WP, url: PAGE, field: "schema", after: typed }); assert.deepEqual(kinds(r), ["BreadcrumbList", "VideoObject"]); assert.match(r.before, /BreadcrumbList/); assert.doesNotMatch(r.before, /Organization/, "the theme's own label isn't shown as replaced");
  const again = await h.proposeChange({ clientId: WP, url: PAGE, field: "schema", after: JSON.stringify({ "@type": "Service" }) }); assert.equal(again.id, r.id); assert.deepEqual(kinds(again), ["BreadcrumbList", "VideoObject", "Service"], "the draft that waited is kept as well");
  await assert.rejects(h.proposeChange({ clientId: WP, url: PAGE, field: "schema", after: JSON.stringify({ "@type": "Organization" }) }), /already has exactly this structured data/);
  const was = hub([live({ field: "schema", after: JSON.stringify({ "@graph": [crumbs] }) })]), next = await was.proposeChange({ clientId: WP, url: PAGE, field: "schema", after: typed }); assert.deepEqual(kinds(next), ["BreadcrumbList", "VideoObject"], "also when the page shows an older copy of itself");
});
test("the page is gone: said in words, without a code", async () => {
  const d = live({ status: "live" }), h = hub([d]); delete h.site.pages[PAGE];
  await assert.rejects(h.verifyChange(h.row(d.id)), /no longer on the website/);
});

// ─── Looking at the live page again ─────────────────────
test("what the Hub looks at again: sent changes first, work done by hand once a day at its own hour, and never for ever", () => {
  const { toLookAt, stillWatched } = real("lib/onpage/live-rules.ts"), now = Date.parse("2026-12-20T10:20:00Z"), ago = (d) => new Date(now - d * DAY);
  const sent = [1, 3, 6].map((d) => live({ status: "live", appliedAt: ago(d) })), old = live({ status: "live", appliedAt: ago(8) }), hand = Array.from({ length: 105 }, () => change({ status: "manual", route: "manual", approvedAt: ago(20) })), late = change({ status: "manual", approvedAt: ago(31) });
  const now1 = toLookAt([...hand, late, old, ...sent], now);
  assert.deepEqual(now1.slice(0, 3).map((r) => r.id), sent.map((r) => r.id), "105 tasks don't push out what was just sent");
  assert.ok(now1.length > 3 && now1.length < 12, "a few of the 105 in each run");
  const day = new Set(); for (let h = 0; h < 24; h++) for (const r of toLookAt(hand, now + h * 36e5)) day.add(r.id);
  assert.equal(day.size, 105, "all of them within a day"); assert.ok(!stillWatched(late, now) && !stillWatched(old, now) && !stillWatched(change(), now));
  assert.equal(toLookAt(Array.from({ length: 90 }, () => live({ status: "live", appliedAt: ago(1) })), now).length, 40);
});

// ─── What the website answered ──────────────────────────
test("an answer of the website is shown in words", () => {
  const { siteAnswer } = real("lib/onpage/live-rules.ts");
  for (const [raw, said] of [
    ['[wordpress] 404: {"code":"x","message":"not found"}', "WordPress answered 404: not found"],
    ['[wordpress] 401: {"code":"no","message":"You may not \\"edit\\" this post.","data":{"sta', 'WordPress answered 401: You may not "edit" this post.'],
    ["[wordpress] 403: <!doctype html><html><body>Blocked</body></html>", "WordPress answered 403."], ['[shopify] 422: {"errors":{"title":["too long"]}}', "Shopify answered 422."],
    ["Not rolled back: [github] 409: branch moved on", "Not rolled back: GitHub answered 409: branch moved on"], ["Connect WordPress first.", "Connect WordPress first."],
  ]) assert.equal(siteAnswer(raw), said);
});

// ─── The Approvals screen: how waiting changes are arranged ─
test("one card per page: what didn't go live first, then the newest, and a redirect belongs to its old address", () => {
  const { byPage, mainRoute } = real("lib/onpage/approval-rules.ts"), at = (d) => new Date(Date.parse("2026-12-20T00:00:00Z") - d * DAY), A = "https://x.example/a/", B = "https://x.example/b/", C = "https://x.example/c/";
  const cards = byPage([
    change({ url: A, field: "alt", createdAt: at(1) }), change({ url: A, field: "title", createdAt: at(4) }), change({ url: A, field: "meta", createdAt: at(2) }),
    change({ url: B, field: "redirect", target: { from: C }, createdAt: at(0) }), change({ url: B, field: "h1", status: "failed", createdAt: at(9) }),
  ]);
  assert.deepEqual(cards.map((p) => [p.url, p.rows.map((r) => r.field), p.drafts]), [[B, ["h1"], 0], [C, ["redirect"], 1], [A, ["title", "meta", "alt"], 3]]);
  assert.equal(cards[2].since.getTime(), at(4).getTime(), "waiting since the oldest of them");
  assert.equal(mainRoute([{ route: "github" }, { route: null }, { route: "manual" }]), "manual"); assert.equal(mainRoute([]), "manual");
});
test("the reason: one line, what is lost on purpose always, and no old page names", () => {
  const { reasonParts } = real("lib/onpage/approval-rules.ts"), of = (reason, source = "ctr") => reasonParts({ reason, source });
  assert.deepEqual(of("SEO SOP · hedge trimming: fits the page\nSecond\n\nThird"), { first: "hedge trimming: fits the page", more: ["Second", "Third"], loss: null });
  assert.equal(of("CTR Rewriter (automatic): option 1").first, "option 1"); assert.equal(of("").first, "");
  const r = of("Merge them\n\nAccepted loss: 40 clicks a month"); assert.equal(r.loss, "Accepted loss: 40 clicks a month"); assert.deepEqual(r.more, []);
  assert.deepEqual(of("Link to /a/\nSentence: see hedges\nWhy: both are about hedges\nLink to /b/\nWhy: both are about hedges", "internal_links"), { first: "both are about hedges", more: [], loss: null });
});
test("how long it waits, and what structured data adds", () => {
  const { waitingSince, schemaKinds } = real("lib/onpage/approval-rules.ts"), now = new Date("2027-01-02T10:00:00Z");
  assert.equal(waitingSince(new Date("2027-01-01T20:00:00Z"), now), "waiting since today", "it is already the 2nd in India");
  assert.equal(waitingSince(new Date("2026-12-27T10:00:00Z"), now), "waiting since 27 Dec"); assert.match(waitingSince(new Date("2026-01-27T10:00:00Z"), now), /^waiting since 27 Jan 2026$/);
  assert.deepEqual(schemaKinds('{"@graph":[{"@type":"Service","provider":{"@type":"Organization"}},{"@type": "FAQPage","mainEntity":[{"@type":"Question"}]},{"@type":"Service"}]}'), ["Service", "FAQPage"]); assert.deepEqual(schemaKinds("not json"), []);
});
test("an address that isn't one is explained", () => {
  const { cleanValue } = real("lib/onpage/fields.ts");
  for (const v of ["/old-page/", "garden.example/a", "ftp://x.example/a"]) assert.throws(() => cleanValue("redirect", v), (e) => e.message === `Type the full page address, starting with https://. “${v}” is not one.`);
  assert.throws(() => cleanValue("canonical", " "), /^Error: Type the full page address, starting with https:\/\/\.$/); assert.equal(cleanValue("canonical", "https://x.example"), "https://x.example/");
});
