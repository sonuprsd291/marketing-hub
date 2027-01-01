import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

// Guards the connector's tool list: read tools are open to every connection; anything that changes data sits behind the write gate.
const src = readFileSync(new URL("../app/api/mcp/route.ts", import.meta.url), "utf8");
const gate = src.indexOf('if (!hasWrite(who.scope) || mode === "off") return s;');
const approveGate = src.indexOf('if (mode === "approve") {');
// Registrations may span several lines (long input schemas); each one ends with its annotations.
const tools = [...src.matchAll(/registerTool\("([a-z_]+)",[\s\S]*?annotations: ([^}]+?)\s*\}/g)].map((m) => ({ name: m[1], annotations: m[2], at: m.index }));
test("every registered tool is checked", () => assert.equal(tools.length, src.match(/registerTool\(/g).length));

test("tool names are unique", () => assert.equal(new Set(tools.map((t) => t.name)).size, tools.length));
test("every tool before the write gate is read-only", () => {
  assert.ok(gate > 0);
  for (const t of tools.filter((t) => t.at < gate)) assert.equal(t.annotations, "READ", `${t.name} must use READ`);
});
test("every tool after the write gate is a change tool", () => {
  for (const t of tools.filter((t) => t.at > gate)) assert.notEqual(t.annotations, "READ", `${t.name} is read-only; register it before the write gate`);
});
test("approve tools only register in approve mode", () => {
  for (const name of ["decide_website_change", "decide_ad_change", "approve_social_post", "seo_map_save", "seo_research_approve", "decide_creator_message"]) assert.ok(tools.find((t) => t.name === name).at > approveGate, name);
  for (const name of ["create_client", "create_task", "update_task", "analyse_page", "create_social_post", "create_media_upload", "track_keywords", "untrack_keywords", "check_live_positions", "check_pages", "set_keyword_verdict", "add_hidden_query", "log_ai_check", "seo_save_services", "seo_pull_keywords", "seo_ai_check", "seo_clear_keywords", "update_client_profile", "seo_build_review", "seo_map_edit", "seo_research_edit", "log_website_change", "seo_prepare_page", "seo_site_check", "save_creators", "draft_creator_messages", "mark_creator_message", "check_products", "draft_product_fixes", "create_report", "update_report_summary", "update_alert"]) assert.ok(tools.find((t) => t.name === name).at < approveGate && tools.find((t) => t.name === name).at > gate, name);
});
test("new read tools are registered", () => {
  for (const name of ["social_post_status", "work_done", "needs_attention", "seo_refresh_pages", "page_analysis", "task_details", "work_log", "seo_insights", "seo_competitors", "seo_search_data", "seo_competing_pages", "seo_search_appearance", "seo_keyword_volumes", "seo_keyword_review", "seo_map", "seo_research", "seo_keywords", "seo_page_brief", "seo_open_facts", "find_creators", "creator_details", "creator_pipeline", "creator_replies", "list_reports", "products_to_improve", "local_profile_details", "local_searches", "local_reviews", "local_competitors", "local_pages", "local_drafts"]) assert.ok(tools.some((t) => t.name === name && t.at < gate), name);
});
test("local tools only draft: none of them can approve, post or send", () => {
  const local = tools.filter((t) => t.name.startsWith("local_") && t.at > gate);
  assert.equal(local.length, 7);
  for (const t of local) { assert.ok(t.at < approveGate, t.name); assert.equal(t.annotations, "DRAFT", t.name); }
  const lib = readFileSync(new URL("../lib/mcp-local.ts", import.meta.url), "utf8");
  assert.doesNotMatch(lib, /\b(approveItem|approveProfileChange|postReviewReply|gbpUpdate\w*|gbpAddPost|gbpAddPhoto|gbpReply|removeFromGoogle)\b/);
});
test("no connector tool has a field for the reviewer's name", () => {
  const lib = new URL("../lib/", import.meta.url), files = readdirSync(lib).filter((f) => /^mcp-.*\.ts$/.test(f));
  assert.ok(files.includes("mcp-tools.ts") && files.includes("mcp-local.ts"));
  for (const f of files) assert.doesNotMatch(readFileSync(new URL(f, lib), "utf8"), /\breviewer:/, `${f}: reviewer names stay in the Hub`);
});
