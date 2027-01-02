/** The numbers on the SEO, client and ads screens. "No data", "Not connected", "Too little data" and 0 are four different results: none is shown as another, and only two real figures are compared. (The same rules in the client report: test-report-no-data.mjs.) */
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { adCells, clientCells, countCell, emptyNote, gapNote, searchCells, sumCells, googleCells, searchTiles, fairNote } from "../lib/screen-number-rules.ts";
import { addTotals, derived, emptyTotals } from "../lib/metrics.ts";
import { num } from "../lib/format.ts";

const root = fileURLToPath(new URL("..", import.meta.url)), read = (file) => readFileSync(`${root}/${file}`, "utf8");
/** The real components as the browser gets them. The tests run with React's server build, which cannot draw, so this happens in a process of its own. */
const html = (...list) => JSON.parse(execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", `
  import { createElement } from "react"; import { renderToStaticMarkup } from "react-dom/server"; import * as ui from "./components/ui.tsx";
  console.log(JSON.stringify(JSON.parse(process.argv[1]).map(([name, props]) => renderToStaticMarkup(createElement(ui[name], props)))));`, JSON.stringify(list)], { cwd: root, encoding: "utf8" }));
/** The same as a person reads it: "540 ↑5.9% good". */
const draw = (...list) => html(...list).map((h) => h.replace(/<span class="trend trend-(good|bad)"[^>]*>.*?<path d="(M3 9 )?.*?<\/svg>([^<]*)<\/span>/g, (_, tone, up, by) => ` ${up ? "↑" : "↓"}${by} ${tone} `).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());

const t = (o = {}) => ({ ...emptyTotals(), ...o }), NONE = t();
const search = (clicks, impressions, position) => t({ clicks, impressions, positionSum: impressions * position });
const NOW = search(540, 13500, 8.3), BEFORE = search(510, 13500, 9.1), FEW = search(1, 9, 3), GONE = "— No data in this period";

const SEARCH = {
  "data in both periods": [NOW, BEFORE, ["540 ↑5.9% good", "13,500 ±0%", "4.00% ↑5.9% good", "8.3 ↑0.8 good"]],
  "no data in this period": [NONE, BEFORE, [GONE, GONE, GONE, GONE]],
  "no data in the period before": [NOW, NONE, ["540", "13,500", "4.00%", "8.3"]],
  "no data in either": [NONE, NONE, [GONE, GONE, GONE, GONE]],
  "too little data in this period": [FEW, BEFORE, ["1 ↓99.8% bad", "9 ↓99.9% bad", "Too little data", "Too little data"]],
  "too little data in the period before": [NOW, FEW, ["540 ↑53900.0% good", "13,500 ↑149900.0% good", "4.00%", "8.3"]],
  "10 impressions, which is enough": [search(1, 10, 3), search(1, 10, 4), ["1 ±0%", "10 ±0%", "10.00% ±0%", "3.0 ↑1.0 good"]],
  "seen but never clicked, a real 0": [search(0, 1080, 32), search(0, 1050, 35), ["0 ±0%", "1,080 ↑2.9% good", "0.00% ±0%", "32.0 ↑3.0 good"]],
};
const tiles = Object.values(SEARCH).flatMap(([now, before]) => {
  const s = searchCells(now, before);
  return [s.clicks, s.impressions, s.ctr, { ...s.position, invert: true, places: true }].map((cell) => ["Stat", { label: "", ...cell, hasData: s.has.now }]);
});
const drawn = draw(...tiles);
Object.entries(SEARCH).forEach(([name, [, , want]], i) => test(`search clicks, impressions, click rate and position: ${name}`, () => assert.deepEqual(drawn.slice(i * 4, i * 4 + 4), want)));

test("the position in the line under the clicks is never 0.0", () => {
  assert.equal(searchCells(NOW, NONE).positionNote, "pos 8.3");
  assert.equal(searchCells(FEW, NOW).positionNote, "Too little data for a position");
  assert.doesNotMatch(searchCells(NONE, NOW).positionNote, /\d/);
});

test("a change needs two figures, and 0 is not a position", () => {
  assert.deepEqual(draw(["Delta", {}], ["Delta", { prev: 5 }], ["Delta", { cur: 5 }], ["Delta", { cur: 0, prev: 8.3, places: true }], ["Delta", { cur: 8.3, prev: 0, places: true }]), ["", "", "", "", ""]);
  assert.deepEqual(draw(["Delta", { cur: 8.3, prev: 8.34, places: true }], ["Delta", { cur: 9.1, prev: 8.3, places: true }], ["Delta", { cur: 0, prev: 5 }], ["Delta", { cur: 5, prev: 0 }], ["Delta", { cur: 0, prev: 0 }]), ["no change", "↓0.8 bad", "↓100.0% bad", "new", "±0%"]);
});
test("a card says whether there is data when it is told, and works as before when it is not", () => {
  const card = (o) => ["Stat", { label: "", value: "0", cur: 0, prev: 0, ...o }];
  assert.deepEqual(draw(card(), card({ hasData: true }), card({ hasData: false }), card({ prev: 5 }), card({ prev: 5, hasData: false })), [GONE, "0 ±0%", GONE, "0 ↓100.0% bad", GONE]);
});
test("words in place of a figure wrap in a card, so a narrow phone does not cut them off; a figure stays on one line", () => {
  const [words, figure] = html(["Stat", { label: "", value: searchCells(FEW, NOW).ctr.value }], ["Stat", { label: "", value: "₹24,300" }]);
  assert.match(words, /class="stat-value whitespace-normal!">Too little data</);
  assert.match(figure, /class="stat-value">₹24,300</);
});

const ads = (o = {}) => t({ spend: 24300, impressions: 243000, clicks: 3510, leads: 108, purchases: 81, ...o }), LAST = ads({ spend: 24000, leads: 150, purchases: 120 });
/** One ad account: the strip on its own page, and its click rate and cost per click in the table of all accounts. */
const account = (now, before, shop = false) => {
  const a = adCells(now, before, shop, "INR"), hint = emptyNote(a.has.now);
  return [...draw(["Numbers", { cells: [{ label: "Spend", ...a.spend, hint }, { label: "Results", ...a.results, hint }, { label: "Cost", value: a.cost.value, hint: hint ?? a.ratesNote }] }]), a.ctr, a.cpc];
};
test("ads: an account without data shows dashes, never ₹0.00, and is compared with nothing", () => {
  const none = [`Spend ${GONE} Results ${GONE} Cost ${GONE}`, "—", "—"];
  for (const before of [LAST, NONE]) for (const shop of [false, true]) assert.deepEqual(account(NONE, before, shop), none);
  assert.deepEqual(account(ads(), NONE), ["Spend ₹24,300 Results 108 Cost ₹225 Click rate 1.44% · ₹6.92 a click", "1.44%", "₹6.92"]);
});
test("ads: with data in both periods a lead account and a shop read as before", () => {
  assert.deepEqual(account(ads(), LAST), ["Spend ₹24,300 ↑1.3% good Results 108 ↓28.0% bad Cost ₹225 Click rate 1.44% · ₹6.92 a click", "1.44%", "₹6.92"]);
  assert.deepEqual(account(ads(), LAST, true), ["Spend ₹24,300 ↑1.3% good Results 81 ↓32.5% bad Cost ₹300 Click rate 1.44% · ₹6.92 a click", "1.44%", "₹6.92"]);
});
test("ads: a real 0 stays 0, and a rate with nothing to divide by is a dash", () => {
  // Shown but not clicked: the click rate is 0, and a click has no cost.
  assert.deepEqual(account(ads({ clicks: 0, leads: 0 }), LAST), ["Spend ₹24,300 ↑1.3% good Results 0 ↓100.0% bad Cost — Click rate 0.00%", "0.00%", "—"]);
  // Leads counted after the ads stopped: nothing was shown, so there is no click rate either.
  assert.deepEqual(account(t({ leads: 2 }), LAST), ["Spend ₹0.00 ↓100.0% bad Results 2 ↓98.7% bad Cost ₹0.00", "—", "—"]);
  assert.deepEqual([adCells(ads({ leads: 0 }), LAST, false, "INR").cost, adCells(ads(), ads({ leads: 0 }), false, "INR").cost], [{ value: "—", cur: undefined, prev: 160, hint: undefined }, { value: "₹225", cur: 225, prev: undefined, hint: undefined }]);
});

test("under a dash: not connected, or no data in this period", () => {
  assert.deepEqual([emptyNote(true), emptyNote(true, false), emptyNote(false), emptyNote(false, true), emptyNote(false, false)], [undefined, undefined, "No data in this period", "No data in this period", "Not connected"]);
  assert.deepEqual([emptyNote(true, true, "No data"), emptyNote(false, true, "No data"), emptyNote(false, false, "No data")], [undefined, "No data", "Not connected"], "shorter words for a table");
});
test("several accounts as one figure: all of this period counts, and the change is only over the ones with data in both", () => {
  const both = { cur: ads({ spend: 800, leads: 8 }), prev: ads({ spend: 1000, leads: 10 }) }, stopped = { prev: ads({ spend: 5000, leads: 50 }) }, started = { cur: ads({ spend: 3000, leads: 20 }) }, silent = { cur: NONE, prev: NONE };
  const sum = (...entries) => { const s = sumCells(entries.map((e) => [e].flat()), "accounts"); return [s.has, s.count((x) => x.spend, num), s.per((x) => x.spend, (x) => x.leads, num), s.note]; };
  const cell = (value, cur, prev) => ({ value, cur, prev }), yes = { now: true, before: true };
  assert.deepEqual(sum(both), [yes, cell("800", 800, 1000), cell("100", 100, 100), undefined]);
  assert.deepEqual(sum(both, stopped, started, silent), [yes, cell("3,800", 800, 1000), cell("136", 100, 100), "1 of 3 accounts compared"], "one that sent nothing in either period is not counted");
  assert.deepEqual(sum(stopped, started), [yes, cell("3,000"), cell("150"), undefined], "one that started is not compared with another that stopped");
  assert.deepEqual(sum(stopped), [{ now: false, before: true }, cell("—"), cell("—"), undefined]);
  assert.deepEqual(sum(started), [{ now: true, before: false }, cell("3,000"), cell("150"), undefined]);
  assert.deepEqual(sum(), [{ now: false, before: false }, cell("—"), cell("—"), undefined]);
  // Two accounts of one client are one entry, compared as a whole or not at all.
  assert.deepEqual(sum([both, both]), [yes, cell("1,600", 1600, 2000), cell("100", 100, 100), undefined]);
  assert.deepEqual(sum([both, stopped]), [yes, cell("800"), cell("100"), undefined], "800 against 6,000 would read as a fall");
  assert.deepEqual(sum([both, started]), [yes, cell("3,800"), cell("136"), undefined], "3,800 against 1,000 would read as growth");
  assert.deepEqual(sum([both, silent]), [yes, cell("800", 800, 1000), cell("100", 100, 100), undefined], "an account that never ran is no gap");
  assert.deepEqual(sum([both, stopped], both), [yes, cell("1,600", 800, 1000), cell("100", 100, 100), "1 of 2 accounts compared"]);
  const free = { cur: ads({ spend: 800, leads: 0 }), prev: ads({ spend: 1000, leads: 0 }) };
  assert.deepEqual(sum(free), [yes, cell("800", 800, 1000), cell("—"), undefined], "no leads: a dash, not a cost of 0");
});
test("clients together: account by account, with the reason when there is none", () => {
  const linked = { gscSiteUrl: "sc-domain:acme.test", ga4PropertyId: null, metaAdAccountId: "1", googleAdsCustomerId: "1" }, sent = (cur, prev) => ({ cur: new Map(Object.entries(cur)), prev: new Map(Object.entries(prev)) }), none = sent({}, {});
  const d = { meta: sent({ a: ads(), b: ads() }, { a: ads(), b: ads() }), google: sent({ a: ads() }, { a: ads(), b: ads() }), gsc: sent({ a: NOW }, { a: BEFORE, b: BEFORE }), ga4: none };
  const spend = (cells) => cells.paid.count((x) => x.spend, num), one = clientCells([{ id: "b", ...linked }], d), all = clientCells([{ id: "a", ...linked }, { id: "b", ...linked }], d);
  const under = (s) => [s.count((x) => x.sessions, num).hint, s.short];
  assert.deepEqual(spend(all), { value: "72,900", cur: 72900, prev: 72900, hint: "3 of 4 accounts compared" });
  assert.deepEqual(all.search.count((x) => x.clicks, num), { value: "540", cur: 540, prev: 510, hint: "1 of 2 clients compared" });
  assert.deepEqual([all.paid.short, all.search.short, all.site.short], ["3 of 4 accounts compared", "1 of 2 clients compared", "Not connected"], "a total in the table says it too");
  assert.equal(clientCells([{ id: "a", ...linked }, { id: "b", ...linked }], d, "businesses").search.short, "1 of 2 businesses compared", "one client's businesses");
  assert.deepEqual([spend(one), one.paid.short], [{ value: "24,300", cur: undefined, prev: undefined, hint: "No data for Google Ads in this period" }, "No data for Google Ads"], "one client's Meta and Google are compared as a whole");
  assert.deepEqual([under(one.search), under(one.site)], [["No data in this period", "No data"], ["Not connected", "Not connected"]]);
  assert.deepEqual(under(clientCells([{ id: "b", ...linked, googleAdsCustomerId: null }], d).paid), ["Google Ads not connected", "Google Ads not connected"]);
  assert.deepEqual(under(clientCells([{ id: "a", ...linked }], d).paid), [undefined, undefined]);
});
test("one client's Meta and Google Ads: without one of them in a period there is no change, and the channel is named", () => {
  const now = ads(), ran = { cur: now, prev: LAST }, card = (meta, google, shop = false) => {
    const each = [{ name: "Meta Ads", ...meta }, { name: "Google Ads", ...google }], add = (when) => each.reduce((sum, c) => addTotals(sum, c[when] ?? NONE), NONE), a = adCells(add("cur"), add("prev"), shop, "INR", each);
    return draw(["Numbers", { cells: [{ label: "|", ...a.spend }, { label: "|", ...a.results }, { label: "|", ...a.cost, invert: true }] }])[0].split("| ").slice(1).map((cell) => cell.trim());
  };
  const three = (note, ...numbers) => numbers.map((n) => `${n}${note && ` ${note}`}`), alone = ["₹24,300", "108", "₹225"];
  assert.deepEqual(card(ran, ran), ["₹48,600 ↑1.3% good", "216 ↓28.0% bad", "₹225 ↑40.6% bad"]);
  assert.deepEqual(card(ran, { prev: LAST }), three("No data for Google Ads in this period", ...alone), "no fall");
  assert.deepEqual(card({ prev: LAST }, ran), three("No data for Meta Ads in this period", ...alone));
  assert.deepEqual(card(ran, { prev: LAST, linked: false }), three("Google Ads not connected", ...alone));
  assert.deepEqual(card(ran, { cur: now }), three("No earlier data for Google Ads", "₹48,600", "216", "₹225"), "no growth");
  assert.deepEqual(card({ cur: now }, { prev: LAST }), three("No data for Google Ads in this period", ...alone), "the one that stopped is named, not the one that started");
  assert.deepEqual(card(ran, { prev: LAST }, true), three("No data for Google Ads in this period", "₹24,300", "81", "₹300"), "a shop");
  // An account that never ran is no gap, and neither is a real 0.
  assert.deepEqual(card(ran, {}), ["₹24,300 ↑1.3% good", "108 ↓28.0% bad", "₹225 ↑40.6% bad"]);
  assert.deepEqual(card(ran, { cur: t({ impressions: 40 }), prev: LAST }), ["₹24,300 ↓49.4% bad", "108 ↓64.0% bad", "₹225 ↑40.6% bad"], "ads that were shown and cost nothing");
  // Nobody asked in this period: that is why there is no cost, not the account without data.
  const quiet = ads({ leads: 0 });
  assert.deepEqual(card({ cur: quiet, prev: LAST }, { prev: LAST }), ["₹24,300 No data for Google Ads in this period", "0 No data for Google Ads in this period", "—"]);
  // A period without any data says so itself.
  assert.deepEqual(card({ prev: LAST }, { prev: LAST }), [GONE, GONE, GONE]);
  assert.deepEqual(card({ cur: now }, { cur: now }), ["₹48,600", "216", "₹225"]);
  assert.deepEqual([gapNote([]), gapNote([{ name: "Meta Ads", prev: LAST }]), gapNote([{ name: "Meta Ads", cur: now }])], [undefined, undefined, undefined], "one channel on its own");
});
test("a count such as visits or key events: a dash without data, 0 when there were none", () => {
  const cell = (now, before, has) => countCell(has, now, before, num);
  assert.deepEqual(cell(0, 54, { now: false, before: true }), { value: "—", cur: undefined, prev: 54 });
  assert.deepEqual(cell(0, 54, { now: true, before: true }), { value: "0", cur: 0, prev: 54 });
  assert.deepEqual(cell(54, 0, { now: true, before: false }), { value: "54", cur: 54, prev: undefined });
});

test("the three screens take these numbers from here; derived() is for calculating and stays 0 without data", () => {
  assert.deepEqual(derived(NONE), { ctr: 0, cpc: 0, cpl: 0, position: 0, convRate: 0 });
  // Except derived(ga): the share of visits with a key event, shown only when there are visits.
  for (const file of ["app/(app)/seo/performance/page.tsx", "app/(app)/clients/[id]/page.tsx", "components/paid-overview.tsx"]) assert.doesNotMatch(read(file), /derived\((?!ga\))/, file);
  assert.match(read("app/(app)/seo/performance/page.tsx"), /searchTiles\(googleCells\(/, "its four numbers, each with the reason when there is none");
});

// ─── Google's figures, compared day for day ─────────────
const CHOSEN = { start: "2026-12-03", end: "2027-01-01" }, sums = (clicks, impressions, positionSum) => ({ clicks, impressions, positionSum });
const gone = (c) => [c.value, c.cur, c.prev];
test("Google's figures: the change is only over days that can be compared, and a page says up to which day they go", () => {
  const t = { end: "2026-12-31", ...sums(95, 2000, 12000), compare: { ...sums(95, 2000, 12000), prevClicks: 84, prevImpressions: 1900, prevPositionSum: 11400 } }, s = googleCells(t, CHOSEN);
  assert.deepEqual([gone(s.clicks), s.until, s.compared], [["95", 95, 84], "2026-12-31", true]);
  assert.equal(s.position.prev, 6);
  const alone = googleCells({ ...t, end: CHOSEN.end, compare: null }, CHOSEN);
  assert.deepEqual([gone(alone.clicks), alone.until, alone.compared], [["95", 95, undefined], null, false], "nothing to compare with is no growth");
});
test("Google's figures: none yet, too few days and a real 0 are three different results", () => {
  const tiles = (t, some) => searchTiles(googleCells(t, CHOSEN), some).map((x) => [x.value, x.hint]);
  assert.deepEqual(tiles(undefined, false), Array(4).fill(["—", "No data in this period"]));
  assert.deepEqual(tiles(undefined, true), Array(4).fill(["—", "Too few days have arrived yet"]));
  assert.deepEqual(tiles({ end: CHOSEN.end, ...sums(0, 40, 400), compare: null }), [["0", undefined], ["40", undefined], ["0.00%", undefined], ["10.0", undefined]]);
  assert.deepEqual(searchTiles(googleCells(undefined, CHOSEN)).map((x) => x.label), ["Clicks", "Times shown in Google", "Click rate", "Average position"]);
});
test("one line says which days are compared, and only when Google is behind", () => {
  assert.equal(fairNote({ current: CHOSEN, previous: CHOSEN, until: null }), null);
  assert.equal(fairNote({ current: { start: "2026-12-26", end: "2026-12-31" }, previous: { start: "2026-12-19", end: "2026-12-24" }, until: "2026-12-31" }), "Google has sent figures up to 31 Dec 2026, so 26 Dec – 31 Dec 2026 is compared with 19 Dec – 24 Dec 2026.");
  assert.match(fairNote({ current: CHOSEN, previous: CHOSEN, until: "2026-12-31" }, "Bing"), /^Bing has sent figures up to /);
});
