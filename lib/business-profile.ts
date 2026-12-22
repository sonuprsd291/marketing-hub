/** Marketing profile: what the AI needs to know about a client to write, plan and automate accurately. */
export type BusinessProfile = Partial<Record<ProfileKey, string>>;

export const PROFILE_FIELDS = [
  { key: "offerings", label: "What you sell", essential: true, rows: 3,
    hint: "Products or services in the client's own words, including the exact format (for example the type of pack, size or service package). The AI will not write about anything not listed here.",
    placeholder: "e.g. Handmade leather bags in 3 sizes, sold online and through 12 stores; or: Bridal makeup and hair, studio and on-location" },
  { key: "antiOffer", label: "What you never sell", rows: 2,
    hint: "The anti-offer: products, formats or buyers the business does not serve (e.g. wholesale, DIY kits, a different material), as short terms. SEO excludes searches for these automatically.",
    placeholder: "e.g. wholesale, raw material, DIY kits, plastic cups" },
  { key: "audience", label: "Target customers", essential: true, rows: 3,
    hint: "Who buys: business or consumers, segments, roles, and where they are in the buying journey.",
    placeholder: "e.g. Boutique hotel and event managers buying in bulk; HR heads of companies with 200+ staff" },
  { key: "markets", label: "Markets served", essential: true, rows: 2,
    hint: "Countries, states or cities you sell to, and whether you serve locally, nationally or export. Used for local SEO, regulations and wording.",
    placeholder: "e.g. Delhi NCR, Haryana, Uttar Pradesh; no export" },
  { key: "differentiators", label: "Why customers choose you", essential: true, rows: 3,
    hint: "Real differentiators and proof points: years in business, capacity, clients served, guarantees, what competitors do not offer.",
    placeholder: "e.g. In-house production, 18 years in operation, 48-hour sampling" },
  { key: "painPoints", label: "Customer problems you solve", rows: 3,
    hint: "The problems, objections and questions customers raise before buying.",
    placeholder: "e.g. Unreliable suppliers, high minimum orders, unclear compliance, slow approvals" },
  { key: "keyFacts", label: "Key facts and numbers", essential: true, rows: 3,
    hint: "Verified numbers the AI may quote: minimum order, price range, lead time, sizes, capacity, shelf life, warranty. Anything not listed will be marked [VERIFY] or left out.",
    placeholder: "e.g. Minimum order 500 units; lead time 15 working days after approval; sizes S, M, L" },
  { key: "compliance", label: "Certifications, licences and regulations", rows: 2,
    hint: "Certificates held and rules the content must respect (the AI may cite only what is written here or widely known).",
    placeholder: "e.g. FSSAI licence, BIS certified, ISO 22000" },
  { key: "pricing", label: "Pricing and positioning", rows: 2,
    hint: "Premium, mid or budget; how you price; discounts. Leave blank if prices must never be stated.",
    placeholder: "e.g. Premium positioning; quotes on request, never publish prices" },
  { key: "conversion", label: "Main conversion action", essential: true, rows: 2,
    hint: "What a good lead or sale looks like, and the call to action to use in content and ads.",
    placeholder: "e.g. Request a quote form, WhatsApp +91…, call during 10am–7pm" },
  { key: "keywords", label: "Priority keywords", rows: 3,
    hint: "Search phrases that matter most, one per line. Used to choose topics and avoid targeting the wrong terms.",
    placeholder: "e.g. custom leather bags for corporate gifting\nbulk laptop bags India" },
  { key: "competitors", label: "Competitors", rows: 2,
    hint: "Names or websites, one per line. SEO excludes searches for these brands. Used for comparison and positioning, never to make claims about them.",
    placeholder: "e.g. brandA.com, brandB.in" },
  { key: "languages", label: "Content languages", rows: 1,
    hint: "Languages and style, such as English, Hindi, or Hinglish for social posts.",
    placeholder: "e.g. English for website; Hinglish for Instagram" },
  { key: "avoid", label: "Never say or do", rows: 3,
    hint: "Banned claims, topics, words, competitors or promises. The AI treats this as a hard rule, and SEO excludes searches that need them.",
    placeholder: "e.g. Never claim medical benefits; never mention competitor names; no price comparisons" },
] as const satisfies readonly { key: string; label: string; essential?: boolean; rows: number; hint: string; placeholder: string }[];

export type ProfileKey = (typeof PROFILE_FIELDS)[number]["key"];
const MAX = 1200;

/** Read the profile out of submitted form data; empty values are dropped. */
export function parseBusinessProfile(get: (name: string) => unknown): BusinessProfile {
  const out: BusinessProfile = {};
  for (const f of PROFILE_FIELDS) {
    const v = String(get(`profile_${f.key}`) ?? "").replace(/\r\n/g, "\n").trim().slice(0, MAX);
    if (v) out[f.key] = v;
  }
  return out;
}

/** Essential fields still empty, so the UI and AI tools can say exactly what is missing. */
export function missingProfile(profile: BusinessProfile | null | undefined) {
  return PROFILE_FIELDS.filter((f) => "essential" in f && f.essential && !profile?.[f.key]?.trim());
}
export function profileProgress(profile: BusinessProfile | null | undefined) {
  const essential = PROFILE_FIELDS.filter((f) => "essential" in f && f.essential);
  return { done: essential.length - missingProfile(profile).length, total: essential.length };
}

/** Labelled lines for the AI prompt (empty fields are skipped). */
export function profileContext(profile: BusinessProfile | null | undefined): string[] {
  if (!profile) return [];
  const rule: Partial<Record<ProfileKey, string>> = { avoid: " (hard rule, never violate)", offerings: " (write only about these)" };
  return PROFILE_FIELDS.flatMap((f) => (profile[f.key]?.trim() ? [`${f.label}${rule[f.key] ?? ""}: ${profile[f.key]!.trim().replace(/\n+/g, "; ")}`] : []));
}
