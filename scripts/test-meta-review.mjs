// The login for Meta's app reviewers: what it is, and that it opens nothing but /review.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { REVIEW_SUBJECT, forTestCreator, openReview, reviewEnds, reviewTokenFits } from "../lib/meta-review-rules.ts";
import { ROLES } from "../lib/permissions.ts";

const root = new URL("../", import.meta.url).pathname, read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const walk = (d) => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
const login = { id: "r1", email: "m@x.com", passwordHash: "h", clientId: "c1", creator: "testy", endsAt: "2030-01-02T00:00:00Z" }, now = Date.parse("2030-01-01T00:00:00Z");

test("a missing, damaged or ended login lets nobody in", () => {
  assert.deepEqual(openReview(JSON.stringify(login), now), login);
  for (const bad of [null, "", "{", "null", "1", "[]", JSON.stringify({ ...login, clientId: "" }), JSON.stringify({ ...login, creator: undefined }), JSON.stringify({ ...login, endsAt: "soon" }), JSON.stringify({ ...login, endsAt: "2030-01-01T00:00:00Z" })]) assert.equal(openReview(bad, now), null, String(bad));
});
test("the login lasts a year, as Meta asks", () => assert.equal(reviewEnds(now), "2031-01-01T00:00:00.000Z"));
test("only a token made for this login fits; a team session or an older login does not", () => {
  assert.equal(reviewTokenFits({ sub: REVIEW_SUBJECT, rid: "r1" }, login), true);
  for (const p of [{ sub: "user-1", rid: "r1" }, { sub: REVIEW_SUBJECT, rid: "r0" }, { sub: REVIEW_SUBJECT }, {}]) assert.equal(reviewTokenFits(p, login), false);
  assert.equal(reviewTokenFits({ sub: REVIEW_SUBJECT, rid: "r1" }, null), false);
});
test("only messages to the test creator of that client are reachable", () => {
  const m = (clientId, username) => ({ c: { clientId, username } }), mine = m("c1", "testy");
  assert.deepEqual(forTestCreator([mine, m("c1", "other"), m("c2", "testy")], login), [mine]);
});
test("the reviewer is not a team role, and the review code opens no team session", () => {
  assert.ok(!ROLES.some((r) => /review/i.test(r)));
  assert.doesNotMatch(read("lib/meta-review.ts"), /createSession|mh_session|SESSION_COOKIE|insert\(users\)/);
  assert.match(read("lib/meta-review.ts"), /path: "\/review"/);
});
test("the review login is used only by its own page, the sign-in and the owner's setting", () => {
  const users = [...walk("app"), ...walk("components"), ...walk("lib")].filter((f) => /\.tsx?$/.test(f) && /from "[^"]*\/meta-review"/.test(read(f)));
  assert.deepEqual(users.sort(), ["app/(app)/settings/team/page.tsx", "app/(app)/settings/team/review-actions.ts", "app/login/actions.ts", "app/review/actions.ts", "app/review/page.tsx"]);
});
test("every review action checks the reviewer first, and takes no client or creator from the form", () => {
  const src = read("app/review/actions.ts"), parts = src.split(/export async function /).slice(1);
  assert.equal(parts.length, 3);
  for (const p of parts) assert.match(p.split("\n")[1], /await requireReviewAccess\(\)/);
  assert.deepEqual([...src.matchAll(/fd\.get\("(\w+)"\)/g)].map((m) => m[1]).sort(), ["id", "text"]);
  assert.match(read("app/review/page.tsx").split("export default")[1].split("\n")[1], /await requireReviewAccess\(\)/);
});
test("the front door lets exactly /review past the team session check", () => {
  const matcher = new RegExp(`^${read("proxy.ts").match(/matcher: \["(.*)"\]/)[1].replaceAll("\\\\", "\\")}$`);
  assert.equal(matcher.test("/review"), false);
  for (const p of ["/review/x", "/reviews", "/dashboard", "/social/creators", "/settings/team", "/api/seo/export"]) assert.equal(matcher.test(p), true, p);
});
test("only the Owner makes or ends the login", () => {
  const src = read("app/(app)/settings/team/review-actions.ts");
  assert.match(src, /requirePermission\("manage_team"\); if \(u\.role !== "owner"\) redirect/);
  for (const p of src.split(/export async function /).slice(1)) assert.match(p.split("\n")[1], /await owner\(\)/);
});
