"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { db, clients } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import * as R from "@/lib/seo-research";
import * as AI from "@/lib/seo-research-ai";
import * as sop from "@/lib/seo-sop";
import { suggestSeeds } from "@/lib/seo-keyword-ai";
import { readBox, whatIsWrong } from "@/lib/form-text";
import { EDIT_BOXES, editSchema } from "@/lib/seo-research-schema";
import type { Edit } from "@/lib/seo-research-edit";
import { PagesError, type Patch } from "@/lib/seo-research-edit";

/* The research screen calls these directly and works on its own copy, so nothing here redirects. */
type Bad = { error: string };
const text = (e: unknown, sent?: unknown) => (e instanceof z.ZodError ? whatIsWrong(e, sent, EDIT_BOXES) ?? "That edit wasn't understood. Reload the page and try again." : e instanceof Error ? e.message : "Something went wrong.").slice(0, 400);
async function start(clientId: string, perm: "edit_content" | "delete_content" = "edit_content") {
  const user = await requirePermission(perm), c = await db.query.clients.findFirst({ where: eq(clients.id, z.uuid().parse(clientId)) });
  if (!c) throw new Error("Client not found.");
  return { c, user, by: user.name };
}
const view = (id: string, userId: string) => R.loadResearch(id, userId);

export type EditReply = { rev: number; undo: string | null; redo: string | null; label: string; /** What undo, redo or going back changed. */ patch?: Patch; /** Sent when this screen was behind. */ view?: R.ResearchView } | (Bad & { view?: R.ResearchView });
export async function editResearch(clientId: string, cmd: Edit | "undo" | "redo" | { backTo: number }, rev: number): Promise<EditReply> {
  const { c, user, by } = await start(clientId);
  try {
    const own = typeof cmd === "string" || "backTo" in cmd, r = await R.editResearch(c.id, typeof cmd === "string" ? z.enum(["undo", "redo"]).parse(cmd) : "backTo" in cmd ? { backTo: z.number().int().parse(cmd.backTo) } : editSchema.parse(cmd), by, { clients: hasPermission(user.role, "manage_clients") });
    const { patch, ...tags } = r, behind = r.rev !== rev + 1 && !(r.rev === rev && !patch.length);
    return { ...tags, ...(own ? { patch } : {}), ...(behind ? { view: await view(c.id, user.userId) } : {}) };
  } catch (e) { return { error: e instanceof PagesError ? "Those keywords got a page in the meantime. Try again." : text(e, cmd), view: await view(c.id, user.userId) }; }
}
export async function loadView(clientId: string): Promise<R.ResearchView | Bad> { const { c, user } = await start(clientId); try { return await view(c.id, user.userId); } catch (e) { return { error: text(e) }; } }
export async function history(clientId: string) { const { c } = await start(clientId); return R.researchHistory(c.id); }
export async function savePlace(clientId: string, p: R.Place) { const { c, user } = await start(clientId); await R.savePlace(c.id, user.userId, z.object({ stage: z.string().max(20), tab: z.string().max(20), group: z.string().max(400).nullable() }).parse(p)); }

