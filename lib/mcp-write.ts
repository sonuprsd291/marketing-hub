import "server-only";
import { eq, inArray, sql } from "drizzle-orm";
import { db, clients, socialPosts, contentIdeas, seoChanges, adChanges, rankKeywords, postMedia, type PostKind, type PostMediaRef } from "./db";
import { hasPermission, type Permission, type UserRole } from "./permissions";
import { getWriteMode, hasWrite } from "./oauth";
import { ToolError, resolveClient } from "./mcp-tools";
import { generateSocialIdeas, ideaToPost, SOCIAL_IDEA } from "./social-ideas";
import { generateAdCopy } from "./jobs/content";
import { approveChange, PageChanged, rejectChange, releaseChange } from "./onpage/changes";
import { approveAdChange, rejectAdChange } from "./ad-actions";
import { guessKind, indiaTime, kindProblem } from "./post-rules";
import { checkedFiles, createUpload, FileProblem } from "./post-media";
import { approvePost, ApproveProblem, freshTries } from "./social-approve";
import { syncContentHub, type HubItemIn, type HubTaken } from "./content-hub";
import { newClientValues, ClientInputError, type NewClientInput } from "./client-create-rules";

/*
 * Changes through the Claude connector. Each call checks, at the moment it runs:
 * the connection was granted write access, the agency still allows that level, and the person's role allows the action.
 * Approvals go through the same functions as the Hub buttons, so client limits and checks still apply.
 */

export type Who = { userId: string; email: string; name: string; role: UserRole; scope: string };
export const by = (w: Who) => `Claude · ${w.name}`;

export async function allowChange(w: Who, level: "drafts" | "approve", permission: Permission) {
  if (!hasWrite(w.scope)) throw new ToolError("This Claude connection is read only. Reconnect and tick “Also let Claude make changes” to allow it.");
  const mode = await getWriteMode();
  if (mode === "off") throw new ToolError("Changes through Claude are switched off in the Hub (Settings → Connections → Claude connector).");
  if (level === "approve" && mode !== "approve") throw new ToolError("The Hub allows Claude to create drafts only, not approve. An owner or admin can change this in Settings → Connections.");
  if (!hasPermission(w.role, permission)) throw new ToolError(`Your Hub role can’t do this (${permission.replace("_", " ")}).`);
}

const uuid = (id: string) => { if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ToolError("That id is not valid. Get ids from approvals_waiting or ideas."); return id; };
const istDate = (date?: string, time?: string) => {
  if (!date) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || (time && !/^\d{2}:\d{2}$/.test(time))) throw new ToolError("Use date YYYY-MM-DD and time HH:MM (24h, India time).");
  const d = indiaTime(date, time ?? "19:00");
  if (!d) throw new ToolError("Invalid date.");
  return d;
};

/** Adds a new client to the Hub. Automatic report sending and social publishing stay off; nothing is synced, sent or published. */
export async function createClientTool(w: Who, a: NewClientInput) {
  await allowChange(w, "drafts", "manage_clients");
  let values;
  try { values = newClientValues(a); } catch (e) { if (e instanceof ClientInputError) throw new ToolError(e.message); throw e; }
  const same = await db.query.clients.findFirst({ where: sql`lower(trim(${clients.name})) = ${values.name.toLowerCase()}` });
  if (same) throw new ToolError(`A client named “${same.name}” already exists${same.active ? "" : " (inactive)"}. Use a different name or edit it in the Hub.`);
  const [row] = await db.insert(clients).values({ ...values, updatedAt: new Date() }).returning({ id: clients.id, name: clients.name });
  const { recordSourceLink } = await import("./data-history");
  await Promise.all(([["gsc", "gscSiteUrl"], ["ga4", "ga4PropertyId"], ["meta", "metaAdAccountId"], ["google_ads", "googleAdsCustomerId"], ["facebook", "facebookPageId"], ["instagram", "instagramAccountId"]] as const).map(([source, field]) => recordSourceLink(row.id, source, values[field], null)));
  const { missingProfile } = await import("./business-profile");
  const missing = missingProfile(values.businessProfile).map((f) => f.label);
  const connected = (["gscSiteUrl", "ga4PropertyId", "metaAdAccountId", "googleAdsCustomerId", "facebookPageId", "instagramAccountId"] as const).filter((k) => values[k]);
  return {
    created: "client", id: row.id, name: row.name, businessType: values.businessType, services: values.services ?? "all", currency: values.currency, website: values.website,
    accountsLinked: connected.length, profileStillMissing: missing,
    note: `${connected.length ? "Data fills in with tonight's sync, or press Sync now on the client page." : "No accounts linked yet: add Search Console, GA4, Ads or social ids in the Hub (Clients → Edit)."} Automatic report sending and social publishing are off.${missing.length ? " Fill in the missing profile fields so AI drafts are accurate." : ""}`,
  };
}

