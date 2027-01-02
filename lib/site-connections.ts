import "server-only";
import {checkArticle,assertArticleClear,type DuplicateReview} from "./editorial-duplicates";
import {editorialError} from "./editorial-policy";
import { articleSeo } from "./article-seo";
import { and, eq } from "drizzle-orm";
import { db, siteConnections, clients, type Client, type SiteConnection, type SiteProvider } from "./db";
import { seal, open, sealedWith } from "./secret-box";
import { keyFields } from "./site-health-rules";
import { shopifyClient, normalizeShop } from "./integrations/shopify";
import { wordpressClient, normalizeSite } from "./integrations/wordpress";
import { noClearAnswer } from "./integrations/http";
import { daysAgo, shift } from "./dates";
import { upsertDaily } from "./jobs/sync";

const PURPOSE = "site-connection";
export const SEO_SET = "The title and description for Google are set.";

export async function getConnections(clientId: string) {
  return db.select().from(siteConnections).where(eq(siteConnections.clientId, clientId));
}

export async function getConnection(clientId: string, provider: SiteProvider) {
  const [row] = await db
    .select()
    .from(siteConnections)
    .where(and(eq(siteConnections.clientId, clientId), eq(siteConnections.provider, provider)));
  return row ?? null;
}

/** Public view of a connection — never includes the secret (only whether it is sealed with the legacy key). */
export const publicView = (c: SiteConnection) => ({
  provider: c.provider,
  siteUrl: c.siteUrl,
  username: c.username,
  syncOrders: c.syncOrders,
  status: c.status,
  lastError: c.lastError,
  data: c.data as { name?: string; currency?: string; timezone?: string; woocommerce?: boolean; blogs?: { id: string; title: string }[]; lastSync?: string; scopes?: string[] | null; scopesCheckedAt?: string; dbsPlugin?: { version: string; engine: string; admin: boolean; updates?: boolean; canUpdate?: boolean; checkedAt: string } | null; keySetAt?: string | null; keySetBy?: string | null; healthCheckedAt?: string },
  /** "legacy" = still sealed with the AUTH_SECRET key; run scripts/reseal-credentials.mjs. */
  encryption: sealedWith(c.secret) === "v1" ? "legacy" as const : "separate key" as const,
  updatedAt: c.updatedAt,
});

export function shopifyFor(c: SiteConnection) {
  return shopifyClient({ shop: c.siteUrl, clientId: c.username, secret: open(PURPOSE, c.secret) });
}
export function wordpressFor(c: SiteConnection) {
  return wordpressClient({ siteUrl: c.siteUrl, username: c.username ?? "", appPassword: open(PURPOSE, c.secret) });
}

/**
 * Test credentials, then save. A blank secret keeps the stored one.
 * Throws with a readable message when the test fails (nothing is saved).
 */
export async function saveConnection(input: {
  clientId: string;
  provider: SiteProvider;
  siteUrl: string;
  username: string | null;
  secret: string | null;
  syncOrders: boolean;
  /** Who typed the key (shown with its age on the Website card). */
  setBy?: string | null;
}) {
  const existing = await getConnection(input.clientId, input.provider);
  const normalized = input.provider === "shopify" ? normalizeShop(input.siteUrl) : normalizeSite(input.siteUrl);
  if(existing && !input.secret && (existing.siteUrl !== normalized || existing.username !== input.username))throw new Error("Enter credentials again when changing the site or login. Saved credentials are only reused for the same destination.");
  const secret = input.secret ?? (existing ? open(PURPOSE, existing.secret) : null);
  if (!secret) throw new Error(input.provider === "shopify" ? "Enter the client secret or Admin API access token." : "Enter the application password.");

  let siteUrl: string;
  let data: Record<string, unknown>;
  if (input.provider === "shopify") {
    siteUrl = normalizeShop(input.siteUrl);
    if (!/\.myshopify\.com$/.test(siteUrl)) throw new Error("Use the store's myshopify.com address, e.g. brand.myshopify.com");
    const client = shopifyClient({ shop: siteUrl, clientId: input.username, secret });
    const shop = await client.shop();
    let blogs: { id: string; title: string }[] = [];
    try {
      blogs = await client.blogs();
    } catch {}
    const scopes = await client.scopes().catch(() => null);
    data = { name: shop.name, currency: shop.currencyCode, timezone: shop.ianaTimezone, domain: shop.primaryDomain.url, blogs, scopes, scopesCheckedAt: new Date().toISOString() };
  } else {
    siteUrl = normalizeSite(input.siteUrl);
    if (!input.username) throw new Error("Enter the WordPress username.");
    const wp = wordpressClient({ siteUrl, username: input.username, appPassword: secret });
    const me = await wp.me();
    const plugin = await wp.dbsStatus().catch(() => null);
    data = { name: me.name, woocommerce: await wp.hasWooCommerce(), dbsPlugin: plugin ? { version: plugin.version, engine: plugin.engine, admin: plugin.admin, checkedAt: new Date().toISOString() } : null };
  }

  const now = new Date();
  data = {...data, ...keyFields(Boolean(input.secret), existing?.data, input.setBy ?? null, now), healthCheckedAt: now.toISOString(), linkedAt: existing ? (existing.siteUrl === siteUrl ? existing.data.linkedAt ?? null : new Date().toISOString()) : new Date().toISOString(), ...(existing?.siteUrl === siteUrl && existing.data.lastSync ? {lastSync: existing.data.lastSync} : {})};
  const values = {
    clientId: input.clientId,
    provider: input.provider,
    siteUrl,
    username: input.username,
    secret: seal(PURPOSE, secret),
    syncOrders: input.syncOrders,
    status: "ok",
    lastError: null,
    data,
    updatedAt: new Date(),
  };
  await db
    .insert(siteConnections)
    .values(values)
    .onConflictDoUpdate({ target: [siteConnections.clientId, siteConnections.provider], set: values });
  return data;
}

