/**
 * Off-page links: which sites to get a link from, which page and words to link, and what a checked page says about the link.
 * Pure (no server imports) so scripts/test-offpage.mjs can import it.
 */
import { DIRECTORIES, directoryName, siteKind, type SerpRow } from "./serp-mix-rules";

/** directory = a business listing; article = a platform where you post your own article; guest = someone else's site, so you ask first. */
export type SiteType = "directory" | "article" | "guest";
export const SITE_TYPE_LABEL: Record<SiteType, string> = { directory: "Business listing", article: "Article you post", guest: "Ask this site" };
export const SITE_TYPE_HELP: Record<SiteType, string> = {
  directory: "Create or complete the client's listing. Use the same name, address and phone as on their Google Business Profile.",
  article: "Post the article from the client's or agency's account, with the link in it.",
  guest: "Send the message through the site's contact page and offer the article.",
};
export type OffpageStatus = "todo" | "built" | "skipped";

/** Why a person skipped a site. `everyone`: no client gets this site again. */
export const SKIP_REASONS = {
  not_fit: { label: "Not right for this client", everyone: false },
  have: { label: "Client already has a link here", everyone: false },
  refused: { label: "Site said no or didn't answer", everyone: false },
  paid: { label: "Only takes paid links", everyone: true },
  poor: { label: "Poor quality or spam site", everyone: true },
  closed: { label: "Doesn't take submissions", everyone: true },
} as const;
export type SkipReason = keyof typeof SKIP_REASONS;
export const isSkipReason = (v: string): v is SkipReason => Object.hasOwn(SKIP_REASONS, v);
export const BLOCKED_FOR_ALL = (Object.keys(SKIP_REASONS) as SkipReason[]).filter((k) => SKIP_REASONS[k].everyone);

/** Jobs shown for today when no repeating off-page task sets a target. Few good links beat many weak ones. */
export const DEFAULT_TARGET = 2;
export const MAX_TARGET = 10;
/** Jobs kept ready per client. */
export const KEEP_READY = 15;
/** Days before the same article platform is suggested again for a client. */
export const REPEAT_DAYS = 60;

const PLATFORMS = ["medium.com", "linkedin.com"];
/** Ranks often but is no place to build a link: links there are removed or count for nothing. */
const NEVER = ["wikipedia.org", "quora.com", "reddit.com", "britannica.com", "investopedia.com"];
/** Where the team keeps files: a link logged to one of these is the work, not a backlink. */
const FILES = ["docs.google.com", "drive.google.com", "sheets.google.com", "canva.com", "figma.com", "dropbox.com", "notion.so", "github.com", "google.com", "trello.com", "wa.me"];

export const siteOf = (u: string | null | undefined) => {
  const s = String(u ?? "").trim();
  if (!s) return "";
  try { return new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; }
};
const within = (host: string, site: string) => host === site || host.endsWith(`.${site}`);
/** Same site, whichever of the two is the sub-domain (dir.indiamart.com and indiamart.com). */
export const sameSite = (a: string, b: string) => !!a && !!b && (within(a, b) || within(b, a));
/** Listing sites and article platforms go by one name, whatever sub-domain was found. */
export function siteName(domain: string): string {
  const d = siteOf(domain);
  return [...Object.keys(DIRECTORIES), ...PLATFORMS].find((k) => within(d, k)) ?? d;
}
export const siteType = (domain: string): SiteType => (directoryName(domain) ? "directory" : PLATFORMS.some((p) => within(domain, p)) ? "article" : "guest");

export type FoundRow = SerpRow & { keyword: string };
export type Candidate = { domain: string; type: SiteType; foundUrl: string | null; keyword: string | null; why: string; score: number };
export type PastSite = { domain: string; type: SiteType; clients: number; sameIndustry: boolean };
export type HaveSite = { domain: string; status: OffpageStatus; day: string | null };

/**
 * `rivals` = competitor names from the client profile.
 * Sites worth a link, best first: listing sites and articles on page one for the client's own keywords, then sites where
 * links for other clients worked, then the well-known listing sites. Leaves out the client, sites that sell the same thing,
 * sites blocked for everyone and sites this client already has.
 */