const files = async <T>(fn: () => Promise<T>) => { try { return await fn(); } catch (e) { throw e instanceof FileProblem ? new ToolError(e.message) : e; } };

/** Opens an upload for one picture or video of this client. The file goes straight to storage, not through the Hub. */
export async function createMediaUpload(w: Who, a: { client: string; filename: string; content_type: string; size: number; sha256: string }) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client);
  return files(() => createUpload(c.id, a));
}

export type SocialPostArgs = { client: string; text: string; platforms?: ("facebook" | "instagram")[]; date?: string; time?: string; kind?: PostKind; media?: PostMediaRef[]; external_ref?: string };
/** Saves a post as waiting for approval. The same external_ref again replaces that post. Never publishes and never approves. */
export async function createSocialPost(w: Who, a: SocialPostArgs) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client), ref = a.external_ref?.trim() || null;
  const linked = [c.facebookPageId ? "facebook" : null, c.instagramAccountId ? "instagram" : null].filter((x): x is "facebook" | "instagram" => !!x);
  const chosen = a.platforms?.length ? [...new Set(a.platforms)] : a.kind === "text" ? ["facebook" as const] : linked;
  const platforms = chosen.length ? chosen : ["facebook" as const];
  const media = a.media?.map((m) => ({ id: m.id.toLowerCase(), role: m.role }));
  const facts = await files(() => checkedFiles(c.id, media ?? []));
  const kind = a.kind ?? guessKind(facts), wrong = kind && (a.kind || media?.length) ? kindProblem(kind, facts, platforms) : null;
  if (wrong) throw new ToolError(wrong);
  const values = { platforms, content: a.text.slice(0, 2200), scheduledAt: istDate(a.date, a.time), status: "draft" as const, kind };
  const saved = await db.transaction(async (tx) => {
    if (media?.length) {
      // Marks the files as used; the clean-up of unused files then leaves them alone.
      const ids = [...new Set(media.map((m) => m.id))];
      if ((await tx.update(postMedia).set({ usedAt: new Date() }).where(inArray(postMedia.id, ids)).returning({ id: postMedia.id })).length !== ids.length) throw new ToolError("A file of this post was just removed. Upload it again.");
    }
    const [made] = await tx.insert(socialPosts).values({ ...values, clientId: c.id, media: media ?? [], externalRef: ref, source: ref ? "manual" : "ai", results: { createdBy: by(w) } }).onConflictDoNothing({ target: [socialPosts.clientId, socialPosts.externalRef] }).returning();
    if (made) return { post: made, oldPicture: null };
    const [old] = await tx.select().from(socialPosts).where(sql`${socialPosts.clientId} = ${c.id} and ${socialPosts.externalRef} = ${ref}`).for("update");
    if (!old) throw new ToolError("This post was just deleted in the Hub. Send it again.");
    if (old.status === "publishing") throw new ToolError("This post is being published right now, so it can’t be changed.");
    if (old.status === "published") throw new ToolError("This post is already published, so it can’t be changed.");
    // Where it is already live stays recorded, so it is never posted there twice. Unfinished steps belong to the old files.
    const { work: _work, mediaId, ...results } = freshTries(old.results);
    // Without `media`, a picture added by hand in the Hub stays (for callers that send words only).
    const swap = media !== undefined || a.kind === "text";
    const [post] = await tx.update(socialPosts).set({ ...values, ...(swap ? { media: media ?? [], imageUrl: null } : { kind: old.kind }), error: null, failedAt: null, retryAt: null, createdAt: old.status === "draft" ? old.createdAt : new Date(), results: { ...results, ...(swap || !mediaId ? {} : { mediaId }), createdBy: by(w) } }).where(eq(socialPosts.id, old.id)).returning();
    return { post, oldPicture: swap ? mediaId : null };
  });
  if (typeof saved.oldPicture === "string") await (await import("./media")).deleteMedia(saved.oldPicture);
  const p = saved.post;
  return { id: p.id, status: "needs_approval", created: "draft social post", client: c.name, plannedFor: p.scheduledAt, note: `It waits in the Hub’s calendar for approval.${p.media.length || !platforms.includes("instagram") ? "" : " Instagram posts need an image added in the Hub."}` };
}

