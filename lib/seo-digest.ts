import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, clients, contentIdeas } from "./db";
import { changeHistory } from "./change-history";
import { STATE, weekOf, type Line } from "./change-history-rules";
import { sendEmail } from "./email";
import { emailWanted } from "./notify-settings";
import { pagePath } from "./page-workbench-rules";
import { SEO_PAGE } from "./seo-pages";
import { getSetting, SETTING_KEYS, isConfigured, agencyName } from "./settings";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** How many are named. The page has the rest. */
const NAMED = 8;
const some = (list: string[]) => `${list.slice(0, NAMED).map(esc).join("; ")}${list.length > NAMED ? `; and ${list.length - NAMED} more` : ""}`;
const nameOf = (l: Line) => `${l.what} of ${pagePath(l.page)}`;

/** The week in one e-mail, client by client: what needs somebody, what went live and what each change did to the clicks. Sent to the alert address. */
export async function emailSeoDigest(): Promise<boolean> {
  const to = (await getSetting(SETTING_KEYS.alertEmail)) || process.env.ALERT_EMAIL;
  if (!to || !(await isConfigured.smtp()) || !(await emailWanted("seo"))) return false;
  const since = Date.now() - 7 * 86400000, base = process.env.APP_URL || "", list = await db.select().from(clients).where(eq(clients.active, true));
  const [{ lines, drafts }, fresh] = await Promise.all([changeHistory(list), db.select({ id: contentIdeas.clientId, n: sql<number>`count(*)::int` }).from(contentIdeas).where(and(eq(contentIdeas.status, "new"), inArray(contentIdeas.type, ["ctr_fix", "refresh", "blog"]))).groupBy(contentIdeas.clientId)]);
  const ideas = new Map(fresh.map((r) => [r.id, r.n])), link = (path: string, text: string) => (base ? `<a href="${esc(base + path)}">${esc(text)}</a>` : esc(text));
  const sections = list.flatMap((c) => {
    const w = weekOf(lines.filter((l) => l.clientId === c.id), since), wait = drafts.get(c.id) ?? 0, look = ideas.get(c.id) ?? 0, states = [...new Set(w.needs.map((l) => l.state))];
    const items = [
      wait && link(`/inbox?tab=website&client=${c.id}`, `${wait} ${wait === 1 ? "change waits" : "changes wait"} for your approval`),
      w.needs.length && `${link(`/seo/changes?status=needs&client=${c.id}`, `${w.needs.length} approved ${w.needs.length === 1 ? "change needs" : "changes need"} you`)}: ${states.map((s) => `${STATE[s].label.toLowerCase()} (${w.needs.filter((l) => l.state === s).length})`).join(", ")}`,
      w.live.length && `Went live: ${some(w.live.map(nameOf))}`,
      w.results.length && `Results: ${some(w.results.map((l) => `${nameOf(l)}: ${l.result!.label.toLowerCase()}, ${l.result!.text}`))}`,
      look && link(`/seo/opportunities?client=${c.id}`, `${look} new ${look === 1 ? "idea" : "ideas"} in ${SEO_PAGE.opportunities}`),
    ].filter(Boolean);
    return items.length ? [`<h3 style="margin:16px 0 4px">${esc(c.name)}</h3><ul style="margin:0;padding-left:18px">${items.map((i) => `<li>${i}</li>`).join("")}</ul>`] : [];
  });
  if (!sections.length) return false;
  await sendEmail({
    to,
    subject: "SEO this week: what needs you, what went live, what it brought",
    html: `<div style="font-family:Arial,sans-serif"><h2>${esc(await agencyName())}: SEO this week</h2>${sections.join("")}${base ? `<p>${link("/seo/changes", `Open ${SEO_PAGE.changes}`)}</p>` : ""}</div>`,
  });
  return true;
}
