/** Approvals for website changes: one card per page, each button says what happened to each part of a list, and the counter shows what is listed. */
import test from "node:test";
import assert from "node:assert/strict";
import { memoryDb } from "./fixtures/memory-db.mjs";
import { all, draw, el, load, real, texts, words } from "./fixtures/screen.mjs";

const DAY = 864e5, C = "11111111-1111-4111-8111-111111111111", D = "22222222-2222-4222-8222-222222222222", SITE = "https://garden.example";
let n = 0;
const change = (more = {}) => ({
  id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(++n).padStart(12, "0")}`, clientId: C, url: `${SITE}/hedges/`, field: "title", target: {}, before: "Hedges", after: "Hedge trimming", reason: "", source: "ctr", sourceId: null, route: "wordpress", status: "draft", applied: {}, error: null,
  createdAt: new Date(Date.now() - 5 * DAY), approvedAt: null, approvedBy: null, appliedAt: null, verifiedAt: null, rolledBackAt: null, ...more,
});

// ─── The buttons ────────────────────────────────────────
class PageChanged extends Error {}
/** The real actions, with a website that answers as told: `answers` by change id. Gives back where the person lands. */
function actions(changes, answers = {}, problems = new Map()) {
  const mem = memoryDb({ seoChanges: changes, seoIssues: [], contentIdeas: [], clients: [] }), sent = [];
  const send = async (id, by) => { sent.push([id, by]); const a = answers[id] ?? "verified"; if (a instanceof Error) throw a; return { ...mem.rows.seoChanges.find((r) => r.id === id), status: a }; };
  const api = load("app/(app)/onpage/actions.ts", {
    "drizzle-orm": mem.orm, "@/lib/db": { db: mem.db, ...mem.columns }, "@/lib/auth": { requirePermission: async () => ({ email: "me@x.example" }) }, "next/cache": { revalidatePath: () => {} }, "next/navigation": { redirect: (to) => { throw Object.assign(new Error("redirect"), { to }); } },
    "@/lib/advice": { adviceOf: async () => ({}), changeProblems: async () => problems }, "@/lib/onpage/changes": { PageChanged, olderThan: () => false, approveChange: send, releaseChange: send, rejectChange: async (id) => mem.rows.seoChanges.find((r) => r.id === id), rollbackChange: send, verifyChange: async (r) => ({ ...r, status: answers[r.id] ?? r.status }), notifySearchEngines: async (r) => ({ ...r, applied: { indexing: answers.search } }) },
    ...Object.fromEntries(["approval-rules", "live-rules", "verify", "change-view", "blocks"].map((f) => [`@/lib/onpage/${f}`, real(`lib/onpage/${f}.ts`)])),
  }, { loose: true });
  const press = async (name, fields) => { const fd = new FormData(); for (const [k, v] of Object.entries(fields)) for (const x of [v].flat()) fd.append(k, x); try { await api[name](fd); } catch (e) { if (!e.to) throw e; const u = new URL(e.to, "http://x"); return { ok: u.searchParams.get("ok"), error: u.searchParams.get("error"), to: u.pathname + u.hash }; } };
  return { press, sent };
}
test("Approve all: every part of the list is accounted for", async () => {
  const rows = Array.from({ length: 9 }, () => change()), [, changed, , failed, , broken, , queued, hand] = rows.map((r) => r.id);
  const a = actions([...rows, change({ status: "failed" }), change({ clientId: D })], { [changed]: new PageChanged("x"), [failed]: new Error("[wordpress] 500: {\"message\":\"No room\"}"), [queued]: "queued", [hand]: "manual" }, new Map([[broken, [{}]]]));
  const r = await a.press("approveAllOnpage", { clientId: C });
  assert.equal(a.sent.length, 8, "neither the one that breaks the rules, nor one that failed before, nor another client's"); assert.ok(a.sent.every(([, by]) => by === "me@x.example"));
  assert.match(r.error, /^4 sent to the website, 1 waits for the next pull request, 1 to make by hand on the website\./);
  assert.match(r.error, /1 change left for you to look at: it breaks the client's rules\./); assert.match(r.error, /1 change left for you to look at: the page says something else since it was written\./); assert.match(r.error, /WordPress answered 500: No room/);
});
test("Approve all: a list of 105 is sent completely", async () => {
  const a = actions(Array.from({ length: 105 }, () => change())), r = await a.press("approveAllOnpage", { clientId: C });
  assert.equal(a.sent.length, 105); assert.deepEqual([r.ok, r.error], ["105 sent to the website.", null]);
});
test("Approve both: only this page, and a redirect counts for its old address", async () => {
  const on = [change(), change({ field: "meta" })], from = change({ field: "redirect", url: `${SITE}/all/`, target: { from: `${SITE}/old/` } }), a = actions([...on, from, change({ url: `${SITE}/old-two/` })]);
  await a.press("approveAllOnpage", { clientId: C, url: `${SITE}/hedges/` }); assert.deepEqual(a.sent.map(([id]) => id), on.map((r) => r.id));
  a.sent.length = 0; await a.press("approveAllOnpage", { clientId: C, url: `${SITE}/old/` }); assert.deepEqual(a.sent.map(([id]) => id), [from.id]);
});
test("Go live all: only what was approved and held", async () => {
  const held = Array.from({ length: 3 }, () => change({ status: "approved", applied: { held: true } })), a = actions([...held, change(), change({ status: "approved" })], { [held[1].id]: "manual" });
  const r = await a.press("releaseOnpage", { clientId: C }); assert.deepEqual(a.sent.map(([id]) => id), held.map((h) => h.id)); assert.equal(r.ok, "2 sent to the website, 1 to make by hand on the website.");
});
test("one button, one answer, back at the same place", async () => {
  const d = change(), on = change({ status: "verified" }), a = actions([d, on], { [d.id]: new PageChanged("Not sent yet: look."), search: { bing: "Bing: Connect Bing Webmaster in Settings first.", google: "Sitemap resubmitted to Google" } });
  assert.deepEqual(await a.press("approveOnpage", { id: d.id, back: "/inbox?tab=website&client=c#change-1" }), { ok: null, error: "Not sent yet: look.", to: "/inbox#change-1" });
  assert.equal((await a.press("approveOnpage", { id: d.id, back: "https://evil.example/" })).to, "/inbox"); assert.equal((await a.press("approveOnpage", { id: d.id, back: "//evil.example/" })).to, "/inbox");
  assert.equal((await a.press("resubmitOnpage", { id: on.id })).ok, "Sitemap resubmitted to Google. Bing: Connect Bing Webmaster in Settings first.");
});
test("Check now: says how many are there, and promises another look only while the Hub still looks", async () => {
  const at = (d) => new Date(Date.now() - d * DAY), fresh = [change({ status: "live", appliedAt: at(1) }), change({ status: "live", appliedAt: at(1) })], old = change({ status: "manual", route: "manual", approvedAt: at(40) }), hand = change({ status: "manual", route: "manual", approvedAt: at(9) });
  const a = actions([...fresh, old, hand], { [fresh[0].id]: "verified" });
  assert.equal((await a.press("verifyOnpage", { id: fresh.map((r) => r.id) })).error, "The live page shows 1 of 2. The rest isn't there yet. A cache can take a few minutes. The Hub looks again by itself.");
  assert.equal((await a.press("verifyOnpage", { id: old.id })).error, "The live page doesn't show it yet. A cache can take a few minutes."); assert.match((await a.press("verifyOnpage", { id: hand.id })).error, /looks again by itself/);
  assert.equal((await a.press("verifyOnpage", { id: fresh[0].id })).ok, "Verified: the live page shows the new version.");
});
test("Not needed and Reject say what they did", async () => {
  const hand = change({ status: "manual", route: "manual", approvedAt: new Date() }), draft = change(), a = actions([hand, draft]);
  assert.equal((await a.press("rejectOnpage", { id: hand.id })).ok, "Taken off the list. Nothing changed on the website."); assert.match((await a.press("rejectOnpage", { id: draft.id })).ok, /^Rejected\. Nothing changed on the website\. You can put it back/);
});

// ─── The screen ─────────────────────────────────────────
const Button = ({ children, permission = "edit_content", formAction, name }) => el("button", { children, permission, formAction, name });
const ui = { Card: ({ title, actions, children }) => el("section", { children: [el("h2", { children: title }), actions, children] }), Badge: ({ children }) => el("span", { children }), Empty: ({ title, children }) => el("div", { children: [title, children] }) };
const screen = load("components/onpage.tsx", {
  "./ui": ui, "@/components/ui": ui, "@/components/client-link": { default: ({ href, children }) => el("a", { href, children }) }, "./client-widgets": { SubmitButton: Button }, "@/components/client-widgets": { SubmitButton: Button }, "./select": { Select: ({ children, name }) => el("select", { name, children }) }, "@/components/select": { Select: ({ children, name }) => el("select", { name, children }) },
  "./rule-problems": { RuleProblems: ({ hits, accept }) => (hits?.length ? el("p", { children: `RULES ${hits[0].text}${accept ? " [Approve anyway]" : ""}` }) : null) }, "./change-pair": { ChangePair: ({ before, after }) => el("p", { children: `${before} → ${after}` }) }, "./blocks-diff": { BlocksDiff: () => el("p", { children: "BLOCKS" }) },
  ...Object.fromEntries(["approval-rules", "live-rules", "change-view", "blocks", "fields"].map((f) => [`@/lib/onpage/${f}`, real(`lib/onpage/${f}.ts`)])), "@/lib/page-workbench-rules": real("lib/page-workbench-rules.ts"),
  "@/app/(app)/onpage/actions": { approveOnpage: "approve", rejectOnpage: "reject", approveAllOnpage: "approveAll", releaseOnpage: "release" },
}, { loose: true });
const names = new Map([[C, "Garden"], [D, "Handmade"]]), listed = (rows, more = {}) => draw(el(screen.OnpageApprovals, { rows, names, drafts: new Map([C, D].map((c) => [c, rows.filter((r) => r.clientId === c && r.status === "draft").length])), back: "/inbox", more: (k) => `/inbox?n=${k}`, ...more }));
const buttons = (s) => all(s, "button").map((b) => `${words(b)}${b.props.permission === "publish_content" ? "*" : ""}`);
test("screen: two changes of one page are one card with one button for both", async () => {
  const s = await listed([change(), change({ field: "meta", before: "", after: "We cut hedges." }), change({ url: `${SITE}/lawns/`, field: "h1" })]);
  assert.deepEqual(texts(s, "h2"), ["Website changes", "/hedges/ waiting since " + words(all(s, "h2")[1]).split("since ")[1], "/lawns/ waiting since " + words(all(s, "h2")[2]).split("since ")[1]]);
  const b = buttons(s); assert.equal(b[0], "Approve all (3)*"); assert.equal(b[1], "Approve both*"); assert.equal(b.filter((x) => x === "Reject").length, 3, "rejecting needs no right to publish");
  const t = words(s); assert.equal(t.match(/go live at once through the WordPress plugin/g).length, 1, "how they reach the website is said once"); assert.match(t, /Now on the page empty/); assert.match(t, /up to 320 characters/);
});
test("screen: what needs a look is said on the card", async () => {
  const s = words(await listed([
    change({ applied: { pageChangedAt: "2026-12-20T00:00:00Z", typed: "Typed by me" } }), change({ url: `${SITE}/b/`, status: "failed", error: '[wordpress] 403: {"message":"No rights"}' }),
    change({ url: `${SITE}/c/`, field: "redirect", target: { from: `${SITE}/old/` }, route: "manual" }), change({ url: `${SITE}/d/`, field: "noindex", before: "noindex", after: "index" }),
  ], { problems: new Map() }));
  assert.match(s, /Someone changed this after the draft was written\. Approving replaces it\./); assert.match(s, /This is what you typed last\. The draft said: “Hedge trimming”/); assert.match(s, /Didn't go live.*WordPress answered 403: No rights/);
  assert.match(s, /Old address https:\/\/garden\.example\/old\//); assert.match(s, /The Hub can't send this one by itself/); assert.match(s, /Hidden from Google.*Show in Google/);
});
test("screen: a long list shows 20 pages, then more, and the button for all still says all", async () => {
  const rows = Array.from({ length: 47 }, (_, i) => change({ url: `${SITE}/p${i}/` })), s = await listed(rows), t = words(s);
  assert.equal(all(s, "h2").length, 21); assert.match(t, /Approve all \(47\)/); assert.match(t, /Show 20 more pages \(27 left\)/); assert.ok(all(s, "a").some((a) => a.props.href === "/inbox?n=40"));
  assert.match(words(await listed(rows, { limit: 40 })), /Show 7 more pages \(7 left\)/); assert.doesNotMatch(words(await listed(rows, { limit: 60 })), /more page/);
});
test("screen: approved by the autopilot, for a website the Hub can send to and for one it can't", async () => {
  const held = (r, k = 8) => Array.from({ length: k }, (_, i) => change({ ...r, url: `${SITE}/h${i}/`, status: "approved", applied: { held: true } })), show = (rows) => draw(el(screen.HeldChanges, { rows, names, back: "/inbox" }));
  const a = words(await show(held({}))); assert.match(a, /^Ready to go live \(8\)/); assert.match(a, /Go live all \(8\)/); assert.match(a, /2 more/);
  const b = words(await show(held({ route: "manual" }))); assert.match(b, /^Approved, to make by hand \(8\)/); assert.match(b, /List all as tasks \(8\)/); assert.doesNotMatch(b, /Go live/);
});

// ─── The counter ────────────────────────────────────────
test("the counter shows what is listed: drafts, what didn't go live, and what waits for Go live", async () => {
  const rows = [change(), change({ status: "failed" }), change({ status: "approved", applied: { held: true } }), change({ status: "approved" }), change({ status: "rejected" }), change({ status: "verified" }), change({ clientId: D })];
  const empty = ["contentIdeas", "adChanges", "socialPosts", "gbpReviews", "gbpChanges", "gbpItems", "creatorCollabs", "creatorMessages"], mem = memoryDb({ seoChanges: rows, ...Object.fromEntries(empty.map((t) => [t, []])) }, (sql, at) => (/ \? 'held'/.test(sql) ? "held" in at.seoChanges.applied : true));
  // Counting is the database's part: each row stands for one here.
  const one = (q) => new Proxy(q, { get: (t, k) => (k === "then" ? (ok, no) => t.then((list) => ok(list.map((r) => ({ ...r, n: 1 }))), no) : (...a) => one(t[k](...a))) });
  const { inboxCounts } = load("lib/inbox.ts", { "drizzle-orm": { ...mem.orm, count: () => 1 }, "@/lib/db": { ...mem.columns, db: { select: (c) => one(mem.db.select(c)) } }, "@/lib/report-queue": { waitingReports: async () => [] }, "@/lib/seo-autopilot": { pendingApprovals: async () => [] }, "@/lib/idea-queue": { ideaOnly: () => undefined, recentIdea: () => undefined }, "@/lib/idea-queue-rules": real("lib/idea-queue-rules.ts"), "@/lib/gbp-scope": { linkedItem: undefined, linkedLocation: undefined, linkedReview: undefined }, "@/lib/channel-data": { channelCondition: () => undefined }, "@/lib/creator-collab-rules": { OPEN_MESSAGES: [] }, "@/lib/inbox-sections": real("lib/inbox-sections.ts") });
  const c = await inboxCounts([C]); assert.equal(c.counts.website, 3);
  assert.deepEqual((await inboxCounts(null)).byTab.website, [{ clientId: C, n: 3 }, { clientId: D, n: 1 }]);
});
