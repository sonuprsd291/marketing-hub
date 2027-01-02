/** History & results: one line per page and day, where it stands, what it still needs and what it brought. Pure: no server imports. */
import type { ContentIdea, SeoChange } from "./db/schema";
import { indiaDay } from "./dates";
import { FIELDS } from "./onpage/fields";
import { isReplaced, laterChanges, liveAt } from "./onpage/live-rules";
import { canMeasure, measuredResult, OUTCOME_GAP_DAYS, type Measured, type Verdict } from "./seo-outcome-math";
import { SEO_PAGE } from "./seo-pages";
import { pagePath } from "./page-workbench-rules";
import { pageKeyOf } from "./seo-safe-rules";

export type HistoryChange = Pick<SeoChange, "id" | "clientId" | "url" | "field" | "target" | "route" | "source" | "sourceId" | "status" | "applied" | "error" | "approvedBy" | "createdAt" | "approvedAt" | "appliedAt" | "verifiedAt" | "rolledBackAt">;
/** Finished title and text work. Most of it became website changes; the rest was done on the website by hand. */
export type HistoryIdea = Pick<ContentIdea, "id" | "clientId" | "type" | "title" | "data" | "createdAt">;

export type State = "failed" | "by_hand" | "held" | "not_seen" | "pull_request" | "waiting" | "checking" | "live" | "done" | "replaced" | "undone" | "rejected";
type Tone = "gray" | "green" | "red" | "amber" | "blue" | "indigo";
/** `since`: the word before the date. `needs`: nothing moves until a person does something. */
export const STATE: Record<State, { label: string; tone: Tone; since: string; needs?: boolean }> = {
  failed: { label: "Didn't go live", tone: "red", since: "approved", needs: true },
  by_hand: { label: "To make by hand", tone: "amber", since: "approved", needs: true },
  held: { label: "Ready to go live", tone: "amber", since: "approved", needs: true },
  not_seen: { label: "Not visible yet", tone: "amber", since: "sent", needs: true },
  pull_request: { label: "In a pull request", tone: "indigo", since: "approved", needs: true },
  waiting: { label: "On its way", tone: "blue", since: "approved" },
  checking: { label: "Live, being checked", tone: "blue", since: "sent" },
  live: { label: "Live", tone: "green", since: "since" },
  done: { label: "Done by hand", tone: "green", since: "on" },
  replaced: { label: "Replaced", tone: "gray", since: "was live from" },
  undone: { label: "Rolled back", tone: "gray", since: "on" },
  rejected: { label: "Rejected", tone: "gray", since: "on" },
};

const DAY = 864e5;
export function stateOf(r: HistoryChange, replaced = false, now = Date.now()): State {
  switch (r.status) {
    case "failed": return "failed";
    case "manual": return "by_hand";
    case "approved": return r.applied.held ? "held" : "waiting";
    case "queued": return r.applied.prUrl ? "pull_request" : "waiting";
    case "live": return replaced ? "replaced" : r.error || (r.appliedAt && now - r.appliedAt.getTime() > DAY) ? "not_seen" : "checking";
    case "verified": return replaced ? "replaced" : "live";
    case "rolled_back": return "undone";
    case "rejected": return "rejected";
    default: return "waiting";
  }
}
const date = (v: unknown) => { const d = typeof v === "string" ? new Date(v) : null; return d && !Number.isNaN(d.getTime()) ? d : null; };
/** The day a line stands under. */
export function whenOf(r: HistoryChange, state: State): Date {
  const at = state === "undone" ? r.rolledBackAt : state === "rejected" ? date(r.applied.rejectedAt) : ["live", "replaced", "checking", "not_seen"].includes(state) ? liveAt(r) : r.approvedAt;
  return at ?? r.approvedAt ?? r.createdAt;
}

/** The address a change is about: a redirect is about its old address, a site file about the file. */
export const pageOf = (r: Pick<HistoryChange, "field" | "url" | "target">) => (r.field === "redirect" ? r.target.from ?? r.url : r.field === "site_file" && r.target.path ? new URL(r.target.path, r.url).href : r.url);
const NAME: Partial<Record<HistoryChange["field"], string>> = { content: "Page text", redirect: "Redirect", alt: "Image alt text", schema: "Structured data", canonical: "Canonical address", noindex: "Showing in Google" };
export const fieldName = (f: HistoryChange["field"]) => NAME[f] ?? FIELDS[f].label;
const small = (t: string) => (/^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t);
/** "SEO title and meta description", "Alt text of 12 images", "Page text, H1 heading and 2 more". */
export function whatChanged(changes: Pick<HistoryChange, "field">[]): string {
  const n = new Map<HistoryChange["field"], number>();
  for (const c of changes) n.set(c.field, (n.get(c.field) ?? 0) + 1);
  const parts = [...n].map(([f, k]) => (f === "alt" && k > 1 ? `Alt text of ${k} images` : fieldName(f))), shown = parts.slice(0, parts.length > 3 ? 2 : 3), rest = parts.length - shown.length;
  const list = shown.map((t, i) => (i ? small(t) : t));
  return rest ? `${list.join(", ")} and ${rest} more` : list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : list[0] ?? "";
}

