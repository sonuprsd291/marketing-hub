import Link from "@/components/client-link";
import { PageHeader, Card, Empty, Badge } from "@/components/ui";
import { ChooseClient } from "@/components/choose-client";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { num } from "@/lib/format";
import { SEO_PAGE } from "@/lib/seo-pages";
import { readResearch } from "@/lib/seo-research";
import { workbook, indexRows, type Brief, type PageAudit } from "@/lib/seo-sop";
import { EXCLUDE_REASON_LABEL, PRIORITY_LABEL, VERDICT_LABEL } from "@/lib/seo-sop-keywords";
import { seoQueue } from "@/lib/seo-queue";
import { rankTable } from "@/lib/rank-tracker";
import { frozenLookup, pageKeyOf } from "@/lib/seo-safe-rules";
import { findScore, nextForKeyword } from "@/lib/seo-find-rules";
import { enoughData, TOO_LITTLE } from "@/lib/seo-number-rules";
import { searchRead } from "@/lib/gsc-store";

const LIMIT = 30;
const short = (u: string) => { try { const x = new URL(u); return x.pathname === "/" ? x.hostname : decodeURIComponent(x.pathname); } catch { return u; } };
const niceDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const TONE: Record<string, "green" | "red" | "amber" | "gray"> = { keep: "green", exclude: "red", pending: "amber", hold: "gray" };

