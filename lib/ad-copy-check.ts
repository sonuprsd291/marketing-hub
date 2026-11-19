/** Checks generated ad copy against platform limits and claims that need proof. */
export type AdCopy = { headlines?: string[]; descriptions?: string[]; primaryTexts?: string[] };
export type AdIssue = { text: string; problem: string };

const LIMITS = {
  google: { headline: 30, description: 90 },
  meta: { headline: 40, primary: 500 },
} as const;

const RISKY: [RegExp, string][] = [
  [/\bguarantee[sd]?\b|\bmoney.?back\b/i, "Guarantee wording needs a real policy behind it"],
  [/\b100\s?%/i, "“100%” claims need proof"],
  [/\b(cure[sd]?|heals?|treats?)\b/i, "Medical-style claim"],
  [/\b(no\.?\s?1|#1|number one|best in|world.?s best)\b/i, "Superlative claim needs proof"],
  [/\b(instant(ly)?|overnight|in \d+ (days?|hours?))\b/i, "Speed or timing promise needs proof"],
  [/\b(skin|fairness)\s?(lightening|whitening|bleaching)\b|\bfair(er)? skin\b/i, "Skin-lightening claims are restricted by ad policies"],
  [/\b(before\s?(and|&|\/)\s?after)\b/i, "Before/after claims are restricted on Meta"],
  [/\bfree\b/i, "“Free” must be exactly true and stated clearly"],
];

/** Risky-claim problems found in one piece of text. */
export const riskyClaims = (text: string) => RISKY.filter(([re]) => re.test(text)).map(([, why]) => why);

export function checkAdCopy(copy: AdCopy, platform: "google" | "meta"): AdIssue[] {
  const out: AdIssue[] = [];
  const add = (text: string, problem: string) => out.push({ text, problem });
  const hl = platform === "google" ? LIMITS.google.headline : LIMITS.meta.headline;
  for (const h of copy.headlines ?? []) if (h.length > hl) add(h, `Headline is ${h.length} characters (max ${hl})`);
  if (platform === "google") for (const d of copy.descriptions ?? []) if (d.length > LIMITS.google.description) add(d, `Description is ${d.length} characters (max ${LIMITS.google.description})`);
  if (platform === "meta") for (const p of copy.primaryTexts ?? []) if (p.length > LIMITS.meta.primary) add(p, `Primary text is ${p.length} characters (max ${LIMITS.meta.primary})`);
  for (const t of [...(copy.headlines ?? []), ...(copy.descriptions ?? []), ...(copy.primaryTexts ?? [])]) {
    for (const [re, why] of RISKY) if (re.test(t)) add(t, why);
  }
  return out;
}