/** The two-way link with Content Hub: its list comes in, open requests go out. It only touches those two lists. */
export async function contentHubSync(w: Who, a: { client: string; items: HubItemIn[]; taken?: HubTaken[] }) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client);
  return syncContentHub(c.id, a.items, (a.taken ?? []).map((t) => ({ id: uuid(t.id), ref: t.ref })));
}

export async function findSocialIdeas(w: Who, a: { client: string; focus?: string; count?: number }) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client);
  const rows = await generateSocialIdeas(c, { focus: a.focus?.slice(0, 1000), count: a.count });
  return { client: c.name, created: rows.length, ideas: rows.map((r) => ({ id: r.id, title: r.title, ...(r.data as Record<string, unknown>) })) };
}

export async function addIdeaToCalendar(w: Who, a: { idea_id: string }) {
  await allowChange(w, "drafts", "edit_content");
  const idea = await db.query.contentIdeas.findFirst({ where: eq(contentIdeas.id, uuid(a.idea_id)) });
  if (!idea || idea.type !== SOCIAL_IDEA) throw new ToolError("Social idea not found.");
  return { postId: await ideaToPost(idea), note: "Added to the calendar as a draft on its suggested date." };
}

export async function writeAdCopy(w: Who, a: { client: string; platform: "google" | "meta" | "both"; offer: string; audience?: string }) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client);
  const out = [];
  for (const p of a.platform === "both" ? (["google", "meta"] as const) : [a.platform]) {
    const idea = await generateAdCopy(c, { offer: a.offer.slice(0, 1500), platform: p, audience: a.audience?.slice(0, 1000) });
    out.push({ platform: p, id: idea.id, copy: idea.brief });
  }
  return { client: c.name, saved: "Paid → Ad copy", results: out };
}

/** Fields the connector may propose. Content and schema stay in the Hub's editors, where the whole page can be reviewed. */
export const PROPOSABLE = ["title", "meta", "h1", "alt", "canonical", "noindex", "og_title", "og_description", "redirect"] as const;
export type ProposeArgs = { client: string; changes: { page: string; field: (typeof PROPOSABLE)[number]; value: string; image?: string; reason?: string }[] };

/**
 * Drafts website changes (title, meta description, H1, alt text, canonical, noindex, share texts, 301 redirects).
 * Nothing touches the website: each draft waits in Approvals, and goes live only when a person approves it.
 */
export async function proposeWebsiteChanges(w: Who, a: ProposeArgs) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client);
  const { pageUrl } = await import("./mcp-tools");
  const { proposeChange } = await import("./onpage/changes");
  const { FIELDS } = await import("./onpage/fields");
  const out: { page: string; field: string; id?: string; status: string; before?: string; after?: string; route?: string | null; error?: string }[] = [];
  for (const ch of a.changes.slice(0, 50)) {
    try {
      if (!(PROPOSABLE as readonly string[]).includes(ch.field)) throw new Error(`${ch.field} can't be proposed here.`);
      if (ch.field === "alt" && !ch.image) throw new Error("Alt text needs the image address (image).");
      if (ch.value.length > FIELDS[ch.field].max) throw new Error(`${FIELDS[ch.field].label} is limited to ${FIELDS[ch.field].max} characters.`);
      const url = await pageUrl(c, ch.page);
      const target: Record<string, string> | undefined = ch.field === "alt" ? { src: ch.image! } : ch.field === "redirect" ? { from: url } : undefined;
      const after = ch.field === "redirect" ? await pageUrl(c, ch.value) : ch.value;
      const row = await proposeChange({ clientId: c.id, url, field: ch.field, after, target, reason: ch.reason ?? `Proposed through Claude by ${w.name}`, source: "manual", sourceId: `claude:${w.userId}` });
      out.push({ page: row.url, field: row.field, id: row.id, status: "draft", before: row.before.slice(0, 300), after: row.after.slice(0, 300), route: row.route });
    } catch (e) { out.push({ page: ch.page, field: ch.field, status: "not saved", error: e instanceof ToolError || e instanceof Error ? e.message.slice(0, 300) : "Couldn't save." }); }
  }
  const saved = out.filter((x) => x.id).length;
  return { client: c.name, saved, notSaved: out.length - saved, changes: out, note: saved ? "Saved as drafts. Nothing changed on the website: approve them in the Hub (Approvals) or with decide_website_change, if allowed." : "Nothing was saved." };
}

