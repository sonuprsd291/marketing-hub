import test from "node:test";
import assert from "node:assert/strict";
import { rerouteFromGithub } from "../lib/onpage/fields.ts";

const wp = { websiteType: "wordpress", shopify: false, wordpressPlugin: true, github: true };
const ch = (status, more = {}) => ({ status, field: "meta", before: "Old words", after: "New words", url: "https://ex.com/white-label/", ...more });

test("reroute: a GitHub change the code couldn't make moves to the WordPress plugin", () => {
  assert.equal(rerouteFromGithub(wp, ch("manual")), "wordpress");
  assert.equal(rerouteFromGithub(wp, ch("queued")), "wordpress");
});

test("reroute: nothing moves without the plugin, or when GitHub is still the right way", () => {
  assert.equal(rerouteFromGithub({ ...wp, wordpressPlugin: false }, ch("manual")), null);
  assert.equal(rerouteFromGithub({ ...wp, websiteType: null }, ch("queued")), null, "GitHub comes first on a custom site");
  assert.equal(rerouteFromGithub({ ...wp, websiteType: null }, ch("manual")), "wordpress", "but not when the code didn't have the text");
});

test("reroute: hybrid custom pages stay with GitHub; WordPress parts move", () => {
  const hy = { ...wp, websiteType: "hybrid", wordpressParts: ["/blog/"] };
  assert.equal(rerouteFromGithub(hy, ch("manual")), null);
  assert.equal(rerouteFromGithub(hy, ch("manual", { url: "https://ex.com/blog/post/" })), "wordpress");
});

test("reroute: only waiting or manual changes, and only fields the plugin can set", () => {
  for (const s of ["draft", "live", "verified", "failed"]) assert.equal(rerouteFromGithub(wp, ch(s)), null, s);
  assert.equal(rerouteFromGithub(wp, ch("manual", { field: "alt", src: "https://ex.com/theme/logo.png" })), null);
});
