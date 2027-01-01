import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { siteRow, filterAccounts } from "../lib/account-lists.ts";
import { searchSettings, SETTING_ENTRIES } from "../lib/settings-search.ts";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("Search Console properties read in plain words", () => {
  assert.deepEqual(siteRow({ siteUrl: "https://www.shop.in/", permissionLevel: "siteUnverifiedUser" }), { name: "shop.in", id: "https://www.shop.in/", detail: "Not verified", warn: true });
  assert.deepEqual(siteRow({ siteUrl: "sc-domain:shop.in", permissionLevel: "siteFullUser" }), { name: "shop.in", id: "Whole domain", detail: "Full access" });
  assert.deepEqual(siteRow({ siteUrl: "sc-creator-profile:instagram.com/shop", permissionLevel: "siteOwner" }), { name: "instagram.com/shop", id: "Social profile", detail: "Owner" });
  assert.equal(siteRow({ siteUrl: "https://a.in/", permissionLevel: "somethingNew" }).detail, "somethingNew");
});

test("account search matches every word, and IDs with or without dashes", () => {
  const rows = [{ name: "Asus Service", id: "123-456-7890", detail: "INR" }, { name: "My-Shop", id: "555", detail: "INR" }];
  assert.equal(filterAccounts(rows, " ").length, 2);
  assert.deepEqual(filterAccounts(rows, "1234567890").map((r) => r.id), ["123-456-7890"]);
  assert.deepEqual(filterAccounts(rows, "123-456").map((r) => r.id), ["123-456-7890"]);
  assert.deepEqual(filterAccounts(rows, "inr shop").map((r) => r.id), ["555"]);
  assert.equal(filterAccounts(rows, "asus 555").length, 0);
});

test("settings search finds a setting by its other names", () => {
  assert.equal(searchSettings("smtp", true)[0].href, "/settings?tab=email#settings-email");
  assert.equal(searchSettings("facebook", true)[0].label, "Meta");
  assert.equal(searchSettings("password", true)[0].label, "Password");
  assert.deepEqual(searchSettings("  ", true), []);
  assert.deepEqual(searchSettings("zzzz", true), []);
});

test("settings search never offers a page the person cannot open", () => {
  for (const q of ["google", "smtp", "invite", "ai", "agency"]) assert.ok(searchSettings(q, false, 50).every((h) => /tab=(account|notifications|rules)|settings\/automation/.test(h.href)), q);
  assert.ok(searchSettings("password", false).length > 0);
});

test("every search result points at a section that exists", () => {
  const source = ["app/(app)/settings/page.tsx", "app/(app)/settings/team/page.tsx", "components/creator-login-card.tsx", "components/ads-write-card.tsx", "components/ai-usage-card.tsx", "components/account-settings.tsx", "components/notification-settings.tsx"].map(read).join("\n");
  for (const e of SETTING_ENTRIES) if (e.hash && e.tab !== "tools") assert.ok(source.includes(`id="${e.hash}"`), e.hash);
  assert.ok(read("lib/tool-schedule-rules.ts").includes("rankings"));
});
