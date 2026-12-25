import "server-only";
import { and, eq, gte } from "drizzle-orm";
import { db, clients, socialPosts } from "./db";
import { sendEmail } from "./email";
import { emailWanted } from "./notify-settings";
import { daysAgo } from "./dates";
import { getSetting, SETTING_KEYS, isConfigured, agencyName } from "./settings";
import { engagementScore, type PostOutcome } from "./social-outcomes";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
type R = { outcome3?: Record<string, PostOutcome> };
const score = (r: R) => Object.values(r.outcome3 ?? {}).reduce((a, o) => a + engagementScore(o), 0);

/** Weekly social email: what was published, best and weakest posts, and what is waiting for approval. */
export async function emailSocialDigest(): Promise<boolean> {
  const to = (await getSetting(SETTING_KEYS.alertEmail)) || process.env.ALERT_EMAIL;
  if (!to || !(await isConfigured.smtp()) || !(await emailWanted("social"))) return false;
  const since = new Date(`${daysAgo(7)}T00:00:00Z`);
  const list = await db.select().from(clients).where(eq(clients.active, true));
  const sections: string[] = [];
  for (const c of list) {
    if (!c.facebookPageId && !c.instagramAccountId) continue;
    const posts = await db.select().from(socialPosts).where(and(eq(socialPosts.clientId, c.id), gte(socialPosts.createdAt, new Date(since.getTime() - 14 * 86400000))));
    const published = posts.filter((p) => p.status === "published" && p.publishedAt && p.publishedAt >= since);
    const waiting = posts.filter((p) => p.status === "draft").length;
    const failed = posts.filter((p) => p.status === "failed").length;
    const scheduled = posts.filter((p) => p.status === "scheduled").length;
    const measured = posts.filter((p) => p.status === "published" && (p.results as R).outcome3).sort((a, b) => score(b.results as R) - score(a.results as R));
    const line = (p: (typeof posts)[number]) => `${esc(p.content.slice(0, 70))}… (score ${score(p.results as R)})`;
    sections.push(`<h3 style="margin:16px 0 4px">${esc(c.name)}</h3><ul style="margin:0;padding-left:18px">`
      + `<li>Published this week: ${published.length}</li><li>Scheduled: ${scheduled} · Waiting for approval: ${waiting}${failed ? ` · Failed: ${failed}` : ""}</li>`
      + (measured.length ? `<li>Best recent post: ${line(measured[0])}</li>${measured.length > 1 ? `<li>Weakest: ${line(measured[measured.length - 1])}</li>` : ""}` : `<li>No 3-day results yet</li>`)
      + `</ul>`);
  }
  if (!sections.length) return false;
  const base = process.env.APP_URL || "";
  await sendEmail({ to, subject: "Social media weekly digest", html: `<div style="font-family:Arial,sans-serif"><h2>${esc(await agencyName())} — social media this week</h2>${sections.join("")}${base ? `<p><a href="${base}/social/calendar">Open the content calendar</a></p>` : ""}</div>` });
  return true;
}
