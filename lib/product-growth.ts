import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, adChanges, merchantProducts, seoChanges, type AdChange, type Client, type SeoChange } from "./db";
import { getLink } from "./client-integrations";
import { getSetting, setSetting } from "./settings";
import { daysAgo } from "./dates";
import { adsMetrics, googleAdsSearch } from "./integrations/google";
import { merchantOffers } from "./integrations/google-merchant";
import { unknownViews } from "./merchant-views-rules";
import { issueLabel, syncMerchant } from "./merchant";
import { samePage } from "./internal-links-math";
import { auditProducts, writeProductFixes } from "./product-seo";
import { proposeAdChange } from "./ad-actions";
import { approvedTitles, averageCostPerSale, growthScore, missingSearches, openFindings, productFindings, titleChanges, MAX_OFFERS, type AdNumbers, type GrowthRow, type Offer, type SeoSide, type TitleChange } from "./product-growth-math";

/*
 * Shopping and SEO for each product in one list: Merchant Center data, Shopping ad spend and Google search data joined on the
 * product page. Checking changes nothing; fixes are drafts (titles for Shopping in Ad changes, page fixes in website changes).
 */

export type GrowthCheck = { at: string; account: string; products: number; items: number; adsRead: boolean; averageCost: number | null; notes: string[]; rows: GrowthRow[] };
const key = (id: string) => `product_growth:${id}`;
const KEEP = 300;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);

