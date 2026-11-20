import "server-only";
import { and, eq, gte, sql } from "drizzle-orm";
import { db, clients, contentIdeas, editorialEntries, type Client } from "./db";
import { getSetting, setSetting, SETTING_KEYS, isConfigured, agencyName } from "./settings";
import { localDay, monday, shiftDay, editorialError } from "./editorial-policy";
import { refreshCandidates } from "./refresh-candidates";
import { buildRefreshDraft, buildGmbDraft } from "./content-drafts";
import { sendEmail } from "./email";
import { AUTOPILOT_TZ, autopilotKey, autopilotReady, parseAutopilot, failMarkerKey, digestMarkerKey, GMB_WEEKLY_BRIEF, approvalKind, APPROVAL_LABEL, type AutopilotConfig, type ApprovalKind } from "./seo-autopilot-policy";

export async function getAutopilot(clientId: string): Promise<AutopilotConfig> { return parseAutopilot(await getSetting(autopilotKey(clientId))); }
export async function saveAutopilot(clientId: string, config: AutopilotConfig) { await setSetting(autopilotKey(clientId), JSON.stringify(config)); }

export type ApprovalItem = { id: string; source: "idea" | "article"; clientId: string; clientName: string; kind: ApprovalKind; title: string; createdAt: Date; automated: boolean };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Everything the automations have finished and are waiting on a person to approve. Nothing here is live on a website. */
export async function pendingApprovals(clientId?: string): Promise<ApprovalItem[]> {
  const [ideas, articles, list] = await Promise.all([
    db.select().from(contentIdeas).where(and(eq(contentIdeas.status, "new"), sql`${contentIdeas.data}->>'automation' = 'true'`, ...(clientId ? [eq(contentIdeas.clientId, clientId)] : []))),
    db.select().from(editorialEntries).where(and(eq(editorialEntries.status, "review"), ...(clientId ? [eq(editorialEntries.clientId, clientId)] : []))),
    db.select().from(clients).where(eq(clients.active, true)),
  ]);
  const name = new Map(list.map((c) => [c.id, c.name]));
  const out: ApprovalItem[] = [];
  for (const i of ideas) { const kind = approvalKind(i); if (kind && name.has(i.clientId)) out.push({ id: i.id, source: "idea", clientId: i.clientId, clientName: name.get(i.clientId)!, kind, title: i.title, createdAt: i.createdAt, automated: true }); }
  for (const a of articles) if (name.has(a.clientId) && a.article?.trim()) out.push({ id: a.id, source: "article", clientId: a.clientId, clientName: name.get(a.clientId)!, kind: "article", title: a.title, createdAt: a.updatedAt, automated: (a.data as Record<string, unknown>)?.source === "automation" || Boolean((a.data as Record<string, unknown>)?.occurrence) || Boolean(a.occurrence) });
  return out.sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime());
}

async function hourIn(now: Date) { return Number(new Intl.DateTimeFormat("en-GB", { timeZone: AUTOPILOT_TZ, hour: "2-digit", hour12: false }).format(now)) % 24; }

async function refreshWeekly(c: Client, day: string, week: string) {
  const end = shiftDay(day, -3), start = shiftDay(end, -27);
  const current = { start, end }, previous = { start: shiftDay(start, -28), end: shiftDay(start, -1) };
  const since = new Date(Date.now() - 60 * 86400000);
  const recent = await db.select({ data: contentIdeas.data }).from(contentIdeas).where(and(eq(contentIdeas.clientId, c.id), eq(contentIdeas.type, "refresh"), gte(contentIdeas.createdAt, since)));
  const skip = new Set(recent.map((r) => String(r.data.sourceUrl ?? "")));
  const { items, error } = await refreshCandidates(c, current, previous, 12);
  if (error && !items.length) throw new Error(error);
  const item = items.find((i) => !skip.has(i.page));
  if (!item) return false;
  await buildRefreshDraft(c, current, item, { automation: true, autopilotWeek: week, autopilotKind: "refresh" });
  return true;
}

/**
 * One draft per tick keeps each worker run short. Drafts only: nothing is sent to a website or Google.
 * Each client gets at most one refresh and one Google Business draft per week.
 */
export async function runSeoAutopilot(now = new Date()) {
  const day = localDay(now, AUTOPILOT_TZ), week = monday(day);
  if (!autopilotReady(day, week, await hourIn(now))) return { generated: 0, errors: [] as string[] };
  const list = await db.select().from(clients).where(eq(clients.active, true));
  const todo: { c: Client; kind: "refresh" | "gmb" }[] = [];
  for (const c of list) {
    const cfg = await getAutopilot(c.id);
    for (const kind of ["refresh", "gmb"] as const) if (cfg[kind] && !(await getSetting(failMarkerKey(c.id, kind, week)))) todo.push({ c, kind });
  }
  if (!todo.length) { await sendDigestOnce(week).catch(() => {}); return { generated: 0, errors: [] as string[] }; }
  const { c, kind } = todo[0];
  try {
    let made = false;
    if (kind === "refresh") made = c.gscSiteUrl ? await refreshWeekly(c, day, week) : false;
    else {
      if (!(await getSetting(`gmb_profile:${c.id}`))) made = false;
      else { await buildGmbDraft(c, { start: shiftDay(day, -27), end: day }, "post", GMB_WEEKLY_BRIEF, { automation: true, autopilotWeek: week, autopilotKind: "gmb" }); made = true; }
    }
    await setSetting(failMarkerKey(c.id, kind, week), made ? "done" : "nothing to do");
    return { generated: made ? 1 : 0, errors: [] as string[] };
  } catch (e) {
    await setSetting(failMarkerKey(c.id, kind, week), `error: ${editorialError(e).slice(0, 160)}`);
    return { generated: 0, errors: [`${c.name} ${kind}: ${editorialError(e).slice(0, 120)}`] };
  }
}

/** One email per week, once every client's weekly drafts are finished. */
export async function sendDigestOnce(week: string): Promise<boolean> {
  if (await getSetting(digestMarkerKey(week))) return false;
  const to = (await getSetting(SETTING_KEYS.alertEmail)) || process.env.ALERT_EMAIL;
  if (!to || !(await isConfigured.smtp())) return false;
  const items = await pendingApprovals();
  await setSetting(digestMarkerKey(week), "sent");
  if (!items.length) return false;
  const by = new Map<string, ApprovalItem[]>();
  for (const i of items) by.set(i.clientName, [...(by.get(i.clientName) ?? []), i]);
  const body = [...by].map(([n, rows]) => `<h3 style="margin:16px 0 4px">${esc(n)}</h3><ul style="margin:0;padding-left:18px">${rows.map((r) => `<li>${APPROVAL_LABEL[r.kind]}: ${esc(r.title.slice(0, 90))}</li>`).join("")}</ul>`).join("");
  const base = process.env.APP_URL || "";
  await sendEmail({ to, subject: `${items.length} SEO draft${items.length === 1 ? "" : "s"} ready for your approval`, html: `<div style="font-family:Arial,sans-serif"><h2>${esc(await agencyName())} — drafts ready for approval</h2><p>Nothing has been published. Review each draft and approve it to send it to the website as a draft.</p>${body}${base ? `<p><a href="${base}/approvals">Open the approvals queue</a></p>` : ""}</div>` });
  return true;
}
