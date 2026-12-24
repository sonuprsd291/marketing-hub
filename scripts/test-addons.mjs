import test from "node:test";
import assert from "node:assert/strict";
import { addonFileProblem, safeFilename, fileSize, MAX_ADDON_BYTES } from "../lib/addon-rules.ts";
import { settingsHref, settingsRouteTab, settingsGroups } from "../lib/settings-navigation.ts";
import { breadcrumbName } from "../lib/workspace-nav.ts";
import { zipStore } from "../lib/zip.ts";
import { siteShieldVersion, siteShieldZip } from "../lib/site-shield.ts";
import { readFileSync } from "node:fs";

test("only real, reasonably sized add-on files are accepted", () => {
  const zip = zipStore([{ name: "a/a.php", data: Buffer.from("<?php") }]);
  assert.equal(addonFileProblem("dbs-forms.ZIP", zip), null);
  assert.equal(addonFileProblem("ads-script.js", Buffer.from("function main(){}")), null);
  assert.match(addonFileProblem("fake.zip", Buffer.from("<html>")), /not a working .zip/);
  assert.match(addonFileProblem("page.html", Buffer.from("x")), /Only .zip/);
  assert.match(addonFileProblem("a.zip", Buffer.alloc(0)), /Choose a file/);
  assert.match(addonFileProblem("a.zip", Buffer.alloc(MAX_ADDON_BYTES + 1)), /larger than 9 MB/);
});

test("download names can't break the header and keep their extension", () => {
  assert.equal(safeFilename('my "plugin"\r\nX: 1 (2).zip'), "my-plugin-X-1-2.zip");
  assert.equal(safeFilename("../../etc.zip"), "etc.zip");
  assert.equal(safeFilename("फॉर्म.zip"), "addon.zip");
  assert.equal(safeFilename("a".repeat(200) + ".zip").length, 84);
  assert.equal(fileSize(500), "1 KB");
  assert.equal(fileSize(2.5 * 1024 * 1024), "2.5 MB");
});

test("Plugins & add-ons is a settings page for the owner and admins", () => {
  assert.equal(settingsHref("addons"), "/settings/addons");
  assert.equal(settingsRouteTab("/settings/addons"), "addons");
  const ids = (manager) => settingsGroups(manager).flatMap((g) => g.tabs.map((t) => t.id));
  assert.ok(ids(true).includes("addons") && !ids(false).includes("addons"));
  assert.equal(breadcrumbName("/settings/addons", null), "Settings / Plugins & add-ons");
});

test("DBS Site Shield downloads as an installable plugin zip with one version number", async () => {
  const src = readFileSync(new URL("../wordpress-plugin/dbs-site-shield/dbs-site-shield.php", import.meta.url));
  const zip = await siteShieldZip();
  assert.equal(addonFileProblem("dbs-site-shield.zip", zip), null);
  assert.ok(zip.includes("dbs-site-shield/dbs-site-shield.php") && zip.includes(src));
  assert.equal(await siteShieldVersion(), /DBS_SHIELD_VERSION', '([\d.]+)'/.exec(src.toString())[1]);
});