async function savedCheck(clientId: string): Promise<GrowthCheck | null> {
  try { const v = JSON.parse((await getSetting(key(clientId))) ?? "null"); return v && Array.isArray(v.rows) ? v : null; } catch { return null; }
}
/** The last check of the Merchant Center account that is linked now. A check of another one says nothing about its products, so then they count as not checked. */
export async function loadGrowth(clientId: string): Promise<GrowthCheck | null> {
  const [g, link] = await Promise.all([savedCheck(clientId), getLink(clientId, "merchant")]);
  return g && g.account === link?.config.accountId ? g : null;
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
  const link = await getLink(c.id, "merchant"), account = link?.config.accountId;
  if (!link || !account) throw new Error("Connect Google Merchant Center first (Client setup → Leads & listings).");
  const notes: string[] = [];
  const [found, ads, seo, synced] = await Promise.all([
    merchantOffers(account),
    c.googleAdsCustomerId ? adsByItem(c).catch((e) => { notes.push(`Shopping ad spend could not be read: ${message(e)}`); return null; }) : null,
    auditProducts(c).catch((e) => { notes.push(`Product pages could not be checked: ${message(e)}`); return null; }),
    syncMerchant(c).then(() => true, (e) => { notes.push(`${link.lastSyncAt ? "Product status may be old" : "Product status and Shopping clicks could not be read"}: ${message(e)}`); return false; }),
  ]);
  if (!found.length) throw new Error("Merchant Center has no online products for this account yet.");
  if (!c.googleAdsCustomerId) notes.push("Google Ads is not linked, so ad spend per product is not shown.");
  // Until the account was read once, its status and clicks are unknown, not 0.
  const read = synced || !!link.lastSyncAt, stored = read ? await db.select().from(merchantProducts).where(and(eq(merchantProducts.clientId, c.id), eq(merchantProducts.accountId, account))) : [], state = new Map(stored.map((p) => [p.offerId, p]));
  // An item Google has no status for yet is not stored. It has no views, unless every product's are unknown.
  const why = read && unknownViews(stored.map((p) => p.clicks30)), none = stored.some((p) => p.clicks30 !== null) ? 0 : null;
  if (why) notes.push(`${why} The order leaves them out.`);
  // The same item sold in two countries shares one id and one ad figure, so its spend is counted on the first only.
  const counted = new Set<string>(), groups = new Map<string, Offer[]>();
  for (const o of found) {
    if (!/^https?:\/\//i.test(o.link)) continue;
    const s = state.get(o.offerId), first = !counted.has(o.offerId);
    counted.add(o.offerId);
    const views = (n: number | null = none) => (n === null || first ? n : 0);
    const offer: Offer = { ...o, description: o.description.slice(0, 200), status: s?.status ?? null, issues: [...new Set((s?.issues ?? []).map((i) => issueLabel(i.code)))].slice(0, 5), clicks: views(s?.clicks30), impressions: views(s?.impressions30), ads: ads ? (first && ads.get(o.offerId.toLowerCase())) || { spend: 0, clicks: 0, conversions: 0, value: 0 } : null };
    const k = pageKey(o.link);
    groups.set(k, [...(groups.get(k) ?? []), offer]);
  }
  const averageCost = averageCostPerSale([...groups.values()].flat()), pages = new Map((seo?.rows ?? []).map((r) => [pageKey(r.url), r]));
  const rows = [...groups].map(([k, offers]) => {
    const p = pages.get(k), side: SeoSide | null = p ? { issues: p.issues, impressions: p.impressions, clicks: p.clicks, position: p.position, queries: p.queries } : null;
    const row = { url: p?.url ?? offers[0].link.replace(/[?#].*$/, ""), name: p?.h1 || offers[0].title, offers: offers.slice(0, MAX_OFFERS), seo: side, findings: productFindings(offers, side, averageCost, c.currency || "INR"), missingWords: missingSearches(offers.map((o) => o.title).join(" "), side?.queries ?? []), score: 0 };
    return { ...row, score: growthScore(row) };
  }).sort((a, b) => b.score - a.score);
  const big = rows.filter((r) => groups.get(pageKey(r.url))!.length > MAX_OFFERS).length;
  if (big) notes.push(`${big} product${big === 1 ? " has" : "s have"} more than ${MAX_OFFERS} items; the first ${MAX_OFFERS} are used.`);
  if (rows.length > KEEP) notes.push(`Showing the ${KEEP} most important of ${rows.length} products.`);
  const check: GrowthCheck = { at: new Date().toISOString(), account, products: rows.length, items: found.length, adsRead: !!ads, averageCost, notes, rows: rows.slice(0, KEEP) };
  await setSetting(key(c.id), JSON.stringify(check));
  return check;
}

export type OpenRow = GrowthRow & { /** Waiting for approval. */ titleDraft: AdChange | null; pageDrafts: SeoChange[] };
/** The saved list with what already waits for approval, and without what was just fixed (Google needs about a week to show it). */
export async function openRows(clientId: string, g: GrowthCheck): Promise<OpenRow[]> {
  const week = new Date(Date.now() - 7 * 86400000);
  const [ads, pages] = await Promise.all([
    db.select().from(adChanges).where(and(eq(adChanges.clientId, clientId), eq(adChanges.action, "shopping_title"), inArray(adChanges.status, ["draft", "approved", "failed", "live"]))),
    db.select().from(seoChanges).where(and(eq(seoChanges.clientId, clientId), eq(seoChanges.source, "product_seo"), inArray(seoChanges.status, ["draft", "failed", "approved", "queued", "manual", "live", "verified"]))),
  ]);
  const titles = new Map<string, AdChange>(), drafts = new Map<string, SeoChange[]>(), doneTitle = new Set<string>(), donePage = new Set<string>();
  for (const a of ads) { const k = pageKey(String(a.target.url ?? "")); if (a.status !== "live") titles.set(k, a); else if (a.appliedAt && a.appliedAt > week) doneTitle.add(k); }
  for (const p of pages) { const k = pageKey(p.url); if (p.status === "draft" || p.status === "failed") drafts.set(k, [...(drafts.get(k) ?? []), p]); else if ((p.appliedAt ?? p.approvedAt ?? p.createdAt) > week || !["live", "verified"].includes(p.status)) donePage.add(k); }
  return g.rows.map((r) => { const k = pageKey(r.url); return { ...r, titleDraft: titles.get(k) ?? null, pageDrafts: drafts.get(k) ?? [], findings: openFindings(r, { title: doneTitle.has(k) && !titles.has(k), page: donePage.has(k) && !drafts.has(k) }) }; });
}

async function draftTitle(c: Client, g: GrowthCheck, r: GrowthRow, items: TitleChange[], words = "") {
  const why = [...r.findings.filter((f) => f.area === "shopping" && f.fix === "hub").map((f) => f.text), ...(words ? [`Added words: ${words}`] : [])].join("; ") || "Clearer title";
  return proposeAdChange({ clientId: c.id, platform: "merchant", action: "shopping_title", title: `Clearer Shopping title for “${r.name.slice(0, 90)}”`, source: "product_growth",
    reason: `${why}.\nUsed in Shopping ads and free listings. It goes into a separate Merchant Center feed made by the Hub (“DBS Marketing Hub titles”), so the store itself does not change.`, target: { key: r.url, url: r.url, name: r.name, account: g.account, items } });
}
async function currentCheck(c: Client) {
  const g = await savedCheck(c.id);
  if (!g) throw new Error("Check the products first.");
  if ((await getLink(c.id, "merchant"))?.config.accountId !== g.account) throw new Error("Another Merchant Center account is linked now. Check the products again.");
  return g;
}

/** Drafts the title shown on a product card. `at` is the check the person was looking at, so a list refreshed meanwhile is never approved unseen. */
export async function draftShownTitle(c: Client, a: { url: string; at: string; typed?: string }) {
  const g = await currentCheck(c), r = g.rows.find((x) => samePage(x.url, a.url));
  if (g.at !== a.at || !r) throw new Error("The list was refreshed. Look at the new title and try again.");
  const items = approvedTitles(r.offers, a.typed);
  if (!items.length) throw new Error("The new title is the same as the current one.");
  const row = await draftTitle(c, g, r, items);
  if (!row) throw new Error("A title for this product is already waiting for approval.");
  return row;
}

export type GrowthPick = { url: string; words?: string };
/** Drafts fixes for the chosen products. Nothing reaches Google or the website until a person approves each draft. */
export async function draftGrowth(c: Client, picks: GrowthPick[], aiReady: boolean, only: "both" | "pages" = "both") {
  const g = await currentCheck(c), rows = await openRows(c.id, g);
  const chosen = rows.map((r) => ({ r, pick: picks.find((p) => samePage(p.url, r.url)) })).filter((x) => x.pick).slice(0, 15);
  if (!chosen.length) throw new Error("Choose at least one product.");
  const out = { products: chosen.length, shopping: 0, seo: 0, notes: [] as string[] };
  if (only === "both") for (const { r, pick } of chosen) {
    const words = (pick!.words ?? "").replace(/\s+/g, " ").trim().slice(0, 60), items = titleChanges(r.offers, words);
    if (!items.length) continue;
    if (await draftTitle(c, g, r, items, words)) out.shopping++; else out.notes.push(`${r.name}: a Shopping title is already waiting.`);
  }
  const pages = chosen.map((x) => x.r).filter((r) => !r.pageDrafts.length && r.findings.some((f) => f.area === "seo" && f.fix === "hub")).map((r) => r.url);
  if (pages.length && !aiReady) out.notes.push("Writing page text needs an AI provider (Settings).");
  else if (pages.length) {
    try {
      const x = await writeProductFixes(c, pages);
      out.seo = x.made;
      if (x.failed.length) out.notes.push(`${x.failed.length} page${x.failed.length === 1 ? "" : "s"} got no AI answer; try again.`);
    } catch (e) { out.notes.push(`Page text was not written: ${message(e)}`); }
  }
  return out;
}
