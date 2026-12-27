import test from "node:test";
import assert from "node:assert/strict";
import { POINTS, bandOf, cleanMapKeywords, findPlace, gapsOf, gridPoints, keywordCost, mapChecksAllowed, mapTag, parseCoords, parseMapTag, pickScan, readSpot, rivalsOf, scanSummary, spotName, suggestMapKeywords } from "../lib/map-grid-rules.ts";
import { parseSerpTag } from "../lib/keyword-data-math.ts";

const ID = "00000000-0000-4000-8000-000000000001";
const biz = (id, rank, reviews = 100, extra = {}) => ({ id, name: id, rank, rating: 4.5, reviews, category: "Computer repair service", ...extra });

test("the branch is the middle spot, north is the first row, and the edge is the chosen distance", () => {
  const c = { lat: 28.7, lng: 77.05 }, p = gridPoints(c, 6);
  assert.equal(p.length, 49);
  assert.deepEqual(p[24], c);
  assert.ok(p[0].lat > c.lat && p[0].lng < c.lng, "first spot is north-west");
  assert.ok(Math.abs((p[3].lat - c.lat) * 110.574 - 6) < 0.01);
  assert.ok(Math.abs((p[27].lng - c.lng) * 111.32 * Math.cos((c.lat * Math.PI) / 180) - 6) < 0.01);
  assert.equal(spotName(24, 6), "at the branch");
  assert.equal(spotName(3, 6), "6.0 km north"); assert.equal(spotName(27, 6), "6.0 km east"); assert.equal(spotName(48, 6), "8.5 km south-east"); assert.equal(spotName(21, 6), "6.0 km west");
});

test("coordinates come from typed numbers or a full Maps link, the pin before the view", () => {
  assert.deepEqual(parseCoords("28.6139, 77.2090"), { lat: 28.6139, lng: 77.209 });
  assert.deepEqual(parseCoords("https://www.google.com/maps/place/X/@28.70,77.10,17z/data=!3m1!4b1!3d28.71234!4d77.11234"), { lat: 28.71234, lng: 77.11234 });
  assert.deepEqual(parseCoords("https://www.google.com/maps/@-33.8,151.2,15z"), { lat: -33.8, lng: 151.2 });
  for (const bad of ["", "https://maps.app.goo.gl/abc", "hello", "0,0", "95,20", "28.6"]) assert.equal(parseCoords(bad), null, bad);
});

test("tags round-trip and never mix with live positions", () => {
  assert.deepEqual(parseMapTag(mapTag(ID, 48)), { scanId: ID, point: 48 });
  assert.equal(parseMapTag(`hubmap:${ID}:49`), null); assert.equal(parseMapTag(`hub:${ID}:2026-12-27`), null); assert.equal(parseSerpTag(mapTag(ID, 1)), null);
});

test("a spot: ads don't count, the branch is matched by place ID, not by name", () => {
  const items = [{ type: "maps_paid_item", rank_group: 1, place_id: "AD", title: "Ad" }, { type: "maps_search", rank_group: 2, place_id: "ME", title: "Us", rating: { value: 5, votes_count: 4 } }, { type: "maps_search", rank_group: 1, place_id: "A", title: "Us", rating: null }];
  const r = readSpot(items, "ME");
  assert.equal(r.rank, 2); assert.deepEqual(r.top.map((p) => p.id), ["A", "ME"]); assert.equal(r.top[0].reviews, null);
  assert.deepEqual(readSpot(null, "ME"), { rank: null, top: [] });
  assert.deepEqual(findPlace([{ place_id: "ME", latitude: 28.7, longitude: 77.1 }], "ME"), { lat: 28.7, lng: 77.1 });
  assert.equal(findPlace([{ place_id: "ME", latitude: null, longitude: null }], "ME"), null);
  assert.deepEqual([1, 3, 4, 10, 11, null].map(bandOf), ["top", "top", "near", "near", "low", "none"]);
});

