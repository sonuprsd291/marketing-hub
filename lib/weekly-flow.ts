import "server-only";
import { eq } from "drizzle-orm";
import { db, ctrAutomations, editorialAutomations, type Client } from "./db";
import { getSetting } from "./settings";
import { parseAutopilot, autopilotKey } from "./seo-autopilot-policy";
import { getPaidAutopilot } from "./paid-autopilot";
import { getTrendSettings } from "./social-trends";
import { offers, offersAds } from "./client-services";
import { reportDue } from "./client-reporting";
import type { WeeklySwitches } from "./weekly-flow-policy";

/** Reads every weekly switch for one client from where each is saved. */
export async function weeklySwitches(c: Client): Promise<WeeklySwitches> {
  const [ap, paid, social, ctr, art] = await Promise.all([
    getSetting(autopilotKey(c.id)).then(parseAutopilot),
    getPaidAutopilot(c.id).catch(() => null),
    getTrendSettings(c.id).catch(() => null),
    db.select({ on: ctrAutomations.enabled }).from(ctrAutomations).where(eq(ctrAutomations.clientId, c.id)).limit(1),
    db.select({ on: editorialAutomations.enabled }).from(editorialAutomations).where(eq(editorialAutomations.clientId, c.id)).limit(1),
  ]);
  return {
    seo: offers(c, "seo"), paid: offersAds(c), social: offers(c, "social"), searchConsole: !!c.gscSiteUrl,
    reports: { weekly: reportDue(c, "weekly"), monthly: reportDue(c, "monthly"), recipients: !!c.reportEmails?.trim(), autoSend: c.autoSendReports },
    autopilot: { technical: ap.technical, refresh: ap.refresh, links: ap.links, products: ap.products, ideas: ap.ideas, gmb: ap.gmb },
    paidChecks: !!paid?.on, socialIdeas: !!social?.weekly, ctr: !!ctr[0]?.on, articles: !!art[0]?.on,
  };
}