export type Line = { /** Of its first change or its idea, and of its box on the screen. */ id: string; clientId: string; page: string; what: string; state: State; at: Date; changes: HistoryChange[]; /** The newer change that replaced this one. */ later?: HistoryChange; ideas: HistoryIdea[]; result: Measured | null; /** The day its first result can be there. Null when it has one, or never gets one. */ due: Date | null };
/** A page can be judged on two things, such as its click rate and its clicks. What needs a decision is said first. */
const FIRST: Verdict[] = ["worse", "improved", "no_change", "not_enough_data"];
const strongest = (list: (Measured | null)[]) => list.filter((m): m is Measured => !!m).sort((a, b) => FIRST.indexOf(a.verdict) - FIRST.indexOf(b.verdict))[0] ?? null;
const ideaPage = (i: HistoryIdea) => String(i.data.page ?? i.data.sourceUrl ?? "");

/** Days until the first result: a week for Google to pick it up, the days that are compared, and three until Google's numbers are final. */
const WAIT = { change: OUTCOME_GAP_DAYS + 28 + 3, idea: OUTCOME_GAP_DAYS + 14 + 3 };
const after = (d: Date, days: number) => new Date(d.getTime() + days * DAY);

/**
 * Changes of one page that reached the same point on the same day are one line, so a result is never counted twice. Newest first.
 * `noClicks`: clients without Search Console, where nothing can be measured.
 */
export function historyLines(changes: HistoryChange[], ideas: HistoryIdea[], noClicks: Set<string> = new Set(), now = Date.now()): Line[] {
  const later = laterChanges(changes.filter((c) => c.status === "live" || c.status === "verified")), byIdea = new Map(ideas.map((i) => [i.id, i])), lines = new Map<string, Line>(), covered = new Set<string>();
  for (const c of changes) {
    const newer = later.get(c.id), replaced = isReplaced(c, newer), state = stateOf(c, replaced, now), at = whenOf(c, state), page = pageOf(c), idea = c.sourceId ? byIdea.get(c.sourceId) : undefined;
    if (idea && state !== "rejected") covered.add(idea.id);
    const key = `${c.clientId}|${pageKeyOf(page)}|${indiaDay(at)}|${state}`, line = lines.get(key);
    if (line) { line.changes.push(c); if (idea && !line.ideas.includes(idea)) line.ideas.push(idea); if (at > line.at) line.at = at; }
    else lines.set(key, { id: c.id, clientId: c.clientId, page, what: "", state, at, changes: [c], ...(replaced ? { later: newer } : {}), ideas: idea ? [idea] : [], result: null, due: null });
  }
  for (const l of lines.values()) {
    l.what = whatChanged(l.changes);
    l.result = strongest(l.changes.map((c) => measuredResult(c.applied))) ?? (l.state === "rejected" || l.state === "undone" ? null : strongest(l.ideas.map((i) => measuredResult(i.data))));
    l.due = !l.result && (l.state === "live" || l.state === "checking") && l.changes.some((c) => canMeasure(c.field)) && !noClicks.has(l.clientId) ? after(l.at, l.ideas.length ? WAIT.idea : WAIT.change) : null;
  }
  const alone = ideas.filter((i) => !covered.has(i.id)).map((i): Line => {
    // A title the Hub wrote into Shopify itself is live, or undone; everything else here was made by hand.
    const shop = i.data.applied as { at?: string; undoneAt?: string } | undefined, undone = date(shop?.undoneAt), state: State = undone ? "undone" : shop ? "live" : "done";
    const at = undone ?? date(i.data.doneAt) ?? date(i.data.appliedAt) ?? date(shop?.at) ?? i.createdAt, result = undone ? null : measuredResult(i.data);
    return { id: i.id, clientId: i.clientId, page: ideaPage(i), what: i.type === "refresh" ? "Page text" : "SEO title and meta description", state, at, changes: [], ideas: [i], result, due: !undone && !result && ideaPage(i) && !noClicks.has(i.clientId) ? after(at, WAIT.idea) : null };
  });
  return [...lines.values(), ...alone].sort((a, b) => b.at.getTime() - a.at.getTime());
}

