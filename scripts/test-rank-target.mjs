import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { targetCheck, groupTarget, suggestGroup } from "../lib/rank-math.ts";

test("target page: right page, wrong page, shared search, none set", () => {
  assert.equal(targetCheck("https://x.com/pla/", "https://www.x.com/pla").status, "ok");
  const w = targetCheck("https://x.com/pla/", "https://x.com/blog/what-is-pla/");
  assert.equal(w.status, "wrong_page");
  assert.match(w.text, /x\.com\/blog\/what-is-pla instead of the target x\.com\/pla/);
  assert.equal(targetCheck("https://x.com/pla/", "https://x.com/pla/", true).status, "split");
  assert.equal(targetCheck(null, "https://x.com/pla/", true).status, "split");
  assert.equal(targetCheck(null, "https://x.com/pla/").status, "no_target");
  assert.equal(targetCheck("https://x.com/pla/", null).status, "ok");
});

test("group target: shared, mixed or unset", () => {
  assert.equal(groupTarget([{ target: "https://x.com/a/" }, { target: "https://x.com/a" }, { target: null }]), "https://x.com/a/");
  assert.equal(groupTarget([{ target: "https://x.com/a/" }, { target: "https://x.com/b/" }]), "mixed");
  assert.equal(groupTarget([{ target: null }]), null);
});

test("ungrouped keyword: suggests the one group ranking on the same page", () => {
  const rows = [{ group: "Bottles", page: "https://x.com/pla/" }, { group: "Bottles", page: "https://x.com/pla/" }, { group: "Filament", page: "https://x.com/filament/", target: "https://x.com/filament/" }];
  assert.equal(suggestGroup("https://x.com/pla", rows), "Bottles");
  assert.equal(suggestGroup("https://x.com/filament/", rows), "Filament");
  assert.equal(suggestGroup("https://x.com/other/", rows), null);
  assert.equal(suggestGroup(null, rows), null);
});

test("connector website changes are drafts only and limited to safe fields", () => {
  const write = readFileSync(new URL("../lib/mcp-write.ts", import.meta.url), "utf8");
  const fn = write.slice(write.indexOf("export async function proposeWebsiteChanges"), write.indexOf("export async function decideWebsiteChange"));
  assert.match(fn, /allowChange\(w, "drafts", "edit_content"\)/);
  assert.match(fn, /proposeChange\(/);
  assert.doesNotMatch(fn, /approveChange|releaseChange/);
  assert.match(write, /export const PROPOSABLE = \["title", "meta", "h1", "alt", "canonical", "noindex", "og_title", "og_description", "redirect"\] as const;/);
  const route = readFileSync(new URL("../app/api/mcp/route.ts", import.meta.url), "utf8");
  const at = route.indexOf('registerTool("propose_website_change"');
  assert.ok(at > 0 && at < route.indexOf('if (mode === "approve") {'), "registered with the draft tools, not the approve-only ones");
});
