import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, gbpChecks, gbpProducts, seoKeywords, seoServices, type Client } from "./db";
import { hostOf } from "./keyword-data-math";
import { keywordPlan, profileTexts, words, type KeywordRow, type PlannedKeyword } from "./gbp-items-rules";
import type { ProfileValues } from "./gbp-profile-rules";

export type Keywords = PlannedKeyword[];
/**
 * The client's best keywords for one profile and where the profile already uses them: the ones a person kept in the SEO keyword sheet,
 * else what people searched when Google showed this profile.
 */
export async function profileKeywordPlan(c: Client, location: string, values: Pick<ProfileValues, "categories" | "services" | "description">): Promise<Keywords> {
  const [kept, products, check] = await Promise.all([
    db.select({ keyword: seoKeywords.keyword, searches: seoKeywords.searches, priority: seoKeywords.priority, page: seoKeywords.gscPage, intent: seoKeywords.intent }).from(seoKeywords).where(and(eq(seoKeywords.clientId, c.id), eq(seoKeywords.verdict, "keep"), inArray(seoKeywords.intent, ["transactional", "commercial"]))),
    db.select({ name: gbpProducts.name, description: gbpProducts.description }).from(gbpProducts).where(eq(gbpProducts.clientId, c.id)),
    db.query.gbpChecks.findFirst({ where: and(eq(gbpChecks.clientId, c.id), eq(gbpChecks.location, location)) }),
  ]);
  const brand = new Set(words(c.name)), own = (k: string) => { const w = words(k); return w.length > 0 && w.every((x) => brand.has(x)); };
  const rows: KeywordRow[] = kept.length ? kept : (check?.keywords?.rows ?? []).slice(0, 40).map((r) => ({ keyword: r.keyword, searches: null }));
  return keywordPlan(rows.filter((r) => !own(r.keyword)), [...profileTexts(values), { label: "Products", texts: products.map((p) => `${p.name} ${p.description}`) }]);
}
/** For a prompt. Google drops profiles that repeat keywords, so each is offered once and only where it is true. */
export function keywordNotes(plan: Keywords): string {
  if (!plan.length) return "";
  const line = (k: PlannedKeyword) => `- ${k.keyword}${k.usedIn.length ? "" : " (not on the profile yet)"}`;
  return `\nWhat customers search for. Work in the ones that truthfully describe this business, in natural sentences, each at most once. Skip any that name something it doesn't offer. Never list keywords:\n${[...plan].sort((a, b) => a.usedIn.length - b.usedIn.length).map(line).join("\n")}`;
}
/** The client's own page for a keyword, when Search Console knows one. */
export const pageFor = (c: Client, plan: Keywords, keyword: string) => { const p = plan.find((k) => k.keyword.toLowerCase() === keyword.trim().toLowerCase())?.page; return p && c.website && hostOf(p) === hostOf(c.website) ? p : null; };
export const savedServices = (clientId: string) => db.select({ name: seoServices.name }).from(seoServices).where(eq(seoServices.clientId, clientId));
