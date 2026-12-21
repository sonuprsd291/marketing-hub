import test from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { pickRoute, cleanValue, changeKey, ROUTE_SUPPORT } from "../lib/onpage/fields.ts";
import { extractField, isLive, imageKey } from "../lib/onpage/verify.ts";
import { readTarball, locate, applyEdit } from "../lib/onpage/code-edit.ts";
import { zipStore, crc32 } from "../lib/zip.ts";

const page = `<html><head><title>Old Title &amp; Co</title><meta name="description" content="Old desc">
<meta property="og:title" content="OG"><link rel="canonical" href="https://www.ex.com/about/"><meta name="robots" content="noindex,follow">
<script type="application/ld+json">{"@type":"Organization","name":"Ex"}</script></head>
<body><h1 class="x">About <b>us</b></h1><img src="/wp-content/uploads/Photo-300x200.jpg" alt=""><img src="/b.png" alt="Bee"></body></html>`;

test("extracts on-page fields", () => {
  assert.equal(extractField(page, "title"), "Old Title & Co");
  assert.equal(extractField(page, "meta"), "Old desc");
  assert.equal(extractField(page, "og_title"), "OG");
  assert.equal(extractField(page, "h1"), "About us");
  assert.equal(extractField(page, "canonical"), "https://www.ex.com/about/");
  assert.equal(extractField(page, "noindex"), "noindex");
  assert.equal(extractField(page, "alt", { src: "https://ex.com/wp-content/uploads/photo.jpg" }), "");
  assert.equal(extractField(page, "alt", { src: "/b.png" }), "Bee");
  assert.equal(extractField(page, "og_description"), null);
  assert.equal(imageKey("https://x.com/a/My%20Pic-scaled.JPG"), "my pic.jpg");
});

test("verifies live values with normalisation", () => {
  assert.ok(isLive(page, "title", "old title & co"));
  assert.ok(!isLive(page, "title", "New"));
  assert.ok(isLive(page, "canonical", "https://ex.com/about"));
  assert.ok(isLive(page, "h1", "About us"));
  assert.ok(isLive(page, "schema", '{"name":"Ex","@type":"Organization"}'));
  assert.ok(isLive(page, "alt", "Bee", { src: "/b.png" }));
  assert.ok(!isLive(page, "meta", "x"));
});

test("routes by website type and connection; github needs existing text", () => {
  const ctx = { websiteType: "wordpress", shopify: false, wordpressPlugin: true, github: false };
  assert.equal(pickRoute(ctx, "schema"), "wordpress");
  assert.equal(pickRoute({ ...ctx, wordpressPlugin: false }, "title"), "manual");
  assert.equal(pickRoute({ websiteType: "shopify", shopify: true, wordpressPlugin: false, github: false }, "schema"), "manual");
  assert.equal(pickRoute({ websiteType: "shopify", shopify: true, wordpressPlugin: false, github: false }, "meta"), "shopify");
  const custom = { websiteType: "custom", shopify: false, wordpressPlugin: false, github: true };
  assert.equal(pickRoute(custom, "title", "Old"), "github");
  assert.equal(pickRoute(custom, "meta", ""), "manual");
  assert.equal(pickRoute(custom, "redirect", "x"), "manual");
  assert.ok(!ROUTE_SUPPORT.github.includes("content"));
});

test("cleans and validates values", () => {
  assert.equal(cleanValue("title", "  A   b "), "A b");
  assert.throws(() => cleanValue("title", "x".repeat(71)), /too long/);
  assert.throws(() => cleanValue("meta", "  "), /cannot be empty/);
  assert.equal(cleanValue("alt", ""), "");
  assert.equal(cleanValue("noindex", "NOINDEX"), "noindex");
  assert.throws(() => cleanValue("schema", "{bad"), /valid JSON/);
  assert.equal(cleanValue("schema", '{ "a": 1 }'), '{"a":1}');
  assert.throws(() => cleanValue("redirect", "javascript:alert(1)"), /http/);
  assert.equal(changeKey("https://ex.com/A/?q=1", "alt", { src: "x.jpg" }), "https://ex.com/a|alt|x.jpg");
  // A WordPress draft (?p=ID) is its own page, never the home page.
  assert.notEqual(changeKey("https://ex.com/?p=20", "title"), changeKey("https://ex.com/", "title"));
  assert.notEqual(changeKey("https://ex.com/?p=20", "title"), changeKey("https://ex.com/?p=21", "title"));
});

