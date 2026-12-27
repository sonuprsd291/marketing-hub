import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const code = fs.readFileSync(new URL("../lib/mcp-reports.ts", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

test("report tools never return the team brief, recipients or raw report data, and never send", () => {
  for (const word of [/teamSummary/, /sentTo/, /reportEmails/, /\bdata:/, /sendReport/, /sendEmail/, /status: "sent"/]) assert.doesNotMatch(code, word);
});
test("every change checks write access and the person's role first", () => {
  const changes = [...code.matchAll(/export async function (\w+)\(w: Who[^\n]*\n\s*([^\n]+)/g)];
  assert.deepEqual(changes.map((m) => m[1]), ["createReportTool", "updateReportSummary", "updateAlert"]);
  for (const [, name, first] of changes) assert.match(first, /^await allowChange\(w, "drafts", "(generate_reports|edit_content)"\);/, name);
});
test("alerts close through the Hub's own function, so who closed them is kept", () => {
  assert.match(code, /closeAlerts\(\[al\]/); assert.doesNotMatch(code, /resolved: true/);
});
