/**
 * Structured data ("labels"), arranged for the screen and for a draft: the Hub adds only what a page lacks and keeps
 * what it put there before. The WordPress plugin stores one block per page, so a new block always holds the old one too.
 * Pure: no server imports.
 */
import { indiaDay, prettyDate } from "./dates";
import type { SeoChange } from "./db/schema";
import { buildSchema, faqAgainstPage, HUB, LABEL, missingLabels, organizationSchema, schemaBlocks, schemaTypesOn, types, type FindingKind, type SchemaFinding, type SchemaInput, type SchemaNode } from "./seo-sop-site";

/** The Hub's own block on the page, exactly as it is printed. Empty: it has none there. */
export const hubBlock = (html: string) => schemaBlocks(html).find((b) => b.by === HUB && !b.broken)?.text ?? "";
/** The page without the Hub's own block: what its theme and plugins say. */
const withoutHub = (html: string) => { const own = hubBlock(html); return own ? html.replace(own, "") : html; };
/** The single labels in a block. */
export function nodesIn(json: string): SchemaNode[] {
  const parts: SchemaNode[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (!v || typeof v !== "object") return;
    const node = Object.fromEntries(Object.entries(v).filter(([k]) => k !== "@context" && k !== "@graph"));
    walk((v as SchemaNode)["@graph"]);
    if (Object.keys(node).some((k) => k !== "@id")) parts.push(node);
  };
  try { walk(JSON.parse(json)); } catch { /* nothing to keep */ }
  return parts;
}
const block = (nodes: SchemaNode[]) => JSON.stringify({ "@context": "https://schema.org", "@graph": nodes });
/** Puts labels into a block: one that describes the same thing is replaced, every other one stays. */
function merge(base: SchemaNode[], fresh: SchemaNode[]): SchemaNode[] {
  const same = (a: SchemaNode, b: SchemaNode) => (a["@id"] && a["@id"] === b["@id"]) || (types(a).includes("FAQPage") && types(b).includes("FAQPage"));
  return [...base.map((a) => fresh.find((b) => same(a, b)) ?? a), ...fresh.filter((b) => !base.some((a) => same(a, b)))];
}
/** A block typed by hand, with what the Hub added to the page before and the typed one says nothing about. */
export function keepLabels(typed: string, base: string | null): string {
  const mine = nodesIn(typed), said = new Set(mine.flatMap(types)), kept = nodesIn(base ?? "").filter((n) => !types(n).some((t) => said.has(t)));
  return kept.length ? block([...kept, ...mine]) : typed;
}
/** The @id of the one business the page already names. */
const businessOn = (html: string) => { const ids = [...new Set(schemaBlocks(withoutHub(html)).flatMap((b) => b.nodes).filter((n) => types(n).some((t) => ["Organization", "LocalBusiness", "Corporation", "OnlineStore"].includes(t))).map((n) => String(n["@id"] ?? "")))].filter((x) => /^https?:/.test(x)); return ids.length === 1 ? ids[0] : null; };

