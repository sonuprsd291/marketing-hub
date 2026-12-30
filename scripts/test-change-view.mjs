// What a reviewer sees for a website change: links and bold that the words don't show, the button and the result line.
import test from "node:test";
import assert from "node:assert/strict";
import { approveLabel, changePairs, changeView, doneLine } from "../lib/onpage/change-view.ts";
import { isLive } from "../lib/onpage/verify.ts";

const plan = (...edits) => JSON.stringify({ mode: "blocks", hash: "h", builder: "classic", pageType: "article", kept: 0, total: 3, edits: edits.map(([before, html], n) => ({ id: `b:${n}`, kind: "paragraph", before, html })) });
const change = (after, over = {}) => ({ field: "content", before: "", after, source: "internal_links", route: "wordpress", status: "draft", ...over });
const A = "It comes in a pack. A water box is boxed water in a carton. How long does it last?", L = A.replace("boxed water", '<a href="https://s.test/boxed-aqua/">boxed water</a>');

test("a new link is marked with its address, and only its sentence is shown", () => {
  const v = changeView(A, L);
  assert.ok(v.sameText && v.cut);
  assert.deepEqual(v.notes, [{ kind: "link-added", words: "boxed water", href: "https://s.test/boxed-aqua/" }]);
  assert.equal(v.now.map((s) => s.text).join(""), "A water box is boxed water in a carton.");
  assert.deepEqual(v.next.filter((s) => s.mark).map((s) => s.text), ["boxed water"]);
});
test("a changed address, a removed link and bold are marked too", () => {
  assert.deepEqual(changeView('See <a href="/old/">our shop</a>.', 'See <a href="/new/">our shop</a>.').notes, [{ kind: "link-changed", words: "our shop", href: "/new/", was: "/old/" }]);
  assert.equal(changeView('See <a href="/old/">our shop</a>.', "See our shop.").notes[0].kind, "link-removed");
  assert.deepEqual(changeView("Hot &amp; cold.", "<strong>Hot</strong> &amp; cold.").notes, [{ kind: "format", words: "Hot", look: "bold" }]);
  assert.deepEqual(changeView("<p>Same words.</p>", "<p>Same words.</p>").notes, []);
});
test("a link inside rewritten text is still pointed out", () => {
  const v = changeView("Old words here.", 'New words with <a href="/x/">a link</a>.');
  assert.ok(!v.sameText && !v.cut); assert.equal(v.notes[0].href, "/x/"); assert.deepEqual(v.next.filter((s) => s.mark).map((s) => s.text), ["a link"]);
});
test("the button and the result say what the change does", () => {
  assert.equal(approveLabel(change(plan([A, L]))), "Approve and add link");
  assert.equal(approveLabel(change(plan([A, L], ["Tea and milk.", '<a href="/t">Tea</a> and milk.']))), "Approve and add links");
  assert.equal(approveLabel(change(plan(["Tea.", "Coffee."]))), "Approve and update text");
  assert.equal(approveLabel(change(plan(["Tea.", "<b>Tea.</b>"]))), "Approve and update formatting");
  assert.equal(approveLabel(change("x", { field: "title", before: "y" })), "Approve and update SEO title");
  assert.equal(approveLabel(change("x", { route: "manual" })), "Approve as manual task");
  assert.equal(doneLine(change(plan([A, L]), { status: "verified" })), "Link added and checked on the live page");
  assert.match(doneLine(change(plan([A, L]), { status: "live" })), /^Link added\. The live page doesn't show it yet/);
  assert.match(doneLine(change("x", { status: "manual", field: "title" })), /^SEO title approved\. It waits for someone/);
});
test("a link counts as live only when its own words open the address, outside the menu", () => {
  const t = { purpose: "internal-links", hrefs: "https://s.test/boxed-aqua/" }, menu = '<nav><a href="/boxed-aqua/">boxed water</a></nav>';
  assert.ok(!isLive(`<body>${menu}<p>${A}</p></body>`, "content", plan([A, L]), t));
  assert.ok(isLive(`<body>${menu}<p>${L}</p></body>`, "content", plan([A, L]), t));
  assert.ok(isLive('<body><p>A <a href="/boxed-aqua">boxed water</a> carton</p></body>', "content", plan([A, L]), t));
  assert.ok(!isLive('<body><p>See <a href="/old/">our shop</a>.</p></body>', "content", plan(['See <a href="/old/">our shop</a>.', "See our shop."])));
});
test("a link to add by hand shows the same before and after", () => {
  const r = change('<p>Tea &amp; <a href="/x/">boxed water</a> here.</p>', { before: "Tea & boxed water here.", route: "manual" });
  const [p] = changePairs(r); assert.deepEqual(changeView(p.before, p.after).notes, [{ kind: "link-added", words: "boxed water", href: "/x/" }]);
});
