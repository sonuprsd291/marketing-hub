/** History & results: one line per page and day, its state, what it still needs and what it did to the clicks; the nightly measuring behind it, and the weekly e-mail. */
import test from "node:test";
import assert from "node:assert/strict";
import { byName, cameFrom, filterLines, filterOf, historyLines, nextNeed, stateOf, weekOf, whatChanged } from "../lib/change-history-rules.ts";
import { memoryDb } from "./fixtures/memory-db.mjs";
import { all, draw, el, load, real, texts, words } from "./fixtures/screen.mjs";

const DAY = 864e5, NOW = Date.parse("2026-12-20T10:00:00Z"), ago = (d, from = NOW) => new Date(from - d * DAY), C = "11111111-1111-4111-8111-111111111111", D = "22222222-2222-4222-8222-222222222222", A = "https://garden.example/hedges/", B = "https://garden.example/lawns/";
let n = 0;
const change = (more = {}) => ({
  id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(++n).padStart(12, "0")}`, clientId: C, url: A, field: "title", target: {}, before: "Hedges", after: "Hedge trimming", reason: "", source: "ctr", sourceId: null, route: "wordpress", status: "verified", applied: {}, error: null,
  createdAt: ago(12), approvedAt: ago(10), approvedBy: "asha@x.example", appliedAt: ago(10), verifiedAt: ago(10), rolledBackAt: null, ...more,
});
const idea = (more = {}) => ({ id: `bbbbbbbb-bbbb-4bbb-8bbb-${String(++n).padStart(12, "0")}`, clientId: C, type: "ctr_rewrite", title: "Hedges", status: "done", createdAt: ago(40), ...more, data: { page: A, doneAt: ago(30).toISOString(), ...more.data } });
const stats = (clicks, impressions = 2000) => ({ clicks, impressions, ctr: impressions ? (clicks / impressions) * 100 : 0, position: 8 });
const result = (verdict, at = ago(1), more = {}) => ({ verdict, basis: "clicks", expected: 40, before: stats(40), after: stats(verdict === "worse" ? 10 : 90), measuredAt: at.toISOString(), ...more });
const lines = (changes, ideas = [], noClicks) => historyLines(changes, ideas, noClicks, NOW);

test("where a change stands", () => {
  for (const [state, more, replaced] of [
    ["failed", { status: "failed" }], ["by_hand", { status: "manual", route: "manual" }], ["held", { status: "approved", applied: { held: true } }], ["waiting", { status: "approved" }], ["waiting", { status: "queued", route: "github" }], ["pull_request", { status: "queued", route: "github", applied: { prUrl: "u" } }],
    ["checking", { status: "live", appliedAt: ago(0.2) }], ["not_seen", { status: "live", appliedAt: ago(2) }], ["not_seen", { status: "live", appliedAt: ago(0.2), error: "moved" }], ["live", {}], ["replaced", {}, true], ["undone", { status: "rolled_back" }], ["rejected", { status: "rejected" }],
  ]) assert.equal(stateOf(change(more), replaced, NOW), state, JSON.stringify(more));
});
test("one line per page, day and state", () => {
  const l = lines([change(), change({ field: "meta" }), change({ field: "alt", target: { src: "a.jpg" } }), change({ field: "h1", status: "rejected", applied: { rejectedAt: ago(10).toISOString() } }), change({ url: B }), change({ url: "http://www.garden.example/hedges", field: "schema" }), change({ field: "content", appliedAt: ago(4), verifiedAt: ago(4) }), change({ clientId: D })]);
  assert.deepEqual(l.map((x) => [x.clientId === C ? x.page : "other client", x.state, x.what]), [
    [A, "live", "Page text"], [A, "live", "SEO title, meta description and 2 more"], [A, "rejected", "H1 heading"], [B, "live", "SEO title"], ["other client", "live", "SEO title"],
  ]);
});
test("what changed, in words", () => {
  const of = (...f) => whatChanged(f.map((field) => ({ field })));
  assert.equal(of("title", "meta"), "SEO title and meta description"); assert.equal(of("alt", "alt", "alt"), "Alt text of 3 images"); assert.equal(of("alt"), "Image alt text"); assert.equal(of("title", "meta", "h1"), "SEO title, meta description and H1 heading"); assert.equal(of("redirect"), "Redirect");
});
test("the day is India's day, and a redirect stands under its old address", () => {
  const l = lines([change({ appliedAt: new Date("2026-12-01T19:00:00Z") }), change({ field: "meta", appliedAt: new Date("2026-12-02T08:00:00Z") }), change({ field: "redirect", url: B, target: { from: "https://garden.example/old/" } })]);
  assert.equal(l.length, 2); assert.equal(l.find((x) => x.what === "Redirect").page, "https://garden.example/old/");
});
test("an older title is replaced by a newer one; an older text may still be on the page", () => {
  const old = change({ appliedAt: ago(30), verifiedAt: ago(30) }), next = change(), t1 = change({ field: "content", appliedAt: ago(31), verifiedAt: ago(31) }), t2 = change({ field: "content", appliedAt: ago(5), verifiedAt: ago(5) });
  const l = lines([old, next, t1, t2]), by = (r) => l.find((x) => x.changes.includes(r));
  assert.equal(by(old).state, "replaced"); assert.equal(by(old).later.id, next.id); assert.equal(by(t1).state, "live"); assert.equal(by(next).state, "live");
});
test("work that became a website change is not listed a second time, and one result is one result", () => {
  const i = idea({ data: { outcome: result("improved") } }), twin = [change({ sourceId: i.id }), change({ field: "meta", sourceId: i.id })], alone = idea({ type: "refresh", data: { page: B } });
  const l = lines(twin, [i, alone]); assert.equal(l.length, 2); assert.equal(filterLines(l, "improved").length, 1); assert.deepEqual(l.map((x) => [x.state, x.what]), [["live", "SEO title and meta description"], ["done", "Page text"]]);
  const no = lines([change({ status: "rejected", sourceId: i.id })], [i]); assert.deepEqual(no.map((x) => [x.state, !!x.result]).sort(), [["done", true], ["rejected", false]], "a rejected copy says nothing about the work that was done");
});
test("a title the Hub wrote into Shopify itself is live until it is undone; only work nobody sent from here is by hand", () => {
  const sent = idea({ data: { doneAt: undefined, applied: { at: ago(3).toISOString() }, outcome: result("improved") } }), back = idea({ data: { page: B, applied: { at: ago(9).toISOString(), undoneAt: ago(1).toISOString() }, outcome: result("worse") } });
  const l = lines([], [sent, back, idea({ data: { page: `${B}x` } })]), by = (i) => l.find((x) => x.id === i.id);
  assert.deepEqual([by(sent).state, by(sent).at.toISOString(), by(sent).result.verdict], ["live", ago(3).toISOString(), "improved"]);
  assert.deepEqual([by(back).state, by(back).at.toISOString(), by(back).result, by(back).due], ["undone", ago(1).toISOString(), null, null], "the old title is back, so nothing is measured any more");
  assert.deepEqual(["open", "live", "undone"].map((f) => filterLines(l, f).length), [0, 2, 1]);
});
test("the first result: 38 days after a change, 24 after a rewrite, never for what clicks can't judge or without Search Console", () => {
  const due = (c, i = [], no) => lines(c, i, no)[0].due?.toISOString().slice(0, 10) ?? null, on = (d) => new Date(ago(10).getTime() + d * DAY).toISOString().slice(0, 10), i = idea();
  assert.equal(due([change()]), on(38)); assert.equal(due([change({ sourceId: i.id })], [i]), on(24)); assert.equal(due([change({ field: "noindex" })]), null); assert.equal(due([change({ field: "og_title" })]), null);
  assert.equal(due([change()], [], new Set([C])), null); assert.equal(due([change({ status: "rejected" })]), null); assert.equal(due([change({ applied: { outcome28: result("no_change") } })]), null);
  assert.equal(filterLines(lines([change()], [], new Set([C])), "later").length, 0);
});
test("two results on one line: what needs a decision is said first", () => {
  const l = lines([change({ applied: { outcome28: result("improved") } }), change({ field: "content", applied: { outcome28: result("worse") } })]); assert.equal(l[0].result.verdict, "worse");
});
test("filters: the groups hold every line once, and earlier addresses still work", () => {
  const l = lines([change(), change({ url: B, status: "failed" }), change({ url: B, status: "rejected" }), change({ url: B, status: "rolled_back", rolledBackAt: ago(2) }), change({ status: "manual", route: "manual", field: "h1" }), change({ status: "approved", field: "alt" }), change({ status: "live", appliedAt: ago(3), field: "meta" })], [idea({ data: { page: B } })]);
  const sizes = ["open", "live", "undone"].map((f) => filterLines(l, f).length); assert.deepEqual(sizes, [4, 2, 2]); assert.equal(filterLines(l, "all").length, 8);
  assert.deepEqual(["done", "active", "waiting", "improved", "", undefined, "nonsense", "constructor"].map(filterOf), ["live", "open", "open", "improved", "all", "all", "all", "all"]);
});
test("the one next step: what stands still first, bad news only while it is news", () => {
  const f = (...c) => nextNeed(lines(c), NOW), failed = change({ status: "failed" }), held = change({ url: B, status: "approved", applied: { held: true } }), hand = change({ status: "manual", route: "manual", field: "h1" }), lost = (d, more = {}) => change({ applied: { outcome28: result("worse", ago(d)) }, ...more });
  assert.equal(f(failed, held, hand).title, "One change on /hedges/ didn't go live"); assert.equal(f(held, hand).state, "held"); assert.equal(f(hand, lost(1)).state, "by_hand");
  assert.equal(f(lost(1)).title, "One change on /hedges/ cost clicks"); assert.equal(f(lost(20)), null); assert.equal(f(lost(1, { status: "rolled_back" })), null, "already rolled back"); assert.equal(f(change()), null);
  assert.equal(f(hand, change({ status: "manual", route: "manual", url: B })).title, "2 changes have to be made by hand");
});
test("who and from where, by name", () => {
  const names = new Map([["asha@x.example", "Asha Rao"]]);
  assert.equal(byName("Asha@x.example", names), "Asha Rao"); assert.equal(byName("Autopilot, released by asha@x.example", names), "Autopilot, released by Asha Rao"); assert.equal(byName("gone@x.example", names), "gone"); assert.equal(byName(null, names), "");
  assert.equal(cameFrom({ source: "manual", sourceId: null, field: "title" }), "Added by hand"); assert.equal(cameFrom({ source: "manual", sourceId: "claude:1", field: "title" }), "Added by Claude"); assert.equal(cameFrom({ source: "ctr", sourceId: null, field: "title" }), "Suggested by Titles & descriptions"); assert.equal(cameFrom({ source: "sop", sourceId: null, field: "schema" }), "Suggested by Schema");
});
test("the week: what went live, what was judged, and what waits for somebody", () => {
  const l = lines([change({ appliedAt: ago(3), verifiedAt: ago(3) }), change({ url: B, applied: { outcome28: result("improved", ago(2)) } }), change({ url: B, field: "h1", appliedAt: ago(60), verifiedAt: ago(60), applied: { outcome28: result("not_enough_data", ago(2)) } }), change({ field: "meta", status: "failed" })]), w = weekOf(l, NOW - 7 * DAY);
  assert.deepEqual([w.live.length, w.results.map((x) => x.page), w.needs.map((x) => x.state)], [1, [B], ["failed"]]);
});

// ─── Measuring, every night ─────────────────────────────
/** The real measuring, for these changes. `broken`: sites Google gives an error for. */
function measuring(changes, { broken = [], gsc = { [C]: "sc-domain:garden.example", [D]: "sc-domain:hand.example" } } = {}) {
  const asked = [], mem = memoryDb({ seoChanges: changes, contentIdeas: [], clients: [C, D].map((id) => ({ id, gscSiteUrl: gsc[id] ?? null })) }, (sql, at, values) => {
    if (/case when/.test(sql)) return at.seoChanges.field === "redirect" ? at.seoChanges.after : "";
    if (/is not null/.test(sql)) return "outcome28" in at.seoChanges.applied;
    if (/\|\|/.test(sql)) return { ...at.seoChanges.applied, ...JSON.parse(values.find((v) => typeof v === "string")) };
  });
  const api = load("lib/seo-outcomes.ts", { "drizzle-orm": mem.orm, "./db": { db: mem.db, ...mem.columns }, "./onpage/live-rules": real("lib/onpage/live-rules.ts"), "./seo-outcome-math": real("lib/seo-outcome-math.ts"), "./integrations/google": { gscQuery: async (site, q) => { const page = q.dimensionFilterGroups?.[0].filters[0].expression; asked.push(page ?? site); if (broken.includes(site)) throw new Error("no access"); return [{ clicks: 50, impressions: 2000, ctr: 0.025, position: 8 }]; } } });
  const has = (r) => "outcome28" in mem.rows.seoChanges.find((x) => x.id === r.id).applied;
  return { run: api.measureChangeOutcomes, has, asked, row: (r) => mem.rows.seoChanges.find((x) => x.id === r.id) };
}
const real10 = (d) => ({ appliedAt: new Date(Date.now() - d * DAY), verifiedAt: new Date(Date.now() - d * DAY) });
test("measuring: each change once, 38 days on, with what else was saved on it kept", async () => {
  const due = change({ ...real10(40), applied: { provider: "wordpress", before: "Hedges" } }), early = change({ ...real10(37), url: B }), m = measuring([due, early]);
  assert.equal(await m.run(), 1); assert.ok(m.has(due) && !m.has(early)); assert.equal(m.row(due).applied.before, "Hedges"); assert.equal(m.row(due).applied.outcome28.verdict, "no_change"); assert.equal(await m.run(), 0, "never twice");
});
test("measuring: work made by hand counts from the day it was seen on the page", async () => {
  const hand = change({ route: "manual", ...real10(45), appliedAt: null }), m = measuring([hand]); assert.equal(await m.run(), 1); assert.ok(m.has(hand));
});
test("measuring: what can never get a result doesn't hold up the rest", async () => {
  const never = [...Array.from({ length: 50 }, (_, i) => change({ ...real10(40), field: "noindex", url: `${A}${i}/` })), ...Array.from({ length: 50 }, (_, i) => change({ ...real10(40), clientId: D, url: `${A}d${i}/` }))], due = change(real10(90)), m = measuring([...never, due], { gsc: { [C]: "sc-domain:garden.example" } });
  assert.equal(await m.run(5), 1); assert.ok(m.has(due)); assert.ok(!never.some(m.has));
});
test("measuring: a title that was replaced too soon is left out, one that had its four weeks is not", async () => {
  const short = change({ ...real10(50) }), next = change({ ...real10(40) }), long = change({ ...real10(120), url: B }), later = change({ ...real10(60), url: B }), m = measuring([short, next, long, later]);
  await m.run(); assert.deepEqual([short, next, long, later].map(m.has), [false, true, true, true]);
});
test("measuring: a client Google refuses is given up after two tries, the others still get their results", async () => {
  const bad = Array.from({ length: 30 }, (_, i) => change({ ...real10(40), clientId: D, url: `https://hand.example/${i}/` })), good = Array.from({ length: 3 }, (_, i) => change({ ...real10(60), url: `${A}${i}/` })), m = measuring([...bad, ...good], { broken: ["sc-domain:hand.example"] });
  assert.equal(await m.run(), 3); assert.ok(good.every(m.has)); assert.equal(new Set(m.asked.filter((u) => u.startsWith("https://hand.example/"))).size, 2);
});
test("measuring: a redirect is judged on both addresses together", async () => {
  const r = change({ ...real10(40), field: "redirect", url: B, after: B, target: { from: "https://garden.example/old/" } }), m = measuring([r]); await m.run();
  assert.deepEqual([...new Set(m.asked.filter((u) => u.startsWith("https")))].sort(), [B, "https://garden.example/old/"].sort()); assert.equal(m.row(r).applied.outcome28.before.clicks, 100);
});

