/** What New articles lists, in which order and in which words (no server imports, so tests can load it directly). */
import { formatInTimeZone } from "date-fns-tz";
import { titleKey } from "./content-overlap";
import { articleChecks, articleQuality, genericHeadings, scheduledInstant, shiftDay, localDay, unfilledMarkers } from "./editorial-policy";
import { count, num, plural } from "./format";
import { enoughData, positionText } from "./seo-number-rules";

export type Article = { id: string; title: string; status: string; article: string; error: string | null; brief: string; keywords: string[]; data: Record<string, unknown>; scheduledAt: Date | null; createdAt: Date; updatedAt: Date };
export const hasText = (e: Pick<Article, "article">) => !!e.article.trim();

/** The facts the AI left open. The Hub never sends an article that still holds one. */
export const openFacts = (e: Pick<Article, "article">) => unfilledMarkers(e.article);
/** What is still to fill in, in one sentence, or null. */
export function openFactsText(e: Pick<Article, "article">): string | null {
  const open = openFacts(e), more = open.length - 3;
  return open.length ? `${open.length} ${plural(open.length, "fact")} still to fill in: ${open.slice(0, 3).join(" ")}${more > 0 ? ` and ${more} more` : ""}. Write the fact, or take the sentence out.` : null;
}
/** The Hub can't tell whether the website got the draft, so a person has to look there. An article that only waits for facts was never sent. */
export const unsure = (e: Pick<Article, "status" | "article">) => e.status === "needs_review" && !openFacts(e).length;
/** Its text and details can be changed. */
export const canEdit = (e: Pick<Article, "status" | "article">) => ["topic", "review", "error"].includes(e.status) || (e.status === "needs_review" && !unsure(e));
/** A day on which the automation found no topic: nothing to write or read, only a reason. */
export const emptyRun = (e: Article) => e.status === "error" && !hasText(e) && !e.brief.trim() && e.data.source === "automation";

/** Somebody read it and passed it on: it waits for a yes in Approvals. */
export const passedOn = (e: Pick<Article, "data" | "error">) => typeof e.data.readyAt === "string" && !e.error;
/** A client's open articles by what a person does with them, whatever week they are from. */
export function sortArticles<T extends Article>(rows: T[]): { unsure: T[]; missed: T[]; read: T[]; topics: T[]; busy: T[]; planned: T[] } {
  const late = (a: T, b: T) => b.updatedAt.getTime() - a.updatedAt.getTime();
  return {
    unsure: rows.filter(unsure).sort(late),
    missed: rows.filter(emptyRun).sort(late),
    read: rows.filter((e) => hasText(e) && canEdit(e)).sort((a, b) => Number(!!b.error) - Number(!!a.error) || Number(passedOn(a)) - Number(passedOn(b)) || late(a, b)),
    topics: rows.filter((e) => !hasText(e) && canEdit(e) && !emptyRun(e)).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
    busy: rows.filter((e) => ["writing", "delivering", "discovering"].includes(e.status)).sort(late),
    planned: rows.filter((e) => ["planned", "scheduled"].includes(e.status)).sort((a, b) => (a.scheduledAt?.getTime() ?? 0) - (b.scheduledAt?.getTime() ?? 0)),
  };
}

type Evidence = { period?: { start: string; end: string }; query?: { query: string; clicks: number; impressions: number; position: number }; notice?: string };
export const evidenceOf = (e: Pick<Article, "data">) => e.data.evidence as Evidence | undefined;
/** Why a topic is on the list: the search behind it with its own numbers, else where it came from. */
export function topicWhy(e: Pick<Article, "data">): string {
  const q = evidenceOf(e)?.query, source = e.data.source;
  if (q) return `“${q.query}” was shown ${count(q.impressions, "time")} in Google and clicked ${count(q.clicks, "time")}${enoughData(q.impressions) ? `, at position ${positionText(q.position, q.impressions)}` : ". Too little data for a position"}.`;
  return source === "manual" ? "Your own topic." : source === "imported" ? "From a saved idea." : "Suggested from the business profile. Search Console shows no search for it yet.";
}

