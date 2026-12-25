import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, clients, contentIdeas } from "./db";
import { sendEmail } from "./email";
import { emailWanted } from "./notify-settings";
import { getSetting, SETTING_KEYS, isConfigured, agencyName } from "./settings";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Weekly "what changed" email: what shipped, what moved, what needs approval. Sent to the alert address. */
export async function emailSeoDigest(): Promise<boolean> {
  const to = (await getSetting(SETTING_KEYS.alertEmail)) || process.env.ALERT_EMAIL;
  if (!to || !(await isConfigured.smtp()) || !(await emailWanted("seo"))) return false;
  const week = Date.now() - 7 * 86400000;
  const list = await db.select().from(clients).where(eq(clients.active, true));
  const sections: string[] = [];
  for (const c of list) {
    const rows = await db.select().from(contentIdeas).where(and(eq(contentIdeas.clientId, c.id), inArray(contentIdeas.type, ["ctr_fix", "refresh", "blog"])));
    const waiting = rows.filter((r) => r.status === "new").length;
    const shipped = rows.filter((r) => r.status === "done" && typeof r.data.doneAt === "string" && Date.parse(String(r.data.doneAt)) >= week);
    const moved = rows.flatMap((r) => {
      const o = (r.data as { outcome28?: { verdict: string; measuredAt: string }; outcome?: { verdict: string; measuredAt: string } });
      const m = o.outcome28 ?? o.outcome;
      return m && Date.parse(m.measuredAt) >= week ? [`${r.title}: ${m.verdict.replace("_", " ")}`] : [];
    });
    if (!waiting && !shipped.length && !moved.length) continue;
    sections.push(`<h3 style="margin:16px 0 4px">${esc(c.name)}</h3><ul style="margin:0;padding-left:18px">`
      + `<li>${waiting} item${waiting === 1 ? "" : "s"} waiting for your approval</li>`
      + (shipped.length ? `<li>Shipped: ${shipped.map((r) => esc(r.title)).join("; ")}</li>` : "")
      + (moved.length ? `<li>Measured results: ${moved.map(esc).join("; ")}</li>` : "")
      + `</ul>`);
  }
  if (!sections.length) return false;
  const base = process.env.APP_URL || "";
  await sendEmail({
    to,
    subject: "SEO weekly digest: what shipped, what moved, what needs you",
    html: `<div style="font-family:Arial,sans-serif"><h2>${esc(await agencyName())} — SEO this week</h2>${sections.join("")}${base ? `<p><a href="${base}/seo/opportunities">Open the SEO inbox</a></p>` : ""}</div>`,
  });
  return true;
}
