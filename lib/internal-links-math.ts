/** Internal-link opportunities. Pure: no server imports, so it can be unit-tested. */

export type PQ = { query: string; page: string; impressions: number; clicks: number; position: number };
export type LinkTarget = { page: string; anchors: string[]; position: number; impressions: number; score: number; level?: "main" | "tracked" };
export type LinkIdea = { id: string; source: string; target: string; anchor: string; snippet: string; position: number; impressions: number; score: number };

export const samePage = (a: string, b: string) => { const n = (u: string) => u.replace(/[?#].*$/, "").replace(/\/+$/, "").replace(/^https?:\/\/(www\.)?/i, "").toLowerCase(); return n(a) === n(b); };
const words = (s: string) => s.trim().split(/\s+/).length;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Whole-word, case-insensitive match that tolerates any whitespace between words. */
export const phraseRe = (phrase: string, flags = "i") => new RegExp(`(^|[^\\p{L}\\p{N}])(${phrase.trim().split(/\s+/).map(esc).join("\\s+")})(?=$|[^\\p{L}\\p{N}])`, `${flags}u`);

/**
 * Pages worth pointing links at: Google already shows them for a query at positions 4–30 (links can push them up),
 * with the query as the natural link text. Brand-only queries and single words are skipped.
 */
export function linkTargets(rows: PQ[], brand: string, maxTargets = 25, level: (query: string) => "main" | "tracked" | null = () => null): LinkTarget[] {
  const brandWords = brand.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
  const bestPage = new Map<string, PQ>();
  for (const r of rows) { const b = bestPage.get(r.query); if (!b || r.impressions > b.impressions) bestPage.set(r.query, r); }
  const by = new Map<string, LinkTarget>();
  for (const r of bestPage.values()) {
    const q = r.query.toLowerCase().trim();
    // Target keywords: any page not yet #1 for them gets links, with the keyword as link text, and counts more (main ×3, tracked ×1.5).
    const lv = level(q), weight = lv === "main" ? 3 : lv === "tracked" ? 1.5 : 1;
    if (lv ? r.position < 1.5 || r.position > 50 || r.impressions < 1 : r.position < 4 || r.position > 30 || r.impressions < 20) continue;
    if (words(q) < 2 || words(q) > 6 || q.length < 8 || q.length > 60) continue;
    if (brandWords.length && brandWords.every((w) => q.includes(w))) continue;
    const t = by.get(r.page) ?? { page: r.page, anchors: [], position: r.position, impressions: 0, score: 0 };
    if (lv) t.anchors.unshift(q); else if (t.anchors.length < 4) t.anchors.push(q);
    t.anchors = t.anchors.slice(0, 4);
    t.impressions += r.impressions; t.position = Math.min(t.position, r.position); t.score += r.impressions * (31 - Math.min(r.position, 30)) * weight;
    if (lv && (t.level === undefined || lv === "main")) t.level = lv;
    by.set(r.page, t);
  }
  const rank = (t: LinkTarget) => (t.level === "main" ? 0 : t.level ? 1 : 2);
  return [...by.values()].sort((a, b) => rank(a) - rank(b) || b.score - a.score).slice(0, maxTargets);
}

/** The sentence around the first match, for showing where the link goes. */
export function snippetAround(text: string, phrase: string, room = 90): string | null {
  const m = phraseRe(phrase).exec(text);
  if (!m) return null;
  const at = m.index + m[1].length, end = at + m[2].length;
  const start = Math.max(0, text.lastIndexOf(".", at) + 1, at - room), stop = Math.min(text.length, end + room);
  return `${start > 0 ? "…" : ""}${text.slice(start, stop).replace(/\s+/g, " ").trim()}${stop < text.length ? "…" : ""}`;
}

/** Ideas for one source page: targets whose link text already appears in its body, that it doesn't link to yet. */
export function ideasForSource(source: { url: string; text: string; links: string[] }, targets: LinkTarget[], perSource = 3): LinkIdea[] {
  const out: LinkIdea[] = [];
  for (const t of targets) {
    if (out.length >= perSource) break;
    if (samePage(t.page, source.url) || source.links.some((l) => samePage(l, t.page))) continue;
    for (const anchor of t.anchors) {
      if (out.some((o) => o.anchor === anchor)) continue;
      const snippet = snippetAround(source.text, anchor);
      if (!snippet) continue;
      out.push({ id: hash(`${source.url}|${t.page}`), source: source.url, target: t.page, anchor, snippet, position: Math.round(t.position * 10) / 10, impressions: t.impressions, score: t.score });
      break;
    }
  }
  return out;
}

/**
 * Wraps the first plain-text occurrence of `phrase` in a link, never inside an existing link or a tag.
 * Returns null when the phrase isn't there as plain text.
 */
export function linkPhrase(html: string, phrase: string, href: string): string | null {
  const parts = html.split(/(<[^>]+>)/);
  let inLink = 0;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p.startsWith("<")) { if (/^<a\b/i.test(p)) inLink++; else if (/^<\/a>/i.test(p)) inLink = Math.max(0, inLink - 1); continue; }
    if (inLink) continue;
    const m = phraseRe(phrase).exec(p);
    if (!m) continue;
    const at = m.index + m[1].length;
    parts[i] = `${p.slice(0, at)}<a href="${href.replace(/"/g, "&quot;")}">${m[2]}</a>${p.slice(at + m[2].length)}`;
    return parts.join("");
  }
  return null;
}

/** Main body text and links of a page (skips header, nav, footer and sidebars). */
export function pageBody(html: string): { text: string; links: string[] } {
  const clean = html.replace(/<(script|style|noscript|svg|nav|header|footer|aside|form)\b[\s\S]*?<\/\1>/gi, " ");
  const main = /<main\b[\s\S]*?<\/main>/i.exec(clean)?.[0] ?? /<article\b[\s\S]*?<\/article>/i.exec(clean)?.[0] ?? clean;
  const links = [...html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["']/gi)].map((m) => m[1]);
  const text = main.replace(/<\/(p|li|h[1-6]|div|td)>/gi, ". ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#8217;|&rsquo;/g, "’").replace(/\s+/g, " ").trim();
  return { text, links };
}

function hash(s: string) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