/** Why a topic is on the list, in a few words for its closed box. What speaks against it comes first. */
export function topicHint(e: Article, x: { breaksRule?: boolean; twin?: boolean }): string {
  const q = evidenceOf(e)?.query, source = e.data.source;
  return e.error ? "not written, see why" : x.breaksRule ? "breaks a rule of this client" : x.twin ? "the website has this title already" : e.data.coverage ? "a page ranks for it already"
    : q ? `shown ${count(q.impressions, "time")} in Google` : source === "manual" ? "your own topic" : source === "imported" ? "from a saved idea" : "from the business profile";
}
/** Topics by what they can bring: the most shown search first, then the newest. What speaks against one puts it last. */
export const orderTopics = <T extends Article>(rows: T[], against: (e: T) => boolean): T[] =>
  [...rows].sort((a, b) => Number(against(a)) - Number(against(b)) || (evidenceOf(b)?.query?.impressions ?? 0) - (evidenceOf(a)?.query?.impressions ?? 0) || b.createdAt.getTime() - a.createdAt.getTime());

export type Coverage = { page: string; query: string; position: number | null; impressions: number; source?: string };
const path = (url: string) => url.replace(/^https?:\/\/[^/]+/, "") || "/";
/** A page that Google already shows for the topic: improving it usually beats a second one. */
export const coveredText = (c: Coverage) => `${path(c.page)} ${c.source === "tracked" ? "is the page Google shows for the tracked keyword" : `already ranks${c.position != null ? ` at position ${c.position.toFixed(1)}` : ""} for`} “${c.query}”${c.impressions ? `, shown ${count(c.impressions, "time")}` : ""}. Improving that page is usually faster than a new article.`;

const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] ?? "");
/** What the AI's search for topics brought. Topics left out are named when they explain a short list. */
export function foundText(added: number, asked: number, skipped: { page: string; query: string }[], dropped: { title: string; why: string }[]): string {
  const head = added ? `${count(added, "topic")} added.` : "No new topic this time.";
  if (added >= asked) return `${head} Read why before you choose.`;
  return [head,
    skipped.length && `${skipped.length} left out because a page already ranks for ${skipped.length === 1 ? "it" : "them"}: ${list(skipped.slice(0, 3).map((t) => `“${t.query}” (${path(t.page)})`))}. Improve ${skipped.length === 1 ? "that page" : "those pages"} instead.`,
    dropped.length && `${dropped.length} left out because of this client's rules: ${list(dropped.slice(0, 3).map((t) => `“${t.title}”`))}. ${dropped[0].why}`,
    !added && !skipped.length && !dropped.length && "Say what it should be about, or add your own topic."].filter(Boolean).join(" ");
}

export type Website = { /** Address by title, of what is published. */ titles: Map<string, string>; readAt: Date | null };
type Remote = { url?: string; status?: string; published?: boolean; /** A person said which address it has. */ byHand?: boolean; at?: string; seo?: string };
export const remoteOf = (e: Pick<Article, "data">) => (e.data.remote ?? {}) as Remote;
/** An article with the very same title that is on the website already. */
export const twinOf = (e: Pick<Article, "title">, w: Website) => w.titles.get(titleKey(e.title)) ?? null;
/**
 * Where a sent article is now: live, still a draft, or only known to be sent because the website wasn't read since.
 * The Hub reads what is published, so an article it finds there by its title is live even when somebody published it by hand.
 */
export function whereSent(e: Pick<Article, "title" | "data">, w: Website): { state: "live" | "draft" | "sent"; url: string | null } {
  const r = remoteOf(e), url = twinOf(e, w), at = Date.parse(r.at ?? "");
  if (url) return { state: "live", url };
  if (r.published === true || /^publish(ed)?$/.test(r.status ?? "")) return { state: "live", url: (r.byHand && r.url) || null };
  return { state: w.readAt && at && w.readAt.getTime() > at ? "draft" : "sent", url: null };
}