// ─── Filters ────────────────────────────────────────────
export const FILTERS = { all: "All", open: "Not live yet", live: "Live", undone: "Undone or rejected", improved: "Improved", worse: "Got worse", same: "No clear change", little: "Too little data", later: "Not measured yet" } as const;
export type Filter = keyof typeof FILTERS;
const OF: Record<Filter, (l: Line) => boolean> = {
  all: () => true, open: (l) => l.state === "waiting" || !!STATE[l.state].needs, live: (l) => ["live", "checking", "done"].includes(l.state), undone: (l) => ["undone", "rejected", "replaced"].includes(l.state),
  improved: (l) => l.result?.verdict === "improved", worse: (l) => l.result?.verdict === "worse", same: (l) => l.result?.verdict === "no_change", little: (l) => l.result?.verdict === "not_enough_data", later: (l) => !!l.due,
};
export const filterLines = (lines: Line[], f: Filter) => lines.filter(OF[f]);
/** The address says what to show; the earlier names still open the matching list. */
const EARLIER = new Map<string | undefined, Filter>([["active", "open"], ["waiting", "open"], ["done", "live"]]);
export const filterOf = (v: string | undefined): Filter => EARLIER.get(v) ?? (v && Object.hasOwn(FILTERS, v) ? (v as Filter) : "all");

/** What belongs in the weekly e-mail: put on the website since then, judged since then, and waiting for somebody. */
export const weekOf = (lines: Line[], since: number) => ({
  live: lines.filter((l) => ["live", "checking", "done"].includes(l.state) && l.at.getTime() >= since),
  results: lines.filter((l) => l.state !== "undone" && l.result && l.result.verdict !== "not_enough_data" && Date.parse(l.result.at ?? "") >= since),
  needs: lines.filter((l) => STATE[l.state].needs),
});

// ─── The one next step ──────────────────────────────────
type Need = { state: State | "worse"; one: string; many: string; text: string; /** Where it is done: in Approvals, on GitHub, or in the list below. */ where: "approvals" | "github" | "list" };
const NEED: Need[] = [
  { state: "failed", one: "didn't go live", many: "changes didn't go live", text: "The card in Approvals says why. Approve it there again.", where: "approvals" },
  { state: "held", one: "is ready to go live", many: "changes are ready to go live", text: "Approved by the autopilot. Nothing is on the website until you press Go live.", where: "approvals" },
  { state: "by_hand", one: "has to be made by hand", many: "changes have to be made by hand", text: "Copy the new text into the page, then press Check now.", where: "list" },
  { state: "not_seen", one: "can't be seen on the live page", many: "changes can't be seen on the live page", text: "A cache, the theme or a page builder may be in the way. Open the page and look.", where: "list" },
  { state: "pull_request", one: "waits in a pull request", many: "changes wait in a pull request", text: "Your developer merges it on GitHub. Then it goes live.", where: "github" },
  { state: "worse", one: "cost clicks", many: "changes cost clicks", text: "Roll it back, or write a better one.", where: "list" },
];
/** A bad result asks for a decision while it is news. After that the page was kept on purpose. */
const NEWS_DAYS = 14;
const lostClicks = (l: Line, now: number) => l.result?.verdict === "worse" && (l.state === "live" || l.state === "done") && !!l.result.at && now - Date.parse(l.result.at) < NEWS_DAYS * DAY;
/** What somebody has to do first. Lines are counted, as the list shows them. */
export function nextNeed(lines: Line[], now = Date.now()): (Need & { title: string; lines: Line[] }) | null {
  for (const n of NEED) {
    const list = lines.filter((l) => (n.state === "worse" ? lostClicks(l, now) : l.state === n.state)), f = list[0];
    if (f) return { ...n, lines: list, title: list.length === 1 ? `One change on ${pagePath(f.page)} ${n.one}` : `${list.length} ${n.many}` };
  }
  return null;
}

// ─── Who and from where ─────────────────────────────────
const FROM: Record<string, string> = { technical: SEO_PAGE.technical, ctr: SEO_PAGE["ctr-rewriter"], refresh: SEO_PAGE["content-refresh"], product_seo: SEO_PAGE.products, internal_links: SEO_PAGE["internal-links"], autopilot: "the autopilot" };
/** Where it came from, in words. */
export function cameFrom(r: Pick<HistoryChange, "source" | "sourceId" | "field">): string {
  const from = r.source === "sop" ? (r.field === "schema" ? SEO_PAGE.schema : r.field === "site_file" ? SEO_PAGE.indexing : SEO_PAGE.briefs) : FROM[r.source];
  return from ? `Suggested by ${from}` : r.sourceId?.startsWith("claude:") ? "Added by Claude" : "Added by hand";
}
/** People by name. An address that belongs to nobody any more keeps only the part before the @. */
export const byName = (by: string | null | undefined, names: Map<string, string>) => (by ?? "").replace(/[^\s,]+@[^\s,]+/g, (m) => names.get(m.toLowerCase()) ?? m.split("@")[0]);