export type SchemaPlan = { /** Labels that come new, or are brought in line with the page. */ adds: string[]; /** The whole new block, or null when the page lacks nothing the Hub can write. */ after: string | null; /** The Hub's block it replaces. */ before: string };
/** What a draft for this page would hold. `waiting`: the block of a draft that is already waiting, which this one would replace. */
export function schemaPlan(html: string, s: SchemaInput, waiting?: string | null): SchemaPlan {
  const before = hubBlock(html), base = nodesIn(waiting || before), rest = withoutHub(html), faqs = s.faq?.filter((x) => x.a) ?? [];
  const have = [...schemaTypesOn(rest), ...base.flatMap(types)], missing = missingLabels(s.pageType, have, faqs.length).filter((m) => m.hub).map((m) => m.type);
  // Its own questions and answers follow the page. What a person wrote into the block stays as it is.
  const mine = base.find((n) => types(n).includes("FAQPage")), off = mine && faqs.length ? faqAgainstPage(mine, html, faqs) : null;
  const adds = [...missing, ...(off && off.gone.length + off.differs.length ? ["FAQPage"] : [])];
  const fresh = (buildSchema({ ...s, faq: faqs, businessId: businessOn(html) })["@graph"] as SchemaNode[]).filter((n) => types(n).some((t) => adds.includes(t)));
  return { adds: fresh.flatMap(types), before, after: fresh.length ? block(merge(base, fresh)) : null };
}
/** The one business for the home page, added to what the Hub already has there. */
export function businessPlan(html: string, o: Parameters<typeof organizationSchema>[0], waiting?: string | null): { after: string; before: string } {
  const before = hubBlock(html), site = schemaTypesOn(withoutHub(html)).includes("WebSite");
  const fresh = (organizationSchema({ ...o, id: businessOn(html) })["@graph"] as SchemaNode[]).filter((n) => !site || !types(n).includes("WebSite"));
  return { before, after: block(merge(nodesIn(waiting || before), fresh)) };
}
export const inWords = (list: string[]) => { const w = list.map((t) => LABEL[t] ?? t); return w.length < 2 ? w.join("") : `${w.slice(0, -1).join(", ")} and ${w.at(-1)}`; };

// ─── The screen ─────────────────────────────────────────
/** Results saved before January 2027 hold only a sentence, written for developers. */
const OLD: [RegExp, FindingKind, string][] = [
  [/not valid JSON/, "broken", "Its code is broken, so Google can't read it."], [/different Organization/, "business", "It names different businesses. Google should see one."], [/^Placeholder/, "sample", "It still holds sample text."],
  [/aggregateRating|has reviews/, "rating", "It gives a rating. Visitors have to see the same one on the page."], [/without offers/, "price", "It marks a product without a price, so Google can't show it as one."], [/points to another URL/, "address", "It says the page has another address."],
  [/FAQPage (question|answer)/, "faq", "Its questions or answers differ from the page."], [/another domain/, "domain", "It points to another website."], [/^Missing |no FAQPage/, "missing", ""],
];
export function finding(f: SchemaFinding): SchemaFinding & { kind: FindingKind } {
  if (f.kind) return { ...f, kind: f.kind };
  const old = OLD.find(([re]) => re.test(f.text));
  return { ...f, kind: old?.[1] ?? "broken", text: old?.[2] || f.text };
}
/** What is wrong, without what is only missing. Ratings are left out once a person said the client's reviews are real. */
export const wrongIn = (list: SchemaFinding[], realReviews: boolean) => list.map(finding).filter((f) => f.kind !== "missing" && !(realReviews && f.kind === "rating"));

