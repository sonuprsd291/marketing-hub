/**
 * A draft counts only when someone (or the AI) has written it. A saved brief, or a box nobody filled in, is not a draft.
 * Pure (no server imports) so scripts/test-seo-worklists.mjs can import it.
 */
import { parsePlan } from "./onpage/blocks";

export const NO_DRAFT = "Not written yet. This is only the brief.";
/** Shortest text worth sending for approval; the same limit applies when it is sent. */
export const MIN_DRAFT = 200;
const flat = (s: unknown) => String(s ?? "").replace(/[\s*_#>`-]+/g, " ").trim().toLowerCase();
/** Text people and tools leave where the real words should go. */
const PLACEHOLDER = /replace (this|with)\b.{0,40}\b(draft|text|content|copy)\b|\blorem ipsum\b|\[(insert|add|your|todo)\b[^\]]*\]|^(todo|tbd|draft|coming soon)\W*$/i;

export function writtenDraft(d: { article?: unknown; brief?: string | null; blocks?: unknown }): boolean {
  if (d.blocks && typeof d.blocks === "object" && parsePlan((d.blocks as { plan?: unknown }).plan)) return true;
  const text = flat(d.article);
  if (text.length < MIN_DRAFT || text === flat(d.brief)) return false;
  // A long draft may hold one open point; a text that is mostly a placeholder is empty.
  return !(PLACEHOLDER.test(text) && text.length < MIN_DRAFT * 3);
}
