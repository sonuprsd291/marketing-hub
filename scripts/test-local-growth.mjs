import test from "node:test";
import assert from "node:assert/strict";
import { fairRanges, groupSearches, placeOfSearch, placeWords } from "../lib/local-search-rules.ts";
import { cleanFigures, cleanMapsUrl, cleanReview, competitorGap, hideSigned, insightsFrom, praiseNotes, reviewText } from "../lib/review-insight-rules.ts";
import { comparable, localLine, searchMonthFits } from "../lib/local-report-rules.ts";
import { renderReportHtml } from "../lib/report-html.ts";
import { toneSignals } from "../lib/report-tone-rules.ts";

const places = placeWords(["Delhi", "Uttam Nagar", "New Delhi", "Bengaluru", "Pune", "", "UP"]);
test("a search belongs to near me first, then the longest place in it, by any of its names", () => {
  assert.deepEqual(places.map((p) => p.name), ["Delhi", "Uttam Nagar", "Bengaluru", "Pune"]);
  assert.equal(placeOfSearch("laptop repair near me delhi", places), "");
  assert.equal(placeOfSearch("मेरे पास लैपटॉप रिपेयर", places), "");
  assert.equal(placeOfSearch("laptop repair uttam nagar delhi", places), "Uttam Nagar");
  assert.equal(placeOfSearch("laptop repair bangalore", places), "Bengaluru");
  assert.equal(placeOfSearch("laptop repair, new-delhi", places), "Delhi");
  assert.equal(placeOfSearch("punes laptop", places), null); assert.equal(placeOfSearch("laptop repair", places), null);
});
const row = (query, clicks, impressions, position, o = {}) => ({ query, clicks, impressions, positionSum: position * impressions, prevClicks: 0, prevImpressions: 0, prevPositionSum: 0, ...o });
const site = "https://care.example";
test("groups: averages by views, the page that ranks, and the place's own page when another one ranks", () => {
  const { groups, unseen } = groupSearches(
    [row("laptop repair near me", 9, 100, 5, { prevClicks: 4, prevImpressions: 100, prevPositionSum: 800 }), row("laptop repair pune", 2, 30, 10), row("dell repair pune", 0, 10, 2), row("delhi laptop", 0, 0, 0, { prevClicks: 3, prevImpressions: 9, prevPositionSum: 9 }), row("laptop repair bangalore", 1, 3, 9), row("unrelated", 50, 500, 1)],
    [{ query: "laptop repair near me", page: `${site}/`, clicks: 9, impressions: 100 }, { query: "laptop repair pune", page: `${site}/`, clicks: 2, impressions: 30 }, { query: "laptop repair bangalore", page: `${site}/bengaluru/`, clicks: 1, impressions: 3 }],
    places, [`${site}/`, `${site}/laptop-repair-pune`, `${site}/bengaluru`]);
  assert.deepEqual(groups.map((g) => g.place), ["", "Pune", "Bengaluru"]); assert.deepEqual(unseen, ["Delhi", "Uttam Nagar"]);
  const [near, pune, blr] = groups;
  assert.equal(near.position, 5); assert.equal(near.before, 8); assert.equal(near.hasPage, true); assert.equal(near.close, 1);
  assert.equal(pune.position, 8); assert.equal(pune.before, null); assert.equal(pune.better, `${site}/laptop-repair-pune`); assert.equal(pune.total, 2);
  assert.equal(groupSearches([row("laptop pune", 1, 9, 4)], [], places, [`${site}/`]).groups[0].hasPage, false); assert.equal(groupSearches([row("laptop pune", 1, 9, 4)], [], places, []).groups[0].hasPage, true);
  assert.equal(blr.better, null); assert.equal(blr.close, 0, "three views say nothing about a position");
});
test("clicks before are unknown, not 0, when too few days before are stored", () => {
  const before = (compared) => groupSearches([row("open in acme town", 4, 50, 4), row("open near me", 3, 50, 4, { prevClicks: 1 })], [], placeWords(["Acme Town"]), [], compared).groups.map((g) => [g.clicks, g.prevClicks]);
  assert.deepEqual(before(true), [[3, 1], [4, 0]], "with the days stored, none before is a real 0");
  assert.deepEqual(before(false), [[3, null], [4, null]]);
});
test("late Google days shorten both periods, so they never look like a drop", () => {
  const cur = { start: "2026-12-01", end: "2026-12-31" }, prev = { start: "2026-11-01", end: "2026-11-30" };
  assert.deepEqual(fairRanges(cur, prev, "2026-12-28"), { cur: { start: "2026-12-01", end: "2026-12-28" }, prev: { start: "2026-11-01", end: "2026-11-28" }, days: 28, wanted: 31 });
  assert.deepEqual(fairRanges(cur, prev, "2027-01-05").prev, prev);
  assert.equal(fairRanges(cur, prev, "2026-11-30"), null); assert.equal(fairRanges(cur, prev, null), null);
});

