"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { db, clients } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { MAX_OWN_SEEDS } from "@/lib/seo-seed-rules";
import { pageAddress, type PageList } from "@/lib/page-address";
import { pageList } from "@/lib/page-list";
import { syncSitemapPages } from "@/lib/index-coverage";
import * as sop from "@/lib/seo-sop";
import { checkKeywordFit, suggestSeeds as aiSeeds } from "@/lib/seo-keyword-ai";
import { aiReady } from "@/lib/keyword-research";
import { endFreeze as endPageFreeze, logOutsideChange } from "@/lib/seo-safe";
import { notSeedable } from "@/lib/seo-sop-keywords";
import { SOP_STEPS } from "@/lib/seo-sop-steps";
import { EXCLUDE_REASON_LABEL, PRIORITY_LABEL, SERP_SHOWS_LABEL, VERDICT_LABEL, ACTION_LABEL, PAGE_STATUS_LABEL, PAGE_TYPE_LABEL, SOP_INTENT_LABEL, type ExcludeReason, type Priority, type SerpShows, type Verdict, type PageAction, type PageStatus, type PageType, type SopIntent } from "@/lib/seo-sop-keywords";
import { PLACEMENT_LABEL, QUERY_TYPE_LABEL, type Placement } from "@/lib/seo-sop-content";
import { ASSISTANT_LABEL } from "@/lib/seo-sop-site";

const f = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.").slice(0, 400);
const oneOf = <T extends string>(labels: Record<T, string>, v: string): T | null => (v in labels ? (v as T) : null);
const ids = (fd: FormData, k = "ids") => fd.getAll(k).map(String).filter((x) => z.uuid().safeParse(x).success).slice(0, 2000);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const quoted = (xs: string[]) => `${xs.slice(0, 3).map((x) => `“${x.slice(0, 60)}”`).join(", ")}${xs.length > 3 ? ` and ${xs.length - 3} more` : ""}`;
/** What a run did; the page lists the reasons. */
const addedText = (r: sop.RunReport) => { const skipped = Object.values(r.reasons).reduce((n, x) => n + x, 0); return `${plural(r.found, "keyword")} found: ${r.added} added${r.excluded ? ` (${r.excluded} of them to Excluded, by the client profile)` : ""}, ${r.already} already in the sheet, ${skipped} skipped.${skipped ? " See “Last run” for the reasons." : ""}`; };