function tar(files) {
  const blocks = [];
  const header = (name, size) => {
    const h = Buffer.alloc(512);
    h.write(name, 0); h.write("0000644\0", 100); h.write("0000000\0", 108); h.write("0000000\0", 116);
    h.write(size.toString(8).padStart(11, "0") + "\0", 124); h.write("00000000000\0", 136); h.write("        ", 148); h.write("0", 156); h.write("ustar\0", 257); h.write("00", 263);
    let sum = 0; for (const b of h) sum += b; h.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
    return h;
  };
  for (const [name, text] of Object.entries(files)) {
    const body = Buffer.from(text);
    blocks.push(header(`acme-site-abc123/${name}`, body.length), body, Buffer.alloc((512 - (body.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(blocks));
}

test("reads a GitHub tarball and skips build folders", () => {
  const files = readTarball(tar({ "app/about/page.tsx": "<title>Hi</title>", "node_modules/x/index.js": "x", "logo.png": "bin" }));
  assert.deepEqual([...files.keys()], ["app/about/page.tsx"]);
});

test("locates exact text once and refuses ambiguity", () => {
  const files = new Map([
    ["app/about/page.tsx", `export const metadata = { title: "About Old & Co", description: "Same text" };\n<img src="/img/team-640x480.jpg" />`],
    ["app/contact/page.tsx", `export const metadata = { title: "Contact", description: "Same text" };`],
    ["app/page.tsx", `<h1>Welcome</h1>`],
  ]);
  const a = locate(files, "title", "https://ex.com/about", "About Old & Co", "About Acme");
  assert.ok(a.ok); assert.equal(a.edit.path, "app/about/page.tsx");
  assert.match(applyEdit(files.get(a.edit.path), a.edit), /title: "About Acme"/);
  const b = locate(files, "meta", "https://ex.com/about", "Same text", "New");
  assert.ok(b.ok, "path words pick the about page"); assert.equal(b.edit.path, "app/about/page.tsx");
  const c = locate(files, "meta", "https://ex.com/blog", "Same text", "New");
  assert.ok(!c.ok); assert.match(c.reason, /2 places/);
  const d = locate(files, "h1", "https://ex.com/", "Welcome", "Hello");
  assert.ok(d.ok); assert.equal(d.edit.path, "app/page.tsx");
  const e = locate(files, "alt", "https://ex.com/about", "", "Our team", { src: "https://ex.com/img/team.jpg" });
  assert.ok(e.ok); assert.equal(e.edit.after, `<img alt="Our team" src="/img/team-640x480.jpg" />`);
  assert.ok(!locate(files, "title", "https://ex.com/", "", "x").ok);
  assert.ok(!locate(files, "schema", "https://ex.com/", "a", "b").ok);
  assert.throws(() => applyEdit("no match here", a.edit), /changed since/);
});

test("html-escaped text in templates is found and replaced escaped", () => {
  const files = new Map([["index.html", `<title>Tom &amp; Jerry</title>`]]);
  const r = locate(files, "title", "https://ex.com/", "Tom & Jerry", "Tom & Co");
  assert.ok(r.ok); assert.equal(applyEdit(files.get("index.html"), r.edit), "<title>Tom &amp; Co</title>");
});

test("zip writer produces a valid archive header and crc", () => {
  assert.equal(crc32(Buffer.from("hello")), 0x3610a686);
  const z = zipStore([{ name: "a/b.txt", data: Buffer.from("hi") }]);
  assert.equal(z.readUInt32LE(0), 0x04034b50);
  assert.equal(z.readUInt32LE(z.length - 22), 0x06054b50);
});

test("content changes are recognised on the live page by a distinctive sentence", async () => {
  const { contentMarker } = await import("../lib/onpage/verify.ts");
  const after = "<h2>Why PLA</h2><p>Short.</p><p>Our bottles are made from plant-based PLA and are collected for industrial composting in Delhi.</p>";
  assert.equal(contentMarker(after), "Our bottles are made from plant-based PLA and are collected for industrial composting in Delhi.");
  assert.ok(isLive(`<main><p>Our bottles are made from plant-based <b>PLA</b> and are collected for industrial composting in Delhi.</p></main>`, "content", after));
  assert.ok(!isLive(`<main><p>Old page text only, nothing new here at all.</p></main>`, "content", after));
  assert.throws(() => cleanValue("content", "<p>tiny</p>"), /too short/);
  assert.equal(pickRoute({ websiteType: "wordpress", shopify: false, wordpressPlugin: true, github: false }, "content", "", after), "manual"); // whole-page replace is never automatic
  assert.equal(pickRoute({ websiteType: "custom", shopify: false, wordpressPlugin: false, github: true }, "content", "x"), "manual");
});

test("refresh drafts keep the change log and fact list out of the published page", async () => {
  const { splitRefresh } = await import("../lib/onpage/refresh-split.ts");
  const r = splitRefresh("Intro paragraph.\n\n## Benefits\nText.\n\n## Change log\n- Rewrote intro\n\n## Facts to verify\n- Compostable claim");
  assert.equal(r.body, "Intro paragraph.\n\n## Benefits\nText.");
  assert.equal(r.changeLog, "- Rewrote intro"); assert.equal(r.facts, "- Compostable claim");
  assert.deepEqual(splitRefresh("Only body"), { body: "Only body", changeLog: "", facts: "" });
});

test("health score and results for SEO Home", async () => {
  const { healthScore, changeResults } = await import("../lib/onpage/scores.ts");
  assert.equal(healthScore([]).score, 100);
  const one = healthScore([{ kind: "missing_h1", source: "site", severity: "medium" }]);
  assert.equal(one.score, 97);
  const many = healthScore(Array.from({ length: 87 }, () => ({ kind: "missing_h1", source: "site", severity: "medium" })).concat([{ kind: "noindex", source: "site", severity: "high" }]));
  assert.equal(many.score, Math.round(100 - 6 - 7.5)); assert.equal(many.groups, 2); assert.equal(many.high, 1); // noindex weighs 15
  // Weighted by impact: a robots.txt outage costs far more than 50 long titles; a missing robots.txt costs nothing.
  assert.equal(healthScore([{ kind: "robots_server_error", source: "site", severity: "high" }]).score, 80);
  assert.equal(healthScore(Array.from({ length: 50 }, () => ({ kind: "title_long", source: "site", severity: "low" }))).score, 99);
  assert.equal(healthScore([{ kind: "robots_missing", source: "site", severity: "low" }]).score, 100);
  assert.equal(healthScore(Array.from({ length: 20 }, (_, i) => ({ kind: `k${i}`, source: "site", severity: "high" }))).score, 0);
  const site = (b, a) => ({ before: { clicks: b }, after: { clicks: a } });
  const r = changeResults([
    { url: "https://a.com/x/", field: "title", after: "", applied: { outcome28: { before: { clicks: 10 }, after: { clicks: 25 }, verdict: "improved", site: site(100, 200) } } },
    { url: "https://a.com/x", field: "meta", after: "", applied: { outcome28: { before: { clicks: 10 }, after: { clicks: 25 }, verdict: "improved", site: site(100, 200) } } },
    { url: "https://a.com/y", field: "h1", after: "", applied: { outcome28: { before: { clicks: 8 }, after: { clicks: 5 }, verdict: "worse", site: site(100, 100) } } },
    { url: "https://a.com/w", field: "h1", after: "", applied: { outcome28: { before: { clicks: 1 }, after: { clicks: 50 }, verdict: "no_change" } } }, // old record: no site data, no click claim
    { url: "https://a.com/z", field: "alt", after: "", applied: {} },
  ]);
  // x: 25 - 10×2 = +5 (site doubled); y: 5 - 8 = -3
  assert.deepEqual(r, { pages: 3, compared: 2, clicks: 2, improved: 1, worse: 1, unclear: 1 });
});

test("step-by-step guide: one current step, done before it, to-do after it", async () => {
  const { withCurrent } = await import("../lib/steps-state.ts");
  const s = withCurrent([{ title: "a" }, { title: "b" }, { title: "c" }, { title: "d" }], [true, false, true, false]);
  assert.deepEqual(s.map((x) => x.state), ["done", "now", "todo", "todo"]);
  assert.deepEqual(withCurrent([{ title: "a" }, { title: "b" }], [true, true]).map((x) => x.state), ["done", "done"]);
});

test("content refresh by text block: safe plan, page-type rules, routing and verification", async () => {
  const { cleanPlan, editPlan, pageTypeOf, planMarker, pluginPayload, parsePlan, cleanHtml, planMarkdown } = await import("../lib/onpage/blocks.ts");
  const s = { object: "page", front: false, builder: "gutenberg", editable: true, reason: "", hash: "h1", kept: 4, canInsert: true, blocks: [
    { id: "b:0", kind: "heading", level: 1, html: "Refillable bottles", text: "Refillable bottles" },
    { id: "b:1", kind: "paragraph", html: 'We serve <a href="/hotels/">120 hotels</a>. Call +91 98765 43210.', text: "We serve 120 hotels. Call +91 98765 43210." },
    { id: "b:2", kind: "paragraph", html: "Glass lasts years and is easy to wash after every use.", text: "Glass lasts years and is easy to wash after every use." },
  ] };
  assert.equal(pageTypeOf(s, "https://x.com/about/"), "page");
  assert.equal(pageTypeOf({ object: "post", front: false }, "https://x.com/blog/a/"), "article");
  assert.equal(pageTypeOf({ object: "product", front: false }, "https://x.com/p/a/"), "product");
  assert.equal(pageTypeOf({ object: "page", front: true }, "https://x.com/home/"), "home");
  const { plan, dropped, newFacts } = cleanPlan(s, "page", { edits: [
    { id: "b:0", html: "Refillable glass bottles for hotels" },
    { id: "b:1", html: "We serve 120 hotels. Call us." }, // drops the phone number and the link
    { id: "b:2", html: "Glass lasts for years and is easy to wash after each use <script>x</script>." },
    { id: "b:9", html: "nope" },
  ], newSection: { after: "b:2", items: [{ kind: "heading", html: "FAQ" }, { kind: "paragraph", html: "Since 2015 we have refilled 5,000 bottles." }] } });
  assert.deepEqual(plan.edits.map((e) => e.id), ["b:0", "b:2"]);
  assert.ok(dropped.some((d) => d.includes("9876543210")) && dropped.some((d) => d.includes("b:9")));
  assert.ok(!plan.edits[1].html.includes("script"));
  assert.equal(plan.insert.items.length, 2);
  assert.deepEqual(newFacts.sort(), ["2015", "5000"]);
  // home and product pages never get new sections; big rewrites are refused
  const home = cleanPlan({ ...s, front: true }, "home", { edits: [{ id: "b:2", html: "Glass lasts years and is easy to wash after every use, and it also keeps water tasting fresh and clean all day long for every guest." }], newSection: { items: [{ kind: "paragraph", html: "More text" }] } });
  assert.equal(home.plan.edits.length, 0); assert.equal(home.plan.insert, undefined); assert.equal(home.dropped.length, 2);
  assert.equal(cleanPlan({ ...s, builder: "elementor", canInsert: false }, "article", { newSection: { items: [{ kind: "paragraph", html: "Extra words" }] } }).plan.insert, undefined);
  assert.equal(cleanHtml('<p class="x">Hi <a href="javascript:alert(1)" onclick="y">there</a> <img src=x></p>', "paragraph"), "Hi <a>there</a>");
  // reviewer edits: keep as is, change text, drop section
  const values = { "skip:b:0": "on", "edit:b:2": "Glass lasts for years.\nEasy to wash.", "skip:insert": "on" };
  const next = editPlan(plan, (k) => values[k] ?? null);
  assert.deepEqual(next.edits.map((e) => e.html), ["Glass lasts for years. Easy to wash."]); assert.equal(next.insert, undefined);
  assert.throws(() => editPlan(plan, (k) => (k.startsWith("skip:") ? "on" : null)), /Nothing is left/);
  assert.match(planMarkdown(s, plan), /^## Refillable glass bottles for hotels[\s\S]*## FAQ/);
  const value = JSON.stringify(plan);
  assert.ok(parsePlan(value) && !parsePlan("<p>hello</p>"));
  assert.deepEqual(JSON.parse(pluginPayload(plan)).edits[0], { id: "b:0", html: "Refillable glass bottles for hotels" });
  // only text-block plans go live automatically; a whole-page rewrite is always a manual task
  const ctx = { websiteType: "wordpress", shopify: true, wordpressPlugin: true, github: false };
  assert.equal(pickRoute(ctx, "content", "", value), "wordpress");
  assert.equal(pickRoute(ctx, "content", "", "<p>whole page</p>"), "manual");
  assert.equal(pickRoute({ ...ctx, websiteType: "shopify" }, "content", "", "<p>x</p>"), "manual");
  assert.equal(cleanValue("content", value), value);
  const live = `<html><body><h1>Refillable glass bottles for hotels</h1><p>Glass lasts for years and is <em>easy</em> to wash after each use.</p></body></html>`;
  assert.ok(planMarker(plan).length > 20);
  assert.ok(isLive(live, "content", value));
  assert.ok(!isLive("<p>Old text only</p>", "content", value));
});

test("client services hide channels, pages and report modules the agency doesn't provide", async () => {
  const { servicesOf, channelOffered, sectionAllowed } = await import("../lib/client-services.ts");
  const { reportingFor } = await import("../lib/client-reporting.ts");
  assert.equal(servicesOf({}).length, 4); // not set = everything
  assert.equal(servicesOf({ services: [] }).length, 4);
  const s = servicesOf({ services: ["seo", "meta_ads", "nope"] });
  assert.equal(s.length, 4, "invalid lists fall back to everything");
  const ok = servicesOf({ services: ["seo", "meta_ads"] });
  assert.ok(channelOffered(ok, "seo") && channelOffered(ok, "paid") && channelOffered(ok, "paid", "meta"));
  assert.ok(!channelOffered(ok, "paid", "google") && !channelOffered(ok, "social"));
  assert.ok(!sectionAllowed(["seo"], "paid_ads") && sectionAllowed(["seo"], "analytics"));
  assert.deepEqual(reportingFor({ businessType: "lead_gen", services: ["seo"] }).sections, ["seo", "analytics", "alerts"]);
  assert.deepEqual(reportingFor({ businessType: "lead_gen", services: ["social"], reporting: { sections: ["seo"], cadence: "weekly" } }).sections, ["analytics"]);
});

test("hybrid sites: WordPress addresses go through the plugin, custom pages through GitHub", async () => {
  const { isWordpressPart } = await import("../lib/website-type.ts");
  assert.ok(isWordpressPart("https://www.x.com/blog/post-a/", ["/blog/"]));
  assert.ok(isWordpressPart("https://www.x.com/blog", ["/blog"]));
  assert.ok(!isWordpressPart("https://www.x.com/blogger/", ["/blog/"]));
  assert.ok(!isWordpressPart("https://www.x.com/services/", ["/blog/"]));
  assert.ok(isWordpressPart("https://blog.x.com/a/", ["https://blog.x.com/"]));
  assert.ok(isWordpressPart("https://x.com/news/a/", ["https://www.x.com/news/"]));
  assert.ok(!isWordpressPart("https://x.com/a/", ["https://blog.x.com/"]));
  const ctx = { websiteType: "hybrid", shopify: false, wordpressPlugin: true, github: true, wordpressParts: ["/blog/"] };
  assert.equal(pickRoute(ctx, "title", "Old", "New", "https://x.com/blog/a/"), "wordpress");
  assert.equal(pickRoute(ctx, "title", "Old", "New", "https://x.com/services/"), "github");
  assert.equal(pickRoute({ ...ctx, github: false }, "title", "Old", "New", "https://x.com/services/"), "manual");
  assert.equal(pickRoute({ ...ctx, wordpressPlugin: false }, "title", "Old", "New", "https://x.com/blog/a/"), "manual");
});

test("AI usage: feature and client are recognised, costs use the provider's prices", async () => {
  const { classifyFeature, clientFromPrompt, costUsd, usd, tokens } = await import("../lib/ai-usage-shared.ts");
  assert.equal(classifyFeature("Reply with OK only.", "Connection test"), "Connection test");
  assert.equal(classifyFeature("You are a senior SEO, AEO and GEO editor improving an EXISTING live page by editing its text blocks in place.", ""), "Content refresh");
  assert.equal(classifyFeature("You are a technical SEO engineer. Give a precise fix", ""), "SEO fixes");
  assert.equal(classifyFeature("You are an SEO snippet editor.", ""), "Titles & descriptions");
  assert.equal(classifyFeature("You are a social media manager. Write 3 posts", ""), "Social posts");
  assert.equal(classifyFeature("You write high-converting Meta (Facebook/Instagram) ad copy.", ""), "Ad copy");
  assert.equal(clientFromPrompt("Brand: Not A Pet Bottle\nWebsite: x"), "Not A Pet Bottle");
  assert.equal(clientFromPrompt('{"business":"Brand: Acme Co\\nIndustry: x"}'), "Acme Co");
  assert.equal(clientFromPrompt("no brand here"), null);
  assert.equal(costUsd({ tier: "paid", priceIn: 0.15, priceOut: 0.6 }, 1_000_000, 500_000), 0.45);
  assert.equal(costUsd({ tier: "free", priceIn: 5, priceOut: 5 }, 1000, 1000), 0);
  assert.equal(usd(0.004), "<$0.01"); assert.equal(tokens(15300), "15.3k");
});

test("Shopify scopes: only what the client needs is required; write includes read", async () => {
  const { missingScopes, scopeForChange, hasScope } = await import("../lib/shopify-scopes.ts");
  assert.ok(hasScope(["write_content"], "read_content"));
  assert.deepEqual(missingScopes(["write_content", "write_products"], ["seo"], false).map((s) => s.scope), ["write_online_store_navigation"]);
  assert.deepEqual(missingScopes([], ["meta_ads"], true).map((s) => s.scope), ["read_orders"]);
  assert.deepEqual(missingScopes([], ["social"], false), []);
  assert.equal(scopeForChange("title", "products"), "write_products");
  assert.equal(scopeForChange("meta", "pages"), "write_content");
  assert.equal(scopeForChange("redirect", ""), "write_online_store_navigation");
  assert.equal(scopeForChange("alt", "products"), "write_products");
});

test("AI prices are found in the public price list by provider and model", async () => {
  const { findPrice } = await import("../lib/ai-usage-shared.ts");
  const list = { "openai/gpt-4o-mini": { in: 0.15, out: 0.6 }, "google/gemini-2.5-flash": { in: 0.3, out: 2.5 } };
  assert.deepEqual(findPrice(list, "openai", "gpt-4o-mini"), { in: 0.15, out: 0.6 });
  assert.deepEqual(findPrice(list, "openai", "gpt-4o-mini-2024-07-18"), { in: 0.15, out: 0.6 });
  assert.deepEqual(findPrice(list, "gemini", "models/gemini-2.5-flash"), { in: 0.3, out: 2.5 });
  assert.deepEqual(findPrice(list, "openrouter", "openai/gpt-4o-mini"), { in: 0.15, out: 0.6 });
  assert.equal(findPrice(list, "ollama", "gemma3:4b"), null);
});

test("hybrid: a post listed in the WordPress sitemap goes through the plugin, a custom page through GitHub", () => {
  const ctx = { websiteType: "hybrid", shopify: false, wordpressPlugin: true, github: true, wordpressParts: ["/blog/", "=https://gabletoppak.com/chikkamagaluru-post/"] };
  assert.equal(pickRoute(ctx, "title", "Old", "New", "https://www.gabletoppak.com/chikkamagaluru-post"), "wordpress");
  assert.equal(pickRoute(ctx, "title", "Old", "New", "https://gabletoppak.com/contact/"), "github");
  assert.equal(pickRoute({ ...ctx, wordpressParts: ["/blog/"] }, "title", "Old", "New", "https://gabletoppak.com/chikkamagaluru-post/"), "github");
});

test("alt text for a theme image never goes through the WordPress plugin", () => {
  const wp = { websiteType: "wordpress", shopify: false, wordpressPlugin: true, github: false };
  assert.equal(pickRoute(wp, "alt", "", "Carton", "https://x.com/post/", "https://x.com/wp-content/uploads/2025/06/a.jpg"), "wordpress");
  assert.equal(pickRoute(wp, "alt", "", "Carton", "https://x.com/post/", "/assets/img/cartons/private-label-water-carton.webp"), "manual");
  assert.equal(pickRoute(wp, "title", "Old", "New", "https://x.com/post/", ""), "wordpress");
});
