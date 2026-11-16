import { formatInTimeZone } from "date-fns-tz";
import { jsonFetch } from "./http";

const VERSION = () => process.env.SHOPIFY_API_VERSION || "2026-07";

export type ShopifyCreds = { shop: string; clientId?: string | null; secret: string };
type TokenCache = { token?: string; expiresAt?: number };

export const normalizeShop = (s: string) =>
  s.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");

/**
 * Two ways to authenticate:
 *  - Legacy custom app / existing token: secret is an Admin API token (shpat_…), no client ID.
 *  - Dev Dashboard app (2026+): client ID + client secret → client-credentials grant (24h token).
 */
async function accessToken(c: ShopifyCreds, cache: TokenCache): Promise<string> {
  if (!c.clientId) return c.secret;
  if (cache.token && cache.expiresAt && cache.expiresAt > Date.now() + 60_000) return cache.token;
  const res = await jsonFetch<{ access_token: string; expires_in?: number }>(
    "shopify-oauth",
    `https://${normalizeShop(c.shop)}/admin/oauth/access_token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: c.clientId, client_secret: c.secret }),
    },
  );
  cache.token = res.access_token;
  cache.expiresAt = Date.now() + (res.expires_in ?? 86_399) * 1000;
  return res.access_token;
}

export function shopifyClient(c: ShopifyCreds) {
  const cache: TokenCache = {};
  async function gql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
    const res = await jsonFetch<{ data?: T; errors?: { message: string }[] }>(
      "shopify",
      `https://${normalizeShop(c.shop)}/admin/api/${VERSION()}/graphql.json`,
      { method: "POST", headers: { "X-Shopify-Access-Token": await accessToken(c, cache) }, json: { query, variables } },
    );
    if (res.errors?.length) throw new Error(`[shopify] ${res.errors.map((e) => e.message).join("; ")}`);
    return res.data as T;
  }

  return {
    async shop() {
      const d = await gql<{ shop: { name: string; currencyCode: string; ianaTimezone: string; primaryDomain: { url: string } } }>(
        `{ shop { name currencyCode ianaTimezone primaryDomain { url } } }`,
      );
      return d.shop;
    },

    /** Orders per day in the shop's timezone. Excludes cancelled and test orders. */
    async dailyOrders(since: string, until: string, timezone: string) {
      const days = new Map<string, { orders: number; revenue: number }>();
      let after: string | null = null;
      const q = `created_at:>=${since} created_at:<=${until}T23:59:59 -status:cancelled test:false`;
      do {
        type Page = { orders: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: { createdAt: string; currentTotalPriceSet: { shopMoney: { amount: string } } }[] } };
        const d: Page = await gql<Page>(
          `query($q:String!,$after:String){ orders(first:250, after:$after, query:$q, sortKey:CREATED_AT){
             pageInfo{ hasNextPage endCursor } nodes{ createdAt currentTotalPriceSet{ shopMoney{ amount } } } } }`,
          { q, after },
        );
        for (const o of d.orders.nodes) {
          const day = formatInTimeZone(new Date(o.createdAt), timezone, "yyyy-MM-dd");
          const cur = days.get(day) ?? { orders: 0, revenue: 0 };
          cur.orders += 1;
          cur.revenue += Number(o.currentTotalPriceSet.shopMoney.amount) || 0;
          days.set(day, cur);
        }
        after = d.orders.pageInfo.hasNextPage ? d.orders.pageInfo.endCursor : null;
      } while (after);
      return [...days.entries()].map(([date, v]) => ({ date, ...v }));
    },

    async blogs() {
      const d = await gql<{ blogs: { nodes: { id: string; title: string }[] } }>(`{ blogs(first: 20) { nodes { id title } } }`);
      return d.blogs.nodes;
    },

    /** Creates a blog article. Unpublished (draft) unless publish = true. */
    async createArticle(a: { blogId: string; title: string; html: string; summary?: string; tags?: string[]; publish?: boolean }) {
      const d = await gql<{ articleCreate: { article: { id: string; handle: string } | null; userErrors: { message: string }[] } }>(
        `mutation($article: ArticleCreateInput!){ articleCreate(article:$article){ article{ id handle } userErrors{ message } } }`,
        { article: { blogId: a.blogId, title: a.title, body: a.html, summary: a.summary, tags: a.tags, isPublished: Boolean(a.publish), author: { name: "Marketing team" } } },
      );
      if (d.articleCreate.userErrors.length) throw new Error(d.articleCreate.userErrors.map((e) => e.message).join("; "));
      return d.articleCreate.article!;
    },
  };
}
