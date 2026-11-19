import { and, desc, eq, inArray } from "drizzle-orm";
import { db, clients, keywordStats, pageStats, contentIdeas, type Client } from "../db";
import { aiJson, brandContext } from "../ai";
import { isConfigured, getSetting } from "../settings";
import { clientImpressionAnomaly } from "../seo-anomaly-db";

/** Max open (new) ideas per client so triage stays possible. */
export const MAX_OPEN_IDEAS = 15;

import { expectedCtr, seoChecks, SEO_RULES, LEGACY_SEO_PROMPT } from "../opportunity-rules";
export {expectedCtr} from "../opportunity-rules";

export async function seoOpportunities(clientId: string) {
  const [keywords, pages] = await Promise.all([
    db.select().from(keywordStats).where(eq(keywordStats.clientId, clientId)).orderBy(desc(keywordStats.impressions)),
    db.select().from(pageStats).where(eq(pageStats.clientId, clientId)).orderBy(desc(pageStats.impressions)),
  ]);
  const ctrFixes = pages
    .filter(seoChecks.ctr)
    .slice(0, SEO_RULES.ctr.limit);
  const striking = keywords.filter(seoChecks.striking).slice(0, SEO_RULES.striking.limit);
  const declining = pages
    .filter(seoChecks.declining)
    .sort((a, b) => b.prevClicks - b.clicks - (a.prevClicks - a.clicks))
    .slice(0, SEO_RULES.declining.limit);
  const quickWins = keywords.filter(seoChecks.quickWin).slice(0, SEO_RULES.quickWin.limit);
  return { keywords, pages, ctrFixes, striking, declining, quickWins };
}

type AiIdeas = {
  ctrFixes?: { page: string; title: string; metaDescription: string; reason?: string }[];
  blogIdeas?: { title: string; brief: string; keywords: string[] }[];
  refreshes?: { page: string; brief: string }[];
};

/** Turn GSC opportunities into actionable content tasks. Returns number created. */
export async function generateContentIdeas(clientId: string) {
  const c = await db.query.clients.findFirst({ where: eq(clients.id, clientId) });
  if (!c) throw new Error("Client not found");
  const anomaly = await clientImpressionAnomaly(c.id).catch(() => null);
  const { ctrFixes: rawCtr, striking, declining } = await seoOpportunities(c.id);
  const ctrFixes = anomaly?.spike ? [] : rawCtr; // CTR is unreliable while impressions are inflated
  if (!ctrFixes.length && !striking.length && !declining.length) return 0;

  let ideas: AiIdeas;
  if (await isConfigured.ai()) {
    ideas = await aiJson<AiIdeas>(
      LEGACY_SEO_PROMPT,
      `${brandContext(c)}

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
        reason: `Position ${p.position.toFixed(1)} but CTR only ${p.ctr.toFixed(2)}% (expected ~${expectedCtr(p.position)}%).`,
      })),
      blogIdeas: striking.slice(0, 5).map((k) => ({
        title: `Create/expand content for “${k.query}”`,
        brief: `Ranking at position ${k.position.toFixed(1)} with ${k.impressions} impressions. A dedicated, in-depth section or article could move this onto page 1.`,
        keywords: [k.query],
      })),
      refreshes: declining.map((p) => ({
        page: p.page,
        brief: `Clicks fell from ${p.prevClicks} to ${p.clicks}. Update facts, add fresh sections, improve internal links.`,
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
    if (taken.has(`ctr_fix:${f.page}`) || !claimPage(f.page)) continue;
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
  rows.length = Math.min(rows.length, room);
  // Per-client auto mode: low-risk title/meta rewrites go straight to the task queue.
  if ((await getSetting(`seo_auto_approve:${c.id}`)) === "1" && !anomaly?.spike) {
    for (const r of rows) if (r.type === "ctr_fix") { r.status = "approved"; r.data = { ...(r.data as object), auto: true }; }
  }
  if (rows.length) await db.insert(contentIdeas).values(rows);
  return rows.length;
}

/** AI ad copy variants for Meta / Google, saved as a content idea. */
export async function generateAdCopy(c: Client, input: { offer: string; platform: "meta" | "google"; audience?: string }) {
  type Copy = { headlines: string[]; primaryTexts?: string[]; descriptions?: string[] };
  const copy = await aiJson<Copy>(
    input.platform === "google"
      ? `You write Google Search responsive ad copy. Return JSON {"headlines":[10 items, each <=30 chars],"descriptions":[4 items, each <=90 chars]}.`
      : `You write high-converting Meta (Facebook/Instagram) ad copy. Return JSON {"headlines":[5 items, <=40 chars],"primaryTexts":[3 variations: one short, one story-led, one benefit list; each <=500 chars]}.`,
    `${brandContext(c)}\nOffer / product: ${input.offer}\nTarget audience: ${input.audience || "not specified"}`,
  );
  const brief = [
    "Headlines:",
    ...copy.headlines.map((h) => `- ${h}`),
    ...(copy.primaryTexts?.length ? ["", "Primary texts:", ...copy.primaryTexts.map((t) => `- ${t}`)] : []),
    ...(copy.descriptions?.length ? ["", "Descriptions:", ...copy.descriptions.map((t) => `- ${t}`)] : []),
  ].join("\n");
  const [row] = await db
    .insert(contentIdeas)
    .values({ clientId: c.id, type: "ad_copy", title: `${input.platform === "google" ? "Google" : "Meta"} ad copy: ${input.offer.slice(0, 80)}`, brief, data: { ...copy, ...input } })
    .returning();
  return row;
}
