import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { MIN_IMPRESSIONS, positionText, ctrText, noChance, mainMarket, marketWhy, sumVolumes, rangeTotals, addRangeTotals, fairDates, sentUntil, LATE_DAYS, TOO_LITTLE } from "../lib/seo-number-rules.ts";
import { countriesIn, countryName, countryOf } from "../lib/countries.ts";
import { volumeKey } from "../lib/volume-key.ts";
import { summarise, bucketOf, isBigDrop } from "../lib/rank-math.ts";
import { ctrCheck } from "../lib/rank-insight-math.ts";
import { targetStatus, targetReportRows } from "../lib/target-keywords-math.ts";
import { positionDistribution, tooFew, keywordMovers } from "../lib/seo-insights-math.ts";

const day = (end, n) => new Date(Date.parse(`${end}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
const END = "2026-03-31";
const pt = (n, position, impressions, clicks = 0) => ({ date: day(END, n), position, impressions, clicks, page: "https://x.test/a", mobile: position, desktop: position });

test("under 10 impressions is too little data, no impressions is a dash, neither is a figure", () => {
  assert.equal(MIN_IMPRESSIONS, 10);
  assert.equal(positionText(3.04, 9), TOO_LITTLE); assert.equal(positionText(3.04, 10), "3.0"); assert.equal(positionText(null, 0), "—"); assert.equal(positionText(4, 0), "—");
  assert.equal(ctrText(50, 2), TOO_LITTLE); assert.equal(ctrText(5, 200), "5.0%"); assert.equal(ctrText(0, 0), "—");
});
test("the connector never returns a position from a handful of impressions", () => {
  const out = noChance({ impressions: 400, position: 5, rows: [{ query: "a", impressions: 3, clicks: 1, position: 1, ctr: 33 }, { query: "b", impressions: 0, position: 0 }, { query: "c", impressions: 90, position: 7, previous: { impressions: 4, position: 2 } }], at: new Date(0) });
  assert.deepEqual(out.rows[0], { query: "a", impressions: 3, clicks: 1, position: null, ctr: null, dataNote: TOO_LITTLE });
  assert.equal(out.rows[1].dataNote, "No impressions");
  assert.equal(out.rows[2].position, 7); assert.equal(out.rows[2].previous.position, null);
  assert.equal(out.position, 5); assert.ok(out.at instanceof Date);
});
test("countries: codes, names and short names; longer names win; “except” is left out", () => {
  assert.equal(countryName("ind"), "India"); assert.equal(countryName("ARE"), "UAE"); assert.equal(countryName("zzz"), "ZZZ");
  for (const x of ["IND", "in", "India"]) assert.equal(countryOf(x), "ind");
  assert.equal(countryOf("UK"), "gbr"); assert.equal(countryOf("Nowhere"), null);
  assert.deepEqual(countriesIn("Papua New Guinea, then Niger"), ["png", "ner"]);
  assert.deepEqual(countriesIn("We sell in the UAE and Oman, not in Qatar"), ["are", "omn"]);
  assert.deepEqual(countriesIn("contact us in us dollars"), []);
  assert.deepEqual(countriesIn("All of Nigeria"), ["nga"]); assert.deepEqual(countriesIn(""), []);
});
test("main market: profile, then the place checked, then where the clicks come from, else every country", () => {
  const usa = [{ country: "usa", clicks: 90, impressions: 900 }, { country: "can", clicks: 10, impressions: 100 }];
  const p = mainMarket({ markets: "Kenya and Uganda", place: "Paris,Ile-de-France,France", countries: usa });
  assert.equal(p.code, "ken"); assert.deepEqual(p.others, ["Uganda"]); assert.match(marketWhy(p), /profile/);
  assert.equal(mainMarket({ markets: "Metro areas", place: "Paris,Ile-de-France,France", countries: usa }).code, "fra");
  const c = mainMarket({ countries: usa }); assert.equal(c.code, "usa"); assert.match(marketWhy(c), /names no country/);
  assert.equal(mainMarket({ countries: [{ country: "usa", clicks: 50, impressions: 5 }, { country: "can", clicks: 50, impressions: 5 }] }), null);
  assert.equal(mainMarket({ countries: [{ country: "usa", clicks: 1, impressions: 3 }] }), null); assert.match(marketWhy(null), /Every country/);
});
test("close variants with one shared figure count once; equal numbers with another history don't", () => {
  const a = [100, 200, 300], b = [300, 200, 100];
  assert.equal(sumVolumes([{ searches: 200, trend: a }, { searches: 200, trend: a }, { searches: 200, trend: b }, { searches: 200 }, { searches: 200 }, { searches: null }]), 800);
  const k = volumeKey(200, a); assert.equal(sumVolumes([{ searches: 200, volumeKey: k }, { searches: 200, volumeKey: k }]), 200);
  assert.equal(volumeKey(200, []), null); assert.equal(volumeKey(0, a), null); assert.notEqual(k, volumeKey(200, b));
  // The migration builds the same key from Postgres' jsonb text.
  assert.equal(k, createHash("md5").update("200:[100, 200, 300]").digest("hex").slice(0, 10));
});
test("a ranking is ok, too little data or not showing: three different answers", () => {
  const ok = summarise([0, 1, 2].map((n) => pt(n, 5, 10)), END); assert.equal(ok.state, "ok"); assert.equal(ok.current, 5); assert.equal(ok.change, null);
  const few = summarise([pt(1, 2, 3)], END); assert.equal(few.state, "few"); assert.equal(few.current, null); assert.equal(few.thin, 2); assert.equal(few.best, null); assert.equal(bucketOf(few.current, few.state), "few");
  const gone = summarise([8, 9, 10].map((n) => pt(n, 6, 40)), END); assert.equal(gone.state, "none"); assert.equal(bucketOf(gone.current, gone.state), "none"); assert.equal(gone.previous, 6);
  assert.equal(isBigDrop({ current: gone.current, previous: gone.previous, impressions: gone.impressions, prevImpressions: gone.prevImpressions }), true);
  // Shown a few times this week: not proof that it stopped.
  assert.equal(isBigDrop({ current: null, previous: 6, impressions: 4, prevImpressions: 120 }), false);
});
test("CTR is compared at the position on screen", () => {
  const pts = Array.from({ length: 28 }, (_, n) => pt(n, 5, 20, 0));
  const r = ctrCheck(pts, day(END, 27), 5); assert.equal(r.position, 5); assert.equal(r.status, "low"); assert.ok(r.typical > 0);
  assert.equal(ctrCheck(pts, day(END, 27), 12).status, "moved"); assert.equal(ctrCheck(pts, day(END, 27), null).status, "few");
});
test("target keywords: a week without data is not showing, a few impressions stay unknown", () => {
  const g = (n, impressions) => ({ date: day(END, n), position: 4, impressions });
  assert.deepEqual(targetStatus([], [g(20, 50)], END, END), { position: null, impressions: 0, checked: true });
  assert.equal(targetStatus([], [g(1, 3)], END, END).checked, false); assert.equal(targetStatus([], [], END, END).checked, false);
  assert.equal(targetStatus([], [g(1, 30)], END, END).position, 4);
  const [r] = targetReportRows([{ keyword: "k", main: true, points: [g(1, 4), g(40, 60)] }], { start: day(END, 29), end: END }, { start: day(END, 59), end: day(END, 30) });
  assert.equal(r.position, null); assert.equal(r.impressions, 4); assert.equal(r.prevPosition, 4); assert.equal(r.change, null);
});
test("position bands leave rare searches out and count them apart; moves need data on both sides", () => {
  const row = (key, position, impressions, clicks = 0) => ({ key, position, impressions, clicks });
  const cur = [row("a", 2, 100, 9), row("b", 1, 2, 1)], prev = [row("a", 6, 100), row("b", 30, 100)];
  assert.equal(positionDistribution(cur, prev).reduce((n, b) => n + b.keywords, 0), 1); assert.deepEqual(tooFew(cur), { keywords: 1, clicks: 1 });
  const m = keywordMovers(cur, prev); assert.deepEqual(m.improved.map((x) => x.query), ["a"]);
});
test("the chosen dates stop at Google's newest day, and the period before is cut by the same days", () => {
  const day = (n) => new Date(Date.UTC(2026, 11, 26 - n)).toISOString().slice(0, 10), current = { start: day(29), end: day(0) }, previous = { start: day(59), end: day(30) };
  const rows = Array.from({ length: 57 }, (_, i) => ({ date: day(i + 3), clicks: 10, impressions: 100, positionSum: 500 })); // nothing for the last three days
  const t = rangeTotals(rows, current, previous);
  assert.equal(t.end, day(3)); assert.equal(t.clicks, 270); assert.deepEqual(t.compare, { clicks: 270, impressions: 2700, positionSum: 13500, prevClicks: 270, prevImpressions: 2700, prevPositionSum: 13500 }, "steady traffic is not a drop");
  assert.equal(rangeTotals([], current, previous), null); assert.equal(rangeTotals(rows.slice(0, 4).concat(rows.slice(24)), current, previous), null, "most days missing");
  assert.equal(rangeTotals(rows.slice(0, 27), current, previous).compare, null, "nothing before to compare with");
  assert.equal(rangeTotals(rows.map((r) => ({ ...r, clicks: 0 })), current, previous).compare, null, "too few clicks before");
  assert.equal(rangeTotals(rows, current, { start: day(36), end: day(30) }).compare.prevClicks, 70, "compare dates of another length are used whole");
  const alone = rangeTotals(rows.slice(0, 27), current, previous), sum = addRangeTotals([t, null, alone]);
  assert.equal(sum.clicks, 540); assert.equal(sum.compare.clicks, 270, "a site without a past is not counted as growth"); assert.equal(addRangeTotals([null]), null);
});
test("fair dates: a period Google has not finished is compared with as many days before it", () => {
  const cur = { start: "2026-12-26", end: "2027-01-01" }, prev = { start: "2026-12-19", end: "2026-12-25" };
  assert.deepEqual(fairDates("2026-12-31", cur, prev), { current: { start: "2026-12-26", end: "2026-12-31" }, previous: { start: "2026-12-19", end: "2026-12-24" }, until: "2026-12-31" });
  assert.deepEqual(fairDates("2027-01-01", cur, prev), { current: cur, previous: prev, until: null }, "all there");
  for (const until of [null, undefined, "2026-12-20"]) assert.deepEqual(fairDates(until, cur, prev), { current: cur, previous: prev, until: null }, "nothing of this period yet: nothing to cut it to");
});
test("fair dates: a month and the month before are the same period although one is longer; dates of another length were chosen on purpose", () => {
  const dec = { start: "2026-12-01", end: "2026-12-31" }, nov = { start: "2026-11-01", end: "2026-11-30" }, feb = { start: "2026-02-01", end: "2026-02-28" }, jan = { start: "2026-01-01", end: "2026-01-31" };
  assert.deepEqual(fairDates("2026-12-29", dec, nov).previous, { start: "2026-11-01", end: "2026-11-29" });
  assert.deepEqual(fairDates("2026-12-30", dec, nov).previous, nov, "never past its own end");
  assert.deepEqual(fairDates("2026-02-25", feb, jan).previous, { start: "2026-01-01", end: "2026-01-25" });
  assert.deepEqual(fairDates("2026-12-29", dec, { start: "2026-11-24", end: "2026-11-30" }), { current: { start: "2026-12-01", end: "2026-12-29" }, previous: { start: "2026-11-24", end: "2026-11-30" }, until: "2026-12-29" });
});
test("up to which day Google has sent figures: a site nobody searched for since still counts as read", () => {
  assert.equal(sentUntil("2026-12-31", "2027-01-02"), "2026-12-31", "its newest day with figures");
  assert.equal(sentUntil("2026-12-10", "2027-01-02"), "2026-12-28", `no views since: read until ${LATE_DAYS} days before the last sync`);
  assert.equal(sentUntil("2026-12-10", null), "2026-12-10", "never synced since as far as we know: only what is there");
  assert.equal(sentUntil(null, "2027-01-02"), null, "nothing ever arrived: unknown, not 0");
});
test("days without any view at the end of a period are a real 0, once Google has had time to send them", () => {
  const date = (n) => new Date(Date.UTC(2026, 11, 31 - n)).toISOString().slice(0, 10), cur = { start: date(29), end: date(0) }, prev = { start: date(59), end: date(30) };
  const rows = Array.from({ length: 50 }, (_, i) => ({ date: date(i + 10), clicks: 5, impressions: 50, positionSum: 250 })); // no views in the last ten days
  const t = rangeTotals(rows, cur, prev, date(0));
  assert.deepEqual([t.end, t.clicks, t.compare.clicks, t.compare.prevClicks], [date(0), 100, 100, 150], "the fall is real, so it is shown");
  assert.deepEqual([rangeTotals(rows, cur, prev).compare.clicks, rangeTotals(rows, cur, prev).compare.prevClicks], [100, 100], "not known to be read: only the days that are there");
});