/** Where to go back to: only an SEO page of the Hub. */
function back(fd: FormData) {
  const b = f(fd, "back");
  return b.startsWith("/seo/") && !b.startsWith("//") ? b : "/seo/steps";
}
function done(fd: FormData, clientId: string, msg: { ok?: string; error?: string }): never {
  const url = new URL(back(fd), "http://x");
  url.searchParams.set("client", clientId);
  url.searchParams.delete("ok"); url.searchParams.delete("error");
  if (msg.ok) url.searchParams.set("ok", msg.ok.slice(0, 600));
  if (msg.error) url.searchParams.set("error", msg.error.slice(0, 600));
  revalidatePath(url.pathname);
  redirect(`${url.pathname}?${url.searchParams}${f(fd, "hash") ? `#${f(fd, "hash").replace(/[^a-z0-9-]/gi, "")}` : ""}`);
}
async function clientOf(fd: FormData) {
  const c = await db.query.clients.findFirst({ where: eq(clients.id, z.uuid().parse(f(fd, "clientId"))) });
  if (!c) throw new Error("Client not found.");
  return c;
}
/** Runs one step of work for a client and goes back with a message. Drafting needs edit_content. */
async function run(fd: FormData, work: (c: Awaited<ReturnType<typeof clientOf>>, user: { userId: string; name: string }) => Promise<string>, perm: "edit_content" | "publish_content" | "delete_content" = "edit_content") {
  const user = await requirePermission(perm);
  const c = await clientOf(fd);
  let msg: { ok?: string; error?: string };
  try { msg = { ok: await work(c, user) }; } catch (e) { msg = { error: errText(e) }; }
  done(fd, c.id, msg);
}

// ─── Checklist ticks ────────────────────────────────────
export async function tickItem(fd: FormData) {
  await run(fd, async (c, u) => {
    const key = f(fd, "key"), [step, item] = key.split(".");
    if (!SOP_STEPS.some((s) => s.key === step && s.checklist.some((i) => i.key === item))) throw new Error("Unknown checklist item.");
    await sop.setTick(c.id, key, f(fd, "on") === "1", u.name);
    return f(fd, "on") === "1" ? "Ticked." : "Unticked.";
  });
}

// ─── Step 1 ─────────────────────────────────────────────
const serviceForm = (fd: FormData, website: string | null): sop.ServiceForm => ({ kind: f(fd, "kind"), name: f(fd, "name"), segments: f(fd, "segments"), problems: f(fd, "problems"), alternatives: f(fd, "alternatives"), areas: f(fd, "areas"), pillarUrl: pageAddress(f(fd, "pillarUrl"), website) ?? "" });
export async function saveService(fd: FormData) {
  await run(fd, async (c) => {
    const id = f(fd, "id");
    const saved = await sop.saveService(c.id, serviceForm(fd, c.website), z.uuid().safeParse(id).success ? id : null);
    const odd = notSeedable((await sop.listServices(c.id)).find((s) => s.id === saved)!);
    if (odd.length) return `Service saved. No seeds will be written for ${quoted(odd)}: put one short name per line.`;
    return id ? "Service saved." : "Service added. Next: find keywords in Keyword Planner.";
  });
}
export async function deleteService(fd: FormData) {
  await run(fd, async (c) => { await sop.deleteService(c.id, z.uuid().parse(f(fd, "id"))); return "Service removed. Its keywords stay in the sheet."; });
}
export async function servicesFromProfile(fd: FormData) {
  await run(fd, async (c) => { const n = await sop.servicesFromProfile(c); return n ? `${plural(n, "service")} added from the business profile. Check the segments and areas.` : "No new services found. In the profile's “What you sell”, put one short name per line, or add the services here."; });
}
const seedsSkipped = (xs: string[]) => (xs.length ? ` Not used as seeds: ${quoted(xs)}. Give one short search per line, up to ${MAX_OWN_SEEDS}.` : "");
export async function saveSeeds(fd: FormData) {
  await run(fd, async (c) => { const r = await sop.saveOwnSeeds(c.id, f(fd, "seeds").slice(0, 8000)); return `${plural(r.seeds.length, "own seed")} saved.${seedsSkipped(r.skipped)}`; });
}
/** Saves the typed seeds, asks Google Keyword Planner about all of them and adds what it finds. Free. */
export async function findPlannerKeywords(fd: FormData) {
  await run(fd, async (c, u) => {
    const s = await sop.saveOwnSeeds(c.id, f(fd, "seeds").slice(0, 8000)), r = await sop.findPlannerKeywords(c, u.userId), ai = r.added > 0 && await aiReady();
    // The AI reads them after the page has answered; it saves suggestions only.
    if (ai) after(() => checkKeywordFit(c).then(() => undefined, () => undefined));
    return `Keyword Planner, ${plural(r.seeds, "seed")}. ${addedText(r)}${r.areas?.added ? ` ${plural(r.areas.added, "service + area phrase")} added.` : ""}${r.left.length ? ` Too many services for one run, left out: ${quoted(r.left)}.` : ""}${r.failed.length ? ` No answer for ${quoted(r.failed)}.` : ""}${seedsSkipped(s.skipped)}${ai ? " The AI is now checking them against the client profile; its suggestions appear in the Keyword sheet in a few minutes." : ""}`;
  });
}
export async function suggestSeeds(fd: FormData) {
  await run(fd, async (c) => { await sop.saveOwnSeeds(c.id, f(fd, "seeds").slice(0, 8000)); const n = await aiSeeds(c); return n ? `${plural(n, "seed")} added by the AI. Read them, remove what doesn't fit, then search Keyword Planner.` : "The AI's seeds were already on your list."; });
}
/** The AI reads undecided and kept keywords against the client profile. It changes no verdict. */
export async function checkFit(fd: FormData) {
  await run(fd, async (c) => {
    const r = await checkKeywordFit(c, { max: 240 });
    return !r.checked ? "The AI has already checked every keyword against this profile." : `${plural(r.checked, "search", "searches")} checked by the AI: ${r.misfits} don't fit the client profile. Read them under “Ready to decide”.${r.left ? ` ${r.left} left: run it again.` : ""}${r.error ? ` Some had no answer: ${r.error}` : ""}`;
  });
}
export async function clearSheet(fd: FormData) {
  await run(fd, async (c, u) => {
    const scope = f(fd, "scope");
    if (!(scope in sop.CLEAR_LABEL)) throw new Error("Choose what to clear.");
    const n = await sop.clearSheet(c.id, scope as sop.ClearScope, u.name);
    return n ? `${plural(n, "keyword")} cleared. To put them back: More actions → Undo the last clear.` : "Nothing to clear.";
  }, "delete_content");
}
export async function undoClear(fd: FormData) {
  await run(fd, async (c) => `${plural(await sop.undoClear(c.id), "keyword")} put back.`, "delete_content");
}
export async function removeOldSeeds(fd: FormData) {
  await run(fd, async (c) => `${plural(await sop.removeLeftoverSeeds(c), "old seed")} removed from the sheet.`);
}
export async function importKeywords(fd: FormData) {
  await run(fd, async (c) => {
    const from = f(fd, "from");
    if (from === "autocomplete") return addedText(await sop.expandAutocomplete(c));
    if (!["research", "gsc", "rank", "profile", "manual", "area"].includes(from)) throw new Error("Unknown source.");
    return addedText(await sop.importKeywords(c, from as "research", f(fd, "typed").slice(0, 60000)));
  });
}
/** Adds keywords from the skipped list: the ticked ones, or all with the chosen reason. */
export async function addSkipped(all: boolean, fd: FormData) {
  await run(fd, async (c) => {
    const r = await sop.addSkipped(c, { ...(all ? {} : { keywords: fd.getAll("skip").map(String).slice(0, 5000) }), source: f(fd, "source") || undefined, reason: f(fd, "reason") || undefined });
    return `${plural(r.added + r.already, "skipped keyword")} added to the sheet.`;
  });
}
/** Takes back exclusions the Hub made: one row, or everything a rule blocked. */
export async function allowKeyword(id: string, fd: FormData) {
  await run(fd, async (c) => { const sel = [...(await sop.withVariants(c.id, [z.uuid().parse(id)])).values()].flat(); return `${plural(await sop.allowKeywords(c, { ids: sel }), "keyword")} allowed and back under “To check”. The profile won't exclude ${sel.length === 1 ? "it" : "them"} again.`; });
}
export async function allowRule(fd: FormData) {
  await run(fd, async (c) => `${plural(await sop.allowKeywords(c, { rule: f(fd, "rule") || "-" }), "keyword")} allowed. New ones will still be excluded: to stop that, change the client profile.`);
}
export async function refreshData(fd: FormData) {
  await run(fd, async (c) => { const r = await sop.refreshKeywordData(c); return `Data updated for ${plural(r.updated, "keyword")}.${r.dropped ? ` ${plural(r.dropped, "seed")} with no volume and no impressions moved to Excluded.` : ""}${r.excluded ? ` ${plural(r.excluded, "keyword")} excluded by the client profile.` : ""}${r.note ? ` ${r.note}` : ""}`; }, "edit_content");
}

// ─── Step 2 ─────────────────────────────────────────────
/** Saves the sheet: each row's verdict, reason, priority and what Google shows, only where something changed. */
export async function saveSheet(fd: FormData) {
  await run(fd, async (c) => {
    let n = 0;
    const same = await sop.withVariants(c.id, ids(fd, "row"));
    for (const id of ids(fd, "row")) {
      const now = [f(fd, `v_${id}`), f(fd, `r_${id}`), f(fd, `p_${id}`), f(fd, `s_${id}`), f(fd, `i_${id}`)].join("|");
      if (now === f(fd, `o_${id}`)) continue;
      const verdict = oneOf<Verdict>(VERDICT_LABEL, f(fd, `v_${id}`)) ?? undefined;
      const reason = oneOf<ExcludeReason>(EXCLUDE_REASON_LABEL, f(fd, `r_${id}`));
      if (verdict === "exclude" && !reason) throw new Error("Every excluded keyword needs a reason. Pick one and save again.");
      n += await sop.setKeywords(c.id, same.get(id) ?? [id], { verdict, reason, priority: oneOf<Priority>(PRIORITY_LABEL, f(fd, `p_${id}`)), serpShows: oneOf<SerpShows>(SERP_SHOWS_LABEL, f(fd, `s_${id}`)), intent: oneOf<SopIntent>(SOP_INTENT_LABEL, f(fd, `i_${id}`)) ?? undefined });
    }
    return n ? `${plural(n, "keyword")} saved.` : "Nothing changed.";
  });
}
export async function bulkKeywords(fd: FormData) {
  await run(fd, async (c) => {
    const ticked = ids(fd), what = f(fd, "bulk");
    if (!ticked.length) throw new Error("Tick the keywords first.");
    // A row stands for its near-duplicates too.
    const sel = [...new Set([...(await sop.withVariants(c.id, ticked)).values()].flat())];
    if (what === "delete") { await sop.deleteKeywords(c.id, sel); return `${plural(sel.length, "keyword")} deleted.`; }
    if (what === "accept") return `${plural(await sop.acceptSuggestions(c, sel), "suggestion")} accepted.`;
    const [k, v] = what.split(":");
    if (k === "verdict" && oneOf<Verdict>(VERDICT_LABEL, v)) {
      const reason = oneOf<ExcludeReason>(EXCLUDE_REASON_LABEL, f(fd, "reason"));
      if (v === "exclude" && !reason) throw new Error("Pick the reason for excluding them.");
      return `${plural(await sop.setKeywords(c.id, sel, { verdict: v as Verdict, reason: v === "exclude" ? reason : null }), "keyword")} set to ${VERDICT_LABEL[v as Verdict]}.`;
    }
    if (k === "priority" && oneOf<Priority>(PRIORITY_LABEL, v)) return `${plural(await sop.setKeywords(c.id, sel, { priority: v as Priority }), "keyword")} set to ${PRIORITY_LABEL[v as Priority]} priority.`;
    if (k === "serp" && oneOf<SerpShows>(SERP_SHOWS_LABEL, v)) return `${plural(await sop.setKeywords(c.id, sel, { serpShows: v as SerpShows }), "keyword")} tagged.`;
    throw new Error("Pick what to do with the ticked keywords.");
  });
}
export async function acceptAll(fd: FormData) {
  await run(fd, async (c) => `${plural(await sop.acceptSuggestions(c), "suggestion")} accepted. Check the excluded list before moving on.`);
}
export async function untrackNoVolume(fd: FormData) {
  await run(fd, async (c) => `${plural(await sop.untrackNoVolume(c), "keyword")} removed from rank tracking.`);
}

// ─── Step 3 ─────────────────────────────────────────────
export async function buildMap(fd: FormData) {
  await run(fd, async (c) => { const r = await sop.buildMap(c); return `Keyword Review updated: ${plural(r.created - r.gaps, "existing page")} matched, ${plural(r.gaps, "new page")} suggested, ${plural(r.joined, "keyword")} placed on pages already in the map.`; });
}
export async function savePage(fd: FormData) {
  await run(fd, async (c) => {
    const id = z.uuid().parse(f(fd, "id"));
    await sop.updatePage(c.id, id, {
      url: pageAddress(f(fd, "url"), c.website), note: f(fd, "note").slice(0, 600) || null, pillar: f(fd, "pillar").slice(0, 120) || null,
      action: oneOf<PageAction>(ACTION_LABEL, f(fd, "action")) ?? undefined, status: oneOf<PageStatus>(PAGE_STATUS_LABEL, f(fd, "status")) ?? undefined,
      pageType: oneOf<PageType>(PAGE_TYPE_LABEL, f(fd, "pageType")) ?? undefined, primaryKeyword: f(fd, "primaryKeyword") || undefined, mergeInto: pageAddress(f(fd, "mergeInto"), c.website),
    }, f(fd, "acceptRisk") === "1");
    return "Page saved.";
  });
}
/** Reads the client's sitemap again for the page dropdowns. No redirect, so nothing typed in an open form is lost. */
export async function rereadSitemap(clientId: string): Promise<PageList | { error: string }> {
  await requirePermission("edit_content");
  try {
    const c = await db.query.clients.findFirst({ where: eq(clients.id, z.uuid().parse(clientId)) });
    if (!c) throw new Error("Client not found.");
    if (!(await syncSitemapPages(c))) throw new Error("The sitemap couldn't be read or lists no pages. The last list is kept.");
    return await pageList(c.id);
  } catch (e) { return { error: errText(e) }; }
}
/** A “new page” row that already exists on the site. */
export async function adoptExisting(fd: FormData) {
  await run(fd, async (c) => await sop.adoptExistingPage(c.id, z.uuid().parse(f(fd, "id")), f(fd, "existing")) === "joined" ? "Keywords moved to the row that already has this page." : "Existing page set for this row.");
}
/** Logs page changes made outside the Hub: saves the numbers from before, freezes the pages for four weeks, then compares. */
export async function logOutside(fd: FormData) {
  await run(fd, async (c, u) => {
    const r = await logOutsideChange(c, { urls: f(fd, "urls").split(/\s+/).filter(Boolean), changedOn: f(fd, "changedOn"), reason: f(fd, "reason"), by: u.name });
    return `${plural(r.logged.length, "page")} logged.${r.already.length ? ` ${plural(r.already.length, "page")} already had this or a later change on record.` : ""}`;
  });
}
export async function endFreeze(fd: FormData) {
  await run(fd, async (c, u) => { await endPageFreeze(c.id, z.uuid().parse(f(fd, "id")), u.name); return "Freeze ended. This change won't be compared any more."; });
}
export async function addPage(fd: FormData) {
  await run(fd, async (c) => {
    const kw = f(fd, "primaryKeyword");
    if (!kw) throw new Error("Give the page its primary keyword.");
    await sop.addPage(c.id, { url: pageAddress(f(fd, "url"), c.website), title: f(fd, "title") || null, primaryKeyword: kw, pageType: oneOf<PageType>(PAGE_TYPE_LABEL, f(fd, "pageType")) ?? "service", intent: oneOf<SopIntent>(SOP_INTENT_LABEL, f(fd, "intent")) ?? "commercial", pillar: f(fd, "pillar") || null });
    return "Page added to the Keyword Review.";
  });
}
export async function deletePage(fd: FormData) {
  await run(fd, async (c) => { await sop.deletePage(c.id, z.uuid().parse(f(fd, "id"))); return "Page row removed. Its keywords are unmapped."; });
}
export async function moveKeyword(fd: FormData) {
  await run(fd, async (c) => {
    const page = f(fd, "pageId");
    await sop.moveKeyword(c.id, z.uuid().parse(f(fd, "keywordId")), z.uuid().safeParse(page).success ? page : null, f(fd, "role") === "primary" ? "primary" : "supporting");
    return "Keyword moved.";
  });
}
export async function syncRanks(fd: FormData) {
  await run(fd, async (c) => { const r = await sop.syncRankTracking(c); return `Rank tracking matches the Keyword Map: ${plural(r.added, "keyword")} added, ${plural(r.moved, "group")} updated.`; });
}

// ─── Site check, pages, briefs, queries, facts ──────────
export async function healthCheck(fd: FormData) {
  await run(fd, async (c) => { const r = await sop.healthCheck(c); return r.spam || r.hiddenLinks ? `Found ${plural(r.spam, "spam URL")} and ${plural(r.hiddenLinks, "page")} with hidden links. Clean these up before changing pages.` : "No spam pages or hidden links found."; });
}
export async function readPage(fd: FormData) {
  await run(fd, async (c) => { const a = await sop.readPage(c, z.uuid().parse(f(fd, "pageId"))); return a.error ? `Could not read the page: ${a.error}` : `Page read (HTTP ${a.http}). Checks updated.`; });
}
export async function readAllPages(fd: FormData) {
  await run(fd, async (c) => {
    const w = await sop.workbook(c.id);
    const todo = w.pages.filter((p) => p.url).sort((a, b) => String((a.audit as sop.PageAudit).readAt ?? "").localeCompare(String((b.audit as sop.PageAudit).readAt ?? ""))).slice(0, 15);
    let ok = 0;
    for (const p of todo) { const a = await sop.readPage(c, p.id); if (!a.error) ok++; }
    return `${plural(ok, "page")} read and checked${todo.length > ok ? `, ${todo.length - ok} could not be read` : ""}.`;
  });
}
/** A person has read the client profile and says it is right. Needed before briefs are written from it. */
export async function confirmProfile(fd: FormData) {
  await run(fd, async (c, u) => { const r = await sop.confirmProfile(c, u.name, f(fd, "key")); return `Profile confirmed. You can write briefs now.${r.excluded ? ` ${plural(r.excluded, "keyword")} excluded by the profile.` : ""}${r.lifted ? ` ${plural(r.lifted, "keyword")} back in To check: the profile no longer rules them out.` : ""}`; });
}
export async function writeBrief(fd: FormData) {
  await run(fd, async (c) => {
    const urls = f(fd, "competitors").split(/\s+/).filter((u) => /^https?:\/\//.test(u)).slice(0, 3);
    await sop.writeBrief(c, z.uuid().parse(f(fd, "pageId")), urls);
    return "Brief written. Check the missing facts and send them to the client in one message.";
  });
}
export async function collectQueries(fd: FormData) {
  await run(fd, async (c) => `${plural(await sop.collectQueries(c, z.uuid().parse(f(fd, "pageId"))), "question")} added from free sources. Place each one: H2, FAQ, open fact or not relevant.`);
}
export async function addQueries(fd: FormData) {
  await run(fd, async (c) => {
    const src = f(fd, "source");
    const n = await sop.addQueries(c, z.uuid().parse(f(fd, "pageId")), f(fd, "questions").split("\n").map((q) => ({ question: q, source: (["paa", "sales", "forum", "ai", "competitor", "manual"].includes(src) ? src : "manual") as "manual" })));
    return `${plural(n, "question")} added.`;
  });
}
export async function saveQueries(fd: FormData) {
  await run(fd, async (c) => {
    let n = 0;
    for (const id of ids(fd, "row")) {
      const placement = oneOf<Placement>(PLACEMENT_LABEL, f(fd, `pl_${id}`)), type = oneOf(QUERY_TYPE_LABEL, f(fd, `t_${id}`));
      if (`${placement}|${type}` === f(fd, `o_${id}`)) continue;
      await sop.setQuery(c.id, id, { placement: placement ?? undefined, type: type ?? undefined }); n++;
    }
    for (const id of ids(fd, "del")) { await sop.deleteQuery(c.id, id); n++; }
    return n ? `${plural(n, "question")} saved.` : "Nothing changed.";
  });
}
export async function addFact(fd: FormData) {
  await run(fd, async (c) => { const p = f(fd, "pageId"); await sop.addFact(c.id, f(fd, "question"), z.uuid().safeParse(p).success ? p : null); return "Open fact added."; });
}
export async function saveFact(fd: FormData) {
  await run(fd, async (c) => {
    const status = f(fd, "status"), src = f(fd, "sourceUrl");
    await sop.setFact(c.id, z.uuid().parse(f(fd, "id")), { status: ["open", "asked", "answered", "dropped"].includes(status) ? status : undefined, answer: fd.has("answer") ? f(fd, "answer") : undefined, sourceUrl: fd.has("sourceUrl") ? (/^https?:\/\//.test(src) ? src.slice(0, 500) : null) : undefined });
    return "Fact saved.";
  });
}
export async function markAllAsked(fd: FormData) {
  await run(fd, async (c) => {
    const w = await sop.workbook(c.id);
    const open = w.facts.filter((x) => x.status === "open");
    for (const x of open) await sop.setFact(c.id, x.id, { status: "asked" });
    return `${plural(open.length, "fact")} marked as asked.`;
  });
}

// ─── Drafts for approval (nothing goes live here) ───────
export async function proposeOnPage(fd: FormData) {
  await run(fd, async (c) => { const made = await sop.proposeOnPage(c, z.uuid().parse(f(fd, "pageId"))); return made.length ? `Drafted: ${made.join(", ")}. They wait for approval in Approvals → Website.` : "The page already matches; nothing drafted."; });
}
export async function proposeSchema(fd: FormData) {
  await run(fd, async (c) => { await sop.proposeSchema(c, z.uuid().parse(f(fd, "pageId"))); return "Schema drafted. Test it in Google's Rich Results Test after approval."; });
}
export async function auditAi(fd: FormData) {
  await run(fd, async (c) => { await sop.auditAiAccess(c); return "AI access checked: robots.txt, home page and /llms.txt."; });
}
export async function proposeLlms(fd: FormData) {
  await run(fd, async (c) => { await sop.proposeLlms(c, f(fd, "body").slice(0, 100000)); return "/llms.txt drafted. It waits for approval; the old file is kept for undo."; });
}
export async function proposeOrganization(fd: FormData) {
  await run(fd, async (c) => { await sop.proposeOrganization(c, f(fd, "sameAs").split(/\s+/)); return "Organization schema drafted for the home page."; });
}
export async function logAiCheck(fd: FormData) {
  await run(fd, async (c, u) => {
    const a = f(fd, "assistant");
    await sop.logAiCheck(c.id, u.userId, { prompt: f(fd, "prompt"), assistant: a in ASSISTANT_LABEL ? a : "chatgpt", present: f(fd, "present") === "1", said: f(fd, "said"), sources: f(fd, "sources") });
    return "Check logged.";
  });
}

// ─── Step 10 ────────────────────────────────────────────
export async function setupIndexNow(fd: FormData) {
  await run(fd, async (c) => { await sop.setupIndexNow(c); return "IndexNow key made and its key file drafted. Approve it; once it is live, changed pages are sent to Bing and other engines for free."; });
}
/** Submitting tells search engines; it changes nothing on the site, but it is a release step, so it needs publish rights. */
export async function submitIndexNow(fd: FormData) {
  await run(fd, async (c) => {
    const w = await sop.workbook(c.id);
    const sel = new Set(ids(fd));
    const urls = w.pages.filter((p) => p.url && sel.has(p.id)).map((p) => p.url!);
    if (!urls.length) throw new Error("Tick the pages to submit.");
    const r = await sop.submitIndexNow(c, urls);
    if (!r.ok) throw new Error(r.text);
    return `${plural(urls.length, "URL")} submitted to IndexNow: ${r.text}`;
  }, "publish_content");
}
/** The page comes bound to the action: React drops a button's own name and value when formAction is a server action. */
export async function markInspected(pageId: string, on: boolean, fd: FormData) {
  await run(fd, async (c) => {
    await sop.markInspected(c.id, z.uuid().parse(pageId), on === true);
    return on === true ? "Marked as requested in URL Inspection." : "Unmarked.";
  });
}