export function findSites(i: { own: string; rivals: string[]; serp: FoundRow[]; past: PastSite[]; have: HaveSite[]; blocked: string[]; india: boolean; today: string }): Candidate[] {
  const old = new Date(Date.parse(i.today) - REPEAT_DAYS * 86400000).toISOString().slice(0, 10);
  const taken = (d: string, type: SiteType) => i.have.some((h) => sameSite(h.domain, d) && !(type === "article" && h.status === "built" && h.day !== null && h.day < old));
  // A site that also ranks with a shop or service page for these keywords is a competitor: it won't link to the client.
  const sells = new Set(i.serp.filter((r) => siteKind(r) === "business").map((r) => siteName(r.domain)));
  const rivals = new Set(i.rivals.map((r) => r.toLowerCase().replace(/[^a-z0-9]/g, "")));
  const no = (d: string) => !d || sameSite(d, i.own) || NEVER.some((x) => within(d, x)) || d.split(".").some((l) => rivals.has(l.replace(/-/g, ""))) || i.blocked.some((x) => sameSite(d, x));
  const out = new Map<string, Candidate>();
  const add = (c: Candidate) => { if (no(c.domain) || taken(c.domain, c.type)) return; const was = out.get(c.domain); if (!was || was.score < c.score) out.set(c.domain, c); };

  const found = new Map<string, { best: FoundRow; keywords: Set<string> }>();
  for (const r of i.serp) {
    const kind = siteKind(r), d = siteName(r.domain);
    if ((kind !== "directory" && kind !== "article") || (kind === "article" && sells.has(d))) continue;
    const f = found.get(d) ?? { best: r, keywords: new Set<string>() };
    if (r.position < f.best.position) f.best = r;
    f.keywords.add(r.keyword); found.set(d, f);
  }
  for (const [d, f] of found) {
    const n = f.keywords.size, type = siteType(d);
    add({ domain: d, type, foundUrl: f.best.url, keyword: f.best.keyword, why: `On Google at ${f.best.position} for “${f.best.keyword}”${n > 1 ? ` and ${n - 1} more of the client's keywords` : ""}.`, score: (type === "directory" ? 300 : 200) + Math.min(n, 20) * 5 + Math.max(0, 21 - f.best.position) });
  }
  // A listing or article platform suits any client. Another site only suits clients in the same industry.
  for (const p of i.past) if (p.type !== "guest" || p.sameIndustry) add({ domain: siteName(p.domain), type: p.type, foundUrl: null, keyword: null, why: `A link here is live for ${p.clients === 1 ? "another client" : `${p.clients} other clients`}.`, score: 150 + Math.min(p.clients, 10) * 5 + (p.sameIndustry ? 20 : 0) });
  if (i.india) for (const [d, name] of Object.entries(DIRECTORIES)) add({ domain: d, type: "directory", foundUrl: null, keyword: null, why: `${name} is a well-known listing site.`, score: 50 });
  return [...out.values()].sort((a, b) => b.score - a.score || a.domain.localeCompare(b.domain));
}

// ─── Which page and which words ───
export type AnchorKind = "brand" | "mixed" | "keyword";
export type TargetPage = { url: string; keyword: string | null; priority: number };
/** Shares of a natural link profile. The plain keyword stays rare: too many of the same keyword looks paid for. */
const SHARE: Record<AnchorKind, number> = { brand: 0.5, mixed: 0.3, keyword: 0.2 };
const isHome = (u: string) => { try { return new URL(u).pathname === "/"; } catch { return false; } };
export const pageKey = (u: string) => { try { const x = new URL(u); return `${x.hostname.toLowerCase().replace(/^www\./, "")}${decodeURIComponent(x.pathname).replace(/\/+$/, "")}`; } catch { return u.trim(); } };

/** The kind of anchor the client has least of against its share. */
export function nextAnchor(kinds: (AnchorKind | null)[]): AnchorKind {
  const known = kinds.filter((k): k is AnchorKind => !!k), n = known.length + 1;
  return (Object.keys(SHARE) as AnchorKind[]).map((k) => ({ k, gap: SHARE[k] * n - known.filter((x) => x === k).length })).sort((a, b) => b.gap - a.gap)[0].k;
}
/** Listings link the home page with the business name. Articles link the page with the fewest links so far, with varied words. */
export function chooseLink(i: { type: SiteType; brand: string; home: string; pages: TargetPage[]; links: { targetUrl: string | null; anchorKind: AnchorKind | null }[] }): { targetUrl: string; anchor: string; anchorKind: AnchorKind } {
  const home = { targetUrl: i.home, anchor: i.brand, anchorKind: "brand" as const };
  const pages = i.pages.filter((p) => p.keyword && !isHome(p.url));
  if (i.type === "directory" || !pages.length) return home;
  const count = (u: string) => i.links.filter((l) => l.targetUrl && pageKey(l.targetUrl) === pageKey(u)).length;
  const page = pages.map((p) => ({ p, n: count(p.url) })).sort((a, b) => a.n - b.n || b.p.priority - a.p.priority)[0].p;
  // Listings always use the name, so only article links are compared.
  const kind = nextAnchor(i.links.filter((l) => l.targetUrl && !isHome(l.targetUrl)).map((l) => l.anchorKind));
  return { targetUrl: page.url, anchorKind: kind, anchor: kind === "brand" ? i.brand : kind === "keyword" ? page.keyword! : `${page.keyword} by ${i.brand}` };
}

// ─── What the page says about the link ───
export type LinkState = "live" | "other_page" | "mentioned" | "missing" | "gone" | "unknown";
export const LINK_STATE: Record<LinkState, { label: string; tone: "green" | "amber" | "red" | "gray"; help: string }> = {
  live: { label: "Live", tone: "green", help: "The link is on the page." },
  other_page: { label: "Opens another page", tone: "amber", help: "The site links to the client, but not to the planned page." },
  mentioned: { label: "No clickable link", tone: "amber", help: "The website is written on the page, but it isn't a link." },
  missing: { label: "Link not found", tone: "red", help: "The page opens, but the link isn't on it. Open it to check." },
  gone: { label: "Page is gone", tone: "red", help: "The page no longer exists." },
  unknown: { label: "Could not check", tone: "gray", help: "The page could not be read. Some sites block automatic checks, so open it to check by hand." },
};
export type LinkCheck = { state: LinkState; nofollow: boolean; noindex: boolean };
const attr = (tag: string, name: string) => { const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag); return m ? (m[1] ?? m[2] ?? m[3] ?? "").replace(/&amp;/gi, "&").trim() : null; };
/** A page that answers 200 but is a robot check, not the article. */
const WALL = /just a moment\.\.\.|cf-challenge|verify you are (?:a )?human|are you a robot|access denied|enable javascript to|please enable js/i;

/** Reads one page. A blocked or failed read is "unknown", never lost. */
export function readLink(i: { status: number; html: string; robots?: string | null; pageUrl: string; site: string; target: string | null }): LinkCheck {
  const none = { nofollow: false, noindex: false };
  if (i.status === 404 || i.status === 410) return { state: "gone", ...none };
  if (i.status < 200 || i.status >= 300) return { state: "unknown", ...none };
  const html = i.html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|template)\b[\s\S]*?<\/\1>/gi, " ");
  const meta = [...html.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]).filter((t) => /^(robots|googlebot)$/i.test(attr(t, "name") ?? "")).map((t) => attr(t, "content") ?? "").join(",");
  const robots = `${meta},${i.robots ?? ""}`, noindex = /noindex|\bnone\b/i.test(robots), pageNofollow = /nofollow|\bnone\b/i.test(robots);
  const links = [...html.matchAll(/<a\b[^>]*>/gi)].flatMap((m) => {
    const href = attr(m[0], "href"); if (!href) return [];
    try { const url = new URL(href, i.pageUrl); return sameSite(siteOf(url.href), i.site) ? [{ url: url.href, nofollow: pageNofollow || /\b(nofollow|ugc|sponsored)\b/i.test(attr(m[0], "rel") ?? "") }] : []; } catch { return []; }
  });
  if (links.length) {
    const exact = i.target ? links.filter((l) => pageKey(l.url) === pageKey(i.target!)) : links, use = exact.length ? exact : links;
    return { state: exact.length ? "live" : "other_page", nofollow: use.every((l) => l.nofollow), noindex };
  }
  const text = html.replace(/<[^>]+>/g, " ");
  // A short page that names the client is still an answer; a robot check or a page drawn by scripts is not.
  const host = i.site.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (new RegExp(`(^|[^a-z0-9.-])(?:www\\.)?${host}(?![a-z0-9-]|\\.[a-z0-9])`, "i").test(text)) return { state: "mentioned", nofollow: false, noindex };
  if (WALL.test(i.html) || text.replace(/\s+/g, " ").trim().length < 300) return { state: "unknown", ...none };
  return { state: "missing", nofollow: false, noindex };
}

