import { ctrText, enoughData, NOT_SHOWING, positionText, TOO_LITTLE } from "./seo-number-rules";
import { isEcommerce, purchaseStats } from "./client-reporting";
import type { ReportData, ChannelBlock, CampaignLine } from "./jobs/reports";
import type { ReportKeywords } from "./seo-insights-math";
import type { TargetReportRow } from "./target-keywords-math";
import { leadNote, leadWord, noPageNote, type PageLeads } from "./page-leads-rules";
import { empty, goalsKnown } from "./report-data-rules";
import { derived, type Totals } from "./metrics";
import { change, money, num, pct } from "./format";
import { prettyRange } from "./dates";
import type { LocalReport } from "./local-report-rules";

/** Keyword positions per band and the biggest moves, for the SEO section of a client report. Without data for the period before (`compare` false) nothing has moved. */
function keywordsHtml(k: ReportKeywords, compare: boolean) {
  const th = 'style="color:#6b7280;font-size:11px;text-transform:uppercase;padding:4px 0"';
  const bands = `<p style="margin:16px 0 6px;font-size:13px;color:#374151;font-weight:600">Search terms by Google position</p>
        <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px"><tr><td ${th}>Position</td><td ${th} align="right">Search terms</td><td ${th} align="right">Before</td><td ${th} align="right">Change</td></tr>
        ${k.bands.map((b) => `<tr style="border-top:1px solid #f3f4f6"><td style="padding:7px 0">${esc(b.label)}</td><td align="right">${num(b.keywords)}</td><td align="right" style="color:#6b7280">${compare ? num(b.prevKeywords) : "—"}</td><td align="right">${!compare || b.keywords === b.prevKeywords ? "—" : `${b.keywords > b.prevKeywords ? "+" : ""}${num(b.keywords - b.prevKeywords)}`}</td></tr>`).join("")}
        </table>`;
  if (!compare) return bands;
  const crossed = `<p style="font-size:12px;color:#64748b;margin:6px 0">${num(k.enteredTop10)} search terms reached page one of Google; ${num(k.leftTop10)} dropped off it.</p>`;
  const moves = (title: string, list: ReportKeywords["improved"], color: string) => !list.length ? "" : `<p style="margin:14px 0 6px;font-size:13px;color:#374151;font-weight:600">${title}</p>
        <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px"><tr><td ${th}>Search term</td><td ${th} align="right">Before</td><td ${th} align="right">Now</td></tr>
        ${list.map((m) => `<tr style="border-top:1px solid #f3f4f6"><td style="padding:7px 8px 7px 0">${esc(m.query)}</td><td align="right" style="color:#6b7280">${m.prevPosition ?? "—"}</td><td align="right" style="color:${color};font-weight:600">${m.position ?? "—"}</td></tr>`).join("")}
        </table>`;
  return bands + crossed + moves("Biggest ranking gains", k.improved, "#047857") + moves("Biggest ranking drops", k.declined, "#b91c1c");
}

