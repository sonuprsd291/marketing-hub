import "server-only";
import { gget } from "./google";
import { getGoogleConfig } from "../google-config";
import { ApiError } from "./http";
import { explainMerchantError, isNotRegistered, isAlreadyRegistered } from "../merchant-registration-rules";

/** Turns Google's "project not registered" error into the plain step to take; other errors pass through. */
const explain = (e: unknown) => (e instanceof Error && isNotRegistered(e.message) ? new Error(explainMerchantError(e.message)) : e);

/*
 * Google Merchant Center through the Merchant API v1 (scope "content"), with the agency's Google sign-in.
 * The Cloud project must be registered once per Merchant Center account (registerGcp); search() does that
 * automatically the first time Google asks for it.
 */
const BASE = "https://merchantapi.googleapis.com";

export type MerchantAccount = { id: string; name: string };
export async function merchantListAccounts(): Promise<MerchantAccount[]> {
  const out: MerchantAccount[] = [];
  let page = "";
  try {
    do {
      const r = await gget<{ accounts?: { accountId?: string; name: string; accountName?: string }[]; nextPageToken?: string }>("merchant", `${BASE}/accounts/v1/accounts?pageSize=250${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`);
      for (const a of r.accounts ?? []) out.push({ id: a.accountId ?? a.name.replace(/^accounts\//, ""), name: a.accountName ?? a.name });
      page = r.nextPageToken ?? "";
    } while (page);
  } catch (e) { throw explain(e); }
  return out;
}

const needsRegistration = (e: unknown) => e instanceof ApiError && (e.status === 401 || e.status === 403) && /regist/i.test(e.message);

/**
 * Registers this Cloud project with the Merchant Center account (one-time, needs Admin access and a verified website).
 * Google adds `developerEmail` to that account as an API developer contact (defaults to the agency's Google login).
 */
export async function merchantRegister(accountId: string, developerEmail?: string) {
  if (!/^\d{4,20}$/.test(accountId)) throw new Error("Invalid Merchant Center account ID.");
  const email = developerEmail ?? (await getGoogleConfig()).accountEmail;
  try {
    await gget("merchant", `${BASE}/accounts/v1/accounts/${accountId}/developerRegistration:registerGcp`, { method: "POST", json: email ? { developerEmail: email } : {} });
  } catch (e) {
    // 409 "already registered": the project is registered with this account, which is what we wanted.
    if (e instanceof Error && isAlreadyRegistered(e instanceof ApiError ? e.status : undefined, e.message)) return;
    throw e;
  }
}

/** The Merchant Center account this Cloud project is registered with: null when not registered, undefined when Google couldn't say. */
export async function merchantRegisteredAccount(): Promise<string | null | undefined> {
  try {
    const r = await gget<{ name?: string }>("merchant", `${BASE}/accounts/v1/accounts:getAccountForGcpRegistration`);
    return r.name ? r.name.replace(/^accounts\//, "") : null;
  } catch (e) {
    if (isNotRegistered(e instanceof Error ? e.message : "") || (e instanceof ApiError && e.status === 404)) return null;
    return undefined;
  }
}

/*
 * Google rejects a product_view query unless it selects `id` (or a PRODUCTS_COUNT metric):
 * "query from table 'product_view' is expected to have any of ['product_view.id', PRODUCTS_COUNT] fields".
 */
export const PRODUCT_ACCESS_QUERY = "SELECT id, offer_id FROM product_view LIMIT 1";
export const PRODUCT_STATUS_QUERY = "SELECT id, offer_id, title, availability, price, aggregated_reporting_context_status, item_issues FROM product_view";

type Row = Record<string, Record<string, unknown>>;
/** Runs a Merchant Reports query; pages through every result. */
export async function merchantSearch(accountId: string, query: string, max = 5000): Promise<Row[]> {
  const run = async () => {
    const rows: Row[] = [];
    let page = "";
    do {
      const r = await gget<{ results?: Row[]; nextPageToken?: string }>("merchant", `${BASE}/reports/v1/accounts/${accountId}/reports:search`, { method: "POST", json: { query, pageSize: 1000, ...(page ? { pageToken: page } : {}) } });
      rows.push(...(r.results ?? []));
      page = r.nextPageToken ?? "";
    } while (page && rows.length < max);
    return rows;
  };
  try { return await run(); }
  catch (e) {
    if (!needsRegistration(e)) throw explain(e);
    try { await merchantRegister(accountId); } catch { throw explain(e); }
    return run().catch((again) => { throw explain(again); });
  }
}

/** Checks the agency login can read this account's products (registers the Cloud project the first time). */
export async function merchantCheckAccess(accountId: string) {
  await merchantSearch(accountId, PRODUCT_ACCESS_QUERY, 1);
}

const n = (v: unknown) => Number(v) || 0;
const micros = (p: unknown) => n((p as { amountMicros?: string } | undefined)?.amountMicros) / 1_000_000;
const ymd = (d: unknown) => { const x = d as { year: number; month: number; day: number }; return `${x.year}-${String(x.month).padStart(2, "0")}-${String(x.day).padStart(2, "0")}`; };

export async function merchantDailyResults(accountId: string, start: string, end: string) {
  const rows = await merchantSearch(accountId, `SELECT date, marketing_method, clicks, impressions, conversions, conversion_value FROM product_performance_view WHERE date BETWEEN '${start}' AND '${end}'`);
  const days = new Map<string, { date: string; clicks: number; impressions: number; adClicks: number; freeClicks: number; conversions: number; conversionValue: number }>();
  for (const { productPerformanceView: v } of rows) {
    if (!v?.date) continue;
    const d = ymd(v.date), cur = days.get(d) ?? { date: d, clicks: 0, impressions: 0, adClicks: 0, freeClicks: 0, conversions: 0, conversionValue: 0 };
    cur.clicks += n(v.clicks); cur.impressions += n(v.impressions); cur.conversions += n(v.conversions); cur.conversionValue += micros(v.conversionValue);
    if (v.marketingMethod === "ADS") cur.adClicks += n(v.clicks); else cur.freeClicks += n(v.clicks);
    days.set(d, cur);
  }
  return [...days.values()];
}

export type ProductStatus = { offerId: string; title: string | null; status: string | null; availability: string | null; price: number | null; issues: { code: string; attribute?: string; severity: string; resolution?: string }[] };
export async function merchantProductStatus(accountId: string): Promise<ProductStatus[]> {
  const rows = await merchantSearch(accountId, PRODUCT_STATUS_QUERY, 10000);
  return rows.map(({ productView: v }) => ({
    offerId: String(v?.offerId ?? ""), title: (v?.title as string) ?? null, status: (v?.aggregatedReportingContextStatus as string) ?? null,
    availability: (v?.availability as string) ?? null, price: v?.price ? micros(v.price) : null,
    issues: ((v?.itemIssues as { type?: { code?: string; canonicalAttribute?: string }; severity?: { aggregatedSeverity?: string }; resolution?: string }[]) ?? [])
      .map((i) => ({ code: i.type?.code ?? "unknown", attribute: i.type?.canonicalAttribute, severity: i.severity?.aggregatedSeverity ?? "UNKNOWN", resolution: i.resolution })),
  })).filter((p) => p.offerId);
}

export async function merchantProductClicks(accountId: string, start: string, end: string) {
  const rows = await merchantSearch(accountId, `SELECT offer_id, clicks, impressions FROM product_performance_view WHERE date BETWEEN '${start}' AND '${end}'`, 10000);
  const out = new Map<string, { clicks: number; impressions: number }>();
  for (const { productPerformanceView: v } of rows) {
    const id = String(v?.offerId ?? ""); if (!id) continue;
    const cur = out.get(id) ?? { clicks: 0, impressions: 0 };
    cur.clicks += n(v.clicks); cur.impressions += n(v.impressions); out.set(id, cur);
  }
  return out;
}