/** One failed read after a good one is often a hiccup: a live link counts as lost only when two checks in a row say so. */
export function settleCheck(prev: { state: LinkState | null; misses: number }, now: LinkState): { state: LinkState; misses: number } {
  const good = prev.state === "live" || prev.state === "other_page" || prev.state === "mentioned";
  if (now === "missing" || now === "gone") { const misses = prev.misses + 1; return { state: good && misses < 2 ? prev.state! : now, misses }; }
  if (now === "unknown") return { state: prev.state ?? now, misses: prev.misses };
  return { state: now, misses: 0 };
}
export const isLost = (s: string | null) => s === "missing" || s === "gone";

// ─── Today's list ───
/** The first `target - builtToday` jobs are today's; the rest wait. */
export function splitToday<T>(jobs: T[], target: number, builtToday: number): { today: T[]; next: T[]; done: boolean } {
  const n = Math.max(0, Math.min(Math.max(target, 1), MAX_TARGET) - builtToday);
  return { today: jobs.slice(0, n), next: jobs.slice(n), done: n === 0 };
}

/** Links to build on a working day for a repeating task. Its target counts per turn, so a weekly or monthly one is spread out. */
export function perDay(t: { recurrence: string; target: number | null; repeatDays?: number[] | null } | null): number {
  if (!t?.target) return DEFAULT_TARGET;
  const days = t.recurrence === "monthly" ? 22 : t.recurrence === "weekly" && (t.repeatDays?.length ?? 0) < 2 ? 5 : 1;
  return Math.min(Math.max(Math.ceil(t.target / days), 1), MAX_TARGET);
}