type Saved = { readAt?: string; error?: string; http?: number; faq?: { q: string; a: string }[]; schema?: { types: string[]; findings: SchemaFinding[]; adds?: string[] } };
export type LabelPage = { id: string; url: string; pageType: string; audit: Saved };
type Change = Pick<SeoChange, "id" | "status" | "route" | "after" | "appliedAt" | "verifiedAt">;
export type LabelRow<C extends Change = Change> = {
  page: LabelPage; /** "no": never read. "failed": it gave no answer last time. */ read: "yes" | "no" | "failed";
  have: string[]; wrong: ReturnType<typeof wrongIn>; /** What the Hub can add, and what only the website has. */ adds: string[]; byHand: string[];
  /** A draft, or an approved block that is not on the page yet. */ waiting: C | null; /** A block that went live after the page was read. */ added: C | null;
};
const WAITS: SeoChange["status"][] = ["draft", "failed", "manual", "approved", "queued"];
/** The block of the Hub a new one for the same page has to hold as well: the newest that waits or, on WordPress, is live. */
export const hubsOwn = <C extends Pick<SeoChange, "status" | "route" | "after">>(newestFirst: C[]): string | null => newestFirst.find((c) => WAITS.includes(c.status) || (c.route === "wordpress" && (c.status === "live" || c.status === "verified")))?.after ?? null;
/** Every page with what it has, lacks and waits for. `changes`: structured data changes of each page, newest first. */
export function labelRows<C extends Change>(pages: LabelPage[], changesOf: (p: LabelPage) => C[], realReviews: boolean): LabelRow<C>[] {
  return pages.map((page) => {
    const a = page.audit, s = a.schema, list = changesOf(page), live = list.find((c) => c.status === "live" || c.status === "verified"), at = (live?.appliedAt ?? live?.verifiedAt)?.getTime() ?? 0;
    const added = live && a.readAt && at > Date.parse(a.readAt) ? live : null, theirs = live ? nodesIn(live.after).flatMap(types) : [], own = added ? theirs : [], have = [...new Set([...(s?.types ?? []), ...own])];
    const lacks = s ? missingLabels(page.pageType, have, a.faq?.filter((f) => f.a).length ?? 0) : [];
    // Live on WordPress since before the page was read, and still not seen there: a second draft would change nothing.
    const lost = live && !added && live.route === "wordpress" ? lacks.filter((m) => m.hub && theirs.includes(m.type)).map((m) => m.type) : [];
    return {
      page, read: s ? "yes" : a.readAt ? "failed" : "no", have, added, waiting: list.find((c) => WAITS.includes(c.status)) ?? null,
      wrong: [...(s ? wrongIn(s.findings, realReviews).filter((f) => !(added && f.from === HUB)) : []), ...(lost.length ? [{ severity: "medium" as const, kind: "lost" as const, text: `Added by the Hub on ${prettyDate(indiaDay(new Date(at)))}, but not on the page now: ${inWords(lost)}. Clear the website's cache, then read the page again.` }] : [])],
      // Renewed questions and answers of the Hub's own block are named by the plan only.
      adds: s ? [...new Set([...lacks.filter((m) => m.hub).map((m) => m.type), ...(s.adds ?? []).filter((t) => !own.includes(t))])].filter((t) => !lost.includes(t)) : [], byHand: lacks.filter((m) => !m.hub).map((m) => m.type),
    };
  });
}
export const toDraft = (r: LabelRow) => r.adds.length > 0 && !r.waiting;

export type LabelNext = { kind: "pages" | "read" | "wrong" | "add" | "approve" | "test"; title: string; text: string };
const n = (k: number) => `${k} ${k === 1 ? "page" : "pages"}`;
/** The one thing to do next, or null when every page has its labels and one was tested. */
export function labelNext(rows: LabelRow[], tested: boolean): LabelNext | null {
  if (!rows.length) return { kind: "pages", title: "Choose the pages first", text: "The Hub checks the pages in your Keyword Review." };
  const unread = rows.filter((r) => r.read === "no").length, wrong = rows.filter((r) => r.wrong.some((f) => f.severity === "high" && f.from !== HUB)).length, add = rows.filter(toDraft), waiting = rows.filter((r) => r.waiting?.status === "draft").length;
  if (unread === rows.length) return { kind: "read", title: `Read your ${n(rows.length)}`, text: "The Hub looks at which labels each page has, what is wrong with them and what is missing. It changes nothing." };
  if (wrong) return { kind: "wrong", title: `Correct wrong labels on ${n(wrong)}`, text: "Google can ignore a page's labels, or penalise the site, when they say something visitors can't see." };
  if (add.length) return { kind: "add", title: `Add missing labels to ${n(add.length)}`, text: `The Hub writes them from what the page already says: ${inWords([...new Set(add.flatMap((r) => r.adds))])}. Nothing goes live before you approve it.` };
  if (waiting) return { kind: "approve", title: `Approve the labels for ${n(waiting)}`, text: "The drafts are ready. They are added beside the labels a page already has." };
  if (unread) return { kind: "read", title: `Read ${n(unread)} more`, text: "These were added since the last time. It changes nothing on the website." };
  return tested ? null : { kind: "test", title: "Test one page with Google", text: "Google's own test shows whether it can use the labels." };
}
