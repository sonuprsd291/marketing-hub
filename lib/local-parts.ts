/**
 * One list of Local pages. The menu bar, page titles and breadcrumb all read it from here, so a page is never called two
 * things. Pure (no server imports) so scripts/test-local-parts.mjs can import it.
 */
export const LOCAL_GROUPS = [
  { key: "profile", label: "Profile", parts: [
    { key: "profile", label: "Profile details", text: "What Google shows about the business. Edits go to Google only after someone approves them." },
    { key: "photos", label: "Photos", text: "Photos on the Google profile and the ones still missing." },
    { key: "posts", label: "Posts", text: "Updates, offers and events on the Google profile. Each one is posted after someone approves it." },
    { key: "products", label: "Products", text: "Products prepared here, ready to copy to the Google profile." },
  ] },
  { key: "reviews", label: "Reviews", parts: [
    { key: "reviews", label: "Reply to reviews", text: "Reviews without a reply. A reply is public only after you post it." },
    { key: "growth", label: "Get more reviews", text: "The review link, message and poster for customers, and how steadily reviews arrive." },
    { key: "insights", label: "What customers say", text: "What reviews praise and complain about, read by AI." },
    { key: "competitors", label: "Competitors", text: "Ratings and review counts next to nearby businesses, updated once a month." },
  ] },
  { key: "found", label: "Get found", parts: [
    { key: "searches", label: "Local searches", text: "“Near me” and city searches that show the website, and the page that ranks." },
    { key: "map", label: "Map ranking", text: "Where the business shows on Google Maps around each branch." },
    { key: "pages", label: "Branch & city pages", text: "Which branch or city has its own page on the website, and drafts for the rest." },
    { key: "listings", label: "Other listings", text: "The same name, address and phone on other listing sites." },
  ] },
] as const;
export type LocalGroupKey = (typeof LOCAL_GROUPS)[number]["key"];
export type LocalPartKey = (typeof LOCAL_GROUPS)[number]["parts"][number]["key"] | "overview";

/** The page an address opens. A link to a step (older saved drafts) belongs to Posts. Map ranking needs live Google results. */
export function localPart(raw: string | null | undefined, step: boolean, liveResults: boolean): LocalPartKey {
  const known = LOCAL_GROUPS.some((g) => g.parts.some((p) => p.key === raw && (liveResults || p.key !== "map")));
  return known ? (raw as LocalPartKey) : step ? "posts" : "overview";
}
export const localPlace = (part: LocalPartKey) => {
  for (const group of LOCAL_GROUPS) for (const p of group.parts) if (p.key === part) return { group, page: p };
  return null;
};
/** The breadcrumb: "Local / Reviews / Competitors". */
export function localPageName(part: LocalPartKey): string {
  const at = localPlace(part);
  return at ? `Local / ${at.group.label} / ${at.page.label}` : "Local / Overview";
}

export type LocalNext = { title: string; text: string; part: LocalPartKey; hash?: string; loc?: string; edit?: string; action: string };
/** The one thing to do first: what waits for a yes, then unanswered reviews, then what is wrong on the profile. Null when nothing is open. */
export function localNext(s: { drafts: { details: number; photos: number; posts: number }; replies: number; fixes: { title: string; todo: string; branch: string | null; loc: string; /** The part of Profile details that fixes it, when the Hub can. */ edit?: string }[] }): LocalNext | null {
  const n = s.drafts.details + s.drafts.photos + s.drafts.posts;
  if (n) return { title: `${n} ${n === 1 ? "draft waits" : "drafts wait"} for approval`, text: "Nothing reaches Google until someone approves it.", part: s.drafts.details ? "profile" : s.drafts.posts ? "posts" : "photos", hash: "waiting", action: "Check" };
  if (s.replies) return { title: `Reply to ${s.replies >= 10 ? "10 or more" : s.replies} ${s.replies === 1 ? "review" : "reviews"}`, text: "Lowest ratings first. AI can draft each reply.", part: "reviews", action: "Reply" };
  const f = s.fixes[0];
  return f ? { title: f.title, text: `${f.branch ? `${f.branch}: ` : ""}${f.todo}`, loc: f.loc, ...(f.edit ? { part: "profile", edit: f.edit, hash: f.edit, action: "Fix it" } : { part: "overview", hash: "gbp-check", action: "See what to do" }) } : null;
}
