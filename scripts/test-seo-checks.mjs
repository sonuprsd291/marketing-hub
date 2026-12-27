/** SEO checks that say what they know: data sources, website scans, missing pages, index answers, AI search, missing images. */
import test from "node:test";
import assert from "node:assert/strict";
import { sourceState, sourceAlert } from "../lib/source-state-rules.ts";
import { emptyScanLog, scanText, scanDue, scanOrder } from "../lib/scan-rules.ts";
import { probeResult, probeText, probeUnreliable, probeAlert, sentHome } from "../lib/missing-page-rules.ts";
import { crawlVerdict, CRAWL, CRAWL_FILTERS } from "../lib/crawl-math.ts";
import { analyzePage, kindAdvice } from "../lib/tech-rules.ts";
import { brokenPagesAlert } from "../lib/seo-health-rules.ts";
import { isPageUrl, reasonInfo, stateWord, factAge, REASONS } from "../lib/index-coverage-math.ts";
import { likelyNotIndexedReason } from "../lib/content-quality-rules.ts";
import { autoCheck, stepStates, phaseStates, countText } from "../lib/seo-sop-steps.ts";
import { fileOf, imageUse, shownText, byLive } from "../lib/missing-media-rules.ts";
import { platformOf } from "../lib/website-type.ts";

const today = "2026-06-20", now = new Date("2026-06-20T12:00:00Z");
const st = (o) => sourceState({ source: "ga4", connected: true, today, ...o });

test("a source is not connected, collecting, up to date, quiet or failing: never mixed up", () => {
  assert.deepEqual([st({ connected: false }).kind, st({ connected: false }).text], ["not_connected", "Not connected"]);
  assert.match(st({ connected: false, last: "2026-03-01" }).text, /Not connected now. Last data on 1 Mar 2026/);
  const fresh = st({ linkedAt: "2026-06-19T10:00:00Z" });
  assert.equal(fresh.kind, "collecting"); assert.equal(fresh.text, "Collecting since 19 Jun 2026"); assert.equal(fresh.alert, false);
  const ok = st({ first: "2026-01-01", last: "2026-06-19", activeDays: 28, lastSuccess: "2026-06-20T01:00:00Z" });
  assert.equal(ok.kind, "ok"); assert.equal(ok.text, "Connected, last data on 19 Jun 2026");
  assert.equal(st({ first: "2026-01-01", last: "2026-06-19", activeDays: 28, error: true }).kind, "error");
});

test("three days without the data that should be here raises the alert, counted after the normal delay", () => {
  const quiet = (source, last) => sourceState({ source, connected: true, first: "2026-01-01", last, activeDays: 28, lastSuccess: "2026-06-20T01:00:00Z", today });
  assert.equal(quiet("ga4", "2026-06-17").alert, false); assert.equal(quiet("ga4", "2026-06-16").alert, true); assert.equal(quiet("ga4", "2026-06-16").days, 3);
  assert.equal(quiet("gsc", "2026-06-15").alert, false); assert.equal(quiet("gsc", "2026-06-14").alert, true);
  assert.equal(st({ linkedAt: "2026-06-01T00:00:00Z" }).alert, true, "connected weeks ago and never sent anything");
  // A tiny site has days nobody saw it.
  assert.equal(st({ first: "2026-01-01", last: "2026-06-10", activeDays: 5, lastSuccess: "2026-06-20T01:00:00Z" }).alert, false);
  // A paused ad account sends no rows: only a missing reading counts.
  assert.equal(sourceState({ source: "meta", connected: true, last: "2026-04-01", lastSuccess: "2026-06-20T01:00:00Z", today }).alert, false);
  assert.equal(sourceState({ source: "meta", connected: true, last: "2026-06-10", lastSuccess: "2026-06-14T01:00:00Z", today }).alert, true);
  const a = sourceAlert([{ source: "ga4", label: "Google Analytics", state: quiet("ga4", "2026-06-10") }, { source: "gsc", label: "Search Console", state: quiet("gsc", "2026-06-17") }]);
  assert.match(a.message, /^Google Analytics: no data for 9 days\. /); assert.doesNotMatch(a.message, /Search Console/);
  assert.equal(sourceAlert([]), null);
});

