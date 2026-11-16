import { isEcommerce, purchaseStats } from "./client-reporting";
import type { ReportData, ChannelBlock, CampaignLine } from "./jobs/reports";
import { derived } from "./metrics";
import { change, money, num, pct } from "./format";
import { prettyRange } from "./dates";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Minimal Markdown → HTML (headings, bullets, bold, paragraphs) for AI summaries. */
export function markdownToHtml(md: string) {
  const out: string[] = [];
  let inList = false;
  const inline = (s: string) => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  for (const raw of md.split("\n")) {
    const line = raw.trim();
    const bullet = /^[-*•]\s+(.*)/.exec(line);
    if (bullet) {
      if (!inList) out.push('<ul style="margin:6px 0 14px;padding-left:20px">');
      inList = true;
      out.push(`<li style="margin:4px 0">${inline(bullet[1])}</li>`);
      continue;
    }
    if (inList) {
      out.push("</ul>");
      inList = false;
    }
    const h = /^#{1,4}\s+(.*)/.exec(line);
    if (h) out.push(`<h3 style="margin:18px 0 6px;font-size:15px;color:#111827">${inline(h[1])}</h3>`);
    else if (line) out.push(`<p style="margin:6px 0;line-height:1.55">${inline(line)}</p>`);
  }
  if (inList) out.push("</ul>");
  return out.join("\n");
}

function delta(a: number, b: number, invert = false) {
  const c = change(a, b);
  if (c === null) return '<span style="color:#6b7280">new</span>';
  const good = invert ? c <= 0 : c >= 0;
  const color = Math.abs(c) < 0.5 ? "#6b7280" : good ? "#059669" : "#dc2626";
  return `<span style="color:${color};font-weight:600">${c >= 0 ? "▲" : "▼"} ${Math.abs(c).toFixed(1)}%</span>`;
}

type Row = [label: string, cur: string, prev: string, delta: string];

function kpiTable(title: string, rows: Row[]) {
  return `
  <h2 style="font-size:16px;margin:28px 0 10px;color:#111827;border-bottom:2px solid #e5e7eb;padding-bottom:6px">${esc(title)}</h2>
  <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px">
    <tr style="color:#6b7280;font-size:12px;text-transform:uppercase;letter-spacing:.04em">
      <td style="padding:6px 0">Metric</td><td align="right">This period</td><td align="right">Previous</td><td align="right">Change</td>
    </tr>
    ${rows
      .map(
        ([l, c, p, d]) =>
          `<tr style="border-top:1px solid #f3f4f6"><td style="padding:9px 0">${esc(l)}</td><td align="right"><strong>${c}</strong></td><td align="right" style="color:#6b7280">${p}</td><td align="right">${d}</td></tr>`,
      )
      .join("")}
  </table>`;
}

function adsRows(b: ChannelBlock, cur: string, ecommerce = false): Row[] {
  if (ecommerce) {
    const c = purchaseStats(b.cur), p = purchaseStats(b.prev);
    const m = (n: number | null) => n === null ? "—" : money(n, cur);
    return [
      ["Spend",m(b.cur.spend),m(b.prev.spend),delta(b.cur.spend,b.prev.spend)],
      ["Attributed purchases",num(b.cur.purchases,1),num(b.prev.purchases,1),delta(b.cur.purchases,b.prev.purchases)],
      ["Purchase value",m(b.cur.purchaseRevenue),m(b.prev.purchaseRevenue),delta(b.cur.purchaseRevenue,b.prev.purchaseRevenue)],
      ["Purchase CPA",m(c.cpa),m(p.cpa),c.cpa !== null && p.cpa !== null ? delta(c.cpa,p.cpa,true) : "—"],
      ["Purchase ROAS",c.roas === null ? "—" : c.roas.toFixed(2)+"x",p.roas === null ? "—" : p.roas.toFixed(2)+"x",c.roas !== null && p.roas !== null ? delta(c.roas,p.roas) : "—"],
    ];
  }
  const c = derived(b.cur);
  const p = derived(b.prev);
  const m = (v: number) => money(v, cur);
  const rows: Row[] = [
    ["Spend", m(b.cur.spend), m(b.prev.spend), delta(b.cur.spend, b.prev.spend)],
    ["Leads / conversions", num(b.cur.leads, 1), num(b.prev.leads, 1), delta(b.cur.leads, b.prev.leads)],
    ["Cost per lead", m(c.cpl), m(p.cpl), delta(c.cpl, p.cpl, true)],
    ["Clicks", num(b.cur.clicks), num(b.prev.clicks), delta(b.cur.clicks, b.prev.clicks)],
    ["CTR", pct(c.ctr), pct(p.ctr), delta(c.ctr, p.ctr)],
    ["Cost per click", m(c.cpc), m(p.cpc), delta(c.cpc, p.cpc, true)],
  ];
  if (b.cur.revenue || b.prev.revenue) {
    rows.push(["Revenue", m(b.cur.revenue), m(b.prev.revenue), delta(b.cur.revenue, b.prev.revenue)]);
    rows.push(["ROAS", `${c.roas.toFixed(2)}x`, `${p.roas.toFixed(2)}x`, delta(c.roas, p.roas)]);
  }
  return rows;
}