// ─── The weekly e-mail ──────────────────────────────────
const rules = real("lib/change-history-rules.ts"), paths = real("lib/page-workbench-rules.ts"), pages = real("lib/seo-pages.ts");
async function email({ lines: list = [], drafts = {}, ideas = [], clients = [{ id: C, name: "Garden & Co", active: true }, { id: D, name: "Quiet", active: true }] }) {
  let sent = null; const mem = memoryDb({ clients, contentIdeas: [] }), fresh = Object.assign(Promise.resolve(ideas), {});
  const db = { select: (c) => (c ? { from: () => ({ where: () => ({ groupBy: () => fresh }) }) } : mem.db.select()) };
  const api = load("lib/seo-digest.ts", { "drizzle-orm": mem.orm, "./db": { db, ...mem.columns }, "./change-history": { changeHistory: async () => ({ lines: list, drafts: new Map(Object.entries(drafts)) }) }, "./change-history-rules": rules, "./email": { sendEmail: async (m) => { sent = m; } }, "./notify-settings": { emailWanted: async () => true }, "./page-workbench-rules": paths, "./seo-pages": pages, "./settings": { getSetting: async () => "team@x.example", SETTING_KEYS: {}, isConfigured: { smtp: async () => true }, agencyName: async () => "Agency" } });
  const before = process.env.APP_URL; process.env.APP_URL = "https://hub.example"; try { assert.equal(await api.emailSeoDigest(), !!sent); } finally { if (before === undefined) delete process.env.APP_URL; else process.env.APP_URL = before; } return sent;
}
test("weekly e-mail: what needs you, what went live, what it brought; a client with nothing new is left out", async () => {
  const day = (d) => new Date(Date.now() - d * DAY), now = (more) => change({ approvedAt: day(3), appliedAt: day(3), verifiedAt: day(3), ...more });
  const l = historyLines([now(), now({ url: B, field: "h1", status: "failed" }), now({ url: B, field: "title", appliedAt: day(45), verifiedAt: day(45), applied: { outcome28: result("improved", day(1)) } })], []), m = await email({ lines: l, drafts: { [C]: 2 }, ideas: [{ id: C, n: 1 }] });
  const t = m.html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  assert.match(t, /Garden &amp; Co 2 changes wait for your approval 1 approved change needs you : didn't go live \(1\) Went live: SEO title of \/hedges\/ Results: SEO title of \/lawns\/: improved, 40 → 90 clicks in 28 days 1 new idea in /); assert.ok(!t.includes("Quiet")); assert.match(m.html, /href="https:\/\/hub\.example\/seo\/changes\?status=open&amp;client=/);
  assert.equal(await email({}), null, "a quiet week sends nothing");
});

// ─── The screen ─────────────────────────────────────────
const Button = ({ children, permission = "edit_content" }) => el("button", { children, permission });
const ui = {
  PageHeader: ({ title, description }) => el("h1", { children: [title, " ", description] }), Flash: () => null, Badge: ({ children }) => children, Empty: ({ title, children }) => el("div", { children: [title, " ", children] }), Card: ({ title, children }) => el("section", { children: [title, children] }), Field: ({ label, children }) => el("label", { children: [label, children] }),
  NextStepCard: ({ title, children, action }) => el("div", { role: "next", children: [title, ". ", children, " ", action] }), Numbers: ({ cells }) => el("dl", { children: cells.filter(Boolean).map((c) => el("div", { children: `${c.label} ${c.value}` })) }), Fold: ({ title, hint, children, id, open }) => el("details", { id, open, children: [el("summary", { children: [title, " | ", hint] }), children] }),
};
async function screen(changes, { ideas = [], drafts = {}, client = { id: C, name: "Garden", gscSiteUrl: "x", website: "https://garden.example" }, sp = {} } = {}) {
  const clients = [{ id: C, name: "Garden", gscSiteUrl: "x" }, { id: D, name: "Handmade", gscSiteUrl: "y" }], list = historyLines(changes, ideas, client?.gscSiteUrl === null ? new Set([C]) : new Set());
  const { ChangeHistory } = load("components/change-history.tsx", {
    "./ui": ui, "@/components/client-link": { default: ({ href, children }) => el("a", { href, children }) }, "./client-widgets": { SubmitButton: Button }, "./channel-tools": { CopyText: ({ label }) => el("button", { children: label }) }, "./permissions": { Can: ({ children }) => children }, "./select": { Select: () => null }, "./change-pair": { ChangePair: ({ before, after }) => `${before} → ${after}` }, "./onpage": { Value: ({ v }) => v || "empty" }, "./open-fold": { OpenFold: () => null },
    "@/lib/change-history": { changeHistory: async () => ({ lines: list, drafts: new Map(Object.entries(drafts)) }), changeTexts: async () => new Map(changes.map((r) => [r.id, r])), teamNames: async () => new Map([["asha@x.example", "Asha Rao"]]) }, "@/lib/change-history-rules": rules,
    "@/lib/dates": real("lib/dates.ts"), "@/lib/format": real("lib/format.ts"), "@/lib/page-workbench-rules": paths, "@/lib/seo-pages": pages, ...Object.fromEntries(["change-view", "blocks", "fields", "live-rules", "approval-rules"].map((f) => [`@/lib/onpage/${f}`, real(`lib/onpage/${f}.ts`)])), "@/lib/onpage/repos": { getRepo: async () => null },
    "@/lib/site-connections": { getConnection: async (_id, kind) => (kind === "wordpress" ? {} : null), publicView: () => ({ data: { dbsPlugin: { version: "2.1", engine: "yoast" } } }) }, "@/lib/queries": { activeClients: async () => clients, findClient: async () => client, selectedClientId: async () => client?.id, one: (v) => v },
  }, { loose: true });
  return draw(el(ChangeHistory, { searchParams: Promise.resolve(sp) }));
}
const buttons = (s) => all(s, "button").map((b) => `${words(b)}${b.props.permission === "publish_content" ? "*" : ""}`), day = (d) => new Date(Date.now() - d * DAY), fresh = (more) => change({ approvedAt: day(3), appliedAt: day(3), verifiedAt: day(3), ...more });
test("screen: each state shows only the buttons that do something", async () => {
  const of = async (more) => { const b = buttons(await screen([fresh(more)])); return b.slice(0, b.indexOf("Send to Approvals")); };
  assert.deepEqual(new Set(await of({})), new Set(["Roll back*", "Ask Google and Bing to read it again"])); assert.deepEqual(new Set(await of({ status: "manual", route: "manual", appliedAt: null, verifiedAt: null })), new Set(["Check now", "Copy the new text", "Not needed"]));
  assert.deepEqual(await of({ status: "rejected" }), ["Back to Approvals"]); assert.deepEqual(await of({ status: "rolled_back", rolledBackAt: day(1) }), ["Back to Approvals"]); assert.deepEqual(await of({ status: "rolled_back", rolledBackAt: day(1), applied: { revertPrUrl: "https://github.com/x/y/pull/2" } }), []);
  assert.deepEqual(await of({ status: "failed" }), []); assert.deepEqual(await of({ status: "approved", applied: { held: true } }), []); assert.deepEqual(new Set(await of({ status: "live" })), new Set(["Check now", "Roll back*"])); assert.deepEqual(await of({ route: "manual" }), ["Ask Google and Bing to read it again"], "made by hand: nothing to roll back");
});
test("screen: names, not e-mail addresses and codes", async () => {
  const t = words(await screen([fresh({ applied: { indexing: { bing: "Bing: no key" } } })])); assert.match(t, /Suggested by Titles & descriptions, approved by Asha Rao on .+, through the WordPress plugin\./); assert.doesNotMatch(t, /@|Bing: no key|outcome|ctr_/);
  assert.match(t, /writes titles and descriptions into Yoast SEO/); assert.match(words(await screen([fresh({ status: "manual", route: "manual", error: '[wordpress] 403: {"message":"No rights"}' })])), /WordPress answered 403: No rights/);
});
test("screen: what comes first, and what it says about results", async () => {
  const next = async (...a) => texts(await screen(...a), (x) => x.props.role === "next");
  assert.deepEqual(await next([fresh({ status: "failed" }), fresh()]), ["One change on /hedges/ didn't go live. The card in Approvals says why. Approve it there again. Open Approvals"]);
  assert.match((await next([fresh()], { drafts: { [C]: 3 } }))[0], /^3 changes wait for your approval\./); assert.deepEqual(await next([fresh()]), []);
  assert.match((await next([fresh({ status: "failed" })], { client: null }))[0], /^Garden: One change on/); assert.match((await next([fresh({ status: "failed" }), fresh({ clientId: D, status: "failed" })], { client: null }))[0], /^2 changes didn't go live/);
  const t = words(await screen([fresh(), fresh({ url: B, applied: { outcome28: result("worse", day(1)) } })])); assert.match(t, /The first result can be there on \d+ \w+\./); assert.match(t, /Got worse: 40 → 10 clicks in 28 days\. About 30 fewer than if the page had moved like the rest of the site\. Write a better one , or roll it back\./);
});
test("screen: no Search Console is not “no result yet”", async () => {
  const t = words(await screen([fresh()], { client: { id: C, name: "Garden", gscSiteUrl: null, website: null } })); assert.match(t, /No results yet for Garden\. Search Console shows/); assert.doesNotMatch(t, /Not measured yet|first result/i);
});
test("screen: opens on everything, 30 lines at first", async () => {
  const many = Array.from({ length: 70 }, (_, i) => fresh({ url: `${A}${i}/` })), s = await screen(many); assert.equal(all(s, (x) => x.type === "details" && x.props.id?.startsWith("h-")).length, 30); assert.match(words(s), /Show 30 older \(40 left\)/); assert.match(words(await screen(many, { sp: { n: "60" } })), /Show 10 older \(10 left\)/);
  assert.match(words(await screen([])), /No changes yet A change is listed here once it is approved/); assert.match(words(await screen([fresh()], { sp: { status: "undone" } })), /Nothing here Show everything/);
});
