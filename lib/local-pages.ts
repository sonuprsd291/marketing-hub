import "server-only";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { aiJson, brandContext } from "./ai";
import { learnedContext } from "./ai-learning";
import { daysAgo } from "./dates";
import { db, contentIdeas, gbpChecks, gscFacts, seoServices, type Client, type ContentIdea } from "./db";
import { CONTENT_STANDARD, unfilledMarkers } from "./editorial-policy";
import { profilePlaces } from "./gbp-profile";
import { DAYS, dayName, hoursText, serviceTitle, slug } from "./gbp-profile-rules";
import { gbpEditable } from "./integrations/google-business";
import { MAX_SHARED, branchPages, cityOf, cityPages, servedCities, sharedWording } from "./local-pages-rules";
import { pageList } from "./page-list";
import { readPageMarkdown } from "./page-reader";
import { internalLinkPlan } from "./seo-write";
import { customerNotes } from "./local-growth";

/** Branch and city pages: finds the ones missing on the website and drafts them. A draft reaches the website only as an unpublished page, after approval. */

/** What the Hub adds itself from the profile (address, phone, hours, map), so the AI can't get it wrong. */
export type LocalPageData = { place: string; city: string; location: string | null; seoTitle: string; metaDescription: string; slug: string; article: string; details: string; photos: string[] };
const dataOf = (i: ContentIdea) => i.data as unknown as LocalPageData & { sentTo?: { url: string } };
export const localPageText = (i: ContentIdea) => [dataOf(i).article, dataOf(i).details].filter(Boolean).join("\n\n");

const draftsOf = (clientId: string) => db.select().from(contentIdeas).where(and(eq(contentIdeas.clientId, clientId), eq(contentIdeas.type, "local_page"), inArray(contentIdeas.status, ["new", "approved"])));

async function citySearches(clientId: string, cities: string[]) {
  if (!cities.length) return [];
  const rows = await db.select({ query: gscFacts.query, n: sql<number>`sum(${gscFacts.impressions})::int` }).from(gscFacts)
    .where(and(eq(gscFacts.clientId, clientId), gte(gscFacts.date, daysAgo(90)), sql`(${sql.join(cities.map((c) => sql`(' ' || ${gscFacts.query} || ' ') like ${`% ${c.toLowerCase().replace(/[%_\\]/g, " ")} %`}`), sql` or `)})`)).groupBy(gscFacts.query);
  return cities.map((city) => ({ city, searches: rows.filter((r) => ` ${r.query} `.includes(` ${city.toLowerCase()} `)).reduce((n, r) => n + r.n, 0) }));
}

export async function localPagesReport(c: Client) {
  const [places, list, checks, services, drafts] = await Promise.all([profilePlaces(c.id), pageList(c.id), db.select().from(gbpChecks).where(eq(gbpChecks.clientId, c.id)), db.select({ areas: seoServices.areas }).from(seoServices).where(eq(seoServices.clientId, c.id)), draftsOf(c.id)]);
  const branches = branchPages(places.map((p) => { const f = checks.find((x) => x.location === p.id)?.facts; return { location: p.id, label: p.label, address: p.address, website: f?.website ?? null, status: f?.link?.status ?? null }; }), list.pages, c.website);
  const cities = cityPages(await citySearches(c.id, servedCities([...services.flatMap((s) => s.areas), c.businessProfile?.markets ?? ""], places.map((p) => cityOf(p.address)))), list.pages);
  const draftFor = (key: string) => drafts.find((d) => dataOf(d).place === key) ?? null;
  return {
    pagesKnown: list.pages.length, readAt: list.readAt,
    branches: branches.map((b) => ({ ...b, draft: draftFor(b.location) })), cities: cities.map((x) => ({ ...x, draft: draftFor(slug(x.city)) })),
  };
}

/** The page this text is too close to, when there is one: other drafts, and the site's other branch and city pages. */
async function tooClose(c: Client, place: string, text: string): Promise<{ name: string; shared: number } | null> {
  const { branches, cities } = await localPagesReport(c), all = [...branches.map((b) => ({ key: b.location, name: b.label, ...b })), ...cities.map((x) => ({ key: slug(x.city), name: x.city, ...x }))].filter((x) => x.key !== place);
  const names = [...branches.flatMap((b) => [b.city, b.label]), ...cities.map((x) => x.city)];
  const others = all.flatMap((x) => (x.draft ? [{ name: `the ${x.name} draft`, text: dataOf(x.draft).article }] : []));
  await Promise.all([...new Map(all.flatMap((x) => (x.page ? [[x.page, x.name] as const] : [])))].slice(0, 6).map(async ([page, name]) => { const live = await readPageMarkdown(c, page).catch(() => null); if (live) others.push({ name: `the ${name} page`, text: live.text }); }));
  return others.map((o) => ({ ...o, shared: sharedWording(text, o.text, names) })).filter((o) => o.shared > MAX_SHARED).sort((a, b) => b.shared - a.shared)[0] ?? null;
}