export async function removeConnection(clientId: string, provider: SiteProvider) {
  await db.delete(siteConnections).where(and(eq(siteConnections.clientId, clientId), eq(siteConnections.provider, provider)));
}

/** Daily order counts + revenue into metrics_daily (source shopify | woocommerce). */
export async function syncStoreOrders(c: Client, source: "shopify" | "woocommerce"): Promise<string | null> {
  const conn = await getConnection(c.id, source === "shopify" ? "shopify" : "wordpress");
  if (!conn || !conn.syncOrders) return null;
  const data = publicView(conn).data;
  if (source === "woocommerce" && !data.woocommerce) return null;
  try {
    const rows =
      source === "shopify"
        ? await shopifyFor(conn).dailyOrders(daysAgo(60), daysAgo(1), data.timezone || "UTC")
        : await wordpressFor(conn).dailyOrders(daysAgo(60), daysAgo(1));
    const byDate = new Map(rows.map(row => [row.date, row]));
    const complete = [];
    for (let day = daysAgo(60); day <= daysAgo(1); day = shift(day, 1)) complete.push(byDate.get(day) ?? {date: day, orders: 0, revenue: 0});
    await upsertDaily(
      c.id,
      source,
      complete.map((r) => ({ date: r.date, purchases: r.orders, purchaseRevenue: r.revenue })),
    );
    await db
      .update(siteConnections)
      .set({ status: "ok", lastError: null, data: { ...data, lastSync: new Date().toISOString() } })
      .where(eq(siteConnections.id, conn.id));
    return `${rows.length} days with orders`;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await db.update(siteConnections).set({ status: "error", lastError: msg }).where(eq(siteConnections.id, conn.id));
    throw e;
  }
}

/** The website never said whether it made the article. It may be there, and sending it again could make a second one. */
export class Unconfirmed extends Error {
  name = "Unconfirmed";
  constructor() { super("The website did not confirm that it got this article. Look there for a draft before you send it again."); }
}
const confirmed = async <T extends { id?: unknown }>(work: Promise<T>): Promise<T> => {
  let made: T;
  try { made = await work; } catch (e) { throw noClearAnswer(e) ? new Unconfirmed() : e; }
  // A page instead of an answer, for example from a security plugin.
  if (!made?.id) throw new Unconfirmed();
  return made;
};