export async function decideWebsiteChange(w: Who, a: { id: string; decision: "approve" | "reject" }) {
  await allowChange(w, "approve", a.decision === "approve" ? "publish_content" : "edit_content");
  const ch = await db.query.seoChanges.findFirst({ where: eq(seoChanges.id, uuid(a.id)) });
  if (!ch) throw new ToolError("Website change not found.");
  try {
    if (a.decision === "reject") { await rejectChange(ch.id, by(w)); return { id: ch.id, status: "rejected" }; }
    const r = ch.status === "approved" && ch.applied.held ? await releaseChange(ch.id, by(w)) : await approveChange(ch.id, by(w));
    return { id: ch.id, url: ch.url, field: ch.field, status: r?.status ?? "approved", error: r?.error ?? null };
  } catch (e) {
    if (e instanceof PageChanged) throw new ToolError(`${e.message} Show both texts to the person you work for and approve only if they say so.`);
    throw new ToolError(e instanceof Error ? e.message : "Could not update the change.");
  }
}

export async function decideAdChange(w: Who, a: { id: string; decision: "approve" | "reject" }) {
  await allowChange(w, "approve", a.decision === "approve" ? "publish_content" : "edit_content");
  const ch = await db.query.adChanges.findFirst({ where: eq(adChanges.id, uuid(a.id)) });
  if (!ch) throw new ToolError("Ad-account change not found.");
  try {
    if (a.decision === "reject") { await rejectAdChange(ch.id); return { id: ch.id, status: "rejected" }; }
    const r = await approveAdChange(ch.id, by(w));
    return { id: ch.id, title: ch.title, status: r.status, error: r.error, note: r.status === "live" ? "Applied in the ad account. It can be undone in Ad changes." : "Not applied; see error." };
  } catch (e) { throw new ToolError(e instanceof Error ? e.message : "Could not update the change."); }
}

export async function approveSocialPost(w: Who, a: { id: string; date?: string; time?: string }) {
  await allowChange(w, "approve", "publish_content");
  const { post, before } = await approvePost(uuid(a.id), { when: istDate(a.date, a.time), by: by(w) }).catch((e) => { throw e instanceof ApproveProblem ? new ToolError(e.message) : e; });
  await (await import("./ai-learning")).recordSocialFeedback(before, "approve");
  return { id: post.id, status: "scheduled", publishesAt: post.scheduledAt };
}

/** Reads the live page in depth (headings, query coverage, links, schema, AI content gaps) and saves the analysis. Never changes the website. */
export async function analysePageNow(w: Who, a: { client: string; page: string; keyword?: string; days?: number }) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client);
  const { range, knownPage } = await import("./mcp-tools");
  const { pageEvidence } = await import("./refresh-candidates");
  const { analysePage } = await import("./page-analysis");
  const r = range({ days: a.days ?? 28 }), url = await knownPage(c, a.page);
  try {
    const item = await pageEvidence(c, { start: r.start, end: r.end }, { start: r.prevStart, end: r.prevEnd }, url, a.keyword?.trim().slice(0, 200) || undefined);
    const result = await analysePage(c, { start: r.start, end: r.end }, item);
    return { client: c.name, saved: "Page workbench (used by the next refresh draft for this page)", ...result };
  } catch (e) {
    throw new ToolError(e instanceof Error && !["TimeoutError", "AbortError"].includes(e.name) && e.message !== "fetch failed" ? e.message : "The page could not be read in time. Try again.");
  }
}