/** SEO → Find a keyword: a keyword, its page, its position and the next action, together. */
export async function SeoFind({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams, c = await findClient(await selectedClientId(sp));
  const typed = String(Array.isArray(sp.q) ? sp.q[0] : sp.q ?? "").trim().slice(0, 200);
  const head = (text: string) => <PageHeader title={SEO_PAGE.find} description={text} />;
  if (!c) return <>{head("See a keyword, its page, its position and what to do next.")}<ChooseClient path="/seo/find" why="Keywords are kept per client." /></>;
  const form = <form action="/seo/find" role="search" className="mb-4 flex gap-2"><input type="hidden" name="client" value={c.id} /><input name="q" type="search" defaultValue={typed} placeholder="A keyword, or part of a page address" aria-label="Keyword or page" className="input max-w-md" autoFocus={!typed} /><button className="btn-primary btn-sm">Find</button></form>;
  if (!typed) return <>{head(`${c.name} · See a keyword, its page, its position and what to do next.`)}{form}</>;

  const [w, ranks] = await Promise.all([workbook(c.id), rankTable(c.id)]);
  const pages = new Map(w.pages.map((p) => [p.id, p])), tracked = new Map(ranks.map((r) => [r.keyword.toLowerCase(), r]));
  const inSheet = new Set(w.keywords.map((k) => k.keyword.toLowerCase()));
  const hits = [
    ...w.keywords.map((k) => ({ keyword: k.keyword, k, url: (k.pageId ? pages.get(k.pageId)?.url : null) ?? k.gscPage ?? null, volume: k.volumeKnown ? k.searches ?? 0 : null })),
    ...ranks.filter((r) => !inSheet.has(r.keyword.toLowerCase())).map((r) => ({ keyword: r.keyword, k: null, url: r.target ?? r.page ?? null, volume: null })),
  ].map((h) => ({ ...h, score: findScore(typed, h.keyword, h.url) })).filter((h) => h.score).sort((a, b) => b.score - a.score || (b.volume ?? -1) - (a.volume ?? -1) || a.keyword.localeCompare(b.keyword));
  const shown = hits.slice(0, LIMIT);
  const urls = [...new Set(shown.flatMap((h) => (h.k?.pageId ? [pages.get(h.k.pageId)?.url ?? ""] : [])).filter(Boolean))];
  const [queue, index] = shown.length ? await Promise.all([seoQueue([c]), indexRows(c.id, urls)]) : [{ items: [], frozen: [] }, []];
  const research = shown.length ? await readResearch(c.id) : null, groupOf = new Map(research?.groups.flatMap((g) => g.ids.map((id) => [id, g] as const))), frozenUntil = frozenLookup(queue.frozen), state = new Map(index.map((r) => [r.url, r.state]));
  // Nothing found is a result only once Search Console has been read.
  const read = [...w.keywords, ...ranks].some((x) => x.impressions) || await searchRead(c.id), unseen = read ? "Not found" : c.gscSiteUrl ? "Not checked yet" : "Not connected";
  const same = (a: string | null, b: string | null) => Boolean(a && b) && pageKeyOf(a!) === pageKeyOf(b!);

  return <>
    {head(`${c.name} · ${hits.length ? `${num(hits.length)} match${hits.length === 1 ? "" : "es"} for “${typed}”${hits.length > LIMIT ? `, first ${LIMIT} shown` : ""}` : `Nothing found for “${typed}”`}`)}
    {form}
    {!shown.length ? <Card><Empty title="No keyword or page matches">Check the spelling, or <Link href={`/seo/services?client=${c.id}&add=1`} className="link">add it as a keyword</Link>.</Empty></Card> : <ul className="kw-find">
      {shown.map(({ keyword, k, url, volume }) => {
        const r = tracked.get(keyword.toLowerCase()), p = k?.pageId ? pages.get(k.pageId) ?? null : null, position = r?.current ?? (enoughData(k?.impressions) ? k!.position : null);
        const g = k ? groupOf.get(k.id) : undefined, hint = k?.verdict === "pending" && g && g.sug.v !== "pending" ? g.sug : null, ix = p?.url ? state.get(p.url) : undefined;
        const next = nextForKeyword(keyword, {
          inSheet: Boolean(k), verdict: k?.verdict ?? "", googleDue: Boolean(g?.google),
          reason: k?.excludeReason ? EXCLUDE_REASON_LABEL[k.excludeReason as keyof typeof EXCLUDE_REASON_LABEL] ?? null : null,
          suggestion: hint ? `${VERDICT_LABEL[hint.v]}${hint.p ? `, ${PRIORITY_LABEL[hint.p]}` : ""}` : null,
          page: p ? { id: p.id, url: p.url, hasBrief: Boolean((p.brief as Brief).writtenAt), live: Boolean(p.url) && ((p.audit as PageAudit).http ?? 200) < 400, indexed: ix === "indexed" ? true : ix === "not_indexed" ? false : null } : null,
          frozenUntil: p?.url ? frozenUntil(p.url) ?? null : null,
          waiting: p?.url ? w.changes.filter((x) => x.status === "draft" && same(x.url, p.url)).length : 0,
          todo: p?.url ? queue.items.find((i) => same(i.page, p.url)) ?? null : null,
        }, niceDay);
        const pageUrl = p ? p.url : url;
        return <li key={keyword}>
          <div className="kw-find-top"><h2>{keyword}</h2>{k && <Badge tone={TONE[k.verdict] ?? "gray"}>{VERDICT_LABEL[k.verdict as keyof typeof VERDICT_LABEL]}{k.verdict === "keep" && k.priority ? ` · ${PRIORITY_LABEL[k.priority as keyof typeof PRIORITY_LABEL]}` : ""}</Badge>}</div>
          <dl>
            <div><dt>Volume</dt><dd>{volume === null ? "—" : num(volume)}</dd></div>
            <div><dt>Position</dt><dd>{position ? position.toFixed(1) : r?.impressions || k?.impressions ? TOO_LITTLE : unseen}</dd></div>
            <div className="is-page"><dt>Page</dt><dd>{pageUrl ? <a href={pageUrl} target="_blank" rel="noreferrer" className="link">{short(pageUrl)}</a> : p ? "New page, not written yet" : "None"}{!p && pageUrl && <span> (ranking now)</span>}</dd></div>
          </dl>
          <p className={`kw-next is-${next.tone}`}><strong>Next:</strong> <span>{next.text}</span>{next.href && <Link href={`${next.href.replace(/(#.*)?$/, "")}${next.href.includes("?") ? "&" : "?"}client=${c.id}${/#.*$/.exec(next.href)?.[0] ?? ""}`} className="btn btn-sm">{next.label}</Link>}</p>
        </li>;
      })}
    </ul>}
  </>;
}
