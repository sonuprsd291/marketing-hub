import "server-only";
import { writePosts } from "./gbp-items";
import { profilePlaces } from "./gbp-profile";
import { writtenDraft } from "./draft-rules";
import { offers } from "./client-services";
import { and, eq, gte, sql } from "drizzle-orm";
import { db, clients, contentIdeas, editorialEntries, seoChanges, type Client } from "./db";
import { FIELDS } from "./onpage/fields";
import { getSetting, setSetting, SETTING_KEYS, isConfigured, agencyName } from "./settings";
import { localDay, shiftDay, editorialError } from "./editorial-policy";
import { toolRunDue } from "./tool-schedules";
import { refreshCandidates } from "./refresh-candidates";
import { dismissedPages } from "./refresh-dismissed";
import { worthRefreshing } from "./refresh-list-rules";
import { buildRefreshDraft, buildGmbDraft } from "./content-drafts";
import { auditSite, auditGoogle, auditBing, inspectionPages } from "./tech-audit";
import { sendEmail } from "./email";
import { emailWanted } from "./notify-settings";
import { proposeRefresh } from "./onpage/proposals";
import { advanceChanges } from "./autopilot-advance";
import { queueNextFixes } from "./tech-fix-queue";
import { busyLinkPages, scanInternalLinks, sendLinks, isSent } from "./internal-links";
import { auditProducts, productView, writeProductFixes } from "./product-seo";
import { offered } from "./product-seo-math";
import { weeklySeoIdeas } from "./channel-plans";
import { aiFeatureOn } from "./ai-features";
import { AUTOPILOT_TZ, autopilotKey, parseAutopilot, failMarkerKey, digestMarkerKey, GMB_WEEKLY_BRIEF, approvalKind, APPROVAL_LABEL, type AutopilotConfig, type ApprovalKind } from "./seo-autopilot-policy";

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
  for (const i of ideas) { const kind = approvalKind(i); if (kind && name.has(i.clientId) && ((kind !== "refresh" && kind !== "article") || writtenDraft({ article: i.data.article, brief: i.brief, blocks: i.data.blocks }))) out.push({ id: i.id, source: "idea", clientId: i.clientId, clientName: name.get(i.clientId)!, kind, title: i.title, createdAt: i.createdAt, automated: kind !== "page" }); }
  for (const a of articles) if (name.has(a.clientId) && a.article?.trim()) out.push({ id: a.id, source: "article", clientId: a.clientId, clientName: name.get(a.clientId)!, kind: "article", title: a.title, createdAt: a.updatedAt, automated: (a.data as Record<string, unknown>)?.source === "automation" || Boolean((a.data as Record<string, unknown>)?.occurrence) || Boolean(a.occurrence) });
  return out.sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime());
}

/** Weekly scan of website, Google and Bing. Writes one summary for approval; approving it also resubmits sitemaps and fixed URLs. */
async function technicalWeekly(c: Client) {
  if (c.website) await auditSite(c).catch(() => {});
  if (c.gscSiteUrl) await auditGoogle(c, await inspectionPages(c)).catch(() => {});
  await auditBing(c).catch(() => {});
  return true;
}

/** After the weekly scan: the next small batch of one problem type goes into the fix queue, once the last batch is decided. */
async function technicalFixes(c: Client) {
  const n = await queueNextFixes(c.id);
  return { made: n.added, finished: true };
}

/** Weekly: rescan for internal-link opportunities and send the best 5 new ones (with a keyword map, only links the map backs; per the job's approve / go-live switches). */
async function linksWeekly(c: Client) {
  const scan = await scanInternalLinks(c), busy = await busyLinkPages(c.id);
  const fresh = scan.items.filter((i) => !isSent(scan, i) && !busy(i.source) && (i.by !== "google" || !scan.mapped)).slice(0, 5).map((i) => i.id);
  if (!fresh.length) return false;
  const r = await sendLinks(c, fresh);
  await advanceChanges(c, "links", r.rows);
  return r.rows.length > 0;
}

/** Weekly (Shopify / WooCommerce): reads the next products in turn and writes new texts for the 10 most seen ones that need them. What a person rejected lately isn't offered again. */
export async function productsWeekly(c: Client) {
  if (!["shopify", "woocommerce"].includes(c.websiteType ?? "")) return false;
  await auditProducts(c, { most: 40, seconds: 60 }); // a smaller batch keeps one worker run short
  const todo = offered((await productView(c))?.list ?? []).slice(0, 10).map((p) => p.row.url);
  if (!todo.length) return false;
  const r = await writeProductFixes(c, todo);
  await advanceChanges(c, "products", r.rows);
  return r.made > 0;
}

async function refreshWeekly(c: Client, day: string, week: string) {
  const end = shiftDay(day, -3), start = shiftDay(end, -27);
  const current = { start, end }, previous = { start: shiftDay(start, -28), end: shiftDay(start, -1) };
  const since = new Date(Date.now() - 60 * 86400000);
  const recent = await db.select({ data: contentIdeas.data }).from(contentIdeas).where(and(eq(contentIdeas.clientId, c.id), eq(contentIdeas.type, "refresh"), gte(contentIdeas.createdAt, since)));
  const skip = new Set(recent.map((r) => String(r.data.sourceUrl ?? "")));
  for (const p of await dismissedPages(c.id)) skip.add(p);
  const { items, error } = await refreshCandidates(c, current, previous, 12, skip);
  if (error && !items.length) throw new Error(error);
  // Only where new text can help: a page that needs a better title, or fell with the whole site, is left alone.
  const item = items.find(worthRefreshing);
  if (!item) return false;
  const idea = await buildRefreshDraft(c, current, item, { automation: true, autopilotWeek: week, autopilotKind: "refresh" });
  // Goes straight to Approvals as an update of the existing page; if that fails the draft stays in Content Refresh.
  const ch = await proposeRefresh(idea.id).catch(() => null);
  if (ch) await advanceChanges(c, "refresh", [ch]).catch(() => {});
  return true;
}

