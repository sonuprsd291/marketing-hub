/** "Find a keyword": which keywords match, and the one thing to do next for each. Pure (no server imports) so scripts/test-seo-layout.mjs can import it. */
export type FindFacts = {
  /** In the keyword sheet at all (a keyword can be tracked in Rankings only). */
  inSheet: boolean;
  verdict: string; reason: string | null; googleDue: boolean; suggestion: string | null;
  page: { id: string; url: string | null; hasBrief: boolean; live: boolean; indexed: boolean | null } | null;
  /** The page's freeze date, when it changed in the last four weeks. */
  frozenUntil: string | null;
  /** Drafted website changes for the page that wait for a yes or no. */
  waiting: number;
  todo: { title: string } | null;
};
export type FindNext = { text: string; label?: string; href?: string; tone: "do" | "wait" | "none" };

export function nextForKeyword(keyword: string, f: FindFacts, date: (d: string) => string = (d) => d): FindNext {
  const sheet = (view: string) => `/seo/sheet?${new URLSearchParams({ view, q: keyword })}`;
  if (!f.inSheet) return { text: "Tracked in Rankings, but not in the keyword sheet. Add it there to give it a verdict and a page.", label: "Add it", href: "/seo/services#add-keywords", tone: "do" };
  if (f.verdict === "exclude") return { text: `Nothing to do. Excluded${f.reason ? `: ${f.reason}` : ""}.`, tone: "none" };
  if (f.verdict === "pending" && f.googleDue) return { text: "Look at what Google shows for it, then keep or exclude it.", label: "Check it", href: sheet("check"), tone: "do" };
  if (f.verdict === "pending") return { text: f.suggestion ? `Accept or change the suggestion: ${f.suggestion}.` : "Keep or exclude it.", label: "Decide", href: sheet("ready"), tone: "do" };
  if (f.verdict === "hold") return { text: "On hold. Change the verdict when you are ready to work on it.", label: "Open in the sheet", href: sheet("all"), tone: "wait" };
  if (!f.page) return { text: "Kept, but on no page yet. Give it a page.", label: "Choose a page", href: "/seo/review?view=map#unmapped", tone: "do" };
  if (f.frozenUntil) return { text: `Leave the page alone until ${date(f.frozenUntil)}: it changed recently and the result can't be read yet.`, tone: "wait" };
  if (f.waiting) return { text: `${f.waiting} drafted change${f.waiting === 1 ? "" : "s"} for this page wait${f.waiting === 1 ? "s" : ""} for approval.`, label: "Review", href: "/inbox?tab=website", tone: "do" };
  const brief = `/seo/briefs?${new URLSearchParams({ page: f.page.id, tab: "brief" })}`;
  if (!f.page.url) return { text: f.page.hasBrief ? "The page doesn't exist yet. Write it from its brief." : "The page doesn't exist yet. Write its brief first.", label: "Open the brief", href: brief, tone: "do" };
  if (f.todo) return { text: `${f.todo.title}.`.replace(/\.\.$/, "."), label: "Open the to-do list", href: "/seo/queue", tone: "do" };
  if (!f.page.hasBrief) return { text: "Write the page brief.", label: "Write the brief", href: brief, tone: "do" };
  if (f.page.live && f.page.indexed === false) return { text: "Google hasn't indexed the page. Request indexing.", label: "Open Indexing", href: "/seo/indexing", tone: "do" };
  return { text: "Nothing to do now. Check its position again next week.", tone: "none" };
}

const clean = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
/** How well a keyword (or its page address) fits what was typed; 0 = no match. The exact keyword first, then ones that start with it, contain it, have every word, or sit on a page with that address. */
export function findScore(typed: string, keyword: string, page: string | null): number {
  const t = clean(typed), k = clean(keyword);
  if (!t) return 0;
  if (k === t) return 5;
  if (k.startsWith(t)) return 4;
  if (k.includes(t)) return 3;
  if (t.split(" ").every((w) => k.includes(w))) return 2;
  const strip = (u: string) => clean(u).replace(/^https?:\/\/(www\.)?/, "").replace(/\/+$/, "");
  return page && t.length > 2 && strip(page).includes(strip(t)) ? 1 : 0;
}
