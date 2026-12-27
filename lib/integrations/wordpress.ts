import { attribution, isCod, trackingFrom, wooOutcome, type StoreOrderFacts } from "../store-profit-math";
import { jsonFetch } from "./http";
import { assertPublicUrl } from "../safe-fetch";

export type MissingMedia = { id: number; url: string; file: string; width: number; height: number; mime: string; missing: string[]; allMissing: boolean; title: string; alt: string; post: { id: number; title: string; url: string } | null; /** Published pages showing it (plugin 1.6+), up to 5, and how many in all. */ pages?: { id: number; title: string; url: string }[]; uses?: number };

export type WpCreds = { siteUrl: string; username: string; appPassword: string };

export const normalizeSite = (input: string) => {
  const u=new URL(/^https?:\/\//.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
  if(u.protocol!=="https:"||u.username||u.password||u.port||u.search||u.hash)throw new Error("Use an HTTPS WordPress address without credentials, a port or query parameters.");
  if(!u.hostname.includes(".")||/(^|\.)(localhost|local|internal)$/.test(u.hostname)||/^(?:\d+\.){3}\d+$/.test(u.hostname))throw new Error("Use the public WordPress hostname.");
  return u.toString().replace(/\/+$/, "");
};

/** WordPress REST API with an Application Password (Users → Profile → Application Passwords). */
export function wordpressClient(c: WpCreds) {
  const base = `${normalizeSite(c.siteUrl)}/wp-json`;
  const auth = `Basic ${Buffer.from(`${c.username}:${c.appPassword.replace(/\s+/g, "")}`).toString("base64")}`;
  // The hostname passed normalizeSite, but a public-looking name can still resolve to a private address: check what it resolves to before every request.
  const call = async <T>(path: string, init: RequestInit & { json?: unknown } = {}) => {
    await assertPublicUrl(`${base}${path}`);
    return jsonFetch<T>("wordpress", `${base}${path}`, { ...init, redirect: "error", signal: init.signal ?? AbortSignal.timeout(25000), headers: { Authorization: auth, ...init.headers } });
  };

  async function all<T>(path: string, signal?:AbortSignal, strict=false): Promise<T[]> {
    const out: T[] = [];
    for (let page = 1; page <= 50; page++) {
      const sep = path.includes("?") ? "&" : "?";
      const pageUrl = `${base}${path}${sep}per_page=100&page=${page}`;
      await assertPublicUrl(pageUrl);
      const res = await fetch(pageUrl, { headers: c.username&&c.appPassword?{ Authorization: auth }:{}, cache: "no-store", redirect: "error", signal: signal?AbortSignal.any([signal,AbortSignal.timeout(25000)]):AbortSignal.timeout(25000) });
      if (!res.ok) throw new Error(`[wordpress] ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const batch=(await res.json()) as T[];out.push(...batch);
      const total=res.headers.get("x-wp-totalpages");
      if(strict&&(!Array.isArray(batch)||total===null&&batch.length>=100))throw new Error('Article pagination metadata is missing.');
      const pages=Number(total ?? 1);
      if(!Number.isInteger(pages)||pages<0)throw new Error('Invalid pagination metadata.');
      if(page>=pages)break;
      if(page===50)throw new Error("This website has more than 5,000 records; sync stopped rather than saving a partial inventory.");
    }
    return out;
  }

  return {
    async publishedArticles() {
      type Post={id:number;link:string;title:{rendered:string};content:{rendered:string;protected?:boolean};date_gmt:string};
      const rows=await all<Post>('/wp/v2/posts?status=publish&orderby=id&order=asc&_fields=id,link,title,content,date_gmt',AbortSignal.timeout(60000),true);
      if(rows.some(p=>p.content.protected&&!p.content.rendered))throw new Error('A published article body is protected.');
      return rows.map(p=>({id:String(p.id),url:p.link,title:p.title.rendered,body:p.content.rendered,keywords:[] as string[],publishedAt:p.date_gmt?p.date_gmt+'Z':null}));
    },
    /**
     * Read-only security snapshot from the standard REST API (no plugin needed): published post/page ids, posts and pages
     * that are not published and changed in the last 30 days (so an open alert keeps their names), administrator accounts and installed plugins. Parts the login can't read
     * come back null. No names or emails are kept.
     */
    async securitySnapshot() {
      const since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 19);
      type Item = { id: number; link?: string; status?: string; slug?: string; title?: { raw?: string; rendered?: string } };
      const off = (kind: string) => (p: Item) => ({ key: `${kind}:${p.id}`, link: p.link ?? "", status: p.status ?? "", slug: p.slug ?? "", title: p.title?.raw ?? p.title?.rendered ?? "" });
      const opt = async <T>(f: () => Promise<T>) => f().catch(() => null);
      const [posts, pages, offPosts, offPages, admins, plugins] = await Promise.all([
        opt(() => all<Item>("/wp/v2/posts?status=publish&_fields=id")),
        opt(() => all<Item>("/wp/v2/pages?status=publish&_fields=id")),
        opt(() => all<Item>(`/wp/v2/posts?status=draft,pending,private,trash&context=edit&modified_after=${since}&_fields=id,link,status,slug,title`)),
        opt(() => all<Item>(`/wp/v2/pages?status=draft,pending,private,trash&context=edit&modified_after=${since}&_fields=id,link,status,slug,title`)),
        opt(() => all<{ id: number; registered_date?: string }>("/wp/v2/users?roles=administrator&context=edit&_fields=id,registered_date")),
        opt(() => call<{ plugin: string; status: string; version: string }[]>("/wp/v2/plugins?_fields=plugin,status,version")),
      ]);
      return {
        at: new Date().toISOString(),
        published: posts && pages ? [...posts.map((p) => `post:${p.id}`), ...pages.map((p) => `page:${p.id}`)] : null,
        leftPublished: offPosts && offPages ? [...offPosts.map(off("post")), ...offPages.map(off("page"))] : null,
        admins: admins ? admins.map((a) => ({ id: a.id, since: a.registered_date ?? null })) : null,
        plugins: plugins ? plugins.map((p) => ({ plugin: p.plugin, active: p.status === "active", version: p.version })) : null,
      };
    },
    /** DBS SEO Connector plugin status, or null when the plugin is not installed. */
    async dbsStatus() {
      try { return await call<{ plugin: string; version: string; engine: "yoast" | "rankmath" | "seopress" | "none"; admin: boolean; updates?: boolean; canUpdate?: boolean }>("/dbs-seo/v1/status"); }
      catch (e) { if (/\b404\b|rest_no_route/.test(e instanceof Error ? e.message : "")) return null; throw e; }
    },
    /** Writes one on-page field through the DBS SEO Connector plugin. Returns the value it replaced. */
    dbsApply(p: { url: string; field: string; value: string; target?: Record<string, string> }) {
      return call<{ before: string; object: Record<string, unknown>; engine: string }>("/dbs-seo/v1/apply", { method: "POST", json: { ...p, target: p.target ?? {} } });
    },
    /** Asks the plugin (1.4+) to update itself now through WordPress's background updater. */
    dbsUpdate() {
      return call<{ version: string; latest: string; updating: boolean; blocked: boolean }>("/dbs-seo/v1/update", { method: "POST", json: {} });
    },
    /** Images in the media library whose files are gone from the server (plugin 1.5+). */
    dbsMissingMedia(page = 1) {
      return call<{ items: MissingMedia[]; page: number; more: boolean }>(`/dbs-seo/v1/missing-media?page=${page}`);
    },
    /** Puts a replacement back under every missing file name of that image, at each old size (plugin 1.5+). */
    async dbsReplaceMedia(id: number, file: Blob, name: string) {
      const body = new FormData();
      body.set("id", String(id));
      body.set("file", file, name);
      return call<{ id: number; restored: string[]; errors: string[]; url: string }>("/dbs-seo/v1/replace-media", { method: "POST", body, signal: AbortSignal.timeout(90000) });
    },
    /** The page's type, builder and editable text blocks (plugin 1.3+). */
    dbsStructure(url: string) {
      return call<import("../onpage/blocks").PageStructure>(`/dbs-seo/v1/structure?url=${encodeURIComponent(url)}`);
    },
    /** Verifies the login can write posts. */
    async me() {
      return call<{ id: number; name: string; capabilities?: Record<string, boolean> }>("/wp/v2/users/me?context=edit");
    },

    /** Finds a media item by its image file name. Returns null when none or several match. */
    async mediaByFile(fileName: string) {
      const rows = await call<{ id: number; source_url: string; alt_text: string }[]>(`/wp/v2/media?search=${encodeURIComponent(fileName.replace(/\.[a-z0-9]+$/i, "").replace(/-\d+x\d+$/, ""))}&per_page=20&_fields=id,source_url,alt_text`);
      const base = fileName.replace(/-\d+x\d+(?=\.)/, "");
      const hit = rows.filter((r) => r.source_url.split("/").pop() === base);
      return hit.length === 1 ? hit[0] : null;
    },
    async setMediaAlt(id: number, alt: string) {
      return call<{ id: number; alt_text: string }>(`/wp/v2/media/${id}`, { method: "POST", json: { alt_text: alt } });
    },

    async hasWooCommerce() {
      try {
        await call("/wc/v3/system_status");
        return true;
      } catch {
        return false;
      }
    },

    /** Creates a post. Draft unless publish = true. */
    async createPost(p: { title: string; html: string; excerpt?: string; slug?: string; publish?: boolean }) {
      return call<{ id: number; link: string; status: string }>("/wp/v2/posts", {
        method: "POST",
        json: { title: p.title, content: p.html, excerpt: p.excerpt ?? "", ...(p.slug ? { slug: p.slug } : {}), status: p.publish ? "publish" : "draft" },
      });
    },

    /** Creates a page as a draft. It is never published from here. */
    async createPage(p: { title: string; html: string; slug?: string }) {
      return call<{ id: number; link: string; status: string }>("/wp/v2/pages", { method: "POST", json: { title: p.title, content: p.html, ...(p.slug ? { slug: p.slug } : {}), status: "draft" } });
    },

    /** Every WooCommerce order since a date with its outcome, items and campaign tags. Customer details are not requested; of the order's meta only marketing tags are kept. */
    async orderFacts(since: string): Promise<StoreOrderFacts[]> {
      type Item = { product_id: number; variation_id: number; name: string; quantity: number; total: string; total_tax?: string; cost_of_goods_sold?: { value?: number; total_value?: number } };
      const orders = await all<{ id: number; date_created: string; date_created_gmt: string; total: string; status: string; payment_method: string; payment_method_title: string; refunds?: { total: string }[]; meta_data?: { key: string; value: unknown }[]; line_items: Item[] }>(
        `/wc/v3/orders?status=any&orderby=date&order=asc&after=${since}T00:00:00&_fields=id,date_created,date_created_gmt,total,status,payment_method,payment_method_title,refunds,meta_data,line_items`,
      );
      return orders.flatMap((o) => {
        const total = Number(o.total) || 0, net = Math.max(0, total - (o.refunds ?? []).reduce((s, r) => s + Math.abs(Number(r.total) || 0), 0));
        const outcome = wooOutcome(o.status, total, net);
        if (!outcome) return [];
        return [{
          externalId: String(o.id), createdAt: new Date(`${o.date_created_gmt}Z`), day: o.date_created.slice(0, 10), payment: isCod([o.payment_method, o.payment_method_title]) ? "cod" as const : "prepaid" as const, outcome, total, net,
          ...attribution(trackingFrom((o.meta_data ?? []).filter((m) => typeof m.key === "string" && typeof m.value !== "object"))),
          items: o.line_items.filter((l) => l.quantity > 0).map((l) => ({ key: String(l.variation_id || l.product_id || `t:${l.name.slice(0, 120)}`), title: l.name.slice(0, 200), qty: l.quantity, sales: (Number(l.total) || 0) + (Number(l.total_tax) || 0), cost: (l.cost_of_goods_sold?.total_value ?? l.cost_of_goods_sold?.value ?? 0) / l.quantity || null })),
        }];
      });
    },

    /** WooCommerce paid orders per day (site's local date). */
    async dailyOrders(since: string, until: string) {
      const orders = await all<{ date_created: string; total: string; status: string; refunds?: { total: string }[] }>(
        `/wc/v3/orders?status=any&after=${since}T00:00:00&before=${until}T23:59:59&_fields=date_created,total,status,refunds`,
      );
      const days = new Map<string, { orders: number; revenue: number }>();
      for (const o of orders) {
        if(!["processing", "completed"].includes(o.status))continue;
        const day = o.date_created.slice(0, 10);
        const cur = days.get(day) ?? { orders: 0, revenue: 0 };
        cur.orders += 1;
        cur.revenue += Math.max(0,(Number(o.total)||0)-(o.refunds??[]).reduce((n,r)=>n+Math.abs(Number(r.total)||0),0));
        days.set(day, cur);
      }
      return [...days.entries()].map(([date, v]) => ({ date, ...v }));
    },
  };
}
