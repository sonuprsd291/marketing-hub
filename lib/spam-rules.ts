/**
 * Is a page hacked or spam? One judgement for the alert, the Health & security screen and the connector.
 * A page is judged on its own address, title and content. A search it shows up for is only ever a reason to look, never proof.
 * Pure (no server imports) so scripts/test-spam-rules.mjs can import it.
 */
import { topicWords } from "./seo-safe-rules";

// ─── Words ──────────────────────────────────────────────
/** Names and words that almost never belong to a business site, in the languages hacked pages are usually written in. */
const STRONG = [
  // gambling
  "casinos?", "kasinos?", "cassinos?", "kazino", "slot ?gacor", "situs slots?", "slots? online", "online slots?", "judi (?:online|bola|slot)", "togel", "sbobet", "bet365", "1x ?bet", "betway", "1win", "mostbet", "melbet", "parimatch", "dafabet", "fun88", "188bet", "bk8", "baccarat", "roulette", "sportsbook", "satta (?:matka|king)", "matka result", "agen bola", "poker online", "online poker", "online betting", "betting (?:site|app|odds|tips)s?", "deneme bonusu", "ca[cs]a de apuestas", "apuestas deportivas", "apostas online", "canl[iı] bahis", "bahis siteleri", "nha cai", "nhà cái", "cá cược", "казино", "букмекер\\p{L}*", "игровые автоматы",
  // medicines sold through hacked sites
  "viagra", "cialis", "levitra", "kamagra", "sildenafil", "tadalafil", "vardenafil", "tramadol", "xanax", "phentermine", "виагра", "сиалис",
  // adult
  "porn", "porno", "xxx", "bokep", "hentai", "xnxx", "xvideos?", "sex videos?", "escort services?", "call girls?", "порно",
  // other
  "replica (?:watch|watches|rolex|bags?|handbags?)", "essay writing service", "payday loans?",
];
/** The same in scripts without spaces between words. */
const STRONG_JOINED = ["カジノ", "バカラ", "バイアグラ", "無修正", "スーパーコピー", "ブランドコピー", "카지노", "바카라", "토토사이트", "슬롯사이트", "비아그라", "赌场", "博彩", "娱乐城", "百家乐", "伟哥", "คาสิโน", "สล็อต", "บาคาร่า", "แทงบอล", "หวยออนไลน์"];
/** Words that can be harmless on their own. One is a reason to look; two different ones in the same title or address are not chance. */
const WEAK = ["slots?", "betting", "gambling", "jackpot", "poker", "judi", "lottery", "rummy", "teen patti", "escorts?", "replicas?", "bonus codes?", "free spins?", "apuestas", "bahis", "wetten", "sex", "adult videos?", "online pharmacy", "crypto casino", "ставки"];
const edge = (words: string[]) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.join("|")})(?![\\p{L}\\p{N}])`, "giu");
const STRONG_RE = edge(STRONG), WEAK_RE = edge(WEAK), JOINED_RE = new RegExp(STRONG_JOINED.join("|"), "gu");
/** Run-together addresses such as /onlinecasino88/. */
const ADDRESS_RE = /casino|viagra|sbobet|1xbet|togel|slotgacor|bokep/gi;
/** Loose database patterns for searches worth reading; the rules here decide. */
export const SPAM_LIKE = ["casino", "kasino", "slot", "betting", "bet365", "1xbet", "sbobet", "judi", "togel", "poker", "baccarat", "roulette", "satta", "viagra", "cialis", "levitra", "sildenafil", "tadalafil", "porn", "xxx", "bokep", "hentai", "escort", "call girl", "replica", "bahis", "apuestas", "казино", "виагра", "порно", ...STRONG_JOINED].map((w) => `%${w}%`);

const SCRIPTS: { name: string; re: RegExp; languages: RegExp }[] = [
  { name: "Japanese", re: /[\u3040-\u30ff]/, languages: /japan/i },
  { name: "Chinese", re: /[\u3400-\u9fff]/, languages: /chin|mandarin|cantonese|taiwan|hong kong|japan/i },
  { name: "Korean", re: /[\uac00-\ud7af]/, languages: /korea/i },
  { name: "Cyrillic", re: /[\u0400-\u04ff]/, languages: /russia|ukrain|bulgar|serb|kazakh|cyrillic|mongol/i },
  { name: "Thai", re: /[\u0e00-\u0e7f]/, languages: /thai/i },
  { name: "Arabic", re: /[\u0600-\u06ff]/, languages: /arab|urdu|persian|farsi|uae|emirates|saudi|qatar|kuwait|oman|bahrain|dubai|gulf|middle east|egypt|pakistan|iran/i },
];

export const readAddress = (url: string) => { let s = url; try { const u = new URL(url); s = u.pathname + u.search; } catch { /* not a full address */ } try { s = decodeURIComponent(s); } catch { /* broken escape */ } return s; };
const uniq = (xs: string[]) => [...new Set(xs.map((x) => x.toLowerCase().replace(/\s+/g, " ").trim()))];
type Own = (word: string) => boolean;
/** The client's own words, singular or plural, as whole words: "essex" doesn't make "sex" the client's own. */
function ownWords(own: string): Own { const t = ` ${own.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ")} `; return (w) => { const one = w.replace(/s$/, ""); return [w, one, `${one}s`].some((x) => t.includes(` ${x} `)); }; }
/** Words that say nothing about a business. Sharing one doesn't make a page the client's subject. */
const FILLER = new Set("online best top real money free game play site app bonus win new official live link login download service company product shop store home page blog post tag category review guide tip number contact about result today".split(" "));
const strongIn = (text: string, own: Own, address = false) => uniq([...(text.match(STRONG_RE) ?? []), ...(text.match(JOINED_RE) ?? []), ...(address ? text.match(ADDRESS_RE) ?? [] : [])]).filter((w) => !own(w));
const weakIn = (text: string, own: Own) => uniq(text.match(WEAK_RE) ?? []).filter((w) => !own(w));

// ─── The client ─────────────────────────────────────────
export type SpamClient = {
  website: string | null;
  /** The client's own words: name, industry, services, what it sells, kept keywords. A word used here is never spam for this client. */
  own: string;
  /** Profile text about languages and markets. */
  languages: string;
};
/** An address without protocol, www or a closing slash, to compare two of them. */
export const plainUrl = (url: string) => { try { const u = new URL(url); return `${u.host.replace(/^www\./, "").toLowerCase()}${u.pathname.replace(/\/+$/, "") || "/"}${u.search}`; } catch { return url; } };
export const samePage = (a: string, b: string) => plainUrl(a) === plainUrl(b);
/** The front page, also of a language folder such as /en/. */
export const isHomepage = (url: string) => { try { const u = new URL(url); return !u.search && /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/?)?(?:index\.(?:html?|php))?$/i.test(u.pathname); } catch { return false; } };