const OFFPAGE = /\b(back ?links?|link ?building|off[- ]?page|directory (?:submission|listing)s?|article submissions?|guest ?posts?|citations?)\b/i;
export const isOffpageText = (...parts: (string | null | undefined)[]) => parts.some((p) => !!p && OFFPAGE.test(p));
/** The kind of site, from the site itself or from how the team described the work. */
export const typeFor = (domain: string, ...text: (string | null | undefined)[]): SiteType => {
  const t = siteType(domain), s = text.filter(Boolean).join(" ");
  return t !== "guest" ? t : /\b(director(y|ies)|listings?|citations?|bookmark\w*)\b/i.test(s) ? "directory" : /\barticle submissions?\b/i.test(s) ? "article" : "guest";
};
/** A link the team logged that is really a backlink: on another website, and not a working file. */
export const isBacklink = (url: string, own: string) => { const d = siteOf(url); return /^https?:\/\//i.test(url) && !!d && !sameSite(d, own) && !FILES.some((f) => within(d, f)); };

/** The live link a person pasted, checked against the job. Throws in plain English. */
export function readLiveUrl(raw: string, own: string, domain: string | null): string {
  const s = raw.trim();
  let u: URL;
  try { u = new URL(s); } catch { throw new Error("Paste the full address of the page with the link, starting with https://"); }
  if (!/^https?:$/.test(u.protocol) || u.username || s.length > 1000) throw new Error("Paste the full address of the page with the link, starting with https://");
  const d = siteOf(u.href);
  if (sameSite(d, own)) throw new Error("That page is on the client's own website. Paste the page on the other site.");
  if (domain && !sameSite(d, domain)) throw new Error(`That page is on ${d}, not ${domain}. Add it under “Add a link you already built” instead.`);
  u.hash = "";
  return u.href;
}

// ─── Drafted text ───
export type OffpageDraft = { title: string; short?: string; body: string; message?: string; at: string };
/** The body must link the planned page with the planned words exactly once. */
export function withLink(body: string, anchor: string, url: string): string {
  let used = false;
  const text = body.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_m, words: string, href: string) => { if (!used && pageKey(href) === pageKey(url)) { used = true; return `[${anchor}](${url})`; } return words; }).trim();
  if (used) return text;
  const at = text.toLowerCase().indexOf(anchor.toLowerCase());
  return at >= 0 ? `${text.slice(0, at)}[${text.slice(at, at + anchor.length)}](${url})${text.slice(at + anchor.length)}` : `${text}\n\nLearn more: [${anchor}](${url}).`;
}
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** The same text as HTML, so pasting into an editor keeps headings, lists and the link. */
export function draftHtml(body: string): string {
  const inline = (s: string) => esc(s).replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>').replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  return body.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean).map((b) => {
    const h = /^(#{1,3})\s+(.+)$/.exec(b);
    if (h) return `<h${Math.max(2, h[1].length)}>${inline(h[2])}</h${Math.max(2, h[1].length)}>`;
    const lines = b.split("\n");
    if (lines.every((l) => /^\s*[-*]\s+/.test(l))) return `<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*[-*]\s+/, ""))}</li>`).join("")}</ul>`;
    return `<p>${lines.map(inline).join("<br>")}</p>`;
  }).join("");
}
