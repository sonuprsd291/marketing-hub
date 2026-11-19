import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
const load = (f, mocks = {}) => { const src = ts.transpileModule(readFileSync(new URL(`../lib/${f}`, import.meta.url), "utf8"), { compilerOptions: { module: "commonjs", target: "es2020" } }).outputText; const m = { exports: {} }; new Function("module", "exports", "require", src)(m, m.exports, (n) => mocks[n]); return m.exports; };
const ad = load("ad-copy-check.ts");
const { checkPost, blockers, suggestSlot, calendarGaps, bestHour, parseBanned } = load("social-check.ts", { "./ad-copy-check": ad });
const ctx = { facebookPageId: "1", instagramAccountId: "2" };
const codes = (l) => l.map((i) => i.code);

test("clean post passes", () => assert.deepEqual(checkPost({ content: "Hello #a", platforms: ["facebook"] }, ctx), []));
test("instagram needs image and account", () => {
  assert.ok(codes(checkPost({ content: "x", platforms: ["instagram"] }, ctx)).includes("needs_image"));
  assert.ok(codes(checkPost({ content: "x", platforms: ["instagram"], imageUrl: "https://a.com/i.jpg" }, { facebookPageId: "1" })).includes("no_instagram"));
});
test("length, hashtags, link, image url", () => {
  assert.ok(codes(checkPost({ content: "a".repeat(2300), platforms: ["instagram"], imageUrl: "https://a.com/i.jpg" }, ctx)).includes("too_long"));
  assert.ok(codes(checkPost({ content: Array(31).fill("#t").join(" "), platforms: ["instagram"], imageUrl: "https://a.com/i.jpg" }, ctx)).includes("hashtags"));
  assert.ok(codes(checkPost({ content: "x", platforms: ["facebook"], link: "nope" }, ctx)).includes("bad_link"));
  assert.ok(codes(checkPost({ content: "x", platforms: ["facebook"], imageUrl: "http://a.com/i.jpg" }, ctx)).includes("image_url"));
});
test("banned words block, risky claims only warn", () => {
  const b = checkPost({ content: "Get fairer skin with skin lightening cream", platforms: ["facebook"] }, { ...ctx, banned: parseBanned("Skin Lightening, x") });
  assert.ok(codes(b).includes("banned")); assert.ok(blockers(b).length >= 1);
  const w = checkPost({ content: "Best in class, guaranteed", platforms: ["facebook"] }, ctx);
  assert.equal(blockers(w).length, 0); assert.ok(codes(w).includes("claim"));
});
test("slot avoids collisions and the past", () => {
  const from = new Date("2026-11-20T03:00:00Z");
  const first = suggestSlot([], from, null, 330);
  assert.equal(first.toISOString(), "2026-11-20T04:30:00.000Z");
  const next = suggestSlot([first], from, null, 330);
  assert.equal(next.toISOString(), "2026-11-21T04:30:00.000Z");
});
test("gaps and best hour", () => {
  assert.deepEqual(calendarGaps([new Date("2026-11-21T04:30:00Z")], new Date("2026-11-20T00:00:00Z"), 3), ["2026-11-20", "2026-11-22"]);
  assert.equal(bestHour([{ at: new Date("2026-11-01T04:30:00Z"), score: 5 }], 330), null);
  const s = [10, 12, 3].map((score, i) => ({ at: new Date(`2026-11-0${i + 1}T${i < 2 ? "13:30" : "04:30"}:00Z`), score }));
  assert.equal(bestHour(s, 330), 19);
});
test("outcome checkpoints are due once", () => {
  const out = load("social-outcomes.ts", { "server-only": {}, "drizzle-orm": {}, "./db": {}, "./integrations/meta": {}, "./social-check": { bestHour } });
  const t = new Date("2026-11-01T00:00:00Z");
  assert.deepEqual(out.dueCheckpoints(t, {}, new Date("2026-11-05T00:00:00Z")), [3]);
  assert.deepEqual(out.dueCheckpoints(t, { outcome3: {} }, new Date("2026-11-20T00:00:00Z")), [14]);
  assert.deepEqual(out.dueCheckpoints(t, {}, new Date("2026-11-02T00:00:00Z")), []);
  assert.equal(out.engagementScore({ likes: 2, comments: 1, shares: 1 }), 7);
});
