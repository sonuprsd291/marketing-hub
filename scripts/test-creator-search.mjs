import test from "node:test";
import assert from "node:assert/strict";
import { creatorError, creatorUsername, DETAIL_PARTS, insightValues, mediaOf, profileOf, PROFILE_FIELDS, SEARCH_FIELDS, searchInsights, searchParams, snapRange, FOLLOWER_STEPS, withoutContacts } from "../lib/creator-search-rules.ts";
import { creatorDetails, findCreators } from "../lib/mcp-creators.ts";

const problem = (a) => searchParams(a).problem;

test("usernames: plain, @ and profile links", () => {
  for (const x of ["Name.One", "@name.one", "https://www.instagram.com/name.one/?hl=en", "instagram.com/name.one"]) assert.equal(creatorUsername(x), "name.one");
  for (const x of ["two words", "", "https://example.com/a"]) assert.equal(creatorUsername(x), null);
});
test("filters are sent under Meta's names, lists as JSON", () => {
  const { params, notes } = searchParams({ query: " skincare ", countries: ["in"], states: ["mh"], interests: ["BEAUTY"], min_followers: 10000, max_followers: 100000, verified: false, languages: ["HI"] });
  assert.deepEqual(params, { query: "skincare", creator_countries: '["IN"]', creator_states: '["MH"]', creator_language: '["hi"]', creator_interests: '["BEAUTY"]', verified_account: "false", creator_min_followers: "10000", creator_max_followers: "100000", limit: "25" });
  assert.deepEqual(notes, []);
});
test("searches Meta would refuse are caught first", () => {
  assert.match(problem({ query: "a", similar_to: ["b"] }), /not both/);
  assert.match(problem({ states: ["MH"] }), /one country/);
  assert.match(problem({ states: ["MH"], countries: ["IN", "US"] }), /one country/);
  assert.match(problem({ audience_states: ["MH"] }), /audience country/);
  assert.match(problem({ similar_to: ["not a name"] }), /usernames/);
  assert.match(problem({ min_followers: 50000, max_followers: 50000 }), /below/);
  assert.match(problem({ interests: Array(6).fill("BEAUTY") }), /5/);
});
test("follower ranges widen to Meta's steps and say so", () => {
  assert.deepEqual(snapRange(20000, 60000, FOLLOWER_STEPS), { min: 10000, max: 75000 });
  assert.deepEqual(snapRange(5000000, 9000000, FOLLOWER_STEPS), { min: 1000000, max: undefined });
  assert.match(searchParams({ min_followers: 20000 }).notes[0], /10000 to no maximum/);
});
test("creator email is never requested, contacts in text are hidden", () => {
  for (const f of [SEARCH_FIELDS, PROFILE_FIELDS, ...Object.values(DETAIL_PARTS)]) assert.doesNotMatch(f, /email/);
  assert.equal(withoutContacts("Collab: a.b@mail.co.in or +91 98765 43210"), "Collab: [email hidden] or [number hidden]");
  assert.equal(withoutContacts("Mum of 2, since 2019"), "Mum of 2, since 2019");
  assert.equal(profileOf({ id: "1", email: "x@y.com" }).email, undefined);
});
test("a missing metric is unknown, not zero", () => {
  assert.deepEqual(insightValues({ data: [{ name: "a", total_value: {} }, { name: "b", total_value: { value: 0 } }, { name: "c", platform: "facebook", total_value: { value: 3 } }] }), { a: null, b: 0, c_facebook: 3 });
  assert.equal(mediaOf({ data: [{ id: "1", insights: { data: [{ name: "views", total_value: { value: 5 } }] } }] })[0].views, 5);
});
test("platform numbers are asked for only off Instagram", () => {
  assert.doesNotMatch(searchInsights(), /platform/);
  assert.match(searchInsights("any"), /platform\(instagram,facebook\)/);
});
test("errors in plain words", () => {
  assert.match(creatorError(10, undefined, "", false), /login doesn't have instagram_creator/);
  assert.match(creatorError(10, undefined, "", true), /eligible/);
  assert.match(creatorError(210, 3961033, "", null), /spelling/);
  assert.match(creatorError(210, 1349253, "", null), /won't show/);
  assert.equal(creatorError(1, undefined, "", null), null);
});

// ─── Requests against a stand-in for Meta ──
const client = { name: "Brand", instagramAccountId: "178", facebookPageId: "55" };
const token = async (pageId) => { assert.equal(pageId, "55"); return "page-token"; };
function fakeMeta(t, answer) {
  const calls = [], before = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const u = new URL(url), q = Object.fromEntries(u.searchParams);
    calls.push({ path: u.pathname, q, auth: init.headers.Authorization });
    const r = answer(q); return Response.json(r, { status: r.error ? 400 : 200 });
  };
  t.after(() => { globalThis.fetch = before; });
  return calls;
}
const refuse = (code, error_subcode) => ({ error: { message: "bad", code, error_subcode } });

test("search uses the Page token and returns the next cursor", async (t) => {
  const calls = fakeMeta(t, () => ({ data: [{ id: "1", username: "mocked_username_1", insights: { data: [{ name: "total_followers", total_value: { value: 12000 } }] } }], paging: { next: "https://x", cursors: { after: "CUR" } } }));
  const r = await findCreators(client, { query: "tea" }, token);
  assert.match(calls[0].path, /\/178\/creator_marketplace_creators$/);
  assert.equal(calls[0].auth, "Bearer page-token");
  assert.equal(calls[0].q.access_token, undefined);
  assert.equal(r.creators[0].total_followers, 12000);
  assert.equal(r.nextCursor, "CUR");
  assert.match(r.notes.at(-1), /test creators/);
});
test("search still lists creators when Meta refuses the numbers", async (t) => {
  const calls = fakeMeta(t, (q) => (/insights/.test(q.fields) ? refuse(100) : { data: [{ id: "1", username: "a" }] }));
  const r = await findCreators(client, {}, token);
  assert.equal(calls.length, 2); assert.equal(r.count, 1); assert.equal(r.notes.length, 1, "real creators carry no test note"); assert.equal(r.nextCursor, null); assert.match(r.notes[0], /didn't give/);
});
test("wrong filters come back as Meta's reason", async (t) => {
  fakeMeta(t, () => refuse(100));
  await assert.rejects(findCreators(client, {}, token), /didn't accept this search/);
});
test("details keep what Meta gave and name what it refused", async (t) => {
  fakeMeta(t, (q) => (/top_cities/.test(q.fields) ? refuse(100) : { data: [{ id: "1", username: q.username, recent_media: { data: [{ id: "9", permalink: "p" }] } }] }));
  const r = await creatorDetails(client, "@A", token);
  assert.equal(r.username, "a"); assert.deepEqual(r.notAvailable, ["audienceCities"]); assert.equal(r.recentPosts[0].link, "p");
});
test("an Instagram Tester that Meta refuses by username is read from the brand's list", async (t) => {
  const calls = fakeMeta(t, (q) => (q.username ? refuse(210) : { data: [{ id: "1", username: "b" }, { id: "2", username: "a", is_brand_following_creator: true }] }));
  const r = await creatorDetails(client, "a", token);
  assert.equal(r.username, "a"); assert.equal(r.brandFollowsCreator, true); assert.deepEqual(r.notAvailable, []);
  assert.equal(calls.filter((x) => x.q.username).length, 1, "the refused lookup is not repeated");
  await assert.rejects(creatorDetails(client, "c", token), /won't show this creator/);
});
test("an unknown creator and an unconnected client say so", async (t) => {
  fakeMeta(t, () => refuse(210, 3961033));
  await assert.rejects(creatorDetails(client, "nobody", token), /spelling/);
  await assert.rejects(findCreators({ name: "Brand" }, {}), /Facebook Page connected/);
});
