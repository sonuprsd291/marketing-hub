import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { jsonFetch } from "./http";
import { ageInDays, attribution, hostOf, isCod, shopifyOutcome, trackingFrom, type StoreOrderFacts } from "../store-profit-math";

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
    /** Admin API scopes granted to this token (or app). */
    async scopes() {
      const d = await gql<{ currentAppInstallation: { accessScopes: { handle: string }[] } }>(`{ currentAppInstallation { accessScopes { handle } } }`);
      return d.currentAppInstallation.accessScopes.map((s) => s.handle).sort();
    },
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

    /**
     * Every order since a date with its outcome, items and campaign tags, for the profit page. Customer details are never requested;
     * of the order's free-form fields only marketing tags are kept. Product cost and Shopify's own visit data need extra
     * access, so when the app lacks it they are left out instead of failing the sync.
     */
    async orderFacts(since: string, timezone: string, now = new Date()): Promise<{ orders: StoreOrderFacts[]; limited: boolean }> {
      type Money = { shopMoney: { amount: string } };
      type Node = {
        id: string; createdAt: string; cancelledAt: string | null; displayFinancialStatus: string | null; returnStatus: string; tags: string[]; paymentGatewayNames: string[];
        customAttributes: { key: string; value: string | null }[]; totalPriceSet: Money; currentTotalPriceSet: Money; totalRefundedSet: Money;
        fulfillments: { status: string; displayStatus: string | null }[];
        customerJourneySummary?: { lastVisit: { referrerUrl: string | null; utmParameters: { source: string | null; medium: string | null; campaign: string | null; content: string | null; term: string | null } | null } | null } | null;
        lineItems: { nodes: { title: string; variantTitle: string | null; quantity: number; currentQuantity: number; discountedTotalSet: Money; variant: { id: string; inventoryItem?: { unitCost: { amount: string } | null } | null } | null }[] };
      };
      type Page = { orders: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: Node[] } };
      const query = (full: boolean) => `query($q:String!,$after:String){ orders(first:40, after:$after, query:$q, sortKey:CREATED_AT){ pageInfo{ hasNextPage endCursor } nodes{
        id createdAt cancelledAt displayFinancialStatus returnStatus tags paymentGatewayNames customAttributes{ key value }
        totalPriceSet{ shopMoney{ amount } } currentTotalPriceSet{ shopMoney{ amount } } totalRefundedSet{ shopMoney{ amount } }
        fulfillments(first:5){ status displayStatus }
        ${full ? "customerJourneySummary{ lastVisit{ referrerUrl utmParameters{ source medium campaign content term } } }" : ""}
        lineItems(first:15){ nodes{ title variantTitle quantity currentQuantity discountedTotalSet(withCodeDiscounts:true){ shopMoney{ amount } } variant{ id ${full ? "inventoryItem{ unitCost{ amount } }" : ""} } } } } } }`;
      const q = `created_at:>='${fromZonedTime(`${since}T00:00:00`, timezone).toISOString()}' test:false`;
      const amount = (m: Money) => Number(m.shopMoney.amount) || 0;
      const out: StoreOrderFacts[] = [], cursors = new Set<string>();
      let after: string | null = null, full = true;
      for (;;) {
        let d: Page;
        try { d = await gql<Page>(query(full), { q, after }); }
        catch (e) { if (full && !after && /access denied|access scope|not approved|permission/i.test(e instanceof Error ? e.message : "")) { full = false; continue; } throw e; }
        for (const o of d.orders.nodes) {
          const createdAt = new Date(o.createdAt), total = amount(o.totalPriceSet), refunded = amount(o.totalRefundedSet), net = Math.max(0, Math.min(amount(o.currentTotalPriceSet), total - refunded));
          const cod = isCod(o.paymentGatewayNames) || (!o.paymentGatewayNames.length && o.tags.some((t) => /^cod$/i.test(t)));
          const outcome = shopifyOutcome({ cancelled: !!o.cancelledAt, financial: o.displayFinancialStatus ?? "", returnStatus: o.returnStatus, tags: o.tags, total, net, refunded, fulfillments: o.fulfillments, cod, ageDays: ageInDays(createdAt, now) });
          const visit = o.customerJourneySummary?.lastVisit;
          const at = attribution(trackingFrom(o.customAttributes, { ...(visit?.utmParameters ?? {}), referrerHost: hostOf(visit?.referrerUrl) }));
          const gone = outcome === "returned" || outcome === "cancelled";
          out.push({
            externalId: o.id.split("/").pop()!, createdAt, day: formatInTimeZone(createdAt, timezone, "yyyy-MM-dd"), payment: cod ? "cod" : "prepaid", outcome, total, net, ...at,
            items: o.lineItems.nodes.map((l) => {
              // A cancelled order has no current items left; what was ordered still says which product came back.
              const qty = gone ? l.quantity : l.currentQuantity, title = l.variantTitle ? `${l.title} · ${l.variantTitle}` : l.title;
              return { key: l.variant?.id.split("/").pop() ?? `t:${title.slice(0, 120)}`, title: title.slice(0, 200), qty, sales: l.quantity ? (amount(l.discountedTotalSet) * qty) / l.quantity : 0, cost: Number(l.variant?.inventoryItem?.unitCost?.amount) || null };
            }).filter((i) => i.qty > 0),
          });
        }
        if (!d.orders.pageInfo.hasNextPage) break;
        after = d.orders.pageInfo.endCursor;
        if (!after || cursors.has(after)) throw new Error("Shopify pagination was incomplete; no partial orders were saved.");
        cursors.add(after);
      }
      return { orders: out, limited: !full };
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
    /** Addresses of product images that have alt text saved, in up to 400 products. Throws only when nothing could be read. */
    async savedImageAlts(budgetMs = 40_000) {
      const out: string[] = [], until = Date.now() + budgetMs;
      let after: string | null = null;
      for (let i = 0; i < 40 && Date.now() < until; i++) {
        try {
          const d: { products: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: { media: { nodes: { alt: string | null; image?: { url: string } | null }[] } }[] } } = await gql(
            `query($after:String){ products(first:10, after:$after, query:"status:active"){ pageInfo{ hasNextPage endCursor } nodes{ media(first:25){ nodes{ alt ... on MediaImage{ image{ url } } } } } } }`, { after });
          for (const p of d.products.nodes) for (const m of p.media.nodes) if (m.alt?.trim() && m.image?.url) out.push(m.image.url);
          if (!d.products.pageInfo.hasNextPage) break;
          after = d.products.pageInfo.endCursor;
        } catch (e) { if (!i) throw e; break; }
      }
      return out;
    },
    /** Images of one product with their alt text. */
    async productImages(productId: string) {
      const d = await gql<{ product: { media: { nodes: { id: string; alt: string | null; image?: { url: string } | null }[] } } | null }>(
        `query($id:ID!){ product(id:$id){ media(first:100){ nodes{ id alt ... on MediaImage{ image{ url } } } } } }`, { id: productId });
      return (d.product?.media.nodes ?? []).filter((n) => n.image?.url).map((n) => ({ id: n.id, alt: n.alt ?? "", url: n.image!.url }));
    },
    async setMediaAlt(mediaId: string, alt: string) {
      const d = await gql<{ fileUpdate: { userErrors: { message: string }[] } }>(`mutation($f:[FileUpdateInput!]!){ fileUpdate(files:$f){ userErrors{ message } } }`, { f: [{ id: mediaId, alt }] });
      if (d.fileUpdate.userErrors.length) throw new Error(d.fileUpdate.userErrors.map((e) => e.message).join("; "));
    },
    async findRedirect(path: string) {
      const d = await gql<{ urlRedirects: { nodes: { id: string; path: string; target: string }[] } }>(`query($q:String!){ urlRedirects(first:5, query:$q){ nodes{ id path target } } }`, { q: `path:${JSON.stringify(path)}` });
      return d.urlRedirects.nodes.find((n) => n.path.toLowerCase() === path.toLowerCase()) ?? null;
    },
    async createRedirect(path: string, target: string) {
      const d = await gql<{ urlRedirectCreate: { urlRedirect: { id: string } | null; userErrors: { message: string }[] } }>(`mutation($r:UrlRedirectInput!){ urlRedirectCreate(urlRedirect:$r){ urlRedirect{ id } userErrors{ message } } }`, { r: { path, target } });
      if (d.urlRedirectCreate.userErrors.length || !d.urlRedirectCreate.urlRedirect) throw new Error(d.urlRedirectCreate.userErrors.map((e) => e.message).join("; ") || "Shopify did not create the redirect.");
      return d.urlRedirectCreate.urlRedirect.id;
    },
    async deleteRedirect(id: string) {
      const d = await gql<{ urlRedirectDelete: { userErrors: { message: string }[] } }>(`mutation($id:ID!){ urlRedirectDelete(id:$id){ userErrors{ message } } }`, { id });
      if (d.urlRedirectDelete.userErrors.length) throw new Error(d.urlRedirectDelete.userErrors.map((e) => e.message).join("; "));
    },
    /** Main text of a product, collection, page or blog article (HTML). */
    async getBody(id: string) {
      const d = await gql<{ node: { body?: string; descriptionHtml?: string } | null }>(
        `query($id:ID!){ node(id:$id){ ... on Product{ descriptionHtml } ... on Collection{ descriptionHtml } ... on Page{ body } ... on Article{ body } } }`, { id });
      return d.node?.body ?? d.node?.descriptionHtml ?? "";
    },
    async setBody(id: string, kind: string, html: string) {
      const errs = (x: { userErrors: { message: string }[] } | undefined) => { if (!x) throw new Error("Shopify did not accept the update."); if (x.userErrors.length) throw new Error(x.userErrors.map((e) => e.message).join("; ")); };
      if (kind === "products") errs((await gql<{ productUpdate: { userErrors: { message: string }[] } }>(`mutation($p:ProductUpdateInput!){ productUpdate(product:$p){ userErrors{ message } } }`, { p: { id, descriptionHtml: html } })).productUpdate);
      else if (kind === "collections") errs((await gql<{ collectionUpdate: { userErrors: { message: string }[] } }>(`mutation($i:CollectionInput!){ collectionUpdate(input:$i){ userErrors{ message } } }`, { i: { id, descriptionHtml: html } })).collectionUpdate);
      else if (kind === "pages") errs((await gql<{ pageUpdate: { userErrors: { message: string }[] } }>(`mutation($id:ID!,$p:PageUpdateInput!){ pageUpdate(id:$id,page:$p){ userErrors{ message } } }`, { id, p: { body: html } })).pageUpdate);
      else if (kind === "articles") errs((await gql<{ articleUpdate: { userErrors: { message: string }[] } }>(`mutation($id:ID!,$a:ArticleUpdateInput!){ articleUpdate(id:$id,article:$a){ userErrors{ message } } }`, { id, a: { body: html } })).articleUpdate);
      else throw new Error("This kind of Shopify page has no editable text.");
    },
    async blogs() {
      const d = await gql<{ blogs: { nodes: { id: string; title: string }[] } }>(`{ blogs(first: 20) { nodes { id title } } }`);
      return d.blogs.nodes;
    },

    /** Creates a page, hidden. It is never published from here. */
    async createPage(p: { title: string; html: string; slug?: string; seoTitle?: string; metaDescription?: string }) {
      const metafields = [p.seoTitle && { namespace: "global", key: "title_tag", type: "single_line_text_field", value: p.seoTitle }, p.metaDescription && { namespace: "global", key: "description_tag", type: "multi_line_text_field", value: p.metaDescription }].filter(Boolean);
      const d = await gql<{ pageCreate: { page: { id: string } | null; userErrors: { message: string }[] } }>(
        `mutation($page: PageCreateInput!){ pageCreate(page:$page){ page{ id } userErrors{ message } } }`,
        { page: { title: p.title, body: p.html, isPublished: false, ...(p.slug ? { handle: p.slug } : {}), ...(metafields.length ? { metafields } : {}) } });
      if (d.pageCreate.userErrors.length) throw new Error(d.pageCreate.userErrors.map((e) => e.message).join("; "));
      return d.pageCreate.page!;
    },

    /** Creates a blog article. Unpublished (draft) unless publish = true. */
    async createArticle(a: { blogId: string; title: string; html: string; summary?: string; tags?: string[]; publish?: boolean; seoTitle?: string; metaDescription?: string; slug?: string }) {
      // Shopify's search title and description for an article are the global title_tag / description_tag metafields.
      const metafields = [a.seoTitle && { namespace: "global", key: "title_tag", type: "single_line_text_field", value: a.seoTitle }, a.metaDescription && { namespace: "global", key: "description_tag", type: "multi_line_text_field", value: a.metaDescription }].filter(Boolean);
      const d = await gql<{ articleCreate: { article: { id: string; handle: string } | null; userErrors: { message: string }[] } }>(
        `mutation($article: ArticleCreateInput!){ articleCreate(article:$article){ article{ id handle } userErrors{ message } } }`,
        { article: { blogId: a.blogId, title: a.title, body: a.html, summary: a.summary, tags: a.tags, isPublished: Boolean(a.publish), author: { name: "Marketing team" }, ...(a.slug ? { handle: a.slug } : {}), ...(metafields.length ? { metafields } : {}) } },
      );
      if (d.articleCreate.userErrors.length) throw new Error(d.articleCreate.userErrors.map((e) => e.message).join("; "));
      return d.articleCreate.article!;
    },
  };
}
