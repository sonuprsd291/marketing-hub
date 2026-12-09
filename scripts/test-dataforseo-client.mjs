import test from "node:test";
import assert from "node:assert/strict";
import { mock, reset, LOGIN, PASSWORD } from "./fixtures/keyword-data-mock.mjs";
import { dataforseoBalance, dataforseoPostSerp, dataforseoReady, dataforseoSerpResult } from "../lib/integrations/dataforseo.ts";
import { serpTag, parseSerpTag, sitePosition, estimateCost } from "../lib/keyword-data-math.ts";

const auth = { login: LOGIN, password: PASSWORD };
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

test("balance works with the right login", async () => {
  reset();
  assert.equal(await dataforseoBalance(auth), 49.5);
});

test("a wrong login fails with a clear message that never contains the password", async () => {
  await assert.rejects(dataforseoBalance({ login: LOGIN, password: "wrong-secret-xyz" }), (e) => {
    assert.match(e.message, /^DataForSEO: You are not authorized to access this resource\. Check the API login/);
    assert.doesNotMatch(e.message, /status_code|\{/);
    assert.doesNotMatch(e.message, /wrong-secret-xyz|right-password/);
    return true;
  });
});

test("checks are sent in batches of 100 with location, language, depth and the Hub tag", async () => {
  reset();
  const tasks = Array.from({ length: 230 }, (_, i) => ({ keyword: `kw ${i}`, tag: serpTag(id(i), "2026-12-09") }));
  const r = await dataforseoPostSerp(auth, tasks, { locationCode: 2356, languageCode: "en", depth: 30 });
  const posts = mock.calls.filter((c) => c.path.endsWith("/task_post"));
  assert.deepEqual(posts.map((p) => p.body.length), [100, 100, 30]);
  assert.deepEqual(Object.keys(posts[0].body[0]).sort(), ["depth", "device", "keyword", "language_code", "location_code", "priority", "tag"]);
  assert.equal(posts[0].body[0].location_code, 2356);
  assert.equal(posts[0].body[0].depth, 30);
  assert.equal(r.accepted, 230);
  assert.equal(Math.round(r.cost * 1e6), Math.round(estimateCost(230, 30) * 1e6));
  assert.deepEqual(r.errors, []);
});

test("rejected tasks are counted out and their reason is reported", async () => {
  reset();
  const r = await dataforseoPostSerp(auth, [{ keyword: "", tag: "hub:x" }, { keyword: "ok", tag: serpTag(id(1), "2026-12-09") }], { locationCode: 2356, languageCode: "en", depth: 10 });
  assert.equal(r.accepted, 1);
  assert.deepEqual(r.errors, ["Invalid Field: 'keyword'."]);
});

test("ready results round-trip to a position; foreign tasks carry no Hub tag", async () => {
  reset();
  await dataforseoPostSerp(auth, [{ keyword: "water in carton", tag: serpTag(id(1), "2026-12-09") }, { keyword: "glass bottles", tag: serpTag(id(2), "2026-12-09") }], { locationCode: 2356, languageCode: "en", depth: 30 });
  const ready = await dataforseoReady(auth);
  assert.equal(ready.length, 3);
  assert.equal(ready.filter((t) => parseSerpTag(t.tag)).length, 2);
  const results = await Promise.all(ready.filter((t) => parseSerpTag(t.tag)).map((t) => dataforseoSerpResult(auth, t.id)));
  const carton = results.find((r) => parseSerpTag(r.tag)?.keywordId === id(1));
  assert.ok(carton.ok);
  assert.deepEqual(sitePosition(carton.items, "https://example.com"), { position: 4, url: "https://www.example.com/carton" });
  const glass = results.find((r) => parseSerpTag(r.tag)?.keywordId === id(2));
  assert.equal(sitePosition(glass.items, "https://example.com"), null, "an ad for the site is not a ranking");
  const gone = await dataforseoSerpResult(auth, "missing-task");
  assert.equal(gone.ok, false);
});