/** Whether an address is on the client's website, or on a part of it such as blog.example.com. Without a saved website nobody can tell. */
export function onWebsite(url: string, website: string | null): boolean {
  const host = (v: string) => { try { return new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`).hostname.replace(/^www\./, ""); } catch { return ""; } };
  const own = host(website ?? ""), there = host(url);
  return !!there && (!own || there === own || there.endsWith(`.${own}`) || own.endsWith(`.${there}`));
}

/** Where a client has no time zone of its own. */
export const DEFAULT_ZONE = "Asia/Kolkata";
export const zoneLabel = (tz: string) => (tz === DEFAULT_ZONE ? "India time" : `${tz.split("/").at(-1)!.replaceAll("_", " ")} time`);
export const whenText = (d: Date, tz: string) => `${formatInTimeZone(d, tz, "EEE, d MMM yyyy 'at' HH:mm")}${tz === DEFAULT_ZONE ? "" : ` ${zoneLabel(tz)}`}`;
/** What happens to a planned article, and when. */
export function planText(e: Pick<Article, "status" | "data" | "scheduledAt">, tz: string): string {
  const at = e.scheduledAt ? ` on ${whenText(e.scheduledAt, typeof e.data.timezone === "string" ? e.data.timezone : tz)}` : "", live = e.data.autoPublish === true;
  return e.status === "scheduled" ? `It ${live ? "goes live on the website" : "goes to the website as a draft"}${at}.`
    : `The AI writes it${at}. Then it ${e.data.autoDeliver !== true ? "waits here for you to read" : live ? "goes live on the website by itself" : "goes to the website as a draft"}.`;
}
/** What the Hub is doing with an article right now. */
export const busyText = (e: Pick<Article, "status" | "title">) => (e.status === "discovering" ? "The AI is looking for the topic of the next automatic article" : `“${e.title}” is being ${e.status === "writing" ? "written" : "sent to the website"}`);
/** Where the website lists the articles that are not published yet. */
export const draftsUrl = (s: { provider: string; siteUrl: string }) => { const site = s.siteUrl.replace(/\/+$/, ""); return s.provider === "shopify" ? `https://${site.replace(/^https?:\/\//, "")}/admin/articles` : `${site}/wp-admin/edit.php?post_status=draft&post_type=post`; };
/** The next time the automation writes an article, or null when no day is ticked. */
export function nextRun(a: { days: number[]; time: string; timezone: string }, now: Date): Date | null {
  const day = localDay(now, a.timezone);
  for (let n = 0; n <= 7; n++) {
    const d = shiftDay(day, n);
    if (!a.days.includes(new Date(`${d}T12:00:00Z`).getUTCDay())) continue;
    try { const at = scheduledInstant(d, a.time, a.timezone); if (at > now) return at; } catch { /* this hour doesn't exist on that day */ }
  }
  return null;
}
/** The schedule runs every 15 minutes. After three hours of silence, what is planned won't happen by itself. */
export const stalled = (last: Date | null, now: Date) => !last || now.getTime() - last.getTime() > 3 * 36e5;

/** What is left to do on a text, in a few words for its closed box. */
export function todoText(e: Article, x: { breaksRule?: boolean; twin?: boolean }): string[] {
  const facts = openFacts(e).length;
  return [e.error && !facts ? "stopped, see why" : "", facts ? `${facts} ${plural(facts, "fact")} to fill in` : "", x.breaksRule ? "breaks a rule of this client" : "", x.twin ? "the website has this title already" : ""].filter(Boolean);
}
/** What would make a text better for readers and Google, each as something to do. Nothing that is fine already, and open facts are said elsewhere. */
export function couldBeBetter(e: Pick<Article, "article" | "keywords" | "data">): string[] {
  const text = e.article, keyword = e.keywords[0] ?? "", meta = typeof e.data.metaDescription === "string" ? e.data.metaDescription.trim() : "", generic = genericHeadings(text), filler = articleQuality(text).filler;
  const fix: Record<string, string> = {
    "Answers the search in the opening": "Start with the answer itself, in two or three sentences.",
    "Clear section headings": "Add headings, so readers find the part they need.",
    "Specific headings (no generic ones)": `Say in the heading what the part is about, instead of ${list(generic.slice(0, 3).map((h) => `“${h}”`))}.`,
    "Primary keyword in copy": keyword ? `The main keyword “${keyword}” isn't in the text.` : "Add the main keyword under “Topic, facts and keywords”.",
    "Links to related pages on the site": "Link to at least one other page of the website.",
    "Meta description: 120–160 characters": meta ? `The description for Google has ${count(meta.length, "character")}. Best are 120 to 160.` : "Write the description Google can show, 120 to 160 characters.",
    "No generic filler wording": `Say it with facts instead of ${list(filler.slice(0, 4).map((w) => `“${w}”`))}.`,
  };
  return text.trim() ? articleChecks(text, keyword, meta).flatMap((c) => (c.pass || !fix[c.label] ? [] : [fix[c.label]])) : [];
}
/** Clicks of a live article, from the last 28 days Google has sent. */
export const clicksText = (s: { clicks: number; impressions: number }) => `${count(s.clicks, "click")}, shown ${num(s.impressions)} ${plural(s.impressions, "time")} in 4 weeks`;