/** Positions of the keywords we are working to rank (main ones starred), this period vs the one before. Without any search data a keyword is not "not showing": nobody knows. */
function targetsHtml(rows: TargetReportRow[], { cur, prev }: ChannelBlock) {
  if (!rows.length) return "";
  const th = 'style="color:#6b7280;font-size:11px;text-transform:uppercase;padding:4px 0"';
  const fmt = (n: number | null, shown: number | undefined, t: Totals) => (n != null ? n.toFixed(1) : shown ? TOO_LITTLE : empty(t) ? "—" : shown === 0 ? NOT_SHOWING : "No position");
  return `<p style="margin:16px 0 6px;font-size:13px;color:#374151;font-weight:600">Your target keywords</p>
        <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px"><tr><td ${th}>Keyword</td><td ${th} align="right">Before</td><td ${th} align="right">Now</td><td ${th} align="right">Change</td></tr>
        ${rows.map((r) => `<tr style="border-top:1px solid #f3f4f6"><td style="padding:7px 8px 7px 0">${r.main ? "★ " : ""}${esc(r.keyword)}</td><td align="right" style="color:#6b7280">${fmt(r.prevPosition, r.prevImpressions, prev)}</td><td align="right" style="font-weight:600">${fmt(r.position, r.impressions, cur)}</td><td align="right" style="color:${r.change == null || r.change === 0 ? "#6b7280" : r.change > 0 ? "#2f6f57" : "#a34a44"}">${r.change == null || r.change === 0 ? "—" : r.change > 0 ? `+${r.change.toFixed(1)}` : `−${(-r.change).toFixed(1)}`}</td></tr>`).join("")}
        </table><p style="font-size:12px;color:#64748b;margin:6px 0">Average Google position from Search Console. ★ = priority keyword.</p>`;
}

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

/** Splits the AI summary into coloured blocks: wins green, what we're improving teal, watch-outs amber, next steps blue. */
export function summaryHtml(md: string) {
  const parts = md.split(/^###\s+/m).filter((p) => p.trim());
  if (!parts.length) return "";
  return parts.map((part) => {
    const nl = part.indexOf("\n");
    const title = (nl === -1 ? part : part.slice(0, nl)).trim();
    const body = nl === -1 ? "" : part.slice(nl + 1);
    const t = title.toLowerCase();
    const [bar, bg] = /win|good|went well/.test(t) ? ["#059669", "#ecfdf5"] : /improv|focus/.test(t) ? ["#0d9488", "#f0fdfa"] : /watch|risk|concern/.test(t) ? ["#d97706", "#fffbeb"] : /next|plan|action/.test(t) ? ["#1746ff", "#eff6ff"] : ["#6366f1", "#f5f3ff"];
    return `<div style="border-left:4px solid ${bar};background:${bg};padding:12px 16px;margin:14px 0;border-radius:6px"><div style="font-size:13px;font-weight:700;color:${bar};text-transform:uppercase;letter-spacing:.04em;margin-bottom:4px">${esc(title)}</div>${markdownToHtml(body)}</div>`;
  }).join("\n");
}

function delta(a: number, b: number, invert = false) {
  const c = change(a, b);
  if (c === null) return '<span style="color:#6b7280">new</span>';
  const good = invert ? c <= 0 : c >= 0;
  const color = Math.abs(c) < 0.5 ? "#6b7280" : good ? "#2f6f57" : "#a34a44";
  return `<span style="color:${color};font-weight:500">${c >= 0 ? "+" : "−"}${Math.abs(c).toFixed(1)}%</span>`;
}

type Row = [label: string, cur: string, prev: string, delta: string];

/** A period without data shows dashes, never zeros, and nothing is compared with it. */
const dashed = (b: ChannelBlock, rows: Row[]): Row[] => { const now = !empty(b.cur), before = !empty(b.prev); return rows.map(([label, c, p, d]) => [label, now ? c : "—", before ? p : "—", now && before ? d : "—"]); };
const gapNote = (b: ChannelBlock) => empty(b.cur) ? "No data available this period." : empty(b.prev) ? "No data available for the previous period, so there is nothing to compare with." : "";
/** The table of one channel. */
const channelTable = (title: string, b: ChannelBlock, rows: Row[]) => kpiTable(title, dashed(b, rows), gapNote(b));

function kpiTable(title: string, rows: Row[], note = "") {
  return `
  <h2 style="font-size:16px;margin:28px 0 10px;color:#111827;border-bottom:2px solid #e5e7eb;padding-bottom:6px">${esc(title)}</h2>${note ? `
  <p style="margin:0 0 6px;font-size:13px;color:#6b7280">${esc(note)}</p>` : ""}
  <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px">
    <tr style="color:#6b7280;font-size:12px;text-transform:uppercase;letter-spacing:.04em">
      <td style="padding:6px 0"></td><td align="right">This period</td><td align="right">Previous</td><td align="right">Change</td>
    </tr>
    ${rows
      .map(
        ([l, c, p, d]) =>
          `<tr style="border-top:1px solid #f3f4f6"><td style="padding:9px 0">${esc(l.split("|")[0])}${l.includes("|") ? `<div style="font-size:11px;color:#9ca3af">${esc(l.split("|")[1])}</div>` : ""}</td><td align="right"><strong>${c}</strong></td><td align="right" style="color:#6b7280">${p}</td><td align="right">${d}</td></tr>`,
      )
      .join("")}
  </table>`;
}

/** The Google Business Profile: calls, directions, reviews, each branch, and the month's searches. */
function localHtml(l: LocalReport) {
  const th = 'style="color:#6b7280;font-size:11px;text-transform:uppercase;padding:4px 0"', sub = (t: string) => `<p style="margin:16px 0 6px;font-size:13px;color:#374151;font-weight:600">${esc(t)}</p>`;
  const row = (label: string, k: "calls" | "directions" | "websiteClicks" | "views"): Row => [label, num(l.cur[k]), l.prev ? num(l.prev[k]) : "—", l.prev ? delta(l.cur[k], l.prev[k]) : "—"];
  const was = (now: number, old: number | undefined) => `${num(now)}${old === undefined ? "" : `<div style="font-size:11px;color:#9ca3af">was ${num(old)}</div>`}`;
  const table = kpiTable(`Google Business Profile · ${prettyRange(l.period)}`, [
    row("Calls|from your listing on Google Maps and Search", "calls"), row("Direction requests|people who asked for the way to you", "directions"), row("Website clicks", "websiteClicks"), row("Profile views", "views"),
    [`New reviews${l.newAverage !== null ? `|${l.newAverage.toFixed(1)}★ on average` : ""}`, num(l.newReviews), num(l.prevReviews), l.newReviews === l.prevReviews ? "—" : delta(l.newReviews, l.prevReviews)],
  ]);
  const notes = [l.rating ? `Overall rating: ${l.rating.avg.toFixed(1)}★ from ${num(l.rating.n)} reviews.` : "", l.days < l.wanted ? `Google has published ${l.days} of ${l.wanted} days so far${l.prev ? "; they are compared with the same number of days before" : ""}. Reviews cover the whole period.` : ""].filter(Boolean).join(" ");
  const branches = l.branches.length < 2 ? "" : `${sub("Each branch")}<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px"><tr><td ${th}>Branch</td><td ${th} align="right">Calls</td><td ${th} align="right">Directions</td><td ${th} align="right">New reviews</td><td ${th} align="right">Rating</td></tr>
        ${l.branches.map((b) => `<tr style="border-top:1px solid #f3f4f6" valign="top"><td style="padding:7px 8px 7px 0">${esc(b.label)}</td><td align="right" style="padding:7px 0">${was(b.cur.calls, b.prev?.calls)}</td><td align="right" style="padding:7px 0">${was(b.cur.directions, b.prev?.directions)}</td><td align="right" style="padding:7px 0">${num(b.newReviews)}</td><td align="right" style="padding:7px 0">${b.rating === null ? "—" : `${b.rating.toFixed(1)}★`}</td></tr>`).join("")}</table>`;
  const month = l.searches ? new Date(`${l.searches.month}-01T00:00:00Z`).toLocaleString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }) : "";
  const searches = !l.searches?.lists.length ? "" : `${sub(`What people searched to find you in ${month}`)}${l.searches.lists.map((s) => `<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px;margin-bottom:10px"><tr><td ${th}>${esc(s.label || "Search")}</td><td ${th} align="right">People</td></tr>${s.rows.map((r) => `<tr style="border-top:1px solid #f3f4f6"><td style="padding:7px 8px 7px 0">${esc(r.keyword)}</td><td align="right">${esc(r.people)}</td></tr>`).join("")}</table>`).join("")}`;
  return `${table}${notes ? `<p style="font-size:12px;color:#64748b;margin:8px 0 0">${esc(notes)}</p>` : ""}${branches}${searches}`;
}

function adsRows(b: ChannelBlock, cur: string, ecommerce = false): Row[] {
  if (ecommerce) {
    const c = purchaseStats(b.cur), p = purchaseStats(b.prev);
    const m = (n: number | null) => n === null ? "—" : money(n, cur);
    return [
      ["Spend",m(b.cur.spend),m(b.prev.spend),delta(b.cur.spend,b.prev.spend)],
      ["Attributed purchases",num(b.cur.purchases,1),num(b.prev.purchases,1),delta(b.cur.purchases,b.prev.purchases)],
      ["Purchase value",m(b.cur.purchaseRevenue),m(b.prev.purchaseRevenue),delta(b.cur.purchaseRevenue,b.prev.purchaseRevenue)],
      ["Cost per purchase|what each sale costs in ads",m(c.cpa),m(p.cpa),c.cpa !== null && p.cpa !== null ? delta(c.cpa,p.cpa,true) : "—"],
      ["Purchase ROAS|purchase value earned for every 1 spent",c.roas === null ? "—" : c.roas.toFixed(2)+"x",p.roas === null ? "—" : p.roas.toFixed(2)+"x",c.roas !== null && p.roas !== null ? delta(c.roas,p.roas) : "—"],
    ];
  }
  const c = derived(b.cur);
  const p = derived(b.prev);
  const m = (v: number) => money(v, cur);
  const rows: Row[] = [
    ["Spend", m(b.cur.spend), m(b.prev.spend), delta(b.cur.spend, b.prev.spend)],
    ["Enquiries / conversions|people who contacted or signed up", num(b.cur.leads, 1), num(b.prev.leads, 1), delta(b.cur.leads, b.prev.leads)],
    ["Cost per lead|what each enquiry costs us", m(c.cpl), m(p.cpl), delta(c.cpl, p.cpl, true)],
    ["Clicks", num(b.cur.clicks), num(b.prev.clicks), delta(b.cur.clicks, b.prev.clicks)],
    ["Click-through rate|share of people who saw the ad and clicked", pct(c.ctr), pct(p.ctr), delta(c.ctr, p.ctr)],
    ["Cost per click|what each visit to your site costs", m(c.cpc), m(p.cpc), delta(c.cpc, p.cpc, true)],
  ];
  if (b.cur.revenue || b.prev.revenue) {
    rows.push(["Revenue", m(b.cur.revenue), m(b.prev.revenue), delta(b.cur.revenue, b.prev.revenue)]);
    rows.push(["Return on ad spend|revenue earned for every 1 spent", `${c.roas.toFixed(2)}x`, `${p.roas.toFixed(2)}x`, delta(c.roas, p.roas)]);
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

function headlineCards(d: ReportData, cur: string, ecommerce: boolean) {
  const out: { label: string; value: string; delta: string }[] = [], small = (t: string) => `<span style="color:#9ca3af">${t}</span>`;
  const add = (label: string, value: string, change: string) => out.push({ label, value, delta: `${change} ${small("vs previous")}` });
  /** One number over its channels. Compared only when the same channels have data in both periods: a missing one is no fall and no gain. */
  const sum = (label: string, blocks: (ChannelBlock | undefined)[], k: keyof Totals, show: (n: number) => string, invert = false) => {
    const list = blocks.filter((b): b is ChannelBlock => !!b), [now, before] = (["cur", "prev"] as const).map((p) => list.reduce((n, b) => n + b[p][k], 0));
    if (!now && !before) return;
    if (list.every((b) => empty(b.cur))) out.push({ label, value: "No data", delta: small("this period") });
    else add(label, show(now), list.every((b) => empty(b.cur) === empty(b.prev)) ? delta(now, before, invert) : "—");
  };
  if (ecommerce && d.ecommerce) sum("Purchases", [d.ecommerce], "purchases", num);
  else {
    sum("Enquiries", [d.meta, d.googleAds], "leads", (n) => num(n, 1));
    sum("Ad spend", [d.meta, d.googleAds], "spend", (n) => money(n, cur), true);
  }
  sum("Google clicks", [d.seo], "clicks", num);
  sum("Website visits", [d.analytics], "sessions", num);
  if (d.local?.prev && (d.local.cur.calls || d.local.prev.calls)) add("Calls from Google Maps & Search", num(d.local.cur.calls), delta(d.local.cur.calls, d.local.prev.calls));
  return out.slice(0, 4);
}

/** Headline cards, channel tables and the "no data" note for one business. */
function businessBlocks(d: ReportData) {
  const cur = d.client.currency;
  const sections: string[] = [];
  if (!d.work && d.workDone) sections.push(workDoneHtml(d.workDone));

  const ecommerce = isEcommerce(d.client);
  const noData: string[] = [];
  /** A channel without data in either period gets no table: it is named at the end of the report. */
  const has = <B extends ChannelBlock>(b: B | undefined, name: string): b is B => {
    if (b && empty(b.cur) && empty(b.prev)) { noData.push(name); return false; }
    return !!b;
  };
  if (has(d.ecommerce, "Ecommerce (Google Analytics)")) {
    const e=d.ecommerce,c=purchaseStats(e.cur),p=purchaseStats(e.prev),m=(n:number|null)=>n===null?"—":money(n,cur);
    sections.push(kpiTable("Ecommerce · GA4 purchase measurement",[
      ...dashed(e,[
        ["Purchase revenue",m(e.cur.purchaseRevenue),m(e.prev.purchaseRevenue),delta(e.cur.purchaseRevenue,e.prev.purchaseRevenue)],
        ["Purchases",num(e.cur.purchases),num(e.prev.purchases),delta(e.cur.purchases,e.prev.purchases)],
        ["Average order value",m(c.aov),m(p.aov),c.aov!==null&&p.aov!==null?delta(c.aov,p.aov):"—"],
      ]),
      // The spend comes from the ad accounts, so it has its own gaps: they send nothing for a period without ads.
      ["Tracked ad spend",m(e.spend||null),m(e.previousSpend||null),e.spend&&e.previousSpend?delta(e.spend,e.previousSpend):"—"],
      ...dashed(e,[["Revenue / tracked ad spend",e.spend>0?(e.cur.purchaseRevenue/e.spend).toFixed(2)+"x":"—",e.previousSpend>0?(e.prev.purchaseRevenue/e.previousSpend).toFixed(2)+"x":"—","—"]]),
    ],gapNote(e))+'<p style="font-size:12px;color:#64748b">GA4 tracked purchases are not fulfilled store orders or profit. Ad platform attribution can overlap; channel purchases must not be added together.</p>');
  }
  if (has(d.meta, "Meta Ads (Facebook & Instagram)")) sections.push(channelTable("Meta Ads (Facebook & Instagram)", d.meta, adsRows(d.meta, cur, ecommerce)) + campaignTable(d.meta.campaigns, cur, ecommerce));
  if (has(d.googleAds, "Google Ads")) sections.push(channelTable("Google Ads", d.googleAds, adsRows(d.googleAds, cur, ecommerce)) + campaignTable(d.googleAds.campaigns, cur, ecommerce));
  if (has(d.seo, "Organic Search (SEO)")) {
    const { cur: now, prev: before } = d.seo, c = derived(now), p = derived(before), enough = enoughData(now.impressions) && enoughData(before.impressions);
    sections.push(
      channelTable(`Organic Search (SEO) · ${prettyRange(d.seoPeriod)}`, d.seo, [
        ["Clicks from Google|visits from search results", num(now.clicks), num(before.clicks), delta(now.clicks, before.clicks)],
        ["Times shown on Google|how often your site appeared in search", num(now.impressions), num(before.impressions), delta(now.impressions, before.impressions)],
        ["Click-through rate|share of searchers who clicked", ctrText(c.ctr, now.impressions, 2), ctrText(p.ctr, before.impressions, 2), enough ? delta(c.ctr, p.ctr) : "—"],
        ["Average Google position|1 is the top of page one", positionText(c.position, now.impressions), positionText(p.position, before.impressions), enough ? delta(c.position, p.position, true) : "—"],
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
          : "") +
        (d.seo.targets?.length ? targetsHtml(d.seo.targets, d.seo) : "") + (d.seo.keywords && !empty(now) ? keywordsHtml(d.seo.keywords, !empty(before)) : ""),
    );
  }
  if (d.local) sections.push(localHtml(d.local));
  const goals = goalsKnown(d);
  if (d.pageLeads && goals.now) sections.push(pageLeadsHtml(d.pageLeads, goals.before));
  if (d.seoWork) sections.push(seoWorkHtml(d.seoWork, !d.work));
  if (has(d.analytics, "Website (Google Analytics)")) {
    const a = d.analytics;
    sections.push(
      channelTable("Website (Google Analytics)", a, [
        ["Website visits|sessions", num(a.cur.sessions), num(a.prev.sessions), delta(a.cur.sessions, a.prev.sessions)],
        ["Visitors|unique people", num(a.cur.users), num(a.prev.users), delta(a.cur.users, a.prev.users)],
        ["Goal completions|calls, forms, purchases and similar", num(a.cur.conversions, 1), num(a.prev.conversions, 1), delta(a.cur.conversions, a.prev.conversions)],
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

  const cards = headlineCards(d, cur, ecommerce);
  const cardsHtml = cards.length ? `<table class="kpi-cards" width="100%" cellpadding="0" cellspacing="8" style="margin:18px -4px 4px"><tr>${cards.map((c) => `<td width="${Math.floor(100 / cards.length)}%" valign="top" style="background:#f8fafc;border:1px solid #e5e7eb;border-radius:10px;padding:12px 14px"><div style="font-size:11px;color:#6b7280;text-transform:uppercase;letter-spacing:.04em">${esc(c.label)}</div><div style="font-size:22px;font-weight:700;color:#111827;margin:4px 0">${c.value}</div><div style="font-size:12px">${c.delta}</div></td>`).join("")}</tr></table>` : "";
  const noDataHtml = noData.length ? `<p style="margin:22px 0 0;font-size:12px;color:#9ca3af">No data available this period: ${noData.map(esc).join(", ")}.</p>` : "";
  return { cardsHtml, sectionsHtml: sections.join("\n"), noDataHtml };
}

export function renderReportHtml(opts: {
  agency: string;
  footer: string | null;
  data: ReportData;
  summary: string;
  clientName: string;
}) {
  const { data: d } = opts;
  // A client with several businesses: the summary covers all of them, then each business gets its own numbers.
  const many = d.businesses?.length ? d.businesses : null;
  const top = many ? null : businessBlocks(d);
  const businessesHtml = many ? many.map((b) => {
    const blocks = businessBlocks(b.data);
    const site = b.website ? `<div style="font-size:12px;color:#6b7280;margin-top:2px">${esc(b.website.replace(/^https?:\/\//, "").replace(/\/$/, ""))}</div>` : "";
    return `<div style="margin-top:34px;padding-top:18px;border-top:3px solid #111827"><div style="font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#6b7280">Business</div><div style="font-size:19px;font-weight:700;color:#111827;margin-top:2px">${esc(b.name)}</div>${site}${blocks.cardsHtml}${b.data.work ? workBriefHtml(b.data.work, d.type) : ""}${blocks.sectionsHtml}${blocks.noDataHtml}${b.data.work ? workLogHtml(b.data.work, d.type) : ""}</div>`;
  }).join("\n") : "";
  const subtitle = many ? `${many.length} businesses · ${many.map((b) => esc(b.name)).join(" · ")}` : "";
  const glossary = `<p style="margin:24px 0 0;padding:12px 14px;background:#f9fafb;border-radius:8px;font-size:12px;color:#6b7280;line-height:1.5"><strong style="color:#374151">Plain-English guide.</strong> An <em>enquiry</em> is a lead or conversion. <em>Click-through rate</em> is the share of people who clicked after seeing something. <em>Return on ad spend</em> is revenue earned for each 1 spent on ads. Green arrows mean the change helps you, red means it needs attention. Figures compare with the previous period shown at the top.</p>`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(opts.clientName)} report</title><style>*{-webkit-print-color-adjust:exact;print-color-adjust:exact}@media print{body{background:#fff!important}tr{page-break-inside:avoid}h2{page-break-after:avoid}}@media(max-width:520px){table.kpi-cards{margin:14px 0 4px!important}table.kpi-cards td{display:inline-block!important;box-sizing:border-box;width:calc(50% - 6px)!important;margin:0 0 8px;vertical-align:top}table.kpi-cards td:nth-child(odd){margin-right:8px}}</style></head>
<body style="margin:0;background:#f3f4f6;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1f2937">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table width="640" cellpadding="0" cellspacing="0" style="max-width:640px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden">
  <tr><td style="background:#0b0b0f;color:#ffffff;padding:24px 28px;border-bottom:4px solid #1746ff">
    <div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;opacity:.7">${esc(opts.agency)}</div>
    <div style="font-size:22px;font-weight:700;margin-top:6px">${esc(opts.clientName)} — ${d.type === "weekly" ? "Weekly" : "Monthly"} Report</div>
    <div style="font-size:13px;opacity:.8;margin-top:4px">${prettyRange(d.period)} · compared with ${prettyRange(d.previous)}</div>
    ${subtitle ? `<div style="font-size:13px;opacity:.8;margin-top:4px">${subtitle}</div>` : ""}
  </td></tr>
  <tr><td style="padding:8px 28px 28px;font-size:14px">
    ${top?.cardsHtml ?? ""}
    ${!many && d.work ? workBriefHtml(d.work, d.type) : ""}
    ${summaryHtml(opts.summary)}
    ${top ? top.sectionsHtml : businessesHtml}
    ${top?.noDataHtml ?? ""}
    ${!many && d.work ? workLogHtml(d.work, d.type) : ""}
    ${glossary}
  </td></tr>
  <tr><td style="padding:16px 28px;background:#f9fafb;color:#6b7280;font-size:12px">${esc(opts.footer || `Prepared by ${opts.agency}. Reply to this email with any questions.`)}</td></tr>
</table></td></tr></table></body></html>`;
}

/** Client report: which pages bring enquiries, and which are visited without bringing any. `compare` is false when the period before has no data. */
function pageLeadsHtml(p: PageLeads, compare: boolean) {
  const word = leadWord(p.source), clicks = p.rows.some((r) => r.clicks !== null), won = p.source === "crm" && p.rows.some((r) => r.won);
  const muted = 'style="color:#6b7280"', gap = noPageNote(p);
  const rows = p.rows.map((r) => `<tr style="border-top:1px solid #f3f4f6"><td style="padding:7px 8px 7px 0;word-break:break-all">${esc(r.page === "/" ? "Home page" : r.page)}${r.worked ? ` <span style="display:inline-block;padding:1px 7px;border-radius:999px;background:#eef2ff;color:#3730a3;font-size:11px;white-space:nowrap">we worked on this</span>` : ""}</td>${clicks ? `<td align="right">${num(r.clicks ?? 0)}</td>` : ""}<td align="right"><strong>${num(r.leads)}</strong></td><td align="right" ${muted}>${compare ? num(r.prevLeads) : "—"}</td><td align="right">${num(r.search)}</td>${won ? `<td align="right">${num(r.won)}</td>` : ""}</tr>`).join("");
  const quiet = p.quiet.length ? `<p style="margin:16px 0 6px;font-size:13px;color:#374151;font-weight:600">Visited from Google, no ${word.toLowerCase()} yet</p>
  <p style="margin:0 0 6px;font-size:13px">${p.quiet.map((q) => `${esc(q.page === "/" ? "Home page" : q.page)} <span ${muted}>(${num(q.clicks)} clicks)</span>`).join(" · ")}</p><p style="font-size:12px;color:#64748b;margin:0">These brought none in this period or the one before, so they are the first to improve.</p>` : "";
  return `${H2(`${word} by page`)}
  <p style="margin:0 0 8px"><strong>${num(p.total)}</strong> ${word.toLowerCase()} this period${compare ? ` (${num(p.prevTotal)} before)` : ""}, <strong>${num(p.search)}</strong> of them from search.</p>
  <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px">
    <tr style="color:#6b7280;font-size:11px;text-transform:uppercase"><td style="padding:4px 0">Page</td>${clicks ? '<td align="right">Google clicks</td>' : ""}<td align="right">${p.source === "crm" ? "Enquiries" : "Goals"}</td><td align="right">Before</td><td align="right">From search</td>${won ? '<td align="right">Won</td>' : ""}</tr>
    ${rows}
  </table>${p.more ? `<p style="font-size:12px;color:#9ca3af;margin:6px 0 0">and ${num(p.more)} more page${p.more === 1 ? "" : "s"}.</p>` : ""}
  <p style="font-size:12px;color:#64748b;margin:8px 0 0">${leadNote(p.source)}${gap ? ` ${gap}` : ""}</p>${quiet}`;
}

/** Client report: what was changed on the website, what it achieved, and site health. Plain language. */
function seoWorkHtml(w: NonNullable<ReportData["seoWork"]>, withItems = true) {
  const card = (label: string, value: string, note: string) => `<td width="33%" valign="top" style="background:#f8fafc;border:1px solid #e5e7eb;border-radius:10px;padding:12px 14px"><div style="font-size:11px;color:#6b7280;text-transform:uppercase;letter-spacing:.04em">${esc(label)}</div><div style="font-size:22px;font-weight:700;color:#111827;margin:4px 0">${value}</div><div style="font-size:12px;color:#6b7280">${note}</div></td>`;
  // A site nobody scanned has no score: 100/100 would be a made-up number. (Reports saved before this was noted keep theirs.)
  const noScan = w.health.scanned === false;
  const healthDelta = w.health.now - w.health.before;
  const healthNote = w.health.scannedBefore === false ? "no earlier score to compare with" : healthDelta ? `<span style="color:${healthDelta > 0 ? "#2f6f57" : "#a34a44"};font-weight:500">${healthDelta > 0 ? "+" : "−"}${Math.abs(healthDelta)}</span> from ${w.health.before}` : `same as before`;
  const resultValue = w.results.pages ? `${w.results.improved} up · ${w.results.worse} down` : "—";
  const resultNote = w.results.pages ? `of ${w.results.pages} fixed page${w.results.pages === 1 ? "" : "s"}, compared with the rest of the site${w.results.compared ? ` (${w.results.clicks >= 0 ? "+" : ""}${num(w.results.clicks)} clicks vs trend)` : ""}` : "measured 5 weeks after each fix, against the whole site";
  const items = !withItems ? "" : w.items.length ? `<p style="margin:16px 0 6px;font-size:13px;color:#374151;font-weight:600">Changes made on the website</p>
    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px">
      <tr style="color:#6b7280;font-size:11px;text-transform:uppercase"><td style="padding:4px 0">Page</td><td>Change</td><td>Now reads</td></tr>
      ${w.items.map((i) => `<tr style="border-top:1px solid #f3f4f6" valign="top"><td style="padding:7px 8px 7px 0;color:#374151;word-break:break-all">${esc(i.page)}</td><td style="padding:7px 8px 7px 0">${esc(i.what)}${i.before ? `<div style="font-size:11px;color:#9ca3af">${i.what === "Page text improved" ? esc(i.before) : `was: ${esc(i.before)}`}</div>` : ""}</td><td style="padding:7px 0">${esc(i.after)}</td></tr>`).join("")}
    </table>${w.verified > w.items.length ? `<p style="font-size:12px;color:#9ca3af;margin:6px 0 0">and ${w.verified - w.items.length} more.</p>` : ""}` : `<p style="margin:14px 0 0;font-size:13px;color:#6b7280">No website changes went live this period${w.inProgress ? `; ${w.inProgress} are in progress` : ""}.</p>`;
  const bing = w.bing ? channelTable("Bing search", w.bing, [
    ["Clicks from Bing", num(w.bing.cur.clicks), num(w.bing.prev.clicks), delta(w.bing.cur.clicks, w.bing.prev.clicks)],
    ["Times shown on Bing", num(w.bing.cur.impressions), num(w.bing.prev.impressions), delta(w.bing.cur.impressions, w.bing.prev.impressions)],
  ]) : "";
  const list = (title: string, rows: { page: string; keyword: string; action: string }[]) => rows.length ? `<p style="margin:16px 0 6px;font-size:13px;color:#374151;font-weight:600">${esc(title)}</p><table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px">${rows.map((r) => `<tr style="border-top:1px solid #f3f4f6"><td style="padding:6px 8px 6px 0;word-break:break-all">${esc(r.page)}</td><td style="padding:6px 8px 6px 0">${esc(r.keyword)}</td><td style="padding:6px 0;color:#6b7280">${esc(r.action)}</td></tr>`).join("")}</table>` : "";
  const sop = w.sop ? `${list("Pages finished this period", w.sop.done)}${list("Pages planned for next period", w.sop.next)}${w.sop.ai ? `<p style="margin:16px 0 6px;font-size:13px;color:#374151;font-weight:600">AI assistants (ChatGPT, Gemini, Perplexity…)</p><p style="margin:0;font-size:13px">Mentioned in <strong>${w.sop.ai.present}</strong> of ${w.sop.ai.checks} buyer questions we asked (${w.sop.ai.share}%).${w.sop.ai.topSources.length ? ` Sites they cite most: ${esc(w.sop.ai.topSources.slice(0, 5).map((x) => x.site).join(", "))}.` : ""}</p>` : ""}` : "";
  return `<h2 style="font-size:16px;margin:28px 0 10px;color:#111827;border-bottom:2px solid #e5e7eb;padding-bottom:6px">SEO work this period</h2>
  <table width="100%" cellpadding="0" cellspacing="8" style="margin:0 -4px"><tr>
    ${card("Fixes live", num(w.verified), `checked on the live site${w.inProgress ? ` · ${w.inProgress} in progress` : ""}`)}
    ${noScan ? card("Site health", "Not scanned", "no website scan has run yet") : card("Site health", `${w.health.now}/100`, `${healthNote} · ${w.health.fixed} issue${w.health.fixed === 1 ? "" : "s"} fixed`)}
    ${card("Results so far", resultValue, resultNote)}
  </tr></table>
  ${items}${sop}${bing}`;
}

/** Client report: the agency's finished tasks this period (only tasks marked "show in the client's report"). */
function workDoneHtml(w: NonNullable<ReportData["workDone"]>) {
  const chips = w.byService.map((s) => `<span style="display:inline-block;margin:0 6px 6px 0;padding:4px 10px;border-radius:999px;background:#eef2ff;color:#3730a3;font-size:12px">${esc(s.label)} · ${s.n}</span>`).join("");
  const safe = (u: string | null) => (u && /^https?:\/\//.test(u) ? esc(u) : null);
  const rows = w.items.map((i) => { const u = i.links.map((l, n) => { const href = safe(l.url); return href ? ` <a href="${href}" style="color:#4f46e5;font-size:12px">${esc(l.label || (i.links.length > 1 ? `view ${n + 1}` : "view"))}</a>` : ""; }).join(""); return `<tr style="border-top:1px solid #f3f4f6" valign="top"><td style="padding:7px 8px 7px 0;white-space:nowrap;color:#6b7280;font-size:12px">${esc(i.day.slice(8))}/${esc(i.day.slice(5, 7))}</td><td style="padding:7px 8px 7px 0;color:#6b7280;font-size:12px">${esc(i.service)}</td><td style="padding:7px 0">${esc(i.title)}${u}</td></tr>`; }).join("");
  const ongoing = (w.ongoing ?? []).map((o) => {
    const links = o.links.map((l) => { const href = safe(l.url); return href ? `<a href="${href}" style="color:#4f46e5;font-size:12px;margin-right:8px;white-space:nowrap">${esc(l.label || "view")}</a>` : ""; }).join("");
    return `<tr style="border-top:1px solid #f3f4f6" valign="top"><td style="padding:7px 8px 7px 0;color:#6b7280;font-size:12px;white-space:nowrap">${esc(o.service)}</td><td style="padding:7px 0"><strong>${esc(o.title)}</strong> <span style="color:#6b7280;font-size:12px">· ${esc(o.repeats)} · worked on ${num(o.days)} day${o.days === 1 ? "" : "s"}${o.links.length ? ` · ${num(o.links.length)} link${o.links.length === 1 ? "" : "s"}` : ""}</span>${links ? `<div style="margin-top:4px;line-height:1.9">${links}</div>` : ""}</td></tr>`;
  }).join("");
  const headline = w.done ? `We completed <strong>${num(w.done)}</strong> task${w.done === 1 ? "" : "s"} for you` : `We kept your ongoing work going`;
  return `<h2 style="font-size:16px;margin:28px 0 10px;color:#111827;border-bottom:2px solid #e5e7eb;padding-bottom:6px">Work completed this period</h2>
  <p style="margin:0 0 10px">${headline}${w.inProgress ? `, and ${num(w.inProgress)} more ${w.inProgress === 1 ? "is" : "are"} in progress` : ""}.</p>
  ${chips ? `<div style="margin:0 0 6px">${chips}</div>` : ""}
  ${rows ? `<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px"><tr style="color:#6b7280;font-size:11px;text-transform:uppercase"><td style="padding:4px 0">Date</td><td>Area</td><td>Work</td></tr>${rows}</table>${w.done > w.items.length ? `<p style="font-size:12px;color:#9ca3af;margin:6px 0 0">and ${w.done - w.items.length} more.</p>` : ""}` : ""}
  ${ongoing ? `<h3 style="font-size:14px;margin:18px 0 6px;color:#111827">Ongoing work</h3><table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px"><tr style="color:#6b7280;font-size:11px;text-transform:uppercase"><td style="padding:4px 0">Area</td><td>Work</td></tr>${ongoing}</table>` : ""}`;
}

const H2 = (t: string) => `<h2 style="font-size:16px;margin:28px 0 10px;color:#111827;border-bottom:2px solid #e5e7eb;padding-bottom:6px">${esc(t)}</h2>`;
const safeHref = (u: string) => (/^https?:\/\//.test(u) ? esc(u) : null);

/** Top of the report: what we did this period in a few lines, by hand and through the Hub. The full log is at the end. */
function workBriefHtml(w: NonNullable<ReportData["work"]>, type: "weekly" | "monthly") {
  const rows = w.brief.map((b) => `<tr valign="top"><td style="padding:5px 10px 5px 0;white-space:nowrap;font-weight:600;color:#111827">${esc(b.label)}</td><td style="padding:5px 0;color:#4b5563;font-size:13px">${b.examples.map(esc).join(" · ")}</td></tr>`).join("");
  return `<div style="margin:18px 0 6px;padding:14px 16px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px">
  <div style="font-size:13px;font-weight:700;color:#166534;text-transform:uppercase;letter-spacing:.04em">What we did this ${type === "weekly" ? "week" : "month"}</div>
  <p style="margin:6px 0 8px;font-size:14px;color:#1f2937">${num(w.total)} piece${w.total === 1 ? "" : "s"} of work completed for you. The full list is at the end of this report.</p>
  <table cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px">${rows}</table></div>`;
}

/** End of the report: every piece of work, grouped and dated. */
function workLogHtml(w: NonNullable<ReportData["work"]>, type: "weekly" | "monthly") {
  const dmy = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`;
  const groups = w.groups.map((g) => `<p style="margin:18px 0 6px;font-size:13px;color:#374151;font-weight:600">${esc(g.label)} (${num(g.items.length)})</p>
  <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px">
    ${g.items.map((i) => { const links = (i.links ?? []).map((l) => { const h = safeHref(l.url); return h ? `<a href="${h}" style="color:#4f46e5;font-size:12px;margin-right:8px;white-space:nowrap">${esc(l.label || l.url.replace(/^https?:\/\/(www\.)?/, "").slice(0, 50))}</a>` : ""; }).join("");
      return `<tr style="border-top:1px solid #f3f4f6" valign="top"><td style="padding:7px 10px 7px 0;white-space:nowrap;color:#6b7280;font-size:12px">${esc(dmy(i.day))}</td><td style="padding:7px 0">${esc(i.what)}${i.detail ? `<div style="font-size:12px;color:#6b7280;margin-top:2px">${esc(i.detail)}</div>` : ""}${links ? `<div style="margin-top:3px;line-height:1.9">${links}</div>` : ""}</td></tr>`; }).join("")}
  </table>`).join("");
  return `${H2(`Everything we did this ${type === "weekly" ? "week" : "month"}`)}
  <p style="margin:0 0 4px;font-size:13px;color:#6b7280">Work done by our team and changes made live through our system, newest first.</p>${groups}`;
}
