/**
 * Health & security: signs that a website was hacked, put into one answer and one next step. The screen, the daily
 * check, the workflow and the connector all read the same result. Pure (no server imports): scripts/test-hack-check.mjs.
 */
import { isSpamResult, plainUrl, spamAddress, spamState, spamWordsIn, SPAM_SAYS, type SpamPageRow, type SpamResult } from "./spam-rules";

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const hostOf = (url: string) => { try { return new URL(url.replace(/&amp;/g, "&")).host.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };

// ─── Links nobody can see ───────────────────────────────
/** Share buttons, maps, payment and shop links that menus and pop-ups have on nearly every site. */
const COMMON = /(?:^|\.)(?:facebook|fb|m|messenger|instagram|threads|linkedin|youtube|youtu|vimeo|tiktok|twitter|x|t|telegram|whatsapp|wa|pinterest|reddit|snapchat|google|goo|g|googleapis|gstatic|apple|microsoft|paypal|razorpay|stripe|amazon|flipkart|meesho|indiamart|justdial|wordpress|w3|gravatar|cloudflare|shopify)\.(?:com?|net|org|me|be|us|gl|page|[a-z]{2}|com?\.[a-z]{2})$/;
/** Far off the screen: no menu or pop-up is put there. Or only closed, which menus, pop-ups and answers in a list also are. */
function hiddenBy(style: string): "away" | "closed" | null {
  const s = style.toLowerCase().replace(/\s+/g, "");
  if (/(?:^|;)(?:left|right|top|bottom|text-indent|margin-left|margin-top):-(?:\d{4,}|999(?=px|em|pt|rem))/.test(s)) return "away";
  return /(?:^|;)(?:display:none|visibility:hidden|font-size:0(?:px|pt|em|rem|%)?(?:;|!|$))/.test(s) || (/(?:^|;)(?:max-)?(?:height|width):[01](?:px|pt)?(?:;|!|$)/.test(s) && /overflow:(?:hidden|auto)|position:absolute/.test(s)) ? "closed" : null;
}
/** What stands inside a tag, up to the tag that closes it. */
function inside(html: string, from: number, tag: string) {
  const end = Math.min(html.length, from + 30_000), re = new RegExp(`<(/?)${tag}\\b[^>]*>`, "gi");
  re.lastIndex = from;
  for (let deep = 1, m = re.exec(html); m && m.index < end; m = re.exec(html)) if (!(deep += m[1] ? -1 : m[0].endsWith("/>") ? 0 : 1)) return html.slice(from, m.index);
  return html.slice(from, end);
}
/**
 * The other websites this page links to where no visitor can see it, the way hacked sites are used to promote others.
 * A closed menu or pop-up with a link or two is normal, so that only counts with spam words or a whole list of sites.
 */
export function hiddenLinks(html: string, url: string): string[] {
  const own = hostOf(url), clean = html.replace(/<!--[\s\S]*?-->|<(script|style|template|noscript)\b[\s\S]*?<\/\1>/gi, " "), out = new Set<string>();
  let blocks = 0;
  for (const m of clean.matchAll(/<([a-z][a-z0-9]*)\b[^>]*\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>/gi)) {
    const how = hiddenBy(m[2] ?? m[3] ?? ""); if (!how) continue;
    if (++blocks > 300) break;
    const tag = m[1].toLowerCase(), body = inside(clean, m.index + m[0].length, tag), block = tag === "a" ? `${m[0]}${body}</a>` : body;
    const links = [...block.matchAll(/<a\b[^>]*\bhref\s*=\s*["']?(https?:\/\/[^"'\s>]+)[^>]*>([\s\S]*?)<\/a>/gi)].map((a) => ({ host: hostOf(a[1]), words: `${a[1]} ${a[2].replace(/<[^>]+>/g, " ")}` }))
      .filter((l) => l.host && l.host !== own && !l.host.endsWith(`.${own}`) && !own.endsWith(`.${l.host}`) && !COMMON.test(l.host));
    const hosts = new Set(links.map((l) => l.host));
    if (hosts.size && (how === "away" || hosts.size >= 3 || links.some((l) => spamWordsIn(l.words, "").length || spamAddress(`https://x/${l.host}`, "")))) for (const h of hosts) out.add(h);
  }
  return [...out].slice(0, 20);
}

// ─── The saved result ───────────────────────────────────
export type HiddenLink = { /** The website it leads to. */ host: string; /** Where it is, at most PAGES_KEPT. */ pages: string[]; n: number };
export const PAGES_KEPT = 200;
/** Results saved before the check read every page have no `hidden`: their hidden links count as not checked. */
export type HealthResult = { at: string; spam: SpamResult; hidden?: HiddenLink[]; /** Pages read for hidden links, and pages known. */ pagesRead: number; pagesKnown?: number };
/** One entry per website the hidden links lead to, the most pages first. */
export function byHost(pages: { url: string; hosts: string[] }[]): HiddenLink[] {
  const by = new Map<string, string[]>();
  for (const p of pages) for (const h of p.hosts) by.set(h, [...(by.get(h) ?? []), p.url]);
  return [...by].map(([host, urls]) => ({ host, pages: urls.slice(0, PAGES_KEPT), n: urls.length })).sort((a, b) => b.n - a.n || a.host.localeCompare(b.host));
}

/** What a person looked at and called fine. It counts for exactly what was found then: another reason brings the page back. */
export type Fine = { key: string; why: string; at: string; by: string };
export const pageKey = (url: string) => `page:${plainUrl(url)}`, linkKey = (host: string) => `link:${host}`;
export const isFineKey = (k: string) => /^(?:page|link):\S{3,1000}$/.test(k);
export type Health = HealthResult & { fine: Fine[] };
/** The last check without what a person called fine. Null = never checked. */
export function savedHealth(audits: Record<string, unknown>): Health | null {
  const h = audits.health as Partial<HealthResult> | undefined;
  if (!h || !isSpamResult(h.spam)) return null;
  const fine = (Array.isArray(audits.healthFine) ? audits.healthFine : []) as Fine[], ok = new Map(fine.map((f) => [f.key, f.why])), s = h.spam;
  const left = (xs: SpamPageRow[]) => xs.filter((p) => ok.get(pageKey(p.url)) !== p.why), check = left(s.check);
  return {
    at: h.at ?? s.at, pagesRead: h.hidden ? h.pagesRead ?? 0 : 0, pagesKnown: h.pagesKnown, hidden: h.hidden?.filter((x) => !ok.has(linkKey(x.host))), fine,
    spam: { ...s, live: left(s.live), cleanWords: left(s.cleanWords), check, foreign: Math.max(0, s.foreign - s.check.filter((p) => p.foreign && !check.includes(p)).length) },
  };
}
/** Pages with a hidden link. Null = no page has been read for them. */
export const pagesWithHidden = (h: Health): number | null => (!h.hidden || !h.pagesRead ? null : Math.max(new Set(h.hidden.flatMap((x) => x.pages)).size, ...h.hidden.map((x) => x.n), 0));

/** The result in one sentence, the same on the screen, in the connector and after pressing the button. */
export function healthSays(h: Health | null): string {
  if (!h) return SPAM_SAYS.not_checked;
  const s = spamState(h.spam), links = pagesWithHidden(h);
  if (links === null) return SPAM_SAYS[s];
  if (!links) return s === "clear" ? "No spam and no hidden links found." : SPAM_SAYS[s];
  return `${s === "clear" ? "No spam pages, but hidden" : `${SPAM_SAYS[s]} Hidden`} links on ${count(links, "page")}.`;
}

// ─── What to do next ────────────────────────────────────
export type HealthNext = { kind: "first" | "spam" | "links" | "alert" | "words" | "look" | "connect" | "people"; title: string; text: string };
/** The most urgent thing. `alerts` = open alerts about logins, plugins or pages taken down; `byHand` = checks no person has done yet. */
export function healthNext(h: Health | null, x: { alerts: { title: string; message: string }[]; byHand: number }): HealthNext | null {
  if (!h) return { kind: "first", title: "Run the first check", text: "It looks for spam pages and hidden links, the usual signs of a hacked website. After that it runs every day by itself." };
  const s = h.spam, links = pagesWithHidden(h) ?? 0;
  if (s.live.length) return { kind: "spam", title: `Remove ${count(s.live.length, "spam page")}`, text: `${s.live.length === 1 ? "Open it to be sure. Delete it so it answers 410, and take it out of the sitemap. Then find out how it" : "Open one to be sure. Delete them so they answer 410, and take them out of the sitemap. Then find out how they"} got in: admin users, plugins and files. Changing other pages can wait until the site is clean.` };
  if (links) return { kind: "links", title: `Take the hidden links out of ${count(links, "page")}`, text: `Visitors can't see them, Google can. Hacked websites are used this way to promote others.${links > 5 ? " So many pages at once usually means one place, such as the footer." : ""}` };
  if (x.alerts.length) return { kind: "alert", title: x.alerts[0].title, text: x.alerts[0].message };
  if (s.cleanWords.length) return { kind: "words", title: `Clean the title or heading of ${count(s.cleanWords.length, "page")}`, text: `${s.cleanWords.length === 1 ? "This is your own page with spam words in it. Keep the page" : "These are your own pages with spam words in them. Keep the pages"}, take the words out, then look for how they got in.` };
  if (s.check.length) return { kind: "look", title: `Look at ${count(s.check.length, "page")}`, text: `The Hub isn't sure about ${s.check.length === 1 ? "it. If it is yours, press “It's fine” and it won't be listed again" : "them. If a page is yours, press “It's fine” and it won't be listed again"}.` };
  if (!s.pages && !h.pagesRead) return { kind: "connect", title: "Nothing could be checked", text: "The Hub doesn't know any page of this website yet." };
  if (x.byHand) return { kind: "people", title: "Check what the Hub can't see", text: "Who can log in, and the files on the server. A hacker who still has a way in comes back." };
  return null;
}
