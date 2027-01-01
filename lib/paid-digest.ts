import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, clients, contentIdeas } from "./db";
import { sendEmail } from "./email";
import { emailWanted } from "./notify-settings";
import { sentFor } from "./metrics";
import { daysAgo } from "./dates";
import { money } from "./format";
import { isEcommerce } from "./client-reporting";
import { channelGap, known } from "./report-data-rules";
import { getSetting, SETTING_KEYS, isConfigured, agencyName } from "./settings";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** In brackets after a number. `gap`: why the two weeks can't be compared. A real 0 the week before has no percentage. */
const change = (a: number, b: number, gap: string) => gap || (b > 0 ? `${a >= b ? "+" : ""}${(((a - b) / b) * 100).toFixed(0)}%` : "0 the week before");

/** Weekly paid email: spend, results and cost per result per client, plus items waiting for approval. */
export async function emailPaidDigest(): Promise<boolean> {
  const to = (await getSetting(SETTING_KEYS.alertEmail)) || process.env.ALERT_EMAIL;
  if (!to || !(await isConfigured.smtp()) || !(await emailWanted("paid"))) return false;
  const cur = { start: daysAgo(7), end: daysAgo(1) }, prev = { start: daysAgo(14), end: daysAgo(8) };
  const list = await db.select().from(clients).where(eq(clients.active, true));
  const sections: string[] = [];
  for (const c of list) {
    const sources = [c.metaAdAccountId && "meta", c.googleAdsCustomerId && "google_ads"].filter(Boolean) as ("meta" | "google_ads")[];
    if (!sources.length) continue;
    const { cur: a, prev: b, each } = await sentFor(c, sources, cur, prev);
    const results = (t: typeof a) => (isEcommerce(c) ? t.purchases : t.leads);
    const m = (v: number) => money(v, c.currency);
    const waiting = (await db.select({ id: contentIdeas.id, data: contentIdeas.data }).from(contentIdeas).where(and(eq(contentIdeas.clientId, c.id), inArray(contentIdeas.type, ["channel_opportunity", "channel_task"]), eq(contentIdeas.status, "new")))).filter((r) => (r.data as { channel?: string }).channel === "paid").length;
    const has = known({ cur: a, prev: b }), word = isEcommerce(c) ? "Purchases" : "Leads";
    if (!has.now) { sections.push(`<h3 style="margin:16px 0 4px">${esc(c.name)}</h3><p style="margin:0">No ad data this week. Check the connection.${has.before ? ` The week before: spend ${m(b.spend)}, ${word.toLowerCase()} ${results(b).toFixed(0)}.` : ""}</p>`); continue; }
    // With data from only one of the two platforms in a week, the sum would seem to rise or fall.
    const odd = channelGap(each), gap = !has.before ? "no prior data" : !odd ? "" : odd.missing === "now" ? `no data for ${odd.channel.name} this week` : `no prior data for ${odd.channel.name}`;
    const cpr = (t: typeof a) => (results(t) > 0 ? m(t.spend / results(t)) : "n/a");
    sections.push(`<h3 style="margin:16px 0 4px">${esc(c.name)}</h3><ul style="margin:0;padding-left:18px">`
      + `<li>Spend ${m(a.spend)} (${change(a.spend, b.spend, gap)})</li>`
      + `<li>${word}: ${results(a).toFixed(0)} (${change(results(a), results(b), gap)})</li>`
      + `<li>Cost per result ${cpr(a)}${gap ? "" : ` (before ${cpr(b)})`}</li>`
      + `<li>${waiting} paid idea${waiting === 1 ? "" : "s"} waiting for approval</li></ul>`);
  }
  if (!sections.length) return false;
  const base = process.env.APP_URL || "";
  await sendEmail({ to, subject: "Paid media weekly digest", html: `<div style="font-family:Arial,sans-serif"><h2>${esc(await agencyName())} — paid media this week</h2>${sections.join("")}${base ? `<p><a href="${base}/ads/opportunities">Open the Paid inbox</a></p>` : ""}</div>` });
  return true;
}