/**
 * One draft per tick keeps each worker run short. Drafts only: nothing is sent to a website or Google.
 * Each client gets at most one refresh and one Google Business draft per run. `week` is the run's scheduled day.
 */
export async function runSeoAutopilot(now = new Date()) {
  const day = localDay(now, AUTOPILOT_TZ), week = await toolRunDue("seo_autopilot", now);
  if (!week) return { generated: 0, errors: [] as string[] };
  const list = await db.select().from(clients).where(eq(clients.active, true));
  const todo: { c: Client; kind: Kind }[] = [];
  for (const c of list) {
    if (!offers(c, "seo")) continue; // SEO isn't a service for this client
    const cfg = await getAutopilot(c.id);
    for (const kind of ["technical", "fixes", "refresh", "links", "products", "ideas", "gmb"] as const) {
      const on = kind === "fixes" ? cfg.technical : cfg[kind];
      if (!on || (await getSetting(failMarkerKey(c.id, kind, week)))) continue;
      if (kind === "fixes" && !(await getSetting(failMarkerKey(c.id, "technical", week)))) continue; // scan first
      todo.push({ c, kind });
    }
  }
  if (!todo.length) { await sendDigestOnce(week).catch(() => {}); return { generated: 0, errors: [] as string[] }; }
  // One job per client at a time, up to 3 clients in parallel, so one slow client never holds up the rest.
  const picks: typeof todo = [];
  for (const t of todo) if (!picks.some((p) => p.c.id === t.c.id) && picks.length < 3) picks.push(t);
  const results = await Promise.all(picks.map(({ c, kind }) => runJob(c, kind, day, week)));
  return { generated: results.reduce((n, r) => n + r.generated, 0), errors: results.flatMap((r) => r.errors) };
}

type Kind = "refresh" | "gmb" | "technical" | "fixes" | "links" | "products" | "ideas";
async function runJob(c: Client, kind: Kind, day: string, week: string) {
  try {
    let made = false;
    if (kind === "fixes") {
      const r = await technicalFixes(c);
      if (!r.finished) return { generated: r.made, errors: [] as string[] };
      made = r.made > 0;
    } else if (kind === "technical") made = await technicalWeekly(c);
    else if (kind === "refresh") made = c.gscSiteUrl ? await refreshWeekly(c, day, week) : false;
    else if (kind === "links") made = c.gscSiteUrl ? await linksWeekly(c) : false;
    else if (kind === "products") made = (await aiFeatureOn("product_seo")) ? await productsWeekly(c) : false;
    else if (kind === "ideas") made = c.gscSiteUrl && (await aiFeatureOn("seo_ideas")) ? (await weeklySeoIdeas(c, week)) > 0 : false;
    else {
      const places = await profilePlaces(c.id);
      // A linked profile gets a post that goes out once someone approves it; otherwise a draft to copy by hand.
      if (places.length) made = (await writePosts(c, places[0].id, 1, GMB_WEEKLY_BRIEF)) > 0;
      else if (!(await getSetting(`gmb_profile:${c.id}`))) made = false;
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
  if (!to || !(await isConfigured.smtp()) || !(await emailWanted("approvals"))) return false;
  const items = await pendingApprovals();
  const changes = await db.select({ clientId: seoChanges.clientId, field: seoChanges.field }).from(seoChanges).where(eq(seoChanges.status, "draft"));
  await setSetting(digestMarkerKey(week), "sent");
  if (!items.length && !changes.length) return false;
  const names = new Map((await db.select({ id: clients.id, name: clients.name }).from(clients)).map((c) => [c.id, c.name]));
  const by = new Map<string, string[]>();
  const add = (clientId: string, line: string) => { const n = names.get(clientId) ?? "Client"; by.set(n, [...(by.get(n) ?? []), line]); };
  const perClient = new Map<string, Map<string, number>>();
  for (const ch of changes) { const m = perClient.get(ch.clientId) ?? new Map<string, number>(); m.set(FIELDS[ch.field].label, (m.get(FIELDS[ch.field].label) ?? 0) + 1); perClient.set(ch.clientId, m); }
  for (const [clientId, m] of perClient) add(clientId, `Website changes: ${[...m].map(([l, n]) => `${n} × ${l.toLowerCase()}`).join(", ")}`);
  for (const i of items) add(i.clientId, `${APPROVAL_LABEL[i.kind]}: ${i.title.slice(0, 90)}`);
  const total = items.length + changes.length;
  const body = [...by].map(([n, rows]) => `<h3 style="margin:16px 0 4px">${esc(n)}</h3><ul style="margin:0;padding-left:18px">${rows.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>`).join("");
  const base = process.env.APP_URL || "";
  const subject = by.size === 1 ? `${[...by.keys()][0]}: ${total} SEO item${total === 1 ? "" : "s"} ready for approval` : `${total} SEO items ready for approval`;
  await sendEmail({ to, subject, html: `<div style="font-family:Arial,sans-serif"><h2>${esc(await agencyName())}: this week's SEO work is ready</h2><p>Nothing is live yet. Open the list, check each item, and approve. Approved changes go live and are verified automatically.</p>${body}${base ? `<p><a href="${base}/inbox?tab=website" style="display:inline-block;background:#1746ff;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Open Approvals</a></p>` : ""}</div>` });
  return true;
}
