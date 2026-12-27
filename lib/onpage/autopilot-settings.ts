import "server-only";
import { getLink } from "@/lib/client-integrations";
import { eq } from "drizzle-orm";
import { db, ctrAutomations, editorialAutomations, type Client } from "../db";
import { getAutopilot, saveAutopilot } from "../seo-autopilot";
import { cleanMode, AUTO_JOBS, type AutoJob, type JobMode } from "../seo-autopilot-policy";
import { getSetting } from "../settings";

/**
 * Everything SEO automation does for one client, in one place. By default all of it waits in To approve;
 * each website job can instead be approved automatically, or go live automatically (with auto-undo on a traffic drop).
 */
export type SeoAutopilot = { technical: boolean; ctr: boolean; ctrPages: number; refresh: boolean; articles: boolean; gmb: boolean; links: boolean; products: boolean; ideas: boolean; modes: Record<AutoJob, JobMode> };

export async function getSeoAutopilot(clientId: string): Promise<SeoAutopilot & { needs: { gmbProfile: boolean; gbpLinked: boolean } }> {
  const [base, ctr, ed, gmb, gbp] = await Promise.all([
    getAutopilot(clientId),
    db.query.ctrAutomations.findFirst({ where: eq(ctrAutomations.clientId, clientId) }),
    db.query.editorialAutomations.findFirst({ where: eq(editorialAutomations.clientId, clientId) }),
    getSetting(`gmb_profile:${clientId}`),
    getLink(clientId, "gbp").then((l) => !!l?.config.location, () => false),
  ]);
  return { technical: base.technical, refresh: base.refresh, gmb: base.gmb, links: base.links, products: base.products, ideas: base.ideas, modes: base.modes, ctr: Boolean(ctr?.enabled), ctrPages: ctr?.pagesPerRun ?? 2, articles: Boolean(ed?.enabled), needs: { gmbProfile: Boolean(gmb), gbpLinked: gbp } };
}

/** Saves the switches. Days and times keep their earlier values (Monday 09:00 India time by default). */
export async function saveSeoAutopilot(c: Client, v: SeoAutopilot) {
  if ((v.ctr || v.refresh) && !c.gscSiteUrl) throw new Error("Snippet rewrites and page refreshes need Search Console connected for this client.");
  const now = new Date();
  if (v.links && !c.gscSiteUrl) throw new Error("Internal links need Search Console connected for this client.");
  const modes = Object.fromEntries(AUTO_JOBS.map((j) => [j, cleanMode(v.modes[j])])) as Record<AutoJob, JobMode>;
  await saveAutopilot(c.id, { technical: v.technical, refresh: v.refresh, gmb: v.gmb, links: v.links, products: v.products, ideas: v.ideas, modes });
  const ctr = await db.query.ctrAutomations.findFirst({ where: eq(ctrAutomations.clientId, c.id) });
  const ctrCfg = { enabled: v.ctr, days: ctr?.days.length ? ctr.days : [1], time: ctr?.time ?? "09:00", timezone: ctr?.timezone ?? "Asia/Kolkata", pagesPerRun: Math.min(5, Math.max(1, v.ctrPages)), enabledAt: ctr?.enabled && v.ctr ? ctr.enabledAt : now, updatedAt: now };
  await db.insert(ctrAutomations).values({ clientId: c.id, ...ctrCfg }).onConflictDoUpdate({ target: ctrAutomations.clientId, set: ctrCfg });
  const ed = await db.query.editorialAutomations.findFirst({ where: eq(editorialAutomations.clientId, c.id) });
  const edCfg = { enabled: v.articles, days: ed?.days.length ? ed.days : [1], time: ed?.time ?? "09:00", timezone: ed?.timezone ?? "Asia/Kolkata", deliver: modes.articles.approve, provider: ed?.provider ?? null, blogId: ed?.blogId ?? null, focus: ed?.focus ?? "", enabledAt: ed?.enabled && v.articles ? ed.enabledAt : now, updatedAt: now };
  await db.insert(editorialAutomations).values({ clientId: c.id, ...edCfg }).onConflictDoUpdate({ target: editorialAutomations.clientId, set: edCfg });
}