function campaignTable(campaigns: CampaignLine[], cur: string, ecommerce = false) {
  const result = (c: CampaignLine) => ecommerce ? c.purchases ?? 0 : c.leads;
  if (!campaigns.length) return "";
  return `
  <p style="margin:16px 0 6px;font-size:13px;color:#374151;font-weight:600">Campaigns</p>
  <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px">
    <tr style="color:#6b7280;font-size:11px;text-transform:uppercase"><td style="padding:4px 0">Campaign</td><td align="right">Spend</td><td align="right">Clicks</td><td align="right">${ecommerce ? "Purchases" : "Results"}</td><td align="right">${ecommerce ? "Purchase CPA" : "Cost/result"}</td></tr>
    ${campaigns
      .map(
        (c) =>
          `<tr style="border-top:1px solid #f3f4f6"><td style="padding:7px 8px 7px 0">${esc(c.name)}</td><td align="right">${money(c.spend, cur)}</td><td align="right">${num(c.clicks)}</td><td align="right">${num(result(c), 1)}</td><td align="right">${result(c) ? money(c.spend / result(c), cur) : "—"}</td></tr>`,
      )
      .join("")}
  </table>`;
}

export function renderReportHtml(opts: {
  agency: string;
  footer: string | null;
  data: ReportData;
  summary: string;
  clientName: string;
}) {
  const { data: d } = opts;
  const cur = d.client.currency;
  const sections: string[] = [];

  const ecommerce = isEcommerce(d.client);
  if (d.ecommerce) {
    const e=d.ecommerce,c=purchaseStats(e.cur),p=purchaseStats(e.prev),m=(n:number|null)=>n===null?"—":money(n,cur);
    sections.push(kpiTable("Ecommerce · GA4 purchase measurement",[
      ["Purchase revenue",m(e.cur.purchaseRevenue),m(e.prev.purchaseRevenue),delta(e.cur.purchaseRevenue,e.prev.purchaseRevenue)],
      ["Purchases",num(e.cur.purchases),num(e.prev.purchases),delta(e.cur.purchases,e.prev.purchases)],
      ["Average order value",m(c.aov),m(p.aov),c.aov!==null&&p.aov!==null?delta(c.aov,p.aov):"—"],
      ["Tracked ad spend",m(e.spend),m(e.previousSpend),delta(e.spend,e.previousSpend)],
      ["Revenue / tracked ad spend",e.spend>0?(e.cur.purchaseRevenue/e.spend).toFixed(2)+"x":"—",e.previousSpend>0?(e.prev.purchaseRevenue/e.previousSpend).toFixed(2)+"x":"—","—"],
    ])+'<p style="font-size:12px;color:#64748b">GA4 tracked purchases are not fulfilled store orders or profit. Ad platform attribution can overlap; channel purchases must not be added together.</p>');
  }
  if (d.meta) sections.push(kpiTable("Meta Ads (Facebook & Instagram)", adsRows(d.meta, cur, ecommerce)) + campaignTable(d.meta.campaigns, cur, ecommerce));
  if (d.googleAds) sections.push(kpiTable("Google Ads", adsRows(d.googleAds, cur, ecommerce)) + campaignTable(d.googleAds.campaigns, cur, ecommerce));
  if (d.seo) {
    const c = derived(d.seo.cur);
    const p = derived(d.seo.prev);
    sections.push(
      kpiTable(`Organic Search (SEO) · ${prettyRange(d.seoPeriod)}`, [
        ["Clicks from Google", num(d.seo.cur.clicks), num(d.seo.prev.clicks), delta(d.seo.cur.clicks, d.seo.prev.clicks)],
        ["Impressions", num(d.seo.cur.impressions), num(d.seo.prev.impressions), delta(d.seo.cur.impressions, d.seo.prev.impressions)],
        ["Click-through rate", pct(c.ctr), pct(p.ctr), delta(c.ctr, p.ctr)],
        ["Average position", c.position.toFixed(1), p.position.toFixed(1), delta(c.position, p.position, true)],
      ]) +
        (d.seo.topKeywords.length
          ? `<p style="margin:16px 0 6px;font-size:13px;color:#374151;font-weight:600">Top search terms (last 28 days)</p>
        <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px">
          <tr style="color:#6b7280;font-size:11px;text-transform:uppercase"><td style="padding:4px 0">Search term</td><td align="right">Clicks</td><td align="right">Impressions</td><td align="right">Position</td></tr>
          ${d.seo.topKeywords
            .map(
              (k) =>
                `<tr style="border-top:1px solid #f3f4f6"><td style="padding:7px 8px 7px 0">${esc(k.query)}</td><td align="right">${num(k.clicks)}</td><td align="right">${num(k.impressions)}</td><td align="right">${k.position.toFixed(1)}</td></tr>`,
            )
            .join("")}
        </table>`
          : ""),
    );
  }
  if (d.analytics) {
    const a = d.analytics;
    sections.push(
      kpiTable("Website (Google Analytics)", [
        ["Sessions", num(a.cur.sessions), num(a.prev.sessions), delta(a.cur.sessions, a.prev.sessions)],
        ["Users", num(a.cur.users), num(a.prev.users), delta(a.cur.users, a.prev.users)],
        ["Key events (conversions)", num(a.cur.conversions, 1), num(a.prev.conversions, 1), delta(a.cur.conversions, a.prev.conversions)],
        ...(a.cur.revenue || a.prev.revenue
          ? ([["Revenue", money(a.cur.revenue, cur), money(a.prev.revenue, cur), delta(a.cur.revenue, a.prev.revenue)]] as Row[])
          : []),
      ]),
    );
  }
  if (d.social.included || d.social.published) {
    sections.push(
      `<h2 style="font-size:16px;margin:28px 0 10px;color:#111827;border-bottom:2px solid #e5e7eb;padding-bottom:6px">Social media</h2><p>${d.social.published} posts published this period.</p>`,
    );
  }

  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(opts.clientName)} report</title></head>
<body style="margin:0;background:#f3f4f6;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1f2937">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table width="640" cellpadding="0" cellspacing="0" style="max-width:640px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden">
  <tr><td style="background:#111827;color:#ffffff;padding:24px 28px">
    <div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;opacity:.7">${esc(opts.agency)}</div>
    <div style="font-size:22px;font-weight:700;margin-top:6px">${esc(opts.clientName)} — ${d.type === "weekly" ? "Weekly" : "Monthly"} Report</div>
    <div style="font-size:13px;opacity:.8;margin-top:4px">${prettyRange(d.period)} · compared with ${prettyRange(d.previous)}</div>
  </td></tr>
  <tr><td style="padding:8px 28px 28px;font-size:14px">
    ${markdownToHtml(opts.summary)}
    ${sections.join("\n")}
  </td></tr>
  <tr><td style="padding:16px 28px;background:#f9fafb;color:#6b7280;font-size:12px">${esc(opts.footer || `Prepared by ${opts.agency}. Reply to this email with any questions.`)}</td></tr>
</table></td></tr></table></body></html>`;
}