// ─── One page ───────────────────────────────────────────
export type SpamPage = {
  url: string; title: string | null; h1: string | null;
  /** The page's own visible text, when it was opened for this check. */
  text?: string | null;
  /** Last answer from the page; null = never opened, 0 = no answer. */
  status: number | null;
  /** Where the address ends up, when it redirects to another page. */
  movedTo?: string | null;
  inSitemap: boolean; inReview: boolean;
  /** Seen in Google, last 28 days. */
  impressions: number;
  /** Share (0–1) of those impressions that came from searches with spam words, and the words. */
  spamShare?: number; spamSearches?: string[];
};
export type SpamGroup = "live" | "removed" | "check" | "clean_words" | "ok";
export type SpamVerdict = { url: string; group: SpamGroup; why: string; status: number | null; impressions: number; foreign?: boolean };

/** Judges one page. "live" and "removed" are spam; "check" is for a person to decide; "clean_words" is the client's own page with spam words put into it. */
export function judgePage(p: SpamPage, c: SpamClient): SpamVerdict {
  const own = ownWords(c.own);
  const address = readAddress(p.url).replace(/[-_/+=?&.]+/g, " "), head = [p.title, p.h1].filter(Boolean).join(" · ");
  const inAddress = strongIn(address, own, true), inHead = strongIn(head, own), inText = strongIn(p.text ?? "", own);
  const weakAddress = weakIn(address, own), weakHead = weakIn(head, own);
  const done = (group: SpamGroup, why: string, foreign?: boolean): SpamVerdict => ({ url: p.url, group, why, status: p.status, impressions: p.impressions, ...(foreign ? { foreign } : {}) });
  const quote = (ws: string[]) => ws.slice(0, 3).map((w) => `“${w}”`).join(", ");

  const named = uniq([...inAddress, ...inHead]), weak = uniq([...weakAddress, ...weakHead]), flagged = new Set([...named, ...weak].flatMap(topicWords));
  const vocabulary = new Set(topicWords(c.own).filter((w) => !FILLER.has(w))), words = topicWords(`${head} ${address}`).filter((w) => !FILLER.has(w) && !flagged.has(w)), shared = words.filter((w) => vocabulary.has(w)).length;
  const works = p.status === 200 && !p.movedTo, listed = p.inSitemap && works;
  // With a spam word in its own title, at least half of the rest has to be the client's subject.
  const topical = named.length || weak.length > 1 ? named.length < 2 && shared > 0 && shared * 2 >= words.length : shared > 0;
  const ours = isHomepage(p.url) || p.inReview || (listed && topical);
  if (ours) {
    // The page is the client's. Words planted in it need cleaning; the page itself is never on a removal list.
    const planted = isHomepage(p.url) || p.inReview ? inHead : [];
    return planted.length ? done("clean_words", `This page is yours, but its title or heading says ${quote(planted)}.`) : done("ok", "");
  }

  const proof = named.length ? `Its own ${inAddress.length ? "address" : "title"} says ${quote(named)}.` : weak.length > 1 ? `Its own address or title says ${quote(weak)}.` : inText.length > 2 ? `Its text says ${quote(inText)}.` : "";
  const gone = p.status === 404 || p.status === 410, moved = !!p.movedTo && !samePage(p.movedTo, p.url);
  if (proof) {
    if (gone || moved) return p.impressions > 0 ? done("removed", `${proof} ${gone ? `The page is gone (${p.status})` : "The address now redirects"}, but Google still showed it in the last 28 days.`) : done("ok", "");
    if (works && !vocabulary.size && p.inSitemap) return done("check", `${proof} The client profile is empty, so the Hub can't tell whether this is the client's own subject.`);
    if (listed && shared) return done("check", `${proof} It is in the sitemap and also uses the client's own words.`);
    if (works) return done("live", `${proof} The page opens.`);
    return done("check", `${proof} ${p.status ? `The page answered ${p.status}` : "The Hub couldn't open the page"}, so it isn't known whether it is still live.`);
  }
  if (gone || moved) return done("ok", "");
  const script = SCRIPTS.find((s) => s.re.test(`${readAddress(p.url)} ${head}`) && !s.languages.test(c.languages));
  if (script) return done("check", `Its address or title is written in ${script.name}, which isn't in the client's languages or markets.`, true);
  if (weak.length) return done("check", `Its own address or title says ${quote(weak)}.`);
  if (inText.length) return done("check", `Its text mentions ${quote(inText)}.`);
  if (p.spamSearches?.length && (p.spamShare ?? 0) >= 0.5) return done("check", `Its address and title look normal, but Google mostly shows it for ${quote(p.spamSearches)}.`);
  return done("ok", "");
}