const reviews = [
  { rating: 5, comment: "Same day screen replacement, very fast service", branch: "Delhi" }, { rating: 5, comment: "They did same day screen replacement for my Dell", branch: "Delhi" },
  { rating: 2, comment: "Waited two hours and nobody called back on 98765 43210", branch: "Pune" }, { rating: 4, comment: "Good but parking is hard to find", branch: "Pune" }];
test("counts, branches and quotes come from the reviews, not from the AI", () => {
  const d = insightsFrom({
    praise: [{ theme: "Same day screens", reviews: [1, 2, 2, 99, "x", 3], quote: "Same day screen replacement" }, { theme: "same day  screens", reviews: [1, 2] }, { theme: "One fan", reviews: [1] }, { theme: "Free pickup", reviews: [1, 2], quote: "They pick up for free everywhere" }],
    complaints: [{ theme: "Slow call backs", reviews: [3, 1], quote: "nobody called back", fix: "Call within an hour." }],
    phrases: ["same day screen replacement", "best laptop shop", "Dell"] }, reviews);
  assert.deepEqual(d.praise.map((p) => [p.theme, p.count, p.branch]), [["Same day screens", 2, "Delhi"], ["Free pickup", 2, "Delhi"]]);
  assert.notEqual(d.praise[1].quote, "They pick up for free everywhere"); assert.ok(reviews.some((r) => r.comment.includes(d.praise[1].quote)));
  assert.deepEqual(d.complaints, [{ theme: "Slow call backs", count: 1, quote: "nobody called back", branch: null, fix: "Call within an hour." }]);
  assert.deepEqual(d.phrases, ["same day screen replacement"]);
  assert.match(praiseNotes(d), /never quote a review/); assert.equal(praiseNotes(null), "");
  assert.deepEqual(insightsFrom({ praise: "nonsense", complaints: null }, reviews), { read: 4, praise: [], complaints: [], phrases: [], nameless: true });
});
test("phone numbers, emails and links never reach the AI", () => {
  assert.equal(cleanReview("Call +91 98765-43210 or a.b@c.in, see https://x.example/y"), "Call [phone] or [email] see [link]");
  assert.equal(cleanReview("Paid 2500 in 2026"), "Paid 2500 in 2026");
});
test("a quote saved before names were taken out loses the name of who wrote that review", () => {
  const reviews = [["Kind and quick. Thanks, Asha\nRao 98765 43210", "Asha Rao"], ["Kind people, and Asha was patient", "Vik"], ["Nobody answered for a week, Meera", "Meera"], ["Thanks, Asha", null], [null, "Ila"]].map(([comment, reviewer]) => ({ comment, reviewer }));
  const theme = (quote) => ({ theme: "Kind people", count: 2, quote, branch: null }), saved = { read: 4, praise: ["Thanks, Asha Rao", "Kind people, and Asha was patient", "Kind and quick. Thanks, Asha…"].map(theme), complaints: [{ ...theme("Nobody answered for a week, Meera"), fix: "Answer the same day." }], phrases: ["kind people"] };
  const now = hideSigned(saved, reviews), rest = (d) => JSON.stringify(d, (k, v) => (k === "quote" ? undefined : v));
  assert.deepEqual([...now.praise, ...now.complaints].map((t) => t.quote), ["Thanks, [name]", "Kind people, and Asha was patient", "Kind and quick. Thanks, [name]…", "Nobody answered for a week, [name]"], "part of a review, someone else's name, cut short, and a whole one");
  assert.equal(rest(now), rest(saved), "nothing but the quotes changes"); assert.deepEqual(hideSigned(now, reviews), now);
});
test("who wrote a review stays out of the text AI reads and out of every quote", () => {
  const signed = (comment, reviewer) => ({ rating: 5, comment, reviewer, branch: null }), many = "word ".repeat(139);
  assert.equal(reviewText(signed("Same day repair, thanks.\nAsha Rao, asha@mail.test +91 98765 43210", "Asha Rao")), "Same day repair, thanks. [name], [email] [phone]");
  assert.equal(reviewText(signed("Call 98 765 43210 or asha@mail.test", "Asha 765 mail.test")), "Call [phone] or [email]", "cleaned first: this name would break up the number and the address");
  assert.equal(reviewText(signed(`${many}so Asha Rao`, "Asha Rao")), `${many}so`, "a long review is cut between words, so half a name never stays");
  assert.equal(reviewText(signed("Thanks, Asha", null)), "Thanks, Asha");
  const d = insightsFrom({ praise: [{ theme: "Same day repair", reviews: [1, 2], quote: "Same day repair, thanks. Ravi" }], phrases: ["thanks [name]", "same day repair"] }, [signed("Same day repair, thanks. Ravi", "Ravi"), signed("Really same day repair, thanks Asha", "Asha")]);
  assert.equal(d.praise[0].quote, "Same day repair, thanks. [name]", "also when the quote that came back has the name");
  assert.deepEqual(d.phrases, ["same day repair"], "a placeholder is never a phrase customers use");
});