/** Send an article to the client's site as a draft (or live when publish = true). Throws `Unconfirmed` when nobody can know whether it arrived. */
export async function sendArticle(
  clientId: string,
  provider: SiteProvider,
  article: { title: string; html: string; summary?: string; tags?: string[]; publish?: boolean; blogId?: string; brief?:string; duplicateReview?:DuplicateReview; seoTitle?: string; metaDescription?: string; slug?: string },
): Promise<{ id: string; url: string; status: string; seo: string }> {
  const c=await db.query.clients.findFirst({where:eq(clients.id,clientId)});
  if(!c)throw new Error("Client not found.");
  const {review}=await checkArticle(c,{title:article.title,keywords:article.tags??[],brief:article.brief??"",article:article.html},article.duplicateReview);
  try{assertArticleClear(review);}catch(e){throw new Error(editorialError(e));}
  const conn = await getConnection(clientId, provider);
  if (!conn) throw new Error(`This client's ${provider === "shopify" ? "Shopify" : "WordPress"} website is not connected any more.`);
  const seo = articleSeo(article);
  if (provider === "wordpress") {
    const wp = wordpressFor(conn), site = normalizeSite(conn.siteUrl);
    const post = await confirmed(wp.createPost({ title: article.title, html: article.html, excerpt: seo.metaDescription, slug: seo.slug, publish: article.publish }));
    // SEO title and meta description go into the site's SEO plugin (Rank Math, Yoast…) through the DBS SEO Connector.
    // ?p=<id> finds the post even while it is a draft without a public address.
    let note = "";
    if (publicView(conn).data.dbsPlugin) {
      const failed: string[] = [];
      for (const [field, value] of [["title", seo.seoTitle], ["meta", seo.metaDescription]] as const) {
        await wp.dbsApply({ url: `${site}/?p=${post.id}`, field, value }).catch(() => failed.push(field === "title" ? "title" : "description"));
      }
      note = failed.length ? `The ${failed.join(" and the ")} for Google could not be set there. Add ${failed.length > 1 ? "them" : "it"} in the SEO box of the post.` : SEO_SET;
    } else note = "The title and description for Google are not set there. Add them in the SEO box of the post, or install the DBS SEO Connector plugin.";
    return { id: String(post.id), url: `${site}/wp-admin/post.php?post=${post.id}&action=edit`, status: post.status, seo: note };
  }
  const blogs = publicView(conn).data.blogs;
  const blog = article.blogId ? blogs?.find(b=>b.id===article.blogId) : blogs?.[0];
  if (!blog) throw new Error("This shop has no blog the Hub knows. Make one in Shopify under Online Store → Blog posts, then save the connection again.");
  const a = await confirmed(shopifyFor(conn).createArticle({ blogId: blog.id, ...article, summary: article.summary || seo.metaDescription, ...seo }));
  const numericId = a.id.split("/").pop();
  return { id: a.id, url: `https://${conn.siteUrl}/admin/articles/${numericId}`, status: article.publish ? "published" : "draft", seo: SEO_SET };
}

/** Re-reads the Shopify token's scopes and stores them on the connection. */
export async function refreshShopifyScopes(conn: SiteConnection) {
  const scopes = await shopifyFor(conn).scopes();
  await db.update(siteConnections).set({ data: { ...conn.data, scopes, scopesCheckedAt: new Date().toISOString() } }).where(eq(siteConnections.id, conn.id));
  return scopes;
}

/** Re-checks whether the DBS SEO Connector plugin is installed on a WordPress connection and stores the result. */
export async function refreshWpPlugin(conn: SiteConnection) {
  const status = await wordpressFor(conn).dbsStatus();
  const dbsPlugin = status ? { version: status.version, engine: status.engine, admin: status.admin, updates: Boolean(status.updates), canUpdate: Boolean(status.canUpdate), checkedAt: new Date().toISOString() } : null;
  await db.update(siteConnections).set({ data: { ...conn.data, dbsPlugin } }).where(eq(siteConnections.id, conn.id));
  return dbsPlugin;
}

/** Adds a page (not a blog post) to the client's site, unpublished. A person publishes it there. */
export async function sendPageDraft(clientId: string, page: { title: string; html: string; slug?: string; seoTitle: string; metaDescription: string }): Promise<{ provider: SiteProvider; id: string; url: string; seo: string }> {
  const conns = await getConnections(clientId), conn = conns.find((c) => c.provider === "wordpress") ?? conns.find((c) => c.provider === "shopify");
  if (!conn) throw new Error("Connect this client's WordPress or Shopify site first (Client setup), or copy the page and add it yourself.");
  if (conn.provider === "shopify") {
    const p = await shopifyFor(conn).createPage(page), id = p.id.split("/").pop()!;
    return { provider: "shopify", id, url: `https://${conn.siteUrl}/admin/pages/${id}`, seo: "" };
  }
  const wp = wordpressFor(conn), site = normalizeSite(conn.siteUrl), p = await wp.createPage(page);
  let seo = "Add the SEO title and meta description in the page's SEO box.";
  if (publicView(conn).data.dbsPlugin) {
    const done = await Promise.allSettled(([["title", page.seoTitle], ["meta", page.metaDescription]] as const).map(([field, value]) => wp.dbsApply({ url: `${site}/?page_id=${p.id}`, field, value })));
    if (done.every((d) => d.status === "fulfilled")) seo = "";
  }
  return { provider: "wordpress", id: String(p.id), url: `${site}/wp-admin/post.php?post=${p.id}&action=edit`, seo };
}
