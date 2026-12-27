import test from "node:test";
import assert from "node:assert/strict";
import { reviewLink, isGoogleReviewUrl, askMessage, askProblems, whatsappShare, reviewFlow } from "../lib/review-rules.ts";

const now = new Date("2026-12-14T12:00:00Z");
const ago = (d) => new Date(now.getTime() - d * 86400000);

test("review link: pasted Google link first, then Google's own, then built from the Place ID; never a non-Google site", () => {
  assert.equal(reviewLink({ reviewUrl: "https://g.page/r/abc/review", newReviewUri: "https://search.google.com/local/writereview?placeid=X" }), "https://g.page/r/abc/review");
  assert.equal(reviewLink({ reviewUrl: "https://g00gle-reviews.com/x", newReviewUri: "https://search.google.com/local/writereview?placeid=X" }), "https://search.google.com/local/writereview?placeid=X");
  assert.equal(reviewLink({ placeId: "ChIJN1t_tDeuEmsRUsoyG83frY4" }), "https://search.google.com/local/writereview?placeid=ChIJN1t_tDeuEmsRUsoyG83frY4");
  assert.equal(reviewLink({ placeId: "x y" }), null);
  assert.equal(reviewLink({}), null);
  assert.equal(isGoogleReviewUrl("http://g.page/r/abc/review"), false);
  assert.equal(isGoogleReviewUrl("https://maps.app.goo.gl/abc"), true);
  assert.equal(isGoogleReviewUrl("https://www.google.co.in/maps/place/x"), true);
  assert.equal(isGoogleReviewUrl("https://google.com.evil.io/x"), false);
});

test("ask message fills business and link, keeps {name}, and passes its own policy check", () => {
  for (const lang of ["en", "hi"]) {
    const m = askMessage("Sunrise Botanicals", "https://g.page/r/abc/review", lang);
    assert.match(m, /Sunrise Botanicals/); assert.match(m, /https:\/\/g\.page\/r\/abc\/review$/); assert.match(m, /\{name\}/);
    assert.deepEqual(askProblems(m), []);
  }
  assert.equal(whatsappShare("Hi & bye"), "https://wa.me/?text=Hi%20%26%20bye");
});

test("policy check catches gating, incentives and star steering, but not normal wording", () => {
  assert.equal(askProblems("If you were happy with our service, please review us").length, 1);
  assert.match(askProblems("Happy customers, leave a review!")[0], /gating/);
  assert.match(askProblems("Not happy? Call us first. Otherwise review here")[0], /gating/);
  assert.match(askProblems("Review us and get 10% off your next visit")[0], /in return/);
  assert.match(askProblems("Leave a review for a free coffee")[0], /in return/);
  assert.match(askProblems("Please give us 5 stars!")[0], /5-star/);
  assert.match(askProblems("Please give us five-star feedback")[0], /5-star/);
  assert.deepEqual(askProblems("Feel free to share your honest experience on Google"), []);
  assert.deepEqual(askProblems("Thanks for visiting. Please share your honest review: link"), []);
});

test("flow counts 30/90-day windows and 12 months, newest month last", () => {
  const f = reviewFlow([ago(1), ago(10), ago(40), ago(100), ago(400)], now);
  assert.equal(f.last30, 2); assert.equal(f.last90, 3); assert.equal(f.prev90, 1);
  assert.equal(f.months.length, 12); assert.equal(f.months.at(-1).month, "2026-12"); assert.equal(f.months[0].month, "2026-01");
  assert.equal(f.months.reduce((s, m) => s + m.n, 0), 4);
  assert.equal(f.daysSinceLast, 1);
});

test("stalled only when a business that had a flow stops; one-off reviewers are not flagged", () => {
  // Every 7 days until 45 days ago, then nothing.
  const had = Array.from({ length: 12 }, (_, i) => ago(45 + i * 7));
  const s = reviewFlow(had, now);
  assert.equal(s.status, "stalled"); assert.equal(s.typicalGap, 7);
  assert.match(s.message, /No new review for 45 days \(usually one every 7 days\)/);
  assert.equal(reviewFlow([ago(200), ago(380)], now).status, "steady");
  // A slow but regular business (one every ~25 days) is not stalled after 40 days; 3× its gap is 75.
  const slow = Array.from({ length: 8 }, (_, i) => ago(40 + i * 25));
  assert.equal(reviewFlow(slow, now).status, "steady");
  assert.equal(reviewFlow([], now).status, "none");
});

test("slowing and growing need a change beyond normal noise", () => {
  const spread = (n, from, to) => Array.from({ length: n }, (_, i) => ago(from + ((to - from) * (i + 0.5)) / n));
  assert.equal(reviewFlow([...spread(4, 0, 90), ...spread(20, 90, 180)], now).status, "slowing");
  assert.equal(reviewFlow([...spread(16, 0, 90), ...spread(20, 90, 180)], now).status, "steady");
  const g = reviewFlow([...spread(20, 0, 90), ...spread(6, 90, 180)], now);
  assert.equal(g.status, "growing"); assert.match(g.message, /20 reviews in the last 90 days, up from 6/);
});

test("a sudden drop shows within the month, before the 90-day count moves", () => {
  const spread = (n, from, to) => Array.from({ length: n }, (_, i) => ago(from + ((to - from) * (i + 0.5)) / n));
  const f = reviewFlow([...spread(8, 0, 30), ...spread(63, 30, 90), ...spread(60, 90, 180)], now);
  assert.equal(f.status, "slowing"); assert.match(f.message, /^8 reviews in the last 30 days, usually about 32\./);
  assert.equal(reviewFlow([...spread(20, 0, 30), ...spread(63, 30, 90), ...spread(80, 90, 180)], now).status, "steady");
  assert.equal(reviewFlow([...spread(1, 0, 30), ...spread(6, 30, 90), ...spread(6, 90, 180)], now).status, "steady", "too few to tell");
});

test("future-dated reviews (clock skew) are ignored", () => {
  assert.equal(reviewFlow([new Date(now.getTime() + 86400000)], now).status, "none");
});
