import "server-only";
import { eq } from "drizzle-orm";
import { db, ctrAutomations, editorialAutomations, type Client } from "./db";
import { getSetting } from "./settings";
import { parseAutopilot, autopilotKey } from "./seo-autopilot-policy";
import { getPaidAutopilot } from "./paid-autopilot";
import { platformOn } from "./paid-platforms";
import { getTrendSettings } from "./social-trends";
import { offers } from "./client-services";
import { reportDue } from "./client-reporting";
import type { WeeklySwitches } from "./weekly-flow-policy";
import { getSchedules } from "./tool-schedules";
import { capital, scheduleText, TOOLS } from "./tool-schedule-rules";

/** Reads every weekly switch for one client from where each is saved. */
export async function weeklySwitches(c: Client): Promise<WeeklySwitches> {
  const [ap, paid, social, ctr, art, plans] = await Promise.all([
    getSetting(autopilotKey(c.id)).then(parseAutopilot),
    getPaidAutopilot(c.id).catch(() => null),
    getTrendSettings(c.id).catch(() => null),
    db.select({ on: ctrAutomations.enabled }).from(ctrAutomations).where(eq(ctrAutomations.clientId, c.id)).limit(1),
    db.select({ on: editorialAutomations.enabled }).from(editorialAutomations).where(eq(editorialAutomations.clientId, c.id)).limit(1),
    getSchedules(),
  ]);
  const auto = plans.seo_autopilot.on; // off for the agency = nothing replaces the weekly SEO ideas
  return {
    when: Object.fromEntries(TOOLS.map((t) => [t.id, capital(scheduleText(t.id, plans[t.id]))])), stopped: TOOLS.filter((t) => !plans[t.id].on).map((t) => t.id),
    seo: offers(c, "seo"), social: offers(c, "social"), searchConsole: !!c.gscSiteUrl,
    reports: { weekly: reportDue(c, "weekly"), monthly: reportDue(c, "monthly"), recipients: !!c.reportEmails?.trim() },
    autopilot: { technical: auto && ap.technical, refresh: auto && ap.refresh, links: auto && ap.links, products: auto && ap.products, ideas: auto && ap.ideas, gmb: auto && ap.gmb },
    metaAds: offers(c, "meta_ads") ? !!paid && platformOn(paid, "meta") : null, googleAds: offers(c, "google_ads") ? !!paid && platformOn(paid, "google_ads") : null, socialIdeas: !!social?.weekly, ctr: !!ctr[0]?.on, articles: !!art[0]?.on,
  };
}
