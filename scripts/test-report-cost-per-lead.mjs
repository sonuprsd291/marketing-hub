/** No leads is not a cost per lead of 0: the report shows a dash and the AI hears "unavailable". Leads that really are 0 stay a 0, with their fall. */
import test from "node:test";
import assert from "node:assert/strict";
import { kpiLines } from "../lib/jobs/reports.ts";
import { renderReportHtml } from "../lib/report-html.ts";
import { leadStats } from "../lib/client-reporting.ts";
import { money, rateCell } from "../lib/format.ts";
import { emptyTotals, toChart } from "../lib/metrics.ts";

const ads = (o = {}) => ({ ...emptyTotals(), spend: 5000, clicks: 300, impressions: 20000, ...o });
const NONE = ads({ leads: 0 }), TWENTY = ads({ leads: 20 }), MORE = ads({ leads: 25 });
const PLATFORMS = ["Meta Ads", "Google Ads"];
/** A lead generation client whose Meta and Google Ads both had these two periods. */
const report = (cur, prev) => ({ type: "monthly", client: { name: "Acme", currency: "INR", website: null, businessType: "lead_gen" }, period: { start: "2026-11-01", end: "2026-11-30" }, previous: { start: "2026-10-01", end: "2026-10-31" }, seoPeriod: { start: "2026-11-01", end: "2026-11-30" }, meta: { cur, prev, campaigns: [] }, googleAds: { cur, prev, campaigns: [] }, social: { published: 0 }, alerts: [] });
/** One platform's table as { label: [this period, previous, change] }. A change shown in green reads "good …", in red "bad …". */
const table = (d, platform) => {
  const html = renderReportHtml({ agency: "DBS", footer: null, data: d, summary: "", clientName: "Acme" });
  const part = html.split("<h2").slice(1).find((s) => s.split("</h2>")[0].includes(platform)).split("\n  </table>")[0];
  const text = (cell) => cell.replace(/<div.*?<\/div>/gs, "").replace(/<span style="color:#2f6f57[^>]*>/g, "good ").replace(/<span style="color:#a34a44[^>]*>/g, "bad ").replace(/<[^>]+>/g, "").trim();
  return Object.fromEntries(part.split("border-top:1px solid #f3f4f6").slice(1).map((row) => { const [label, ...cells] = [...row.split("</tr>")[0].matchAll(/<td[^>]*>((?:(?!<td|<table).)*?)<\/td>/gs)].map(([, cell]) => text(cell)); return [label, cells]; }));
};
/** What the AI hears about each platform, without the platform's name. */
const heard = (d) => PLATFORMS.map((p) => { const line = kpiLines(d).find((l) => l.startsWith(`${p}: `)); return line.slice(p.length + 2); });

for (const [name, cur, prev, leads, cost, line] of [
  ["no leads now, 20 before", NONE, TWENTY, ["0", "20", "bad −100.0%"], ["—", "₹250", "—"], "0 leads/conversions (-100.0%), CPL unavailable (previously ₹250)"],
  ["20 leads now, none before", TWENTY, NONE, ["20", "0", "new"], ["₹250", "—", "—"], "20 leads/conversions (new), CPL ₹250 (previously unavailable)"],
  ["no leads in either period", NONE, NONE, ["0", "0", "+0.0%"], ["—", "—", "—"], "0 leads/conversions (+0.0%), CPL unavailable (previously unavailable)"],
  ["leads in both periods", TWENTY, MORE, ["20", "25", "bad −20.0%"], ["₹250", "₹200", "bad +25.0%"], "20 leads/conversions (-20.0%), CPL ₹250 (previously ₹200)"],
]) {
  test(`${name}: the report table`, () => {
    for (const p of PLATFORMS) {
      const rows = table(report(cur, prev), p);
      assert.deepEqual(rows["Enquiries / conversions"], leads);
      assert.deepEqual(rows["Cost per lead"], cost);
      assert.deepEqual(rows["Click-through rate"], ["1.50%", "1.50%", "+0.0%"]);
      assert.deepEqual(rows["Cost per click"], ["₹16.67", "₹16.67", "+0.0%"]);
    }
  });
  test(`${name}: the line for the AI`, () => {
    for (const l of heard(report(cur, prev))) assert.equal(l, `spend ₹5,000 (+0.0%), ${line}, CTR 1.50%.`);
  });
}

test("a cheaper lead is still good news when both periods have leads", () => {
  assert.deepEqual(table(report(MORE, TWENTY), "Meta Ads")["Cost per lead"], ["₹200", "₹250", "good −20.0%"]);
});
test("views without a click are a real 0% click rate, but no click has a cost", () => {
  const d = report(ads({ clicks: 0 }), TWENTY), rows = table(d, "Google Ads");
  assert.deepEqual(rows["Click-through rate"], ["0.00%", "1.50%", "bad −100.0%"]);
  assert.deepEqual(rows["Cost per click"], ["—", "₹16.67", "—"]);
  assert.match(heard(d)[1], /CPL unavailable \(previously ₹250\), CTR 0\.00%\.$/);
});
test("return on ad spend: money spent for no sales is a real 0, nothing spent is no return at all", () => {
  const SOLD = ads({ leads: 20, revenue: 12000 }), LATE = ads({ spend: 0, clicks: 0, impressions: 0, leads: 2, revenue: 900 }); // sales counted after the ads stopped
  assert.deepEqual(table(report(TWENTY, SOLD), "Meta Ads")["Return on ad spend"], ["0.00x", "2.40x", "bad −100.0%"]);
  assert.deepEqual(table(report(SOLD, LATE), "Meta Ads")["Return on ad spend"], ["2.40x", "—", "—"]);
  const late = report(LATE, SOLD), rows = table(late, "Meta Ads");
  assert.deepEqual(rows["Return on ad spend"], ["—", "2.40x", "—"]);
  assert.deepEqual(rows["Click-through rate"], ["—", "1.50%", "—"]);
  assert.deepEqual(rows["Cost per click"], ["—", "₹16.67", "—"]);
  assert.match(heard(late)[0], /, CTR unavailable, ROAS unavailable\.$/);
  assert.match(heard(report(SOLD, LATE))[0], /, CTR 1\.50%, ROAS 2\.40x\.$/);
  // The same without data for the period before, which has its own sentence.
  assert.match(heard(report(LATE, emptyTotals()))[0], /^current period spend ₹0\.00, 2 leads\/conversions, CTR unavailable\. Previous period: NO DATA/);
});

test("a rate is unknown only when there is nothing to divide by", () => {
  assert.deepEqual(leadStats(emptyTotals()), { cpl: null, ctr: null, cpc: null, roas: null });
  assert.deepEqual(leadStats(NONE), { cpl: null, ctr: 1.5, cpc: 5000 / 300, roas: 0 });
  assert.deepEqual(leadStats(ads({ leads: 20, clicks: 0, revenue: 12000 })), { cpl: 250, ctr: 0, cpc: null, roas: 2.4 });
});
test("a cost per lead on a page shows a dash without leads, and a change only when both periods have leads", () => {
  const tile = (now, before) => rateCell(leadStats(now).cpl, leadStats(before).cpl, money);
  assert.deepEqual(tile(NONE, TWENTY), { value: "—", cur: undefined, prev: 250 });
  assert.deepEqual(tile(TWENTY, NONE), { value: "₹250", cur: 250, prev: undefined });
  assert.deepEqual(tile(NONE, NONE), { value: "—", cur: undefined, prev: undefined });
  assert.deepEqual(tile(TWENTY, MORE), { value: "₹250", cur: 250, prev: 200 });
  assert.deepEqual(rateCell(0, 250, money), { value: "₹0.00", cur: 0, prev: 250 });
});
test("the daily chart leaves a gap on a day without leads, never a cost of 0", () => {
  const day = (date, leads) => ({ ...ads({ leads }), date, source: "meta" });
  const points = toChart([day("2026-11-01", 20), day("2026-11-02", 0)], { start: "2026-11-01", end: "2026-11-03" }, { leads: (t) => t.leads, cpl: (t) => leadStats(t).cpl });
  assert.deepEqual(points, [{ date: "11-01", leads: 20, cpl: 250 }, { date: "11-02", leads: 0, cpl: null }, { date: "11-03", leads: null, cpl: null }]);
});