test("competitor figures and links are checked", () => {
  assert.deepEqual(cleanFigures("4,6", "1,240"), { rating: 4.6, reviews: 1240 }); assert.equal(cleanFigures(" ", ""), null);
  for (const [a, b] of [["5.5", "10"], ["", "10"], ["4.5", ""], ["4.5", "ten"], ["0", "3"]]) assert.throws(() => cleanFigures(a, b));
  assert.match(cleanMapsUrl("https://maps.app.goo.gl/abc"), /goo\.gl/); assert.match(cleanMapsUrl("https://www.google.co.in/maps/place/X"), /place/); assert.equal(cleanMapsUrl(""), "");
  for (const u of ["https://evil.example/maps", "javascript:alert(1)", "http://maps.google.com/x", "https://www.google.com/search?q=x"]) assert.throws(() => cleanMapsUrl(u));
});
test("the gap: who leads, and who grew faster since the last entry", () => {
  const c = (month, day, rating, n) => ({ month, rating, reviews: n, checkedAt: new Date(`${month}-${day}T06:00:00Z`) });
  const g = competitorGap({ avg: 4.84, n: 320 }, [c("2026-11", "05", 4.6, 480), c("2026-12", "05", 4.6, 510)], ["2026-11-04", "2026-11-20", "2026-12-01", "2026-12-20"].map((d) => new Date(d)), new Date("2026-12-05T01:30:00Z"));
  assert.equal(g.text, "190 reviews behind, 0.2★ higher."); assert.deepEqual([g.gained.theirs, g.gained.mine], [30, 2]);
  assert.equal(competitorGap(null, [c("2026-12", "05", 4.6, 510)], [], null).reviewGap, null); assert.equal(competitorGap({ avg: 5, n: 1 }, [], [], null).now, null);
  // Read and no reviews yet: the gap in reviews, and no rating to compare.
  assert.deepEqual([{ avg: null, n: 0 }, null].map((mine) => { const x = competitorGap(mine, [c("2026-12", "05", 4.6, 510)], [], null); return [x.reviewGap, x.ratingGap, x.text]; }), [[-510, null, "510 reviews behind."], [null, null, "Your own rating hasn't loaded from Google yet."]]);
  // No new review of our own is a result only when they were read up to the newest figures.
  const mine = (read) => competitorGap({ avg: 4.84, n: 320 }, [c("2026-11", "05", 4.6, 480), c("2026-12", "05", 4.6, 510)], [], read && new Date(read)).gained.mine;
  assert.deepEqual([mine("2026-12-05T01:30:00Z"), mine("2026-12-04T07:00:00Z"), mine("2026-12-20T01:30:00Z"), mine("2026-12-01T01:30:00Z"), mine(null)], [0, 0, 0, null, null]);
});