test("a site nobody scanned is Not scanned; an old scan shows its age; every site is due weekly", () => {
  const log = emptyScanLog(), at = (d) => ({ at: new Date(now.getTime() - d * 864e5).toISOString(), pages: 12, found: 0 });
  assert.deepEqual([scanText(log, now).scanned, scanText(log, now).text], [false, "Not scanned"]);
  assert.match(scanText({ ...log, failed: "timeout" }, now).text, /Not scanned. The last try failed: timeout/);
  assert.equal(scanText({ ...log, site: at(0) }, now).text, "Scanned today · 12 pages");
  assert.match(scanText({ ...log, site: at(20) }, now).text, /20 days ago .* old, scan again/);
  assert.equal(scanDue(log, now), true); assert.equal(scanDue({ ...log, site: at(6) }, now), false); assert.equal(scanDue({ ...log, site: at(7) }, now), true);
  assert.equal(scanDue({ ...log, tried: at(0.1).at }, now), false, "a site that is down is not tried again the same day");
  assert.deepEqual(scanOrder([{ id: "a", log: { ...log, site: at(9) } }, { id: "b", log }, { id: "c", log: { ...log, site: at(30) } }, { id: "d", log: { ...log, site: at(1) } }], now).map((x) => x.id), ["b", "c", "a"]);
});

test("one made-up address tells whether broken pages can be trusted", () => {
  const u = "https://a.example/page-check-1", r = (o) => probeResult(u, { status: 200, finalUrl: u, hops: [], ...o });
  assert.equal(r({ status: 404 }), "ok"); assert.equal(r({ status: 410 }), "ok"); assert.equal(r({}), "soft");
  assert.equal(r({ finalUrl: "https://www.a.example/", hops: [1] }), "home"); assert.equal(r({ finalUrl: "https://a.example/shop/", hops: [1] }), "redirect");
  assert.equal(r({ status: 0, error: "timeout" }), "unknown"); assert.equal(r({ status: 503 }), "unknown"); assert.equal(r({ status: 403 }), "unknown");
  // An added slash is not a real redirect.
  assert.equal(r({ finalUrl: `${u}/`, hops: [1] }), "soft");
  const p = (result, status = 200) => ({ at: "2026-06-20T00:00:00Z", url: u, status, finalUrl: u, result });
  assert.equal(probeUnreliable(p("soft")), true); assert.equal(probeUnreliable(p("unknown")), false); assert.equal(probeUnreliable(null), false);
  assert.match(probeText(p("home")), /unreliable.*homepage/); assert.match(probeText(null), /Not tested yet/);
  assert.equal(probeAlert(p("ok", 404)), null); assert.equal(probeAlert(p("soft")).type, "missing_pages_hidden");
});