// ─── Pull ───────────────────────────────────────────────
export type PullSource = "research" | "gsc" | "profile" | "rank" | "autocomplete" | "data";
export type PullReply = { found: number; added: number; excluded: number; already: number; reasons: Record<string, number>; note: string | null } | Bad;
/** One source at a time, so the screen can show each result and one failure doesn't stop the rest. */
export async function pull(clientId: string, source: PullSource): Promise<PullReply> {
  const { c, user } = await start(clientId);
  try {
    if (source === "data") { const r = await sop.refreshKeywordData(c); await R.bumpRev(c.id); return { found: r.updated, added: 0, excluded: r.excluded + r.dropped, already: r.updated, reasons: {}, note: r.note }; }
    const r = source === "research" ? await sop.findPlannerKeywords(c, user.userId) : source === "autocomplete" ? await sop.expandAutocomplete(c) : await sop.importKeywords(c, z.enum(["gsc", "profile", "rank"]).parse(source));
    return { found: r.found, added: r.added, excluded: r.excluded, already: r.already, reasons: r.reasons, note: r.note ?? null };
  } catch (e) { return { error: text(e) }; }
}
export async function confirmSetup(clientId: string, seeds: { own: string; off: string[] }): Promise<{ ok: true } | Bad> {
  const { c, by } = await start(clientId);
  try { await sop.saveOwnSeeds(c.id, readBox("Your own searches", z.string().max(8000), seeds.own)); await R.saveResearch(c.id, { seedsOff: z.array(z.string().max(120)).max(2000).parse(seeds.off), confirmed: { by, at: new Date().toISOString() } }); return { ok: true }; } catch (e) { return { error: text(e) }; }
}
export async function aiSeeds(clientId: string): Promise<{ own: string[] } | Bad> { const { c } = await start(clientId); try { await suggestSeeds(c); return { own: sop.ownSeedsOf(await sop.workflowRow(c.id)) }; } catch (e) { return { error: text(e) }; } }
export type SkippedRow = { keyword: string; searches: number | null; impressions: number | null; reason: string; why: string | null; source: string };
export async function skipped(clientId: string): Promise<SkippedRow[]> { const { c } = await start(clientId); return (await sop.skippedKeywords(c.id)).map((s) => ({ keyword: s.keyword, searches: s.source === "gsc" ? null : s.searches, impressions: s.source === "gsc" ? s.searches : null, reason: s.reason, why: s.why ?? null, source: s.source })); }
export async function takeSkipped(clientId: string, keywords: string[]): Promise<{ added: number; view: R.ResearchView } | Bad> { const { c, user } = await start(clientId); try { const r = await sop.addSkipped(c, { keywords: z.array(z.string().max(200)).min(1).max(5000).parse(keywords) }); await R.bumpRev(c.id); return { added: r.added, view: await view(c.id, user.userId) }; } catch (e) { return { error: text(e) }; } }
/** Numbers from Google for keywords just typed in. */
export async function lookUp(clientId: string, keywords: string[]): Promise<R.ResearchView | Bad> { const { c, user } = await start(clientId); try { await R.lookUp(c, z.array(z.string().max(300)).max(5000).parse(keywords)); return await view(c.id, user.userId); } catch (e) { return { error: text(e) }; } }

// ─── AI: suggestions only ───────────────────────────────
export async function startAi(clientId: string): Promise<{ run: AI.AiRun | null } | Bad> {
  const { c, by } = await start(clientId);
  try {
    if (!(await R.loadResearch(c.id)).aiReady) throw new Error("AI isn't set up. Add a provider in Settings → AI provider. You can sort by hand without it.");
    const { run } = await AI.aiState(c.id);
    if (!AI.aiRunning(run)) after(() => AI.runResearchAi(c.id, by).then(() => undefined, () => undefined));
    return { run };
  } catch (e) { return { error: text(e) }; }
}
export async function aiProgress(clientId: string): Promise<{ run: AI.AiRun | null; running: boolean }> { const { c } = await start(clientId), run = await AI.runOf(c.id); return { run, running: AI.aiRunning(run) }; }
export async function testAi(clientId: string): Promise<AI.AiTest | Bad> { const { c, by } = await start(clientId); try { return await AI.testResearchAi(c.id, by); } catch (e) { return { error: text(e) }; } }

// ─── Finish, clear ──────────────────────────────────────
export async function approve(clientId: string): Promise<{ ok: true } | Bad> { const { c, by } = await start(clientId); try { await R.approveResearch(c.id, by); revalidatePath("/seo", "layout"); return { ok: true }; } catch (e) { return { error: text(e) }; } }
export async function clearList(clientId: string, what: sop.ClearScope | "undo"): Promise<{ n: number; view: R.ResearchView } | Bad> {
  const { c, user, by } = await start(clientId, "delete_content");
  try { const n = what === "undo" ? await sop.undoClear(c.id) : await sop.clearSheet(c.id, z.enum(["undecided", "excluded", "all"]).parse(what), by); await R.bumpRev(c.id); return { n, view: await view(c.id, user.userId) }; } catch (e) { return { error: text(e) }; }
}
export async function untrackNoVolume(clientId: string): Promise<{ n: number } | Bad> { const { c } = await start(clientId); try { return { n: await sop.untrackNoVolume(c) }; } catch (e) { return { error: text(e) }; } }
