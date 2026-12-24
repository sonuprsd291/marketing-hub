import { and, desc, eq, inArray } from "drizzle-orm";
import { db, clients, keywordStats, pageStats, contentIdeas, type Client, type ContentIdea } from "../db";
import { aiJson, brandContext } from "../ai";
import { isConfigured, getSetting } from "../settings";
import { clientImpressionAnomaly } from "../seo-anomaly-db";
import { adDataFacts, DATA_RULES } from "../ad-data";
import { GOOGLE_SHAPE, normalizeGoogle, googleBrief, type GoogleAssets } from "../google-ad-assets";
import { META_SHAPE, normalizeMeta, metaBrief, type MetaAssets } from "../meta-ad-assets";
import { completedCtrPages } from "../ctr-done";
import { pageKey } from "../ctr-helpers";
import { weeklySwitches } from "../weekly-flow";
import { mondayIdeaPlan } from "../weekly-flow-policy";
import { knownIdeas } from "../idea-memory";
import { freshIdeas } from "../idea-dedupe";

/** Max open (new) ideas per client so triage stays possible. */
export const MAX_OPEN_IDEAS = 15;

import { seoChecks, SEO_RULES, LEGACY_SEO_PROMPT } from "../opportunity-rules";
import { siteCtrCurve, benchmarkCtr } from "../ctr-benchmark";
import { clientBrandTerms, isBranded } from "../seo-insights-math";
import { frozenPages } from "../seo-safe";
import { pageKeyOf } from "../seo-safe-rules";
import { targetKeywords } from "../target-keywords";
import { adviceOf, allowedIdeas } from "../advice";
import { targetsFirst, targetLevel, pageLevel, targetsBrief } from "../target-keywords-math";
import { pushGoal } from "../seo-queue-rules";
export {expectedCtr} from "../opportunity-rules";

export async function seoOpportunities(clientId: string) {
  const [keywords, pages, client] = await Promise.all([
    db.select().from(keywordStats).where(eq(keywordStats.clientId, clientId)).orderBy(desc(keywordStats.impressions)),
    db.select().from(pageStats).where(eq(pageStats.clientId, clientId)).orderBy(desc(pageStats.impressions)),
    db.query.clients.findFirst({ where: eq(clients.id, clientId) }),
  ]);
  const terms = client ? clientBrandTerms(client) : [];
  const curve = siteCtrCurve(keywords, (q) => terms.length > 0 && isBranded(q, terms));
  // Target keywords first (main, then tracked), each list otherwise in its usual order.
  const targets = await targetKeywords(clientId), advice = await adviceOf(clientId), fits = (k: { query: string }) => !advice?.keyword(k.query);
  const kwFirst = <T extends { query: string }>(xs: T[]) => targetsFirst(xs, (k) => targetLevel(k.query, targets));
  const pageFirst = <T extends { page: string }>(xs: T[]) => targetsFirst(xs, (p) => pageLevel(p.page, targets));
  const ctrFixes = pageFirst(pages.filter((p) => seoChecks.ctr(p, curve))).slice(0, SEO_RULES.ctr.limit);
  const striking = kwFirst(keywords.filter((k) => seoChecks.striking(k) && fits(k))).slice(0, SEO_RULES.striking.limit);
  const declining = pageFirst(pages.filter(seoChecks.declining).sort((a, b) => b.prevClicks - b.clicks - (a.prevClicks - a.clicks))).slice(0, SEO_RULES.declining.limit);
  const quickWins = kwFirst(keywords.filter((k) => seoChecks.quickWin(k) && fits(k))).slice(0, SEO_RULES.quickWin.limit);
  return { keywords, pages, ctrFixes, striking, declining, quickWins, curve, targets };
}

type AiIdeas = {
  ctrFixes?: { page: string; title: string; metaDescription: string; reason?: string }[];
  blogIdeas?: { title: string; brief: string; keywords: string[] }[];
  refreshes?: { page: string; brief: string }[];
};

