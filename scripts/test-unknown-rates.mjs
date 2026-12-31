/** A rate with nothing to divide by is unknown: a dash without a change, and "n/a" for the AI. Shown but never clicked is a real 0%, with its change. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { searchCells } from "../lib/seo-number-rules.ts";
import * as clientReporting from "../lib/client-reporting.ts";
import * as format from "../lib/format.ts";
import { derived, emptyTotals } from "../lib/metrics.ts";

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const element = (type, props) => ({ type, props }), nothing = () => null;
/** The real file, with stand-ins only for what it imports. */
function load(file, imports = {}) {
  const exports = {}, known = { "react/jsx-runtime": { jsx: element, jsxs: element, Fragment: ({ children }) => children }, ...imports };
  const code = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  vm.runInNewContext(code, { exports, require: (id) => { if (id in known) return known[id]; throw Error(`Unexpected import ${id}`); } });
  return exports;
}
const ui = load("components/ui.tsx", { "./move-arrow": load("components/move-arrow.tsx"), "lucide-react": { ArrowUpRight: nothing, Inbox: nothing }, "@/components/client-link": { default: nothing }, "@/components/flash": { FlashView: nothing }, "@/lib/format": format });
const { CampaignTable } = load("components/campaign-table.tsx", { "./ui": ui, "@/lib/client-reporting": clientReporting, "@/lib/format": format });
/** What a reader sees, as one line. A change shown in green reads "good …", in red "bad …", with its tooltip. */
function seen(node) {
  const text = (n) => {
    if (n === null || n === undefined || typeof n === "boolean") return "";
    if (Array.isArray(n)) return n.map(text).join("");
    if (typeof n !== "object") return String(n);
    if (typeof n.type === "function") return text(n.type(n.props));
    const tone = /trend-(good|bad)/.exec(n.props.className)?.[1];
    return ` ${tone ? `${tone} ${n.props.title ?? ""}` : ""} ${text(n.props.children)} `;
  };
  return text(node).replace(/\s+/g, " ").trim();
}

const google = (clicks, impressions, position) => ({ clicks, impressions, positionSum: position * impressions });
const NONE = google(0, 0, 0), SHOWN = google(60, 3000, 8.2), BETTER = google(90, 3300, 6.1), UNCLICKED = google(0, 3000, 9), FEW = google(1, 5, 3);
const NO_DATA = "— No data in this period";
/** The click rate and position tiles as "Clicks from Google" and a client's own page make them. */
const tiles = (now, before) => { const { ctr, position } = searchCells(now, before); return [{ label: "CTR", ...ctr }, { label: "Position", ...position, invert: true, places: true }]; };
const performance = (now, before) => tiles(now, before).map((t) => seen(element(ui.Stat, { ...t, noData: !now.impressions && !before.impressions })));
const clientPage = (now, before) => seen(element(ui.Numbers, { cells: tiles(now, before) }));

for (const [name, now, before, ctr, position] of [
  ["nothing now", NONE, SHOWN, "—", "—"],
  ["nothing before", SHOWN, NONE, "2.00%", "8.2"],
  ["data in both periods", BETTER, SHOWN, "2.73% good 36.4%", "6.1 good Up 2.1 places 2.1"],
  ["shown now, but no longer clicked", UNCLICKED, SHOWN, "0.00% bad 100.0%", "9.0 bad Down 0.8 places 0.8"],
  ["clicked now, only shown before", SHOWN, UNCLICKED, "2.00% new", "8.2 good Up 0.8 places 0.8"],
  ["shown but never clicked in both", UNCLICKED, UNCLICKED, "0.00% ±0%", "9.0 no change"],
  ["shown 5 times now", FEW, SHOWN, "Too little data", "Too little data"],
  ["shown 5 times before", SHOWN, FEW, "2.00%", "8.2"],
]) {
  test(`Google, ${name}: click rate and position`, () => {
    assert.deepEqual(performance(now, before), [`CTR ${ctr}`, `Position ${position}`]);
    assert.equal(clientPage(now, before), `CTR ${ctr} Position ${position}`);
  });
}
test("Google, nothing in either period: a dash, and the tiles that say so keep their note", () => {
  assert.deepEqual(performance(NONE, NONE), [`CTR ${NO_DATA}`, `Position ${NO_DATA}`]);
  assert.equal(clientPage(NONE, NONE), "CTR — Position —");
});
test("other tiles still take 0 in both periods as no data, unless the page knows better", () => {
  const clicks = { label: "Clicks", value: "0", cur: 0, prev: 0 };
  assert.equal(seen(element(ui.Stat, clicks)), `Clicks ${NO_DATA}`);
  assert.equal(seen(element(ui.Stat, { ...clicks, noData: false })), "Clicks 0 ±0%");
});

const ads = (o) => ({ ...emptyTotals(), spend: 5000, ...o });
for (const [name, totals, ctr, cpc, cpl] of [
  ["not shown", ads({}), null, null, null],
  ["shown, no clicks", ads({ impressions: 20000 }), "0.00%", null, null],
  ["clicks and leads", ads({ impressions: 20000, clicks: 300, leads: 20 }), "1.50%", "₹16.67", "₹250"],
]) {
  test(`ads, ${name}: click rate and cost per click`, async () => {
    const rates = clientReporting.leadStats(totals), inr = (v) => format.money(v, "INR");
    assert.equal(format.rateText(rates.ctr, format.pct), ctr ?? "—");
    assert.equal(format.rateText(rates.cpc, inr), cpc ?? "—");
    const row = { ...totals, id: 1, name: "Summer", platform: "google", status: "ENABLED" };
    assert.ok(seen(element(CampaignTable, { rows: [row], currency: "INR" })).includes(`Summer Google ₹5,000 ${totals.clicks} ${ctr ?? "—"} ${totals.leads} ${cpl ?? "—"}`));
    // The AI that writes ads hears the same figures, with "n/a" for a dash.
    const report = { period: { start: "2026-11-01", end: "2026-11-30" }, meta: { cur: totals, campaigns: [] }, googleAds: { cur: totals, campaigns: [] }, seo: null };
    const { adDataFacts } = load("lib/ad-data.ts", { "server-only": {}, "./jobs/reports": { buildReportData: async () => report }, "./client-reporting": clientReporting, "./format": format });
    for (const [platform, label] of [["meta", "Meta"], ["google", "Google"]]) {
      assert.equal((await adDataFacts({ currency: "INR" }, platform)).text, `${label} Ads, 2026-11-01 to 2026-11-30: spend ₹5,000, ${totals.leads} leads/conversions, cost per lead ${cpl ?? "n/a"}, click-through rate ${ctr ?? "n/a"}, cost per click ${cpc ?? "n/a"}.`);
    }
  });
}

test("the pages take these rates from the rules above, not from derived(), which stays 0 for the alerts to calculate with", () => {
  for (const file of ["app/(app)/seo/performance/page.tsx", "app/(app)/clients/[id]/page.tsx", "components/paid-overview.tsx", "components/campaign-table.tsx", "lib/ad-data.ts"]) {
    assert.doesNotMatch(read(file), /\bderived\((?![^)]*\)\.convRate)|\bsafeDiv\([^)]*(clicks|impressions)/, file);
  }
  const { ctr, cpc, position } = derived(emptyTotals());
  assert.deepEqual([ctr, cpc, position], [0, 0, 0]);
});
