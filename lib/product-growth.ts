import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, adChanges, merchantProducts, type Client } from "./db";
import { getLink } from "./client-integrations";
import { getSetting, setSetting } from "./settings";
import { daysAgo } from "./dates";
import { adsMetrics, googleAdsSearch } from "./integrations/google";
import { merchantOffers } from "./integrations/google-merchant";
import { issueLabel, syncMerchant } from "./merchant";
import { samePage } from "./internal-links-math";
import { auditProducts, writeProductFixes } from "./product-seo";
import { proposeAdChange } from "./ad-actions";
import { averageCostPerSale, growthScore, missingSearches, productFindings, sumAds, titleChanges, MAX_OFFERS, type AdNumbers, type GrowthRow, type Offer, type SeoSide } from "./product-growth-math";

/*
 * Shopping and SEO for each product in one list: Merchant Center data, Shopping ad spend and Google search data joined on the
 * product page. Checking changes nothing; fixes are drafts (titles for Shopping in Ad changes, page fixes in website changes).
 */

export type GrowthCheck = { at: string; account: string; products: number; items: number; adsRead: boolean; averageCost: number | null; notes: string[]; rows: (GrowthRow & { sentAt?: string })[] };
const key = (id: string) => `product_growth:${id}`;
const KEEP = 300;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);

export async function loadGrowth(clientId: string): Promise<GrowthCheck | null> {
  try { const v = JSON.parse((await getSetting(key(clientId))) ?? "null"); return v && Array.isArray(v.rows) ? v : null; } catch { return null; }
}

/** Shopping ad results per item for the last 30 days. Google Ads writes item ids in lower case. */
async function adsByItem(c: Client): Promise<Map<string, AdNumbers>> {
  const rows = await googleAdsSearch(c.googleAdsCustomerId!, `SELECT segments.product_item_id, metrics.cost_micros, metrics.clicks, metrics.conversions, metrics.conversions_value FROM shopping_performance_view WHERE segments.date BETWEEN '${daysAgo(30)}' AND '${daysAgo(1)}'`);
  const out = new Map<string, AdNumbers>();
  for (const r of rows) {
    const id = (r.segments as { productItemId?: string } | undefined)?.productItemId?.toLowerCase();
    if (!id) continue;
    const m = adsMetrics(r.metrics), cur = out.get(id) ?? { spend: 0, clicks: 0, conversions: 0, value: 0 };
    out.set(id, { spend: cur.spend + m.spend, clicks: cur.clicks + m.clicks, conversions: cur.conversions + m.conversions, value: cur.value + m.revenue });
  }
  return out;
}