/** Starts tracking keywords for a client (with their last 90 days of positions). Changes nothing on the website. */
export async function trackKeywordsTool(w: Who, a: { client: string; keywords: string[]; group?: string; main?: boolean; target_page?: string }) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client);
  const { parseKeywords, cleanGroup } = await import("./rank-math");
  const { addKeywords, MAX_KEYWORDS } = await import("./rank-tracker");
  const list = parseKeywords(a.keywords.join("\n"), MAX_KEYWORDS);
  if (!list.length) throw new ToolError("No usable keywords (each 2–120 characters).");
  const group = cleanGroup(a.group);
  const target = a.target_page?.trim() ? await (await import("./mcp-tools")).pageUrl(c, a.target_page) : null;
  const r = await addKeywords(c, list.map((keyword) => ({ keyword, group })), !!a.main);
  if (target !== null || a.target_page === "") {
    const { setKeywordTarget } = await import("./rank-tracker");
    const ids = (await db.select({ id: rankKeywords.id, keyword: rankKeywords.keyword }).from(rankKeywords).where(eq(rankKeywords.clientId, c.id))).filter((k) => list.includes(k.keyword)).map((k) => k.id);
    await setKeywordTarget(c.id, ids, target);
  }
  let volumes: string | null = null;
  if (r.added) { const { refreshVolumes } = await import("./keyword-data"); volumes = await refreshVolumes(c, list).catch((e) => `search volumes not fetched: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`); }
  return { client: c.name, added: r.added, movedToGroup: r.moved, skipped: r.skipped, limit: MAX_KEYWORDS, volumes, note: `${r.skipped ? `${r.skipped} were already tracked or over the ${MAX_KEYWORDS}-keyword limit. ` : ""}${r.syncError ? `Positions will fill in with the daily sync (Search Console: ${r.syncError}).` : "Last 90 days of positions loaded. See seo_rankings."}` };
}

/** Stops tracking keywords. Their saved position history is deleted. */
export async function untrackKeywordsTool(w: Who, a: { client: string; keywords: string[] }) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client);
  const { normKeyword } = await import("./rank-math");
  const { removeKeyword } = await import("./rank-tracker");
  const want = new Set(a.keywords.map(normKeyword));
  const rows = (await db.select({ id: rankKeywords.id, keyword: rankKeywords.keyword }).from(rankKeywords).where(eq(rankKeywords.clientId, c.id))).filter((k) => want.has(k.keyword));
  for (const k of rows) await removeKeyword(c.id, k.id);
  return { client: c.name, removed: rows.map((k) => k.keyword), notTracked: [...want].filter((k) => !rows.some((r) => r.keyword === k)) };
}

/** Queues a live Google check for tracked keywords (paid via DataForSEO, within the agency's monthly limit). */
/** Checks chosen pages now with Google URL Inspection, Bing and the Hub's own fetch. Read-only on the website; uses the daily inspection limit. */
export async function checkPagesTool(w: Who, a: { client: string; pages: string[]; watch?: boolean }) {
  await allowChange(w, "drafts", "edit_content");
  const c = await resolveClient(a.client);
  const { checkUrls, googleQuotaLeft } = await import("./index-coverage");
  const { pageUrl } = await import("./mcp-tools");
  const { CRAWL } = await import("./crawl-math"), { stateWord } = await import("./index-coverage-math");
  const urls = await Promise.all(a.pages.map((p) => pageUrl(c, p)));
  const out = await checkUrls(c, urls, { watch: a.watch ?? false }).catch((e) => { throw new ToolError(e instanceof Error ? e.message : "Couldn't check those pages."); });
  return { client: c.name, googleInspectionsLeftToday: await googleQuotaLeft(c).catch(() => null), pages: out.map((r) => ({ url: r.url, addedToWatchList: r.added && (a.watch ?? false), google: r.google, bing: ["indexed", "not_indexed", "error"].includes(r.bing) ? stateWord("bing", r.bing) : r.bing, pageCheck: CRAWL[r.crawl as keyof typeof CRAWL]?.label ?? r.crawl })), note: "Full facts for each page: index_coverage with show=all and contains, or page_analysis." };
}

export async function checkLivePositionsTool(w: Who, a: { client: string; keywords?: string[] }) {
  await allowChange(w, "drafts", "manage_clients");
  const c = await resolveClient(a.client);
  const { normKeyword } = await import("./rank-math");
  const { postSerpChecks, collectSerpResults } = await import("./keyword-data");
  const all = await db.select({ id: rankKeywords.id, keyword: rankKeywords.keyword }).from(rankKeywords).where(eq(rankKeywords.clientId, c.id));
  const want = a.keywords?.length ? new Set(a.keywords.map(normKeyword)) : null;
  const ids = all.filter((k) => !want || want.has(k.keyword)).map((k) => k.id);
  if (!ids.length) throw new ToolError(want ? "None of those keywords are tracked. Track them first with track_keywords." : "No keywords are tracked for this client.");
  await collectSerpResults();
  const r = await postSerpChecks(c, { only: ids });
  if (r === null) throw new ToolError("DataForSEO is not connected (Settings → Connections → Keyword data).");
  return { client: c.name, result: r, note: "Results usually arrive within 15–45 minutes; then seo_rankings shows livePosition and competitors." };
}
