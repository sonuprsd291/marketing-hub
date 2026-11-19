import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { jsonFetch } from "./http";

const VERSION = () => process.env.SHOPIFY_API_VERSION || "2026-07";

export type ShopifyCreds = { shop: string; clientId?: string | null; secret: string };
type TokenCache = { token?: string; expiresAt?: number };

export const normalizeShop = (input: string) => {
  const shop=input.trim().toLowerCase().replace(/^https:\/\//, "").replace(/\/+$/, "");
  if(!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop))throw new Error("Use the store's permanent brand.myshopify.com hostname.");
  return shop;
};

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
      redirect: "error",
      signal: AbortSignal.timeout(25000),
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
  async function gql<T>(query: string, variables: Record<string, unknown> = {}, signal?:AbortSignal): Promise<T> {
    const res = await jsonFetch<{ data?: T; errors?: { message: string }[] }>(
      "shopify",
      `https://${normalizeShop(c.shop)}/admin/api/${VERSION()}/graphql.json`,
      { method: "POST", redirect: "error", signal: signal?AbortSignal.any([signal,AbortSignal.timeout(25000)]):AbortSignal.timeout(25000), headers: { "X-Shopify-Access-Token": await accessToken(c, cache) }, json: { query, variables } },
    );
    if (res.errors?.length) throw new Error(`[shopify] ${res.errors.map((e) => e.message).join("; ")}`);
    if (!res.data) throw new Error("Shopify returned no API data.");
    return res.data;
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
      const nextDay = new Date(new Date(`${until}T00:00:00Z`).getTime() + 86400000).toISOString().slice(0, 10);
      const start = fromZonedTime(`${since}T00:00:00`, timezone).toISOString();
      const end = fromZonedTime(`${nextDay}T00:00:00`, timezone).toISOString();
      const q = `created_at:>='${start}' created_at:<'${end}' -status:cancelled test:false`;
      const cursors = new Set<string>();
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
        if (d.orders.pageInfo.hasNextPage && (!after || cursors.has(after))) throw new Error("Shopify pagination was incomplete; no partial order totals were saved.");
        if (after) cursors.add(after);
      } while (after);
      return [...days.entries()].map(([date, v]) => ({ date, ...v }));
    },

    async publishedArticles() {
      const all:{id:string;title:string;url:string;body:string;keywords:string[];publishedAt:string|null}[]=[];
      let after:string|null=null;const seen=new Set<string>();const signal=AbortSignal.timeout(60000);
      const shop=await gql<{shop:{primaryDomain:{url:string}}}>('{shop{primaryDomain{url}}}',{},signal);
      do {
        type Page={articles:{nodes:{id:string;title:string;body:string;handle:string;tags:string[];isPublished:boolean;publishedAt:string|null;blog:{handle:string}}[];pageInfo:{hasNextPage:boolean;endCursor:string|null}}};
        const d:Page=await gql<Page>(`query PublishedInventory($after:String){articles(first:100,after:$after){nodes{id title body handle tags isPublished publishedAt blog{handle}} pageInfo{hasNextPage endCursor}}}`,{after},signal);
        for(const a of d.articles.nodes)if(a.isPublished&&a.publishedAt&&new Date(a.publishedAt)<=new Date())all.push({id:a.id,title:a.title,body:a.body,keywords:a.tags,publishedAt:a.publishedAt,url:new URL(`/blogs/${encodeURIComponent(a.blog.handle)}/${encodeURIComponent(a.handle)}`,shop.shop.primaryDomain.url).toString()});
        if(!d.articles.pageInfo.hasNextPage)break;
        after=d.articles.pageInfo.endCursor;
        if(!after||seen.has(after)||seen.size>=49)throw new Error('Article pagination incomplete.');seen.add(after);
      }while(after);
      return all;
    },
    /** Finds the product, collection, page or blog article behind a storefront URL path. */
    async findSeoTarget(path: string) {
      const clean = path.replace(/[?#].*$/, "").replace(/\/+$/, "");
      const parts = clean.split("/").filter(Boolean);
      const handle = parts[parts.length - 1];
      if (!handle) return null;
      const kind = parts[0] === "products" ? "products" : parts[0] === "collections" && parts.length === 2 ? "collections" : parts[0] === "pages" ? "pages" : parts[0] === "blogs" ? "articles" : null;
      if (!kind) return null;
      const d = await gql<Record<string, { nodes: { id: string; title: string }[] }>>(
        `query($q:String!){ ${kind}(first:1, query:$q){ nodes{ id title } } }`,
        { q: `handle:${JSON.stringify(handle)}` },
      );
      const node = d[kind]?.nodes?.[0];
      return node ? { id: node.id, title: node.title, kind } : null;
    },

    /** Reads the SEO title and description (global.title_tag / global.description_tag). */
    async getSeo(id: string) {
      const d = await gql<{ node: { t: { value: string } | null; d: { value: string } | null } | null }>(
        `query($id:ID!){ node(id:$id){ ... on Product{ t:metafield(namespace:"global",key:"title_tag"){value} d:metafield(namespace:"global",key:"description_tag"){value} } ... on Collection{ t:metafield(namespace:"global",key:"title_tag"){value} d:metafield(namespace:"global",key:"description_tag"){value} } ... on Page{ t:metafield(namespace:"global",key:"title_tag"){value} d:metafield(namespace:"global",key:"description_tag"){value} } ... on Article{ t:metafield(namespace:"global",key:"title_tag"){value} d:metafield(namespace:"global",key:"description_tag"){value} } } }`,
        { id },
      );
      return { title: d.node?.t?.value ?? "", description: d.node?.d?.value ?? "" };
    },

    /** Writes the SEO title and description. An empty value clears the override. */
    async setSeo(id: string, v: { title: string; description: string }) {
      const d = await gql<{ metafieldsSet: { userErrors: { message: string }[] } }>(
        `mutation($m:[MetafieldsSetInput!]!){ metafieldsSet(metafields:$m){ userErrors{ message } } }`,
        { m: [
          { ownerId: id, namespace: "global", key: "title_tag", type: "single_line_text_field", value: v.title },
          { ownerId: id, namespace: "global", key: "description_tag", type: "single_line_text_field", value: v.description },
        ] },
      );
      if (d.metafieldsSet.userErrors.length) throw new Error(d.metafieldsSet.userErrors.map((e) => e.message).join("; "));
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
