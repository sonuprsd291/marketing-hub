import "server-only";
import { and, eq, gte, inArray, like, sql } from "drizzle-orm";
import { db, seoChanges, contentIdeas, alerts, editorialEntries, type Client } from "./db";
import { getSetting } from "./settings";
import { failMarkerKey, AUTOPILOT_TZ } from "./seo-autopilot-policy";
import { localDay, monday } from "./editorial-policy";
import { currentCycle } from "./tool-schedules";
import { rankTable } from "./rank-tracker";

export type JobLine = { job: string; label: string; href: string; status: string; tone: "green" | "amber" | "gray" | "red"; detail: string };

const SOURCE: Record<string, { label: string; href: string }> = {
  technical: { label: "Technical fixes", href: "/seo/technical" },
  ctr: { label: "Snippet rewrites", href: "/seo/ctr-rewriter" },
  refresh: { label: "Page refresh", href: "/seo/content-refresh" },
  internal_links: { label: "Internal links", href: "/seo/internal-links" },
  product_seo: { label: "Product pages", href: "/seo/products" },
};

/** What the autopilot and tools did for one client since Monday: drafted, approved, live, undone, plus ranking movement. */
export async function thisWeek(c: Pick<Client, "id">) {
  const week = monday(localDay(new Date(), AUTOPILOT_TZ));
  const cycle = await currentCycle("seo_autopilot");
  const since = new Date(`${week}T00:00:00+05:30`);
  const [changes, ideas, articles, undone, ranks, markers] = await Promise.all([
    db.select({ source: seoChanges.source, status: seoChanges.status, applied: seoChanges.applied }).from(seoChanges).where(and(eq(seoChanges.clientId, c.id), gte(seoChanges.createdAt, since))),
    db.select({ n: sql<number>`count(*)::int` }).from(contentIdeas).where(and(eq(contentIdeas.clientId, c.id), eq(contentIdeas.type, "channel_opportunity"), sql`${contentIdeas.data}->>'autopilotWeek' = ${cycle}`)),
    db.select({ status: editorialEntries.status }).from(editorialEntries).where(and(eq(editorialEntries.clientId, c.id), gte(editorialEntries.updatedAt, since), inArray(editorialEntries.status, ["review", "delivered", "scheduled"]))),
    db.select({ message: alerts.message }).from(alerts).where(and(eq(alerts.clientId, c.id), like(alerts.type, "auto_undo:%"), gte(alerts.createdAt, since))),
    rankTable(c.id).catch(() => []),
    Promise.all(["technical", "fixes", "refresh", "links", "products", "ideas", "gmb"].map(async (k) => [k, await getSetting(failMarkerKey(c.id, k, cycle))] as const)),
  ]);
  const marker = Object.fromEntries(markers);
  const lines: JobLine[] = [];
  for (const [source, meta] of Object.entries(SOURCE)) {
    const rows = changes.filter((r) => r.source === source);
    const job = source === "internal_links" ? "links" : source === "product_seo" ? "products" : source === "technical" ? "fixes" : source;
    const m = marker[job];
    if (!rows.length && !m) continue;
    const waiting = rows.filter((r) => r.status === "draft").length, held = rows.filter((r) => r.status === "approved" && r.applied.held).length;
    const live = rows.filter((r) => ["live", "verified", "queued"].includes(r.status)).length, manual = rows.filter((r) => r.status === "manual").length, failed = rows.filter((r) => r.status === "failed").length;
    const parts = [waiting && `${waiting} to approve`, held && `${held} ready to go live`, live && `${live} live`, manual && `${manual} manual`, failed && `${failed} failed`].filter(Boolean) as string[];
    const err = typeof m === "string" && m.startsWith("error");
    lines.push({ job, label: meta.label, href: meta.href, status: err ? "Error" : rows.length ? `${rows.length} change${rows.length === 1 ? "" : "s"}` : m === "nothing to do" ? "Nothing to do" : "Done", tone: err ? "red" : waiting || held ? "amber" : rows.length ? "green" : "gray", detail: err ? String(m).replace(/^error:\s*/, "") : parts.join(" · ") });
  }
  if (articles.length || marker.articles) lines.push({ job: "articles", label: "New article", href: "/seo/content?tab=articles", status: `${articles.length} article${articles.length === 1 ? "" : "s"}`, tone: articles.some((a) => a.status === "review") ? "amber" : "green", detail: [articles.filter((a) => a.status === "review").length && `${articles.filter((a) => a.status === "review").length} to approve`, articles.filter((a) => a.status === "delivered").length && `${articles.filter((a) => a.status === "delivered").length} on the website`].filter(Boolean).join(" · ") });
  if (ideas[0]?.n || marker.ideas) lines.push({ job: "ideas", label: "SEO ideas", href: "/seo/opportunities", status: `${ideas[0]?.n ?? 0} new`, tone: ideas[0]?.n ? "amber" : "gray", detail: ideas[0]?.n ? "Each tied to a page and a tool" : "Nothing new worth doing" });
  const up = ranks.filter((r) => (r.change ?? 0) >= 1), down = ranks.filter((r) => (r.change ?? 0) <= -1);
  if (ranks.length) lines.push({ job: "rankings", label: "Rankings", href: "/seo/rankings", status: `${up.length} up · ${down.length} down`, tone: down.length > up.length ? "amber" : "green", detail: [...up].sort((a, b) => (b.change ?? 0) - (a.change ?? 0)).slice(0, 2).map((r) => `“${r.keyword}” up ${r.change}`).concat([...down].sort((a, b) => (a.change ?? 0) - (b.change ?? 0)).slice(0, 1).map((r) => `“${r.keyword}” down ${Math.abs(r.change ?? 0)}`)).join(" · ") });
  return { week, lines, undone: undone.map((u) => u.message) };
}