/** Whether a page needs opening: its stored address or title, or most of its searches, look wrong. */
export const worthOpening = (p: SpamPage, c: SpamClient) => judgePage({ ...p, status: 200, movedTo: null }, c).group !== "ok";
/** The address alone gives it away. `own` = the client's own words, which are never spam. For pages that are gone and can't be read any more. */
export const spamAddress = (url: string, own: string) => { const o = ownWords(own), address = readAddress(url).replace(/[-_/+=?&.]+/g, " "); return strongIn(address, o, true).length > 0 || weakIn(address, o).length > 1; };
/** A search with spam words in it, unless they are the client's own. */
export const spamWordsIn = (query: string, own: string) => strongIn(query, ownWords(own));

// ─── The whole site ─────────────────────────────────────
export type SpamPageRow = Pick<SpamVerdict, "url" | "why" | "status" | "impressions" | "foreign">;
export type SpamResult = {
  v: 2; at: string;
  /** Pages looked at. 0 means nothing was checked, which is not a pass. */
  pages: number;
  /** "off" = not connected, "failed" = connected but could not be read now. */
  sources: { search: "ok" | "off" | "none"; newest: "ok" | "off" | "failed"; sitemap: "ok" | "none" };
  live: SpamPageRow[]; removed: SpamPageRow[]; check: SpamPageRow[]; cleanWords: SpamPageRow[];
  foreign: number; opened: number; notOpened: number; searches: string[];
};
export function spamResult(pages: SpamPage[], c: SpamClient, x: Pick<SpamResult, "at" | "sources" | "opened" | "notOpened" | "searches">): SpamResult {
  const all = pages.map((p) => judgePage(p, c)).sort((a, b) => b.impressions - a.impressions);
  const of = (g: SpamGroup) => all.filter((v) => v.group === g).map(({ url, why, status, impressions, foreign }) => ({ url, why, status, impressions, ...(foreign ? { foreign } : {}) }));
  return { v: 2, pages: pages.length, ...x, live: of("live"), removed: of("removed"), check: of("check"), cleanWords: of("clean_words"), foreign: all.filter((v) => v.foreign).length };
}

