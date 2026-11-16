import { jsonFetch } from "./http";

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
  const call = <T>(path: string, init: RequestInit & { json?: unknown } = {}) =>
    jsonFetch<T>("wordpress", `${base}${path}`, { ...init, redirect: "error", signal: AbortSignal.timeout(25000), headers: { Authorization: auth, ...init.headers } });

  async function all<T>(path: string): Promise<T[]> {
    const out: T[] = [];
    for (let page = 1; page <= 50; page++) {
      const sep = path.includes("?") ? "&" : "?";
      const res = await fetch(`${base}${path}${sep}per_page=100&page=${page}`, { headers: { Authorization: auth }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(25000) });
      if (!res.ok) throw new Error(`[wordpress] ${res.status}: ${(await res.text()).slice(0, 200)}`);
      out.push(...((await res.json()) as T[]));
      const pages=Number(res.headers.get("x-wp-totalpages") ?? 1);
      if(page>=pages)break;
      if(page===50)throw new Error("WooCommerce has more than 5,000 orders in this period; sync stopped rather than saving partial totals.");
    }
    return out;
  }

  return {
    /** Verifies the login can write posts. */
    async me() {
      return call<{ id: number; name: string; capabilities?: Record<string, boolean> }>("/wp/v2/users/me?context=edit");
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
    async createPost(p: { title: string; html: string; excerpt?: string; publish?: boolean }) {
      return call<{ id: number; link: string; status: string }>("/wp/v2/posts", {
        method: "POST",
        json: { title: p.title, content: p.html, excerpt: p.excerpt ?? "", status: p.publish ? "publish" : "draft" },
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