const pageKey = (u: string) => u.replace(/[?#].*$/, "").replace(/\/+$/, "").replace(/^https?:\/\/(www\.)?/i, "").toLowerCase();

export async function checkGrowth(c: Client): Promise<GrowthCheck> {
  const account = (await getLink(c.id, "merchant"))?.config.accountId;
  if (!account) throw new Error("Connect Google Merchant Center first (Client setup → Leads & listings).");
  const notes: string[] = [];
  const [found, ads, seo] = await Promise.all([
    merchantOffers(account),
    c.googleAdsCustomerId ? adsByItem(c).catch((e) => { notes.push(`Shopping ad spend could not be read: ${message(e)}`); return null; }) : null,
    auditProducts(c).catch((e) => { notes.push(`Product pages could not be checked: ${message(e)}`); return null; }),
    syncMerchant(c).catch((e) => { notes.push(`Product status may be old: ${message(e)}`); }),
  ]);
  if (!found.length) throw new Error("Merchant Center has no online products for this account yet.");
  if (!c.googleAdsCustomerId) notes.push("Google Ads is not linked, so ad spend per product is not shown.");
  const state = new Map((await db.select().from(merchantProducts).where(eq(merchantProducts.clientId, c.id))).map((p) => [p.offerId, p]));
  // The same item sold in two countries shares one id and one ad figure, so its spend is counted on the first only.
  const counted = new Set<string>(), groups = new Map<string, Offer[]>();
  for (const o of found) {
    if (!/^https?:\/\//i.test(o.link)) continue;
    const s = state.get(o.offerId), first = !counted.has(o.offerId);
    counted.add(o.offerId);
    const offer: Offer = { ...o, description: o.description.slice(0, 200), status: s?.status ?? null, issues: [...new Set((s?.issues ?? []).map((i) => issueLabel(i.code)))].slice(0, 5), clicks: first ? s?.clicks30 ?? 0 : 0, impressions: first ? s?.impressions30 ?? 0 : 0, ads: ads ? (first && ads.get(o.offerId.toLowerCase())) || { spend: 0, clicks: 0, conversions: 0, value: 0 } : null };
    const k = pageKey(o.link);
    groups.set(k, [...(groups.get(k) ?? []), offer]);
  }
  const averageCost = averageCostPerSale([...groups.values()].flat()), pages = new Map((seo?.rows ?? []).map((r) => [pageKey(r.url), r])), old = await loadGrowth(c.id);
  const rows = [...groups].map(([k, offers]) => {
    const p = pages.get(k), side: SeoSide | null = p ? { issues: p.issues, impressions: p.impressions, clicks: p.clicks, position: p.position, queries: p.queries, sent: !!p.sentAt } : null;
    const row = { url: p?.url ?? offers[0].link.replace(/[?#].*$/, ""), name: p?.h1 || offers[0].title, offers: offers.slice(0, MAX_OFFERS), seo: side, findings: productFindings(offers, side, averageCost, c.currency || "INR"), missingWords: missingSearches(offers.map((o) => o.title).join(" "), side?.queries ?? []), score: 0, sentAt: old?.rows.find((r) => samePage(r.url, p?.url ?? offers[0].link))?.sentAt };
    return { ...row, score: growthScore(row) };
  }).sort((a, b) => b.score - a.score);
  const big = rows.filter((r) => groups.get(pageKey(r.url))!.length > MAX_OFFERS).length;
  if (big) notes.push(`${big} product${big === 1 ? " has" : "s have"} more than ${MAX_OFFERS} items; the first ${MAX_OFFERS} are used.`);
  if (rows.length > KEEP) notes.push(`Showing the ${KEEP} most important of ${rows.length} products.`);
  const check: GrowthCheck = { at: new Date().toISOString(), account, products: rows.length, items: found.length, adsRead: !!ads, averageCost, notes, rows: rows.slice(0, KEEP) };
  await setSetting(key(c.id), JSON.stringify(check));
  return check;
}

export type GrowthPick = { url: string; words?: string };
/** Drafts both sides for the chosen products. Nothing reaches Google or the website until a person approves each draft. */
export async function draftGrowth(c: Client, picks: GrowthPick[], aiReady: boolean) {
  const check = await loadGrowth(c.id);
  if (!check) throw new Error("Check the products first.");
  const account = (await getLink(c.id, "merchant"))?.config.accountId;
  if (account !== check.account) throw new Error("Another Merchant Center account is linked now. Check the products again.");
  const chosen = check.rows.map((r) => ({ r, pick: picks.find((p) => samePage(p.url, r.url)) })).filter((x) => x.pick).slice(0, 15);
  if (!chosen.length) throw new Error("Tick at least one product.");
  const out = { products: chosen.length, shopping: 0, seo: 0, notes: [] as string[] }, sent = new Set<string>();
  for (const { r, pick } of chosen) {
    const words = (pick!.words ?? "").replace(/\s+/g, " ").trim().slice(0, 60), items = titleChanges(r.offers, words);
    if (!items.length) continue;
    const why = [...r.findings.filter((f) => f.area === "shopping" && f.fix === "hub").map((f) => f.text), ...(words ? [`Added words: ${words}`] : [])];
    const row = await proposeAdChange({ clientId: c.id, platform: "merchant", action: "shopping_title", title: `Clearer Shopping title for “${r.name.slice(0, 90)}”`, source: "product_growth",
      reason: `${why.join("; ")}.\nUsed in Shopping ads and free listings. It goes into a separate Merchant Center feed made by the Hub (“DBS Marketing Hub titles”), so the store itself does not change.`, target: { key: r.url, url: r.url, name: r.name, account, items } });
    if (row) { out.shopping++; sent.add(r.url); } else out.notes.push(`${r.name}: a Shopping title is already waiting.`);
  }
  const pages = chosen.map((x) => x.r).filter((r) => r.seo && !r.seo.sent && r.seo.issues.length).map((r) => r.url);
  if (pages.length && !aiReady) out.notes.push("Page fixes need an AI provider (Settings).");
  else if (pages.length) {
    try {
      const x = await writeProductFixes(c, pages);
      out.seo = x.made;
      const made = new Set(x.rows.map((s) => pageKey(s.url)));
      for (const r of check.rows) if (made.has(pageKey(r.url))) { sent.add(r.url); if (r.seo) r.seo.sent = true; }
      if (x.failed.length) out.notes.push(`${x.failed.length} page${x.failed.length === 1 ? "" : "s"} got no AI answer; try again.`);
    } catch (e) { out.notes.push(`Page fixes were not written: ${message(e)}`); }
  }
  for (const r of check.rows) if (sent.has(r.url)) r.sentAt = new Date().toISOString();
  await setSetting(key(c.id), JSON.stringify(check));
  return out;
}

/** Pages with a Shopping title waiting for approval, or live for under a week (Google needs time to show it). After that a title that still reads badly can be drafted again. */
export async function titleStates(clientId: string): Promise<Map<string, "waiting" | "live">> {
  const rows = await db.select({ target: adChanges.target, status: adChanges.status, appliedAt: adChanges.appliedAt }).from(adChanges).where(and(eq(adChanges.clientId, clientId), eq(adChanges.action, "shopping_title"), inArray(adChanges.status, ["draft", "approved", "failed", "live"])));
  const out = new Map<string, "waiting" | "live">();
  for (const r of rows) { const u = String(r.target.url ?? ""); if (r.status !== "live") out.set(u, "waiting"); else if (!out.has(u) && r.appliedAt && r.appliedAt > new Date(Date.now() - 7 * 86400000)) out.set(u, "live"); }
  return out;
}

/** Totals for the top of the list. */
export function growthTotals(g: GrowthCheck) {
  const count = (area: string, test: RegExp) => g.rows.filter((r) => r.findings.some((f) => f.area === area && test.test(f.text))).length;
  const wasted = g.rows.filter((r) => r.findings.some((f) => f.area === "ads"));
  return { toFix: g.rows.filter((r) => r.findings.length).length, blocked: count("shopping", /^Not showing/), wastedProducts: wasted.length, wastedSpend: wasted.reduce((s, r) => s + (sumAds(r.offers)?.spend ?? 0), 0), seo: g.rows.filter((r) => r.findings.some((f) => f.area === "seo")).length };
}