const output = z.object({ title: z.string().min(5).max(180), seoTitle: z.string().min(5).max(90), metaDescription: z.string().min(20).max(200), article: z.string().min(600).max(30000), photos: z.array(z.string().max(200)).max(8).default([]) });
const PROMPT = `You write one page of a local business's website about one branch or one city. ${CONTENT_STANDARD}
PAGE RULES
- This is a service page for people near this place who want to call, visit or book. 500 to 900 words. Not a blog article.
- Use ONLY the supplied facts. Never invent landmarks, distances, response times, prices, brands, staff, reviews, years or customer numbers. If a useful fact is missing, leave it out; do not write placeholders.
- Build the page around what the team said is special about this place. It must read differently from the business's other pages, not like the same page with another city name.
- Do not write the address, phone number, opening hours or a map: they are added below your text.
- Markdown with ## headings, no H1. Links only from internalLinkChoices, two to five where they help.
- title: the page heading, with the main service and the place. seoTitle: up to 60 characters. metaDescription: up to 155 characters.
- photos: three to five real photos the team should take for this page (what to show), as short phrases.
Return JSON {title, seoTitle, metaDescription, article, photos}.`;

export async function draftLocalPage(c: Client, target: { location?: string; city?: string }, notes: string) {
  const places = await profilePlaces(c.id), branch = target.location ? places.find((p) => p.id === target.location) : null;
  if (target.location && !branch) throw new Error("That location isn't linked to this client any more.");
  if (!branch && !target.city) throw new Error("Choose a branch or city.");
  if (!branch && notes.trim().length < 40) throw new Error("Say what you really do in this city first (work done, areas covered, pickup or visits). Without that the page is a copy, and Google treats copies as spam.");
  const raw = branch ? await gbpEditable(branch.id) : null, city = branch ? cityOf(branch.address) : target.city!, place = branch ? branch.id : slug(city);
  const saved = await db.select({ name: seoServices.name }).from(seoServices).where(eq(seoServices.clientId, c.id));
  const services = [...new Map([...(raw?.serviceItems ?? []).map(serviceTitle), ...saved.map((s) => s.name)].map((s) => [slug(s), s])).values()].slice(0, 40);
  const links = await internalLinkPlan(c, [city, ...services.slice(0, 6)]);
  const facts = { business: brandContext(c) + (await learnedContext(c.id, "website_copy")) + (await customerNotes(c.id)), ...(branch ? { branch: branch.title, address: branch.address } : { city, nearestBranches: places.map((p) => `${p.title}, ${p.address}`).slice(0, 5) }), services, whatIsSpecialHere: notes || "Nothing supplied", internalLinkChoices: links.choices };
  let note = "", made: z.infer<typeof output> | null = null, close: Awaited<ReturnType<typeof tooClose>> = null;
  for (let i = 0; i < 2; i++) {
    const r = output.safeParse(await aiJson(PROMPT, JSON.stringify(note ? { ...facts, lastTryProblem: note } : facts), 5000, { timeoutMs: 180000, feature: "website_copy" }));
    if (!r.success) { note = "The answer didn't have every field with enough text."; continue; }
    made = { ...r.data, article: links.keep(r.data.article) };
    close = await tooClose(c, place, made.article);
    if (!close) break;
    note = `The text repeats ${close.name} too closely. Use a different structure, order and wording, and lead with what is special about this place.`;
  }
  if (!made) throw new Error("AI didn't return a complete page. Try again.");
  if (close) throw new Error(`The draft was too close to ${close.name}, so it wasn't saved: Google treats copies as spam. Add more about what is different here, then try again.`);
  const hours = raw?.regularHours?.periods?.length ? hoursText(raw.regularHours.periods) : null, maps = raw?.metadata?.mapsUri ?? branch?.mapsUri;
  const details = branch ? [`## Visit us`, `**${branch.title}**`, branch.address, raw?.phoneNumbers?.primaryPhone && `Phone: ${raw.phoneNumbers.primaryPhone}`, hours && `### Opening hours\n\n${DAYS.map((d) => `- ${dayName(d)}: ${hours[d] || "Closed"}`).join("\n")}`, maps?.startsWith("https://") && `[See it on Google Maps](${maps})`].filter(Boolean).join("\n\n") : "";
  const data = { channel: "seo", kind: "local_page", automation: true, source: "ai", place, city, location: branch?.id ?? null, seoTitle: made.seoTitle, metaDescription: made.metaDescription, slug: slug(made.title).slice(0, 80), article: made.article, details, photos: made.photos };
  await db.transaction(async (tx) => {
    await tx.delete(contentIdeas).where(and(eq(contentIdeas.clientId, c.id), eq(contentIdeas.type, "local_page"), eq(contentIdeas.status, "new"), sql`${contentIdeas.data}->>'place' = ${place}`));
    await tx.insert(contentIdeas).values({ clientId: c.id, type: "local_page", title: made.title, brief: `Page for ${branch ? branch.title : city}`, keywords: [], status: "new", data });
  });
}

/** Last check before a page goes to the website: someone may have edited it, or another page may have been added since. */
export async function assertPageReady(c: Client, i: ContentIdea) {
  const text = localPageText(i), open = unfilledMarkers(text);
  if (open.length) throw new Error(`Fill in or remove ${open[0]} first.`);
  const close = await tooClose(c, dataOf(i).place, dataOf(i).article);
  if (close) throw new Error(`This is too close to ${close.name}. Google treats copies as spam: change the wording first.`);
}