const n = (calls, directions, days = 28) => ({ views: 900, calls, websiteClicks: 20, directions, days });
const local = (o = {}) => ({ period: { start: "2026-11-01", end: "2026-11-30" }, days: 30, wanted: 30, cur: n(60, 40), prev: n(40, 50), newReviews: 7, prevReviews: 5, newAverage: 4.7, rating: { avg: 4.8, n: 320 }, branches: [], ...o });
const report = (l) => ({ type: "monthly", client: { name: "Acme", currency: "INR", website: null }, period: { start: "2026-11-01", end: "2026-11-30" }, previous: { start: "2026-10-01", end: "2026-10-31" }, seoPeriod: { start: "2026-11-01", end: "2026-11-30" }, social: { published: 0 }, alerts: [], local: l });
const html = (l) => renderReportHtml({ agency: "DBS", footer: null, summary: "", clientName: "Acme", data: report(l) });
test("the report shows the profile, each branch and the month's searches", () => {
  const h = html(local({ branches: [{ label: "Delhi <b>", cur: n(50, 30), prev: n(30, 30), newReviews: 5, rating: 4.9 }, { label: "Pune", cur: n(10, 10), prev: null, newReviews: 2, rating: null }], searches: { month: "2026-11", lists: [{ label: "Delhi", rows: [{ keyword: "laptop repair <x>", people: "under 15" }] }] } }));
  for (const t of [/Google Business Profile · 1 Nov/, /\+50\.0%/, /Delhi &lt;b&gt;/, /was\u00a030/, /find you in November 2026/, /laptop repair &lt;x&gt;/, /under 15/, /4\.8★ from 320 reviews/]) assert.match(h, t);
  assert.doesNotMatch(renderReportHtml({ agency: "DBS", footer: null, summary: "", clientName: "Acme", data: report(undefined) }), /Google Business Profile/);
});
test("no earlier data means no comparison, and late days are said out loud", () => {
  assert.equal(comparable(n(1, 1, 10), n(1, 1, 28)), false); assert.equal(comparable(n(1, 1, 27), n(1, 1, 28)), true);
  const l = local({ prev: null, days: 27, wanted: 30 });
  assert.match(localLine(l), /make no comparison/); assert.match(html(l), /27 of 30 days so far\. Reviews/);
  assert.equal(toneSignals(report(l)).wins.length, 0);
  const t = toneSignals(report(local())); assert.match(t.wins[0].label, /Calls/); assert.match(t.major[0].label, /Direction/);
});
test("searches only show for the report's own month or the one before", () => {
  const p = { start: "2027-01-01", end: "2027-01-31" };
  assert.deepEqual(["2027-01", "2026-12", "2026-11", "2027-02"].map((m) => searchMonthFits(m, p)), [true, true, false, false]);
});