/** Turn GSC opportunities into actionable content tasks. Returns number created. */
export async function generateContentIdeas(clientId: string, opts: { weekly?: boolean } = {}) {
  const c = await db.query.clients.findFirst({ where: eq(clients.id, clientId) });
  if (!c) throw new Error("Client not found");
  // The Monday run writes only what no weekly automation already covers, so nothing is suggested twice.
  // Pressing "Generate SEO tasks" by hand always runs everything.
  const plan = opts.weekly ? mondayIdeaPlan(await weeklySwitches(c)) : { run: true, ctr: true, refresh: true, articles: true };
  if (!plan.run) return 0;
  const anomaly = await clientImpressionAnomaly(c.id).catch(() => null);
  const { ctrFixes: allCtr, striking: allStriking, declining: allDeclining, curve, targets } = await seoOpportunities(c.id);
  // Pages changed in the last four weeks wait until their result can be read.
  const frozen = await frozenPages(c.id), open = (p: { page: string }) => !frozen.has(pageKeyOf(p.page));
  const rawCtr = plan.ctr ? allCtr.filter(open) : [], striking = plan.articles ? allStriking : [], declining = plan.refresh ? allDeclining.filter(open) : [];
  // Pages whose title/description work is already done are not suggested again.
  const completed = await completedCtrPages(c.id);
  const ctrFixes = anomaly?.spike ? [] : rawCtr.filter((p) => !completed.has(pageKey(p.page))); // CTR is unreliable while impressions are inflated
  if (!ctrFixes.length && !striking.length && !declining.length) return 0;

  let ideas: AiIdeas;
  if (await isConfigured.ai()) {
    ideas = await aiJson<AiIdeas>(
      LEGACY_SEO_PROMPT,
      `${brandContext(c)}
${targets.length ? `\n${targetsBrief(targets)} Put ideas for these first; never write a new article for a target keyword another page already ranks for (improve that page instead).\n` : ""}
Pages with below-expected CTR (page | position | impressions | ctr%):
${ctrFixes.map((p) => `${p.page} | ${p.position.toFixed(1)} | ${p.impressions} | ${p.ctr.toFixed(2)}`).join("\n") || "none"}

Striking-distance keywords, positions 8-20 (query | position | impressions):
${striking.map((k) => `${k.query} | ${k.position.toFixed(1)} | ${k.impressions}`).join("\n") || "none"}

Pages losing traffic (page | clicks now | clicks prev 28d):
${declining.map((p) => `${p.page} | ${p.clicks} | ${p.prevClicks}`).join("\n") || "none"}`,
      3000,
    );
  } else {
    ideas = {
      ctrFixes: ctrFixes.map((p) => ({
        page: p.page,
        title: "Rewrite title tag to be more compelling",
        metaDescription: "Add a benefit-led meta description with a clear call to action.",
        reason: `Position ${p.position.toFixed(1)} but CTR only ${p.ctr.toFixed(2)}% (this site's non-brand searches at that position get ~${benchmarkCtr(p.position, curve)}%).`,
      })),
      blogIdeas: striking.slice(0, 5).map((k) => ({
        title: `Create/expand content for “${k.query}”`,
        brief: `Ranking at position ${k.position.toFixed(1)} with ${k.impressions} impressions. A dedicated, in-depth section or article could help it move ${pushGoal(k.position) ?? "up"}.`,
        keywords: [k.query],
      })),
      refreshes: declining.map((p) => ({
        page: p.page,
        brief: `Clicks fell from ${p.prevClicks} to ${p.clicks}. Check for outdated details, answer the searches it is losing, and improve internal links. Change the updated date only after a real update.`,
      })),
    };
  }

  const existing = await db
    .select({ title: contentIdeas.title, type: contentIdeas.type, status: contentIdeas.status, data: contentIdeas.data })
    .from(contentIdeas)
    .where(and(eq(contentIdeas.clientId, c.id), inArray(contentIdeas.status, ["new", "approved"])));
  const normPage = (u?: string) => (u ?? "").replace(/^https?:\/\/(www\.)?/, "").replace(/[/?#].*$/, (m) => m).replace(/\/$/, "");
  const taken = new Set(existing.map((e) => `${e.type}:${(e.data as { page?: string }).page ?? e.title}`));
  // One open page-level item per page across ctr_fix and refresh.
  const pagesTaken = new Set(existing.filter((e) => e.type === "ctr_fix" || e.type === "refresh").map((e) => normPage((e.data as { page?: string }).page)));
  const room = Math.max(0, MAX_OPEN_IDEAS - existing.filter((e) => e.status === "new").length);

  const rows: (typeof contentIdeas.$inferInsert)[] = [];
  const claimPage = (page: string) => { const k = normPage(page); if (pagesTaken.has(k)) return false; pagesTaken.add(k); return true; };
  // Highest-value first: traffic losses, then CTR fixes, then new articles.
  for (const r of ideas.refreshes ?? []) {
    if (taken.has(`refresh:${r.page}`) || !claimPage(r.page)) continue;
    rows.push({
      clientId: c.id,
      type: "refresh",
      title: `Refresh ${r.page.replace(/^https?:\/\/[^/]+/, "") || "/"}`,
      brief: r.brief,
      data: { page: r.page },
    });
  }
  for (const f of anomaly?.spike ? [] : ideas.ctrFixes ?? []) {
    if (completed.has(pageKey(f.page)) || taken.has(`ctr_fix:${f.page}`) || !claimPage(f.page)) continue;
    const stat = ctrFixes.find((p) => p.page === f.page);
    rows.push({
      clientId: c.id,
      type: "ctr_fix",
      title: `New title & meta for ${f.page.replace(/^https?:\/\/[^/]+/, "") || "/"}`,
      brief: `Title: ${f.title}\nMeta description: ${f.metaDescription}${f.reason ? `\n\nWhy: ${f.reason}` : ""}`,
      data: { page: f.page, title: f.title, metaDescription: f.metaDescription, position: stat?.position, ctr: stat?.ctr, impressions: stat?.impressions },
    });
  }
  for (const b of ideas.blogIdeas ?? []) {
    if (taken.has(`blog:${b.title}`)) continue;
    rows.push({ clientId: c.id, type: "blog", title: b.title, brief: b.brief, keywords: b.keywords ?? [] });
  }
  // Same rule as every other idea source: no page or topic that is already in the list (open, or done/dismissed in the last 90 days).
  const fresh = await allowedIdeas(c.id, freshIdeas(rows as (typeof rows[number] & { title: string })[], await knownIdeas(c.id)));
  rows.splice(0, rows.length, ...fresh);
  rows.length = Math.min(rows.length, room);
  // Per-client auto mode: low-risk title/meta rewrites go straight to the task queue.
  if ((await getSetting(`seo_auto_approve:${c.id}`)) === "1" && !anomaly?.spike) {
    for (const r of rows) if (r.type === "ctr_fix") { r.status = "approved"; r.data = { ...(r.data as object), auto: true }; }
  }
  if (rows.length) await db.insert(contentIdeas).values(rows);
  return rows.length;
}

type AdCopy = { headlines: string[]; primaryTexts?: string[]; descriptions?: string[]; insights?: string[]; changes?: { change: string; reason: string }[] };
const adShape = (platform: "meta" | "google") => platform === "google"
  ? GOOGLE_SHAPE
  : META_SHAPE;
/** Pages Google sitelinks may point to: the client's real pages from Search Console, best first. */
async function sitePages(c: Client) {
  const rows = await db.select({ page: pageStats.page }).from(pageStats).where(eq(pageStats.clientId, c.id)).orderBy(desc(pageStats.clicks)).limit(40).catch(() => []);
  const pages = rows.map((r) => r.page);
  if (!pages.length && c.website) pages.push(c.website);
  return pages.length ? `\nWEBSITE PAGES (sitelink and carousel URLs must come from this list):\n${pages.join("\n")}` : "\nWEBSITE PAGES: none known; leave sitelink and carousel url empty.";
}
/** Google copy is normalised into every asset type; Meta copy is kept as returned. */
const finishCopy = (copy: AdCopy, platform: "meta" | "google"): AdCopy => ({ ...(platform === "google" ? normalizeGoogle(copy as Record<string, unknown>) : normalizeMeta(copy as Record<string, unknown>)), insights: copy.insights, changes: copy.changes });
const adBrief = (copy: AdCopy, platform: "meta" | "google" = "meta") => platform === "google" ? googleBrief(copy as unknown as GoogleAssets) : (copy as unknown as MetaAssets).primaryTexts?.length ? metaBrief(copy as unknown as MetaAssets) : [
  "Headlines:",
  ...copy.headlines.map((h) => `- ${h}`),
  ...(copy.primaryTexts?.length ? ["", "Primary texts:", ...copy.primaryTexts.map((t) => `- ${t}`)] : []),
  ...(copy.descriptions?.length ? ["", "Descriptions:", ...copy.descriptions.map((t) => `- ${t}`)] : []),
].join("\n");

/** AI ad copy variants for Meta / Google, grounded in the client's real ad data, saved as a content idea. */
export async function generateAdCopy(c: Client, input: { offer: string; platform: "meta" | "google"; audience?: string }) {
  const facts = await adDataFacts(c, input.platform).catch(() => ({ text: "", has: false }));
  const copy = finishCopy(await aiJson<AdCopy>(
    `You write ${input.platform === "google" ? "a complete Google Ads asset set (responsive search ad, Performance Max text and all extensions/assets). Count characters carefully and stay within every limit" : "a complete set of high-converting Meta (Facebook + Instagram) ad text assets. Count characters carefully and stay within every limit"}. Return JSON {${adShape(input.platform)},"insights":[up to 3 short strings saying how the performance data shaped the copy; empty if no data]}. ${DATA_RULES}`,
    `${brandContext(c)}\nOffer / product: ${input.offer}\nTarget audience: ${input.audience || "not specified"}${await sitePages(c)}\n\nPerformance data:\n${facts.has ? facts.text : "None available yet. Write from the brand profile only."}`,
    4000,
  ), input.platform);
  const [row] = await db
    .insert(contentIdeas)
    .values({ clientId: c.id, type: "ad_copy", title: `${input.platform === "google" ? "Google" : "Meta"} ad copy: ${input.offer.slice(0, 80)}`, brief: adBrief(copy, input.platform), data: { ...copy, ...input, usedData: facts.has } })
    .returning();
  return row;
}

/** Revises an existing ad-copy draft using current ad performance. The previous text is kept so it can be restored. */
export async function improveAdCopy(c: Client, idea: ContentIdea) {
  const d = idea.data as Record<string, unknown>;
  const platform = d.platform === "google" ? "google" : "meta";
  const facts = await adDataFacts(c, platform);
  if (!facts.has) throw new Error("There is no ad or search data for this client yet, so there is nothing to base changes on.");
  const copy = finishCopy(await aiJson<AdCopy>(
    `You are improving existing ${platform === "google" ? "Google Search" : "Meta"} ad copy using real performance data. Keep the offer, brand voice and the same number of items. Return JSON {${adShape(platform)},"changes":[up to 5 objects {"change":what you changed,"reason":why, citing a number or fact from the data}]}. Only change what the data supports; leave strong lines as they are. ${DATA_RULES}`,
    `${brandContext(c)}\nOffer / product: ${String(d.offer ?? idea.title)}\nTarget audience: ${String(d.audience || "not specified")}${await sitePages(c)}\n\nCurrent copy:\n${idea.brief ?? ""}\n\nPerformance data:\n${facts.text}`,
    4000,
  ), platform);
  const { insights: _i, changes: _c, ...fresh } = copy;
  const prev = Object.fromEntries(Object.keys(fresh).map((k) => [k, d[k]]));
  const [row] = await db.update(contentIdeas).set({
    brief: adBrief(copy, platform),
    data: { ...d, ...fresh, changes: copy.changes ?? [], previousBrief: idea.brief, previous: prev, improvedAt: new Date().toISOString() },
  }).where(eq(contentIdeas.id, idea.id)).returning();
  return row;
}

/** Puts back the text from before the last data-based improvement. */
export async function restoreAdCopy(idea: ContentIdea) {
  const d = idea.data as Record<string, unknown>;
  if (typeof d.previousBrief !== "string") throw new Error("There is no earlier version to restore.");
  const { previousBrief, previous, changes, improvedAt, ...rest } = d;
  const prev = (previous ?? {}) as Record<string, unknown>;
  await db.update(contentIdeas).set({ brief: previousBrief, data: { ...rest, ...prev } }).where(eq(contentIdeas.id, idea.id));
}
