import "server-only";
import { ToolError, resolveClient } from "./mcp-tools";
import { allowChange, type Who } from "./mcp-write";
import { getLink } from "./client-integrations";
import { checkGrowth, draftGrowth, loadGrowth, openRows, type GrowthCheck } from "./product-growth";
import { filterCounts, isUnread, sumAds } from "./product-growth-math";
import { isConfigured } from "./settings";
import { noChance } from "./seo-number-rules";
import type { Client } from "./db";

/** Claude connector: one product list for Shopping, Shopping ads and SEO. */
const plain = async <T>(fn: () => Promise<T>) => { try { return await fn(); } catch (e) { throw e instanceof ToolError ? e : new ToolError(e instanceof Error ? e.message : "Could not do that."); } };
const r2 = (v: number) => Math.round(v * 100) / 100;

async function view(c: Client, g: GrowthCheck, limit: number) {
  const rows = await openRows(c.id, g), n = filterCounts(rows), todo = rows.filter((r) => r.findings.length);
  return {
    client: c.name, currency: c.currency || "INR", checkedAt: g.at, products: g.products, totals: { toImprove: n.all, notShowing: n.blocked, adSpendWithoutSales: g.adsRead ? n.spend : null, shoppingTitles: n.titles, pageText: n.pages }, notes: g.notes,
    productsToImprove: todo.slice(0, limit).map((r) => {
      const ads = sumAds(r.offers);
      return {
        url: r.url, product: r.name, shoppingTitle: r.offers[0].title, items: r.offers.length,
        findings: r.findings.map((f) => ({ area: f.area, problem: f.text, hubCanDraft: f.fix === "hub" })),
        shopping30d: isUnread([r]) ? null : { clicks: r.offers.reduce((s, o) => s + (o.clicks ?? 0), 0), impressions: r.offers.reduce((s, o) => s + (o.impressions ?? 0), 0) },
        shoppingAds30d: ads && { spend: r2(ads.spend), sales: r2(ads.conversions), salesValue: r2(ads.value) },
        freeGoogle28d: r.seo?.impressions == null ? null : noChance({ clicks: r.seo.clicks ?? 0, impressions: r.seo.impressions, position: r.seo.position }), searchesNotInTitle: r.missingWords, waitingForApproval: [...(r.titleDraft ? ["Shopping title"] : []), ...(r.pageDrafts.length ? ["page text"] : [])],
      };
    }),
    more: Math.max(0, todo.length - limit),
    note: "Shopping titles are built from store data plus words you pass, never written by AI: Google wants AI titles in a separate field. Problems without hubCanDraft need a person in the store, Merchant Center or Google Ads.",
  };
}

export async function productsToImprove(c: Client, limit = 20) {
  const g = await loadGrowth(c.id);
  if (!g) throw new ToolError((await getLink(c.id, "merchant"))?.config.accountId ? `${c.name}'s products have not been checked yet. Use check_products, or press Check products in Ads → Shopping.` : `${c.name} has no Merchant Center linked (Client setup → Leads & listings).`);
  return view(c, g, limit);
}

export async function checkProductsTool(w: Who, a: { client: string }) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client);
  return plain(async () => view(c, await checkGrowth(c), 20));
}

export async function draftProductFixes(w: Who, a: { client: string; products: { url: string; add_words?: string }[] }) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client);
  const r = await plain(async () => draftGrowth(c, a.products.map((p) => ({ url: p.url, words: p.add_words })), await isConfigured.ai()));
  return { client: c.name, products: r.products, shoppingTitlesDrafted: r.shopping, pageFixesDrafted: r.seo, notes: r.notes, note: "Drafts only. See them with approvals_waiting; nothing is live until a person approves." };
}
