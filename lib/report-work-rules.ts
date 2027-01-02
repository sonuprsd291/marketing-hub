/** "What we did" for client reports: pure shaping of work items into a brief and a full log. No server imports, so tests can import it. */

export type WorkItem = {
  /** YYYY-MM-DD (IST). */
  day: string;
  /** One line a client understands, e.g. "SEO title updated on /about". */
  what: string;
  /** Optional second line: the new text, the note logged, the reason. */
  detail?: string;
  links?: { url: string; label: string | null }[];
};
export type WorkGroup = { key: string; label: string; items: WorkItem[] };
/** Everything the agency did for the client in the period, by hand and through the Hub. */
export type AllWork = {
  total: number;
  /** One line per kind of work, for the brief at the top. */
  brief: { label: string; n: number; examples: string[] }[];
  /** The full log at the end of the report. */
  groups: WorkGroup[];
};

/** Group labels, in the order they appear. Keys match what lib/report-work.ts collects. */
export const WORK_GROUPS: { key: string; label: string; unit: [string, string] }[] = [
  { key: "tasks", label: "Tasks completed", unit: ["task completed", "tasks completed"] },
  { key: "ongoing", label: "Ongoing work logged", unit: ["day of ongoing work", "days of ongoing work"] },
  { key: "website", label: "Website changes made live", unit: ["website change", "website changes"] },
  { key: "links", label: "Links built on other websites", unit: ["link built", "links built"] },
  { key: "ads", label: "Ad account changes", unit: ["ad change", "ad changes"] },
  { key: "social", label: "Social posts published", unit: ["post published", "posts published"] },
  { key: "reviews", label: "Google reviews answered", unit: ["review answered", "reviews answered"] },
];

export const MAX_LOG_ITEMS = 60;

/** Build the brief and the full log from raw items per group. Empty groups are dropped; items sort newest first. */
export function shapeWork(raw: Record<string, WorkItem[]>): AllWork | undefined {
  const groups: WorkGroup[] = [];
  const brief: AllWork["brief"] = [];
  for (const g of WORK_GROUPS) {
    const items = [...(raw[g.key] ?? [])].sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
    if (!items.length) continue;
    groups.push({ key: g.key, label: g.label, items: items.slice(0, MAX_LOG_ITEMS) });
    brief.push({ label: `${items.length} ${g.unit[items.length === 1 ? 0 : 1]}`, n: items.length, examples: items.slice(0, 2).map((i) => i.what) });
  }
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  return total ? { total, brief, groups } : undefined;
}

/** An answered review in the work list. Only the client's own report says who wrote it, on purpose. */
export const answeredReview = (rating: number, reviewer: string | null) => `Replied to a ${rating}-star review${reviewer ? ` from ${reviewer}` : ""}`;
/** The same line without the name. */
const unnamed = (what: string) => what.replace(/^(Replied to a \d-star review) from [\s\S]*$/, "$1");

/** One sentence for the AI summary. It leaves out who wrote a review, so the summary can't repeat it. */
export function workSentence(w: AllWork | undefined): string | null {
  if (!w) return null;
  return `Work done by the agency this period: ${w.brief.map((b) => `${b.label}${b.examples.length ? ` (e.g. ${b.examples.map(unnamed).join("; ")})` : ""}`).join("; ")}.`;
}

/** Work logged by hand (GitHub, WordPress, a developer): pages changed on one day for one reason are one line. */
export function outsideWork(rows: { url: string; changedOn: string; note: string | null }[]): WorkItem[] {
  const groups = new Map<string, { day: string; note: string; pages: string[] }>();
  for (const r of rows) {
    const note = (r.note ?? "").trim(), key = `${r.changedOn}|${note}`, page = r.url.replace(/^https?:\/\/[^/]+/, "").replace(/(.)\/+$/, "$1") || "/";
    const g = groups.get(key) ?? { day: r.changedOn, note, pages: [] };
    if (!g.pages.includes(page)) g.pages.push(page);
    groups.set(key, g);
  }
  return [...groups.values()].map(({ day, note, pages }) => ({
    day, what: pages.length === 1 ? `Page updated: ${pages[0]}` : `${pages.length} pages updated: ${pages.slice(0, 5).join(", ")}${pages.length > 5 ? ` and ${pages.length - 5} more` : ""}`,
    detail: note ? shorten(note, 200) : undefined,
  }));
}

export const shorten = (s: string, n = 120) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