test("a page that sends visitors to the homepage is flagged as gone, not as a normal redirect", () => {
  const c = (finalUrl) => ({ status: 200, finalUrl, hops: [{ url: "https://a.example/old/", status: 301 }], type: "text/html", title: "", description: "", h1: "", h1Count: 0, canonical: "", robots: "", noindex: false, words: 0, bytes: 0, ms: 1, error: "" });
  assert.equal(crawlVerdict("https://a.example/old/", c("https://a.example/")), "redirect_home");
  assert.equal(crawlVerdict("https://a.example/old/", c("https://a.example/new/")), "redirect");
  assert.ok(CRAWL.redirect_home.advice); assert.deepEqual(CRAWL_FILTERS.home, ["redirect_home"]);
  assert.equal(sentHome("https://a.example/index.html", "https://a.example/"), false);
  assert.equal(sentHome("https://a.example/x", "https://other.example/"), false);
  assert.equal(analyzePage({ url: "https://a.example/old/", status: 200, hops: 1, finalUrl: "https://a.example/", html: "" })[0].kind, "redirect_to_home");
  const a = brokenPagesAlert([{ url: "https://a.example/old/", inSitemap: true, status: 200, impressions: 0, home: true }], "https://a.example");
  assert.match(a.message, /1 page is sent to the homepage and probably gone: \/old\//);
});

test("index answers: Bing is never called indexed, no invented reasons, files are not pages, old answers show", () => {
  assert.equal(stateWord("google", "indexed"), "Indexed"); assert.equal(stateWord("bing", "indexed"), "Opened by Bing");
  for (const r of Object.keys(REASONS).filter((r) => r !== "indexed_warning")) assert.doesNotMatch(reasonInfo("bing", r).label, /^Indexed/);
  const why = likelyNotIndexedReason({ url: "https://a.example/x/", title: "X page", h1: "X", words: 600, noindex: false, canonical: "" }, { duplicateTitle: false, slugCopy: false });
  assert.equal(why.code, "unknown"); assert.match(why.text, /Reason unknown/); assert.doesNotMatch(why.text, /links|demand/);
  for (const f of ["/a.jpg", "/doc.PDF", "/sitemap.xml", "/feed/", "/?feed=rss2", "/x/style.css"]) assert.equal(isPageUrl(`https://a.example${f}`), false, f);
  for (const f of ["/", "/about/", "/page.html", "/index.php", "/v1.5-cups/", "/products/a.b"]) assert.equal(isPageUrl(`https://a.example${f}`), true, f);
  assert.equal(factAge("2026-06-10T00:00:00Z", now).old, false); assert.equal(factAge("2026-04-10T00:00:00Z", now).old, true); assert.equal(factAge(null, now), null);
});

const facts = { services: 0, servicesWithSegments: 0, seedGroupsPerService: [], plannerKeywords: 0, keywords: 0, sources: 0, withData: 0, googleDue: 0, googleDone: 0, pending: 0, excludedNoReason: 0, keptNoPriority: 0, highKeywords: 0, highMapped: 0, duplicatePrimaries: 0, gaps: 0, pages: 0, pagesTracked: 0, spamPages: null, spamToCheck: 0, hiddenLinks: null, briefs: 0, pagesRead: 0, proposed: 0, querySourcesPerPage: [], typesCoveredPerPage: [], unansweredQueries: 0, richOk: 0, wordingHits: 0, factsBlockOk: 0, aiBlocked: null, serverHtmlOk: null, llmsOk: null, orgCount: null, aiChecksThisMonth: 0, duplicateMeta: null, duplicateH1: null, broken: null, httpsOk: null, schemaErrors: null, schemaPagesChecked: 0, faqMismatch: null, submitted: 0, mappedLive: 0, mappedIndexed: 0, mapped404: 0 };
const step = (f, k, t = {}) => stepStates(f, t).find((s) => s.step.key === k);

test("a checklist nobody ran says Not checked yet, not 0 of 6", () => {
  assert.equal(countText(step(facts, "ai")), "Not checked yet");
  assert.equal(phaseStates(stepStates(facts, {})).find((p) => p.phase.key === "site").unchecked, true);
  assert.equal(countText(step({ ...facts, aiBlocked: 2, serverHtmlOk: false, llmsOk: false, orgCount: 0 }, "ai")), "0/6", "checked and nothing right is a real 0");
  assert.match(countText(step({ ...facts, aiBlocked: 0 }, "ai")), /^1\//);
  assert.equal(autoCheck("ai", "llms", { ...facts, llmsOk: true })[0], true); assert.equal(autoCheck("ai", "llms", facts), undefined);
});

test("instructions fit the platform", () => {
  assert.equal(platformOf("shopify"), "shopify"); assert.equal(platformOf("hybrid"), "wordpress"); assert.equal(platformOf(null), null); assert.equal(platformOf(null, { wordpress: true }), "wordpress");
  for (const p of ["shopify", "other", null]) {
    for (const s of stepStates({ ...facts, platform: p }, {})) for (const i of s.items) assert.doesNotMatch(i.label, /plugin|mu-|FTP|WordPress/i, `${p}: ${i.label}`);
    for (const k of ["broken_images", "theme_images_no_alt"]) assert.doesNotMatch(kindAdvice(k, p), /WordPress|plugin/i);
  }
  assert.match(kindAdvice("broken_images", "shopify"), /Shopify/); assert.match(kindAdvice("broken_images", "wordpress"), /WordPress/);
});

test("an image is 'on a live page' only when the exact address that page uses fails", () => {
  const a = "https://a.example/a/", b = "https://a.example/b/", page = (url) => ({ url, title: url });
  const m = { missing: ["pic.jpg", "pic 1-300x200.jpg"], pages: [page(a), page(b)] };
  assert.equal(fileOf("https://a.example/up/pic%201-300x200.jpg?v=2"), "pic 1-300x200.jpg");
  const live = imageUse(m, new Map([[a, ["https://a.example/up/pic%201-300x200.jpg"]], [b, []]]));
  assert.equal(live.live.length, 1); assert.equal(live.fine, 1); assert.equal(shownText(live, true), "Broken on 1 live page");
  const fine = imageUse(m, new Map([[a, []], [b, ["https://a.example/up/other.jpg"]]]));
  assert.equal(fine.live.length, 0); assert.match(shownText(fine, true), /^Not broken on the 2 pages/);
  const unread = imageUse(m, new Map([[a, null]]));
  assert.equal(unread.unread, 2); assert.match(shownText(unread, true), /not checked/);
  assert.equal(shownText(imageUse({ missing: ["x.jpg"], pages: [] }, new Map()), true), "Not on any published page");
  assert.deepEqual(byLive([{ id: 1, use: fine }, { id: 2, use: live }]).map((x) => x.id), [2, 1]);
});

test("a source with only a few days of data still says since when it collects", () => {
  const s = st({ first: "2026-06-18", last: "2026-06-19", activeDays: 2, lastSuccess: "2026-06-20T01:00:00Z" });
  assert.equal(s.text, "Collecting since 18 Jun 2026, last data on 19 Jun 2026"); assert.equal(s.alert, false);
  assert.match(sourceState({ source: "meta", connected: true, first: "2026-06-18", last: "2026-06-19", lastSuccess: "2026-06-20T01:00:00Z", today }).text, /^Connected/, "first ad activity is not the day it was connected");
});
