import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { BoxProblem, readBox, readForm, whatIsWrong } from "../lib/form-text.ts";

/** A refused form names the box, as the person sees it, and says what fits. Never the raw text of the checker. */
const refused = (f) => { try { f(); } catch (e) { assert.ok(e instanceof BoxProblem); assert.doesNotMatch(e.message, /expected|received|Invalid|Too (big|small)|\bzod\b|[{}[\]]/); return e.message; } assert.fail("nothing was refused"); };
const https = z.url({ protocol: /^https$/ });

test("one box: what is wrong, by its own name", () => {
  assert.equal(readBox("Title", z.string().min(5), "Piano lessons"), "Piano lessons");
  assert.equal(refused(() => readBox("Title", z.string().min(1).max(180), "")), "Fill in “Title”.");
  assert.equal(refused(() => readBox("Title", z.string().min(5), "abc")), "“Title” needs at least 5 characters.");
  assert.equal(refused(() => readBox("Title", z.string().max(10), "x".repeat(12))), "“Title” is too long: 12 characters, and up to 10 fit.");
  assert.equal(refused(() => readBox("Work email", z.email(), "asha")), "“Work email” needs an email address, such as name@example.com.");
  for (const v of ["example.com", "http://example.com/a.png", ""]) assert.equal(refused(() => readBox("Image link", https, v)), "“Image link” needs a full web address, starting with https://.");
  assert.equal(readBox("Image link", https, "https://example.com/a.png"), "https://example.com/a.png");
});
test("a whole form: the box that is wrong, or a reload when it isn't something the person typed", () => {
  const schema = z.object({ id: z.uuid(), name: z.string().min(1).max(20), link: z.string().refine((v) => !v || v.startsWith("https://g.page/"), "The review link must be a Google link.") }), boxes = { name: "Business name", link: "Review link" };
  const id = "3f0c1c52-7a0e-4a5e-9a53-0d2f6f3f1a11";
  assert.deepEqual(readForm(boxes, schema, { id, name: "Studio", link: "" }), { id, name: "Studio", link: "" });
  assert.equal(refused(() => readForm(boxes, schema, { id, name: "", link: "" })), "Fill in “Business name”.");
  assert.equal(refused(() => readForm(boxes, schema, { id, name: "Studio", link: "https://example.com" })), "The review link must be a Google link.");
  assert.equal(refused(() => readForm(boxes, schema, { id: "x", name: "Studio", link: "" })), "Something in the form was not understood. Reload the page and try again.");
});
test("a box without a name here is not guessed at", () => {
  const r = z.object({ secret: z.string().max(2) }).safeParse({ secret: "abc" });
  assert.equal(whatIsWrong(r.error, { secret: "abc" }, {}), null);
});
