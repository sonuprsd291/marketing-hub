import "server-only";
import type { Client } from "./db";
import { gscQuery } from "./integrations/google";
import { daysAgo } from "./dates";
import { safeFetch } from "./safe-fetch";
import { getSetting, setSetting } from "./settings";
import { fetchSitemapUrls } from "./sitemap";
import { aiJson, brandContext } from "./ai";
import { proposeChange } from "./onpage/changes";
import type { SeoChange } from "./db";
import { productUrls, readProduct, productIssues, productPriority, type ProductRow } from "./product-seo-math";
import { samePage } from "./internal-links-math";

export type ProductAudit = { at: string; total: number; checked: number; rows: (ProductRow & { sentAt?: string })[] };
const key = (id: string) => `product_seo:${id}`;
export async function loadProductAudit(clientId: string): Promise<ProductAudit | null> {
  try { const v = JSON.parse((await getSetting(key(clientId))) ?? "null"); return v && Array.isArray(v.rows) ? v : null; } catch { return null; }
}
const saveAudit = (id: string, a: ProductAudit) => setSetting(key(id), JSON.stringify(a));

/** Reads up to `max` product pages (busiest in Google first) and lists what's wrong with each search listing. Changes nothing. */
export async function auditProducts(c: Client, max = 80): Promise<ProductAudit> {
  if (!c.website) throw new Error("Add the client's website first.");
  const urls = productUrls(await fetchSitemapUrls(c.website, c.sitemapUrl));
  if (!urls.length) throw new Error("No product pages found in the sitemap (looked for /products/… and /product/… addresses).");
  const range = { startDate: daysAgo(31), endDate: daysAgo(3) };
  // The page's own totals from Google; its searches only name the top ones (adding them up misses what Google hides).
  const [own, pq] = c.gscSiteUrl ? await Promise.all([gscQuery(c.gscSiteUrl, { ...range, dimensions: ["page"], rowLimit: 25000 }).catch(() => []), gscQuery(c.gscSiteUrl, { ...range, dimensions: ["page", "query"], rowLimit: 10000 }).catch(() => [])]) : [[], []];
  const stats = (u: string) => {
    const mine = own.filter((r) => samePage(r.keys[0], u)), impressions = mine.reduce((a, r) => a + r.impressions, 0);
    return { impressions, clicks: mine.reduce((a, r) => a + r.clicks, 0), position: impressions ? Math.round((mine.reduce((a, r) => a + r.position * r.impressions, 0) / impressions) * 10) / 10 : null, queries: pq.filter((r) => samePage(r.keys[0], u)).sort((a, b) => b.impressions - a.impressions).slice(0, 5).map((r) => r.keys[1]) };
  };
  const ordered = urls.map((u) => ({ u, s: stats(u) })).sort((a, b) => b.s.impressions - a.s.impressions).slice(0, max);
  const pages: (ReturnType<typeof readProduct> & { s: ReturnType<typeof stats> })[] = [];
  for (let i = 0; i < ordered.length; i += 5) {
    const got = await Promise.all(ordered.slice(i, i + 5).map(async ({ u, s }) => {
      try { const res = await safeFetch(u, { headers: { "user-agent": "DBS-MarketingHub-Products/1.0" }, signal: AbortSignal.timeout(15000) }); return res.ok ? { ...readProduct(u, (await res.text()).slice(0, 2_000_000)), s } : null; } catch { return null; }
    }));
    pages.push(...got.filter((x): x is NonNullable<typeof x> => x !== null));
  }
  const old = await loadProductAudit(c.id);
  const rows = pages.map((p) => ({ url: p.url, title: p.title, meta: p.meta, h1: p.h1, images: p.images, issues: productIssues(p, pages), ...p.s, sentAt: old?.rows.find((r) => r.url === p.url)?.sentAt })).sort((a, b) => productPriority(b) - productPriority(a));
  const audit = { at: new Date().toISOString(), total: urls.length, checked: rows.length, rows };
  await saveAudit(c.id, audit);
  return audit;
}

type AiOut = { products: { url: string; title: string; meta: string; alts?: { src: string; alt: string }[] }[] };

/** AI writes a new title, meta description and missing alt text for the chosen products; each becomes a change in To approve. */
export async function writeProductFixes(c: Client, urls: string[]) {
  const audit = await loadProductAudit(c.id);
  if (!audit) throw new Error("Check the products first.");
  const chosen = audit.rows.filter((r) => urls.includes(r.url)).slice(0, 15);
  if (!chosen.length) throw new Error("Tick at least one product.");
  const system = [
    "You write search listings for product pages. For each product return:",
    "- title: the SEO title, at most 60 characters, product name first, the most-searched phrase naturally included, then ' | ' and the brand if it fits. No ALL CAPS, no emoji, no prices.",
    "- meta: the meta description, 140–155 characters: what it is, the main benefit, one concrete detail from the page, and a soft call to action. No prices or offers unless they are in the current title or description.",
    "- alts: for each image listed without alt text, a short factual alt text (5–12 words) describing the product shown. Never start with 'image of'.",
    "Use only facts in the brand context and the product's current title, H1 and description. Never invent certifications, health claims, materials or numbers. Follow every compliance and 'avoid' rule in the brand context.",
    'Return JSON: {"products":[{"url":"...","title":"...","meta":"...","alts":[{"src":"...","alt":"..."}]}]}',
  ].join("\n");
  const user = [`Brand context:\n${brandContext(c)}`, "", "Products:", ...chosen.map((r) => JSON.stringify({ url: r.url, currentTitle: r.title, currentMeta: r.meta, h1: r.h1, searchQueries: r.queries, imagesWithoutAlt: r.images.filter((i) => !i.alt).slice(0, 4).map((i) => i.src) }))].join("\n");
  const out = await aiJson<AiOut>(system, user, 4000, { timeoutMs: 120000 });
  let made = 0;
  const failed: string[] = [], rowsOut: SeoChange[] = [];
  for (const r of chosen) {
    const p = out.products?.find((x) => samePage(x.url, r.url));
    if (!p) { failed.push(r.url); continue; }
    const why = `Product SEO: ${r.issues.join("; ") || "clearer search listing"}.${r.queries.length ? ` Searches for this page: ${r.queries.join(", ")}.` : ""}`;
    const tries: Promise<SeoChange>[] = [];
    const title = p.title?.trim().slice(0, 70), meta = p.meta?.trim().slice(0, 320);
    if (title && title !== r.title) tries.push(proposeChange({ clientId: c.id, url: r.url, field: "title", after: title, before: r.title, reason: why, source: "product_seo" }));
    if (meta && meta !== r.meta) tries.push(proposeChange({ clientId: c.id, url: r.url, field: "meta", after: meta, before: r.meta, reason: why, source: "product_seo" }));
    for (const a of p.alts ?? []) if (a.alt?.trim() && r.images.some((i) => i.src === a.src && !i.alt)) tries.push(proposeChange({ clientId: c.id, url: r.url, field: "alt", after: a.alt.trim().slice(0, 250), before: "", target: { src: a.src }, reason: `${why} Image had no alt text.`, source: "product_seo" }));
    const results = await Promise.allSettled(tries);
    for (const x of results) if (x.status === "fulfilled") { made++; rowsOut.push(x.value); }
    const row = audit.rows.find((x) => x.url === r.url);
    if (row) row.sentAt = new Date().toISOString();
  }
  await saveAudit(c.id, audit);
  return { made, products: chosen.length - failed.length, failed, rows: rowsOut };
}