/** Saved by the current check? Results of the older check judged pages by their searches and are not shown. */
export const isSpamResult = (x: unknown): x is SpamResult => !!x && typeof x === "object" && (x as SpamResult).v === 2;
export type SpamState = "not_checked" | "nothing_to_check" | "spam" | "waiting" | "look" | "clear";
export function spamState(r: SpamResult | null | undefined): SpamState {
  if (!isSpamResult(r)) return "not_checked";
  if (r.live.length || r.cleanWords.length) return "spam";
  if (r.removed.length) return "waiting";
  if (r.check.length) return "look";
  return r.pages ? "clear" : "nothing_to_check";
}

/** One sentence per result, the same on the screen, in the connector and after pressing the button. */
export const SPAM_SAYS: Record<SpamState, string> = {
  not_checked: "Not checked yet.", nothing_to_check: "Nothing could be checked: the Hub has no pages for this site yet. Connect Search Console or run the page check in SEO → Indexing.",
  spam: "Spam found on the site.", waiting: "No live spam. Removed spam pages are waiting for Google to drop them.", look: "No spam found. Some pages need a person to look.", clear: "No spam found.",
};

/** Many pages in a language the client doesn't use is a known kind of hack, so that is worth an alert even though each page is only "please check". */
export const FOREIGN_MANY = 5;
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** The alert says exactly what the screen says. Null when there is nothing to report. */
export function spamAlert(r: SpamResult, show: (url: string) => string): { type: "spam_content"; severity: "critical" | "warning" | "info"; message: string; evidence: { items: string[] } } | null {
  const names = (xs: SpamPageRow[]) => xs.slice(0, 3).map((p) => show(p.url)).join(", ") + (xs.length > 3 ? ` and ${xs.length - 3} more` : "");
  const alert = (severity: "critical" | "warning" | "info", xs: SpamPageRow[], message: string) => ({ type: "spam_content" as const, severity, message, evidence: { items: xs.map((p) => p.url).slice(0, 50) } });
  if (r.live.length) return alert("critical", r.live, `Spam pages are live on the site: ${count(r.live.length, "page")} (${names(r.live)}). Open SEO → Health & security to see why each one is listed, then check the site's admin users, plugins or apps and recent posts, and remove the pages.${r.removed.length ? ` ${count(r.removed.length, "more spam page is", "more spam pages are")} already removed and waiting for Google.` : ""}`);
  if (r.cleanWords.length) return alert("critical", r.cleanWords, `Spam words are in the title or heading of ${count(r.cleanWords.length, "page")} you use (${names(r.cleanWords)}). Keep the page and clean the words, then check the site's admin users and plugins or apps.`);
  if (r.foreign >= FOREIGN_MANY) return alert("warning", r.check, `${r.foreign} pages are written in a language this client doesn't use (${names(r.check)}). Please check them in SEO → Health & security before doing anything: they may be genuine.`);
  if (r.removed.length) return alert("info", r.removed, `${count(r.removed.length, "spam page is", "spam pages are")} already removed, and Google still shows ${r.removed.length === 1 ? "it" : "them"} (${names(r.removed)}). Nothing to fix on the site: Google drops removed pages by itself, usually within weeks.`);
  return null;
}
