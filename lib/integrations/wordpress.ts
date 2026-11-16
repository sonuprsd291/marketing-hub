import { jsonFetch } from "./http";

export type WpCreds = { siteUrl: string; username: string; appPassword: string };

export const normalizeSite = (s: string) => {
  const u = s.trim().replace(/\/+$/, "");
  return /^https?:\/\//.test(u) ? u : `https://${u}`;
};

/** WordPress REST API with an Application Password (Users → Profile → Application Passwords). */
export function wordpressClient(c: WpCreds) {
  const base = `${normalizeSite(c.siteUrl)}/wp-json`;
  const auth = `Basic ${Buffer.from(`${c.username}:${c.appPassword.replace(/\s+/g, "")}`).toString("base64")}`;
  const call = <T>(path: string, init: RequestInit & { json?: unknown } = {}) =>
    jsonFetch<T>("wordpress", `${base}${path}`, { ...init, headers: { Authorization: auth, ...init.headers } });

  async function all<T>(path: string): Promise<T[]> {
    const out: T[] = [];
    for (let page = 1; page <= 50; page++) {
      const sep = path.includes("?") ? "&" : "?";
      const res = await fetch(`${base}${path}${sep}per_page=100&page=${page}`, { headers: { Authorization: auth }, cache: "no-store" });
      if (!res.ok) throw new Error(`[wordpress] ${res.status}: ${(await res.text()).slice(0, 200)}`);
      out.push(...((await res.json()) as T[]));
      if (page >= Number(res.headers.get("x-wp-totalpages") ?? 1)) break;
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
      const orders = await all<{ date_created: string; total: string }>(
        `/wc/v3/orders?status=processing,completed&after=${since}T00:00:00&before=${until}T23:59:59&_fields=date_created,total`,
      );
      const days = new Map<string, { orders: number; revenue: number }>();
      for (const o of orders) {
        const day = o.date_created.slice(0, 10);
        const cur = days.get(day) ?? { orders: 0, revenue: 0 };
        cur.orders += 1;
        cur.revenue += Number(o.total) || 0;
        days.set(day, cur);
      }
      return [...days.entries()].map(([date, v]) => ({ date, ...v }));
    },
  };
}
