/** Alert retesting on a made-up client, against the local database: npm run test:alerts */
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
const { db, alerts, alertEvents, clients, metricsDaily, settings, aiUsage, aiCache } = await import("../lib/db/index.ts");
const { eq, and, asc, gte, inArray } = await import("drizzle-orm");
const { runAlerts } = await import("../lib/jobs/alerts.ts");
const { latestAlerts, saveCheck, closeAlerts, reopenAlert } = await import("../lib/alert-store.ts");
const { emptyChecked, recheckSecurity } = await import("../lib/alert-recheck-rules.ts");
const { securityAlerts } = await import("../lib/site-security-rules.ts");
const { daysAgo } = await import("../lib/dates.ts");
let c;
const one = async (type) => (await latestAlerts(c.id, [type])).get(type), count = async (type) => (await db.select().from(alerts).where(and(eq(alerts.clientId, c.id), eq(alerts.type, type)))).length;
const story = async (id) => (await db.select().from(alertEvents).where(eq(alertEvents.alertId, id)).orderBy(asc(alertEvents.at))).map((e) => e.kind);
const spend = (date, spend, leads) => db.insert(metricsDaily).values({ clientId: c.id, source: "meta", date, spend, leads, impressions: 100, clicks: 10 }).onConflictDoUpdate({ target: [metricsDaily.clientId, metricsDaily.source, metricsDaily.date], set: { spend, leads } });
const snap = (admins) => ({ at: "", published: null, leftPublished: null, plugins: null, admins: admins && admins.map((id) => ({ id, since: null })) });
const security = async (day, prev, cur) => { const rows = await latestAlerts(c.id, ["wp_new_admin"]), x = emptyChecked(); x.found.push(...securityAlerts(prev, cur)); recheckSecurity(rows, cur, x); return saveCheck(c.id, day, rows, x); };
before(async () => { [c] = await db.insert(clients).values({ name: "ZZ Alerts Test", metaAdAccountId: "act_zz" }).returning(); for (let i = 2; i < 10; i++) await spend(daysAgo(i), 5000, 10); });
after(async () => { await db.delete(clients).where(eq(clients.id, c.id)); });

