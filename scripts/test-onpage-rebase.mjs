import test from "node:test";
import assert from "node:assert/strict";
import { rebasePlan, pluginPayload } from "../lib/onpage/blocks.ts";

const block = (id, text, kind = "paragraph") => ({ id, kind, html: text, text });
const page = (hash, blocks, more = {}) => ({ object: "post", front: false, builder: "classic", editable: true, reason: "", hash, blocks, kept: 0, canInsert: true, ...more });
const plan = {
  mode: "blocks", hash: "old", builder: "classic", pageType: "article", kept: 0, total: 4,
  edits: [{ id: "c:1", kind: "paragraph", before: 'Plastic bottles <a href="/x">hurt</a> oceans.', html: 'Plastic bottles <a href="/x">harm</a> oceans badly.' }, { id: "c:3", kind: "paragraph", before: "Cartons are renewable.", html: "Paperboard cartons are renewable." }],
  insert: { after: "c:3", afterText: "Cartons are renewable.", items: [{ kind: "heading", level: 2, html: "FAQ" }] },
};
const base = [block("c:0", "Intro."), { id: "c:1", kind: "paragraph", html: 'Plastic bottles <a href="/x">hurt</a> oceans.', text: "Plastic bottles hurt oceans." }, block("c:2", "Middle."), block("c:3", "Cartons are renewable.")];

test("rebase: same hash keeps the plan as it is", () => {
  assert.deepEqual(rebasePlan(plan, page("old", base)), { plan });
});

test("rebase: an edit elsewhere on the page moves the draft onto the new version", () => {
  const r = rebasePlan(plan, page("new", [block("c:0", "Intro, edited by the client."), ...base.slice(1)]));
  assert.ok("plan" in r);
  assert.equal(r.plan.hash, "new");
  assert.deepEqual(r.plan.edits.map((e) => e.id), ["c:1", "c:3"]);
  assert.equal(JSON.parse(pluginPayload(r.plan)).hash, "new");
});

test("rebase: blocks that moved are found by their exact text", () => {
  const r = rebasePlan(plan, page("new", [block("c:0", "A new first paragraph."), ...base.map((b, n) => ({ ...b, id: `c:${n + 1}` }))]));
  assert.ok("plan" in r);
  assert.deepEqual(r.plan.edits.map((e) => e.id), ["c:2", "c:4"]);
  assert.equal(r.plan.insert.after, "c:4");
  assert.equal(r.plan.total, 5);
});

test("rebase: a changed block, link or insert point stops the draft with a plain reason", () => {
  const edited = rebasePlan(plan, page("new", [base[0], base[1], base[2], block("c:3", "Cartons are fully renewable.")]));
  assert.match(edited.reason, /Cartons are renewable.*Run the content refresh again/);
  const link = rebasePlan(plan, page("new", [base[0], { ...base[1], html: 'Plastic bottles <a href="/y">hurt</a> oceans.' }, base[2], base[3]]));
  assert.match(link.reason, /Plastic bottles hurt oceans/);
  const twice = rebasePlan(plan, page("new", [...base.slice(0, 3), block("c:3", "Changed."), block("c:4", "Cartons are renewable."), block("c:5", "Cartons are renewable.")]));
  assert.ok("reason" in twice, "an ambiguous match is refused");
});

test("rebase: a page that switched builder or can't be read is refused", () => {
  assert.match(rebasePlan(plan, page("new", base, { builder: "gutenberg" })).reason, /WordPress blocks/);
  assert.match(rebasePlan(plan, page("", [], { editable: false, reason: "No editable text." })).reason, /No editable text/);
});
