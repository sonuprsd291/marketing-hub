import { and, desc, eq, inArray } from "drizzle-orm";
import { db, clients, keywordStats, pageStats, contentIdeas, type Client } from "../db";
import { aiJson, brandContext } from "../ai";
import { isConfigured } from "../settings";

/** Rough organic CTR benchmark by position (%). */
export function expectedCtr(position: number) {
  const curve = [0, 28, 15, 11, 8, 6, 5, 4, 3.2, 2.6, 2.2];
  if (position <= 1) return curve[1];
  if (position <= 10) return curve[Math.round(position)];
  if (position <= 20) return 1;
  return 0.5;
}

export async function seoOpportunities(clientId: string) {
  const [keywords, pages] = await Promise.all([
    db.select().from(keywordStats).where(eq(keywordStats.clientId, clientId)).orderBy(desc(keywordStats.impressions)),
    db.select().from(pageStats).where(eq(pageStats.clientId, clientId)).orderBy(desc(pageStats.impressions)),
  ]);
  const ctrFixes = pages
    .filter((p) => p.position >= 1.5 && p.position <= 15 && p.impressions >= 100 && p.ctr < expectedCtr(p.position) * 0.6)
    .slice(0, 6);
  const striking = keywords.filter((k) => k.position >= 8 && k.position <= 20 && k.impressions >= 30).slice(0, 15);
  const declining = pages
    .filter((p) => p.prevClicks >= 20 && p.clicks < p.prevClicks * 0.7)
    .sort((a, b) => b.prevClicks - b.clicks - (a.prevClicks - a.clicks))
    .slice(0, 6);
  const quickWins = keywords.filter((k) => k.position > 3 && k.position < 8 && k.impressions >= 50).slice(0, 10);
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
  const { ctrFixes, striking, declining } = await seoOpportunities(c.id);
  if (!ctrFixes.length && !striking.length && !declining.length) return 0;

  let ideas: AiIdeas;
  if (await isConfigured.ai()) {
    ideas = await aiJson<AiIdeas>(
      `You are an SEO strategist. Using real Google Search Console data, produce actionable content tasks.
Return JSON: {"ctrFixes":[{"page","title"(<=60 chars),"metaDescription"(<=155 chars),"reason"}],
"blogIdeas":[{"title","brief"(3-5 sentences: angle, sections to cover, search intent),"keywords":[...]}] (3-5 ideas, cluster related keywords),
"refreshes":[{"page","brief"(what to update and why)}]}.
Match the brand voice. Only use pages/keywords provided.`,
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
    .select({ title: contentIdeas.title, type: contentIdeas.type, data: contentIdeas.data })
    .from(contentIdeas)
    .where(and(eq(contentIdeas.clientId, c.id), inArray(contentIdeas.status, ["new", "approved"])));
  const taken = new Set(existing.map((e) => `${e.type}:${(e.data as { page?: string }).page ?? e.title}`));

  const rows: (typeof contentIdeas.$inferInsert)[] = [];
  for (const f of ideas.ctrFixes ?? []) {
    if (taken.has(`ctr_fix:${f.page}`)) continue;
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
  for (const r of ideas.refreshes ?? []) {
    if (taken.has(`refresh:${r.page}`)) continue;
    rows.push({
      clientId: c.id,
      type: "refresh",
      title: `Refresh ${r.page.replace(/^https?:\/\/[^/]+/, "") || "/"}`,
      brief: r.brief,
      data: { page: r.page },
    });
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
