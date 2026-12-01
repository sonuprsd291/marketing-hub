import { z } from "zod";
/** Pure rules for the thin-content page draft (no server imports, so tests can load it). */
export const THIN_MIN_WORDS = 450, THIN_TARGET = "550-850";
export const wordCount = (text: string) => (text.replace(/\[ADD:[^\]]*\]/g, " ").match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;
/** Facts the writer could not know: every [ADD: …] marker, de-duplicated, in order. */
export const placeholders = (md: string) => [...new Set([...md.matchAll(/\[ADD:\s*([^\]]{2,160})\]/g)].map((m) => m[1].trim()))];
/** Wording that belongs on a shop/product page, not a normal info or service page. */
const SHOP = /\b(add to cart|buy now|checkout|in stock|out of stock|shop now|add to basket|free shipping)\b/i;
export const shopWording = (md: string) => [...new Set((md.match(new RegExp(SHOP.source, "gi")) ?? []).map((w) => w.toLowerCase()))];
export const thinDraftSchema = z.object({
  title: z.string().min(10).max(70),
  description: z.string().min(80).max(170),
  h1: z.string().min(5).max(120),
  markdown: z.string().min(400).max(20000),
  kept: z.array(z.string().max(300)).max(20).default([]),
  added: z.array(z.string().max(300)).max(20).default([]),
  steps: z.array(z.string().min(3).max(300)).min(1).max(8),
});
export type ThinDraft = z.infer<typeof thinDraftSchema>;
/** Problems that make a draft unusable; an empty list means it can be shown. */
export function draftProblems(d: ThinDraft, existingWords: number) {
  const out: string[] = [], words = wordCount(d.markdown);
  if (words < Math.max(THIN_MIN_WORDS, existingWords)) out.push(`Draft is only ${words} words; it must be longer than the current page and at least ${THIN_MIN_WORDS}.`);
  if (!/^##\s+\S/m.test(d.markdown)) out.push("Draft needs H2 sections.");
  if (/^#\s+\S/m.test(d.markdown)) out.push("Do not put the H1 inside the body; it is returned separately.");
  const shop = shopWording(d.markdown);
  if (shop.length) out.push(`This is a normal page, not a shop page; remove: ${shop.join(", ")}.`);
  if (/<\s*script|```/i.test(d.markdown)) out.push("No code or scripts in page copy.");
  return out;
}