test("zero leads: stays open while ads can't be read, closes when leads are back, reopens on the same row", async () => {
  await spend(daysAgo(1), 5000, 0);
  assert.equal((await runAlerts(c, new Set(["meta"]))).length, 1);
  await db.update(alerts).set({ day: daysAgo(5), lastDay: daysAgo(5) }).where(eq(alerts.clientId, c.id));
  await spend(daysAgo(1), 5000, 9);
  await runAlerts(c, new Set());
  let a = await one("meta_zero_leads"); assert.ok(!a.resolved); assert.equal(a.checkState, "unknown");
  await runAlerts(c, new Set(["meta"]));
  a = await one("meta_zero_leads"); assert.ok(a.resolved); assert.equal(a.closedHow, "auto");
  await spend(daysAgo(1), 5000, 0);
  assert.equal((await runAlerts(c, new Set(["meta"]))).length, 1);
  a = await one("meta_zero_leads"); assert.ok(!a.resolved); assert.equal(await count("meta_zero_leads"), 1);
  assert.deepEqual(await story(a.id), ["opened", "auto", "reopened"]);
  assert.equal((await runAlerts(c, new Set(["meta"]))).length, 0, "a second run the same day sends nothing");
});
test("a stopped account is not called fixed because its average has dropped", async () => {
  await db.delete(metricsDaily).where(eq(metricsDaily.clientId, c.id));
  await db.insert(alerts).values({ clientId: c.id, type: "meta_stopped", severity: "critical", message: "x", day: daysAgo(20) });
  await runAlerts(c, new Set(["meta"])); assert.ok(!(await one("meta_stopped")).resolved);
  await spend(daysAgo(1), 10, 0); await runAlerts(c, new Set(["meta"])); assert.ok((await one("meta_stopped")).resolved);
});
test("a shop whose ads sell less than they cost is warned once, and it closes when sales pass spend", async () => {
  await db.delete(metricsDaily).where(eq(metricsDaily.clientId, c.id)); await db.delete(alerts).where(eq(alerts.clientId, c.id));
  const day = (i, purchaseRevenue) => db.insert(metricsDaily).values({ clientId: c.id, source: "meta", date: daysAgo(i), spend: 1500, impressions: 900, clicks: 60, purchases: 4, purchaseRevenue }).onConflictDoUpdate({ target: [metricsDaily.clientId, metricsDaily.source, metricsDaily.date], set: { purchaseRevenue } });
  for (let i = 1; i <= 28; i++) await day(i, 1390);
  const shop = { ...c, businessType: "ecommerce" }, { performance } = await import("../lib/mcp-tools.ts");
  assert.equal((await runAlerts({ ...shop, services: ["seo"] }, new Set())).length, 0);
  assert.ok(!(await runAlerts({ ...c, businessType: "lead_gen" }, new Set(["meta"]))).some((x) => x.type === "meta_losing_money"), "lead clients are not judged on sales");
  assert.ok((await runAlerts(shop, new Set(["meta"]))).some((x) => x.type === "meta_losing_money")); assert.equal((await one("meta_losing_money")).severity, "critical");
  const p = await performance(shop, { days: 28 }); assert.equal(p.paidTotal.roas, 0.93); assert.ok(p.paidTotal.warning); assert.ok(!("costPerLead" in p.paidTotal)); assert.equal(p.sources.meta.costPerPurchase, 375);
  assert.ok("costPerLead" in (await performance({ ...c, businessType: "lead_gen" }, { days: 28 })).paidTotal);
  for (let i = 1; i <= 28; i++) await day(i, 3000);
  await runAlerts(shop, new Set()); assert.ok(!(await one("meta_losing_money")).resolved, "Meta could not be read");
  await runAlerts(shop, new Set(["meta"])); assert.ok((await one("meta_losing_money")).resolved);
});
test("new admin: kept while the account exists, closed once it is deleted, back if it returns", async () => {
  await security(daysAgo(6), snap([1]), snap([1, 5]));
  await security(daysAgo(5), snap([1, 5]), snap([1, 5])); let a = await one("wp_new_admin"); assert.ok(!a.resolved); assert.equal(a.checkState, "still");
  await security(daysAgo(4), snap([1, 5]), snap(null)); assert.ok(!(await one("wp_new_admin")).resolved, "users could not be read");
  await security(daysAgo(3), snap([1, 5]), snap([1])); a = await one("wp_new_admin"); assert.equal(a.closedHow, "auto");
  await security(daysAgo(2), snap([1]), snap([1, 5])); a = await one("wp_new_admin"); assert.ok(!a.resolved); assert.equal(await count("wp_new_admin"), 1);
});
test("who closed it is kept; “This was us” ignores that account but not another", async () => {
  let a = await one("wp_new_admin");
  assert.equal(await closeAlerts([a], "ours", "Asha", "Our developer"), 1); assert.equal(await closeAlerts([a], "fixed", "Ravi", null), 0, "already closed");
  a = await one("wp_new_admin"); assert.deepEqual([a.closedHow, a.closedBy, a.note, a.quiet, !!a.closedAt], ["ours", "Asha", "Our developer", true, true]);
  await security(daysAgo(1), snap([1, 5]), snap([1, 5])); assert.ok((await one("wp_new_admin")).resolved);
  await security(daysAgo(1), snap([1, 5]), snap([1, 5, 9])); a = await one("wp_new_admin"); assert.ok(!a.resolved); assert.match(a.message, /user id 9\)/); assert.equal(a.note, null);
  assert.equal(await closeAlerts([a], "fixed", "Ravi", null), 1);
  await security(daysAgo(0), snap([1, 5, 9]), snap([1, 5, 9])); a = await one("wp_new_admin"); assert.ok(!a.resolved, "marked resolved but account 9 is still there");
  await closeAlerts([a], "ours", "Asha", null); a = await one("wp_new_admin"); assert.ok(await reopenAlert(a, "Asha")); assert.deepEqual((await one("wp_new_admin")).evidence.items.sort(), ["5", "9"]);
});
test("put away stays closed over daily checks, keeps its reason out of reports, and is refused for critical alerts", async () => {
  const say = (message, severity = "warning") => ({ type: "broken_pages", severity, message }), check = async (d, f) => { const rows = await latestAlerts(c.id, ["broken_pages"]), x = emptyChecked(); x.found.push(f); return saveCheck(c.id, d, rows, x); };
  await check(daysAgo(3), say("3 pages are not found (404): /a")); let a = await one("broken_pages");
  assert.equal(await closeAlerts([a], "away", "Asha", "Old pages"), 1); a = await one("broken_pages");
  assert.deepEqual([a.resolved, a.closedHow, a.quiet, a.note], [true, "away", true, null]);
  assert.equal((await db.select().from(alertEvents).where(eq(alertEvents.alertId, a.id))).find((e) => e.kind === "away").note, "Old pages");
  assert.deepEqual(await check(daysAgo(2), say("4 pages are not found (404): /a")), []); assert.ok((await one("broken_pages")).resolved);
  assert.equal((await check(daysAgo(1), say("12 pages are not found (404): /a"))).length, 1); assert.ok(!(await one("broken_pages")).resolved);
  await db.update(alerts).set({ severity: "critical" }).where(eq(alerts.id, a.id)); assert.equal(await closeAlerts([await one("broken_pages")], "away", "Asha", null), 0);
  await db.delete(alerts).where(eq(alerts.id, a.id));
});
test("an explanation goes when the alert's text changes, and stays when it doesn't", async () => {
  await security(daysAgo(0), snap([1]), snap([1, 21])); let a = await one("wp_new_admin"); assert.ok(!a.resolved);
  const set = () => db.update(alerts).set({ aiExplanation: "about account 21", aiExplainedAt: new Date() }).where(eq(alerts.id, a.id));
  await set(); await security(daysAgo(0), snap([1, 21]), snap([1, 21])); a = await one("wp_new_admin"); const text = a.message; assert.equal(a.aiExplanation, "about account 21");
  await security(daysAgo(0), snap([1, 21]), snap([1, 21, 22])); a = await one("wp_new_admin"); assert.notEqual(a.message, text); assert.equal(a.aiExplanation, null); assert.ok(a.aiExplainedAt, "so the daily job explains it again");
});
test("explanations older than the last check are cleared once and written again for today's text", async () => {
  const { explainOpenAlerts } = await import("../lib/alert-explain.ts"), { saveAiProviders } = await import("../lib/service-config.ts"), { readExplanation, storeExplanation } = await import("../lib/alert-explain-rules.ts");
  const keys = ["alert_explanations_match_text", "ai_connection_config", "ai_features", "ai_last_used"], before = await db.select().from(settings).where(inArray(settings.key, keys)), began = new Date(), realFetch = globalThis.fetch;
  const OLD = storeExplanation({ why: "Two other plugins were added.", next: "Ask who added those two.", confidence: "medium" }), hours = (n) => new Date(Date.now() - n * 3600000);
  // Seen again the day after it opened and explained that same day, then reworded by a retest, which is not a new sighting: lastDay never passes the day of the explanation.
  const add = async (type, x = {}) => (await db.insert(alerts).values({ clientId: c.id, type, severity: "warning", message: `Text of today for ${type}`, day: daysAgo(3), lastDay: daysAgo(2), evidence: { items: ["b"] }, aiExplanation: OLD, aiExplainedAt: hours(48), checkedAt: hours(1), checkState: "still", ...x }).returning())[0];
  const now = async (a) => (await db.select().from(alerts).where(eq(alerts.id, a.id)))[0];
  let asked = 0;
  globalThis.fetch = async (url, init) => {
    assert.match(String(url), /^http:\/\/127\.0\.0\.1:9\/v1\/chat\/completions$/, "nothing else is called"); asked++;
    const text = /^Alert \([^)]*\): (.*)$/m.exec(JSON.parse(init.body).messages[1].content)[1];
    return Response.json({ choices: [{ message: { content: JSON.stringify({ why: `About: ${text}`, next: "Ask the team who did it.", confidence: "medium" }) } }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
  };
  try {
    await db.delete(settings).where(inArray(settings.key, keys));
    await saveAiProviders(true, [{ id: "zz-test", label: "Test", preset: "custom", tier: "free", priority: 1, enabled: true, apiKey: "", baseUrl: "http://127.0.0.1:9/v1", model: "test" }]);
    const stale = await add("zz_reworded"), fresh = await add("zz_explained_after_check", { aiExplainedAt: hours(0) }), closed = await add("zz_closed", { resolved: true });
    const r = await explainOpenAlerts([c.id]); assert.deepEqual(r.errors, []); assert.ok(r.explained >= 1 && asked === r.explained);
    const a = await now(stale); assert.equal(readExplanation(a.aiExplanation).why, "About: Text of today for zz_reworded"); assert.ok(a.aiExplainedAt >= began);
    assert.equal((await now(fresh)).aiExplanation, OLD); assert.equal((await now(closed)).aiExplanation, OLD, "history is left alone");
    // Once: from here on the text decides, so the next check with the same text keeps it.
    await db.update(alerts).set({ checkedAt: new Date(Date.now() + 1000) }).where(eq(alerts.id, stale.id)); const n = asked;
    await explainOpenAlerts([c.id]); assert.equal(asked, n); assert.equal((await now(stale)).aiExplanation, a.aiExplanation);
  } finally {
    globalThis.fetch = realFetch;
    await db.delete(settings).where(inArray(settings.key, keys)); if (before.length) await db.insert(settings).values(before);
    await db.delete(aiUsage).where(eq(aiUsage.providerId, "zz-test")); await db.delete(aiCache).where(and(eq(aiCache.feature, "Alert explainer"), gte(aiCache.createdAt, began)));
  }
});

test("ads the client doesn't buy raise nothing and close what was open; a long stop is reworded", async () => {
  await db.delete(metricsDaily).where(eq(metricsDaily.clientId, c.id)); await db.delete(alerts).where(eq(alerts.clientId, c.id));
  await spend(daysAgo(30), 5000, 10);
  await db.insert(alerts).values({ clientId: c.id, type: "meta_stopped", severity: "critical", message: "Meta Ads stopped spending yesterday", day: daysAgo(29) });
  assert.equal((await runAlerts(c, new Set(["meta"]))).length, 0, "no new email for an old problem");
  let a = await one("meta_stopped"); assert.ok(!a.resolved); assert.equal(a.severity, "warning"); assert.match(a.message, /has spent nothing since/); assert.equal(a.checkState, "still");
  const seoOnly = { ...c, services: ["seo"] };
  await runAlerts(seoOnly, new Set(["meta"])); a = await one("meta_stopped"); assert.ok(a.resolved); assert.equal(a.closedHow, "auto");
  for (let i = 2; i < 10; i++) await spend(daysAgo(i), 5000, 10);
  assert.equal((await runAlerts(seoOnly, new Set(["meta"]))).length, 0); assert.ok((await one("meta_stopped")).resolved);
  assert.ok((await runAlerts(c, new Set(["meta"]))).some((x) => x.type === "meta_stopped"), "a client who buys them is still warned");
});
test("reviews have stopped only if they were read: days after the last full sync are not days without a review", async () => {
  const { clientIntegrations, gbpReviews } = await import("../lib/db/index.ts"), at = (n) => new Date(Date.now() - n * 86400000), place = "accounts/1/locations/1", TYPE = "gbp_reviews_stalled";
  await db.delete(metricsDaily).where(eq(metricsDaily.clientId, c.id)); await db.delete(alerts).where(eq(alerts.clientId, c.id));
  const synced = (lastSyncAt, lastError = null) => db.update(clientIntegrations).set({ lastSyncAt, lastError }).where(eq(clientIntegrations.clientId, c.id)), raised = async () => (await runAlerts(c, new Set(["google_business"]))).some((x) => x.type === TYPE);
  await db.insert(clientIntegrations).values({ clientId: c.id, provider: "gbp", config: { location: place, title: "Acme", address: "", reviewCount: "12" } });
  await db.insert(gbpReviews).values(Array.from({ length: 12 }, (_, i) => ({ name: `${place}/reviews/zz-${i}`, clientId: c.id, rating: 5, createdAt: at(46 + i * 7) })));
  try {
    await synced(at(45), "No access."); assert.ok(!(await raised()), "one a week until the sync stopped"); assert.equal(await count(TYPE), 0);
    await synced(at(0)); assert.ok(await raised(), "read to today, and they did stop"); assert.match((await one(TYPE)).message, /No new review for 46 days/);
  } finally { for (const t of [gbpReviews, clientIntegrations, alerts]) await db.delete(t).where(eq(t.clientId, c.id)); }
});
test("a planned clean-up on a real-looking site: calm wording, spam left out, only wanted pages named", async () => {
  const { indexStatus, siteConnections, gscFactDays, gscPageDays } = await import("../lib/db/index.ts"), { seal } = await import("../lib/secret-box.ts"), dns = (await import("node:dns/promises")).default;
  await db.delete(alerts).where(eq(alerts.clientId, c.id)); await db.update(clients).set({ website: "https://zz-site.com" }).where(eq(clients.id, c.id)); const site = { ...c, metaAdAccountId: null, website: "https://zz-site.com" };
  const crawl = (url, x) => ({ status: 200, finalUrl: url, hops: [], type: "text/html", title: "T", description: "", h1: "", h1Count: 0, canonical: "", robots: "", noindex: false, words: 500, ms: 1, bytes: 1, error: "", ...x }), url = (s) => `https://zz-site.com/${s}/`;
  const off = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, link: `https://zz-site.com/?p=${i + 1}`, status: "draft", slug: `guide-${i + 1}`, title: { raw: `Guide ${i + 1}` } }));
  const page = (slug, x) => ({ clientId: c.id, url: url(slug), inSitemap: false, crawl: crawl(url(slug), x) });
  const rows = [...off.map((p, i) => page(p.slug, i < 6 ? { hops: [{ url: url(p.slug), status: 301 }], finalUrl: url("best-guide") } : { status: 410 })), page("casino-bonus-1xbet", { status: 410 }), page("best-guide", {})];
  await db.insert(indexStatus).values(rows);
  await db.insert(gscFactDays).values({ clientId: c.id, date: daysAgo(5), pageTotals: true });
  await db.insert(gscPageDays).values([["guide-7", 300], ["guide-8", 4], ["casino-bonus-1xbet", 90]].map(([s, impressions]) => ({ clientId: c.id, date: daysAgo(5), page: url(s), clicks: 0, impressions, positionSum: 0 })));
  await db.insert(siteConnections).values({ clientId: c.id, provider: "wordpress", siteUrl: "https://zz-site.com", username: "u", secret: seal("site-connection", "p") });
  const day1 = { at: "", published: [...off.map((p) => `post:${p.id}`), "post:99"], leftPublished: [], admins: null, plugins: null }, key = `wp_security_${c.id}`;
  await db.insert(settings).values({ key, value: JSON.stringify(day1) });
  const realFetch = globalThis.fetch, realLookup = dns.lookup;
  dns.lookup = async () => [{ address: "93.184.216.34", family: 4 }];
  globalThis.fetch = async (u) => { u = String(u); return /status=publish/.test(u) ? Response.json(/posts/.test(u) ? [{ id: 99 }] : []) : /status=draft/.test(u) ? Response.json(/posts/.test(u) ? off : []) : new Response("no", { status: 403 }); };
  try {
    await runAlerts(site, new Set());
    let a = await one("posts_unpublished"); assert.ok(a, "the alert is raised"); assert.equal(a.severity, "warning"); assert.match(a.message, /6 now lead to another page of the site and 4 answer “gone for good”/);
    const b = await one("broken_pages"); assert.match(b.message, /^1 page was removed for good \(410\).*300 times in 28 days: \/guide-7\//); assert.doesNotMatch(b.message, /casino|guide-8|restore/);
    // An alert from before this rule: critical, "may be hacked". The next check calms it without a new email.
    await db.update(alerts).set({ severity: "critical", message: "the site may be hacked", day: daysAgo(5), lastDay: daysAgo(5) }).where(eq(alerts.id, a.id));
    assert.ok(!(await runAlerts(site, new Set())).some((x) => x.type === "posts_unpublished"));
    a = await one("posts_unpublished"); assert.equal(a.severity, "warning"); assert.match(a.message, /planned clean-up/); assert.ok(!a.resolved);
  } finally { globalThis.fetch = realFetch; dns.lookup = realLookup; await db.delete(settings).where(eq(settings.key, key)); }
});