test("the summary counts spots and names a side only when it is clearly worse", () => {
  const all = Array.from({ length: POINTS }, (_, i) => ({ point: i, rank: 2, top: [] }));
  assert.deepEqual(scanSummary(all), { n: 49, top3: 49, found: 49, weakest: null });
  const south = all.map((s) => (s.point === 31 || s.point === 38 || s.point === 45 ? { ...s, rank: null } : s));
  assert.deepEqual(scanSummary(south), { n: 49, top3: 46, found: 46, weakest: "south" });
  assert.equal(scanSummary(south.slice(10)).weakest, null, "not judged on a partial check");
  assert.deepEqual(scanSummary([]), { n: 0, top3: 0, found: 0, weakest: null });
});

test("rivals are ranked by spots held, and the client's other branches aren't rivals", () => {
  const spots = [{ point: 0, rank: 1, top: [biz("ME", 1), biz("A", 2), biz("B", 3)] }, { point: 1, rank: null, top: [biz("A", 1), biz("BRANCH2", 2), biz("C", 3)] }];
  assert.deepEqual(rivalsOf(spots, ["ME", "BRANCH2"]).map((r) => [r.id, r.spots, r.rank]), [["A", 2, 1], ["B", 1, 3], ["C", 1, 3]]);
});

test("gaps are named only when clear", () => {
  const rivals = [biz("A", 1, 900), biz("B", 2, 400), biz("C", 3, 100)].map((r) => ({ ...r, spots: 1 }));
  const g = gapsOf({ rating: 4.0, reviews: 4, category: "Laptop repair" }, rivals);
  assert.equal(g.length, 3); assert.match(g[0], /typically have 400, this branch has 4\b/); assert.match(g[1], /4\.5★.*4\.0★/); assert.match(g[2], /3 of 3 use “Computer repair service”/);
  assert.deepEqual(gapsOf({ rating: 4.4, reviews: 395, category: "computer repair service" }, rivals), []);
  assert.deepEqual(gapsOf({ rating: null, reviews: null, category: null }, rivals), [], "unknown is not a gap");
  assert.deepEqual(gapsOf({ rating: 5, reviews: 4, category: "X" }, []), []);
});

test("cost and limit: only whole searches that fit", () => {
  assert.equal(keywordCost(1), 0.0294); assert.equal(keywordCost(10), 0.294);
  assert.equal(mapChecksAllowed(9.95, 10, 5), 1); assert.equal(mapChecksAllowed(0, 10, 5), 5); assert.equal(mapChecksAllowed(10, 10, 5), 0); assert.equal(mapChecksAllowed(0, 0, 5), 0);
});

test("the newest finished check is shown while a new one runs", () => {
  const now = new Date("2026-12-27T12:00:00Z"), scan = (date, got) => ({ id: date, date, expected: 49, got, createdAt: new Date(`${date}T06:00:00Z`) });
  const running = scan("2026-12-27", 5), last = scan("2026-12-20", 48), older = scan("2026-12-13", 49);
  const p = pickScan([running, last, older], undefined, now);
  assert.equal(p.shown, last); assert.equal(p.before, older); assert.equal(p.running, running);
  assert.equal(pickScan([running, last, older], "2026-12-13", now).shown, older);
  assert.equal(pickScan([running], undefined, now).shown, running);
  assert.deepEqual(pickScan([], undefined, now), { shown: null, before: null, running: null });
});

test("searches are tidied, and suggestions skip the brand and what is tracked", () => {
  assert.deepEqual(cleanMapKeywords("Laptop  Repair near me\nlaptop repair near me, dell service\nx\nbad?one"), ["laptop repair near me", "dell service"]);
  assert.deepEqual(suggestMapKeywords(["nss laptop center", "laptop repair", "hp service"], ["laptop repair"], ["NSS Laptop Service Center"]), ["hp service"]);
});
