/** Marketing profile: what the AI needs to know about a client to write, plan and automate accurately. */
export type BusinessProfile = Partial<Record<ProfileKey, string>>;

export const PROFILE_FIELDS = [
  { key: "offerings", label: "What you sell", essential: true, rows: 3,
    hint: "One product or service per line, in the client's own words, with the exact format (type of pack, size or package). The AI won't write about anything that isn't listed here.",
    placeholder: "Handmade leather bags in 3 sizes\nMade-to-order leather belts" },
  { key: "antiOffer", label: "What you never sell", rows: 2,
    hint: "One short term per line: a product, format or type of buyer the client doesn't serve. SEO leaves out searches for these.",
    placeholder: "wholesale\nraw material\nDIY kits" },
  { key: "audience", label: "Target customers", essential: true, rows: 3,
    hint: "One type of customer per line: who buys, their role, and whether they buy for a business or for themselves.",
    placeholder: "Boutique hotel managers\nEvent planners buying in bulk\nHR heads of large companies" },
  { key: "markets", label: "Areas served", essential: true, rows: 3,
    hint: "One place per line: a city, state or country. Only place names, no sentences. SEO looks for searches in these places and leaves out other places.",
    placeholder: "Pune\nNashik\nGoa" },
  { key: "differentiators", label: "Why customers choose you", essential: true, rows: 3,
    hint: "One reason per line, with proof where there is some: years in business, capacity, clients served, guarantees, what competitors don't offer.",
    placeholder: "In-house production\n18 years in operation\nSamples in 48 hours" },
  { key: "painPoints", label: "Customer problems you solve", rows: 3,
    hint: "One problem, worry or question per line, as customers put it before they buy.",
    placeholder: "Suppliers who deliver late\nMinimum orders that are too high" },
  { key: "keyFacts", label: "Key facts and numbers", essential: true, rows: 3,
    hint: "One checked fact per line that the AI may quote: minimum order, price range, lead time, sizes, capacity, warranty. Anything not listed is marked [VERIFY] or left out.",
    placeholder: "Minimum order 500 units\nLead time 15 working days after approval\nSizes S, M and L" },
  { key: "compliance", label: "Certifications, licences and regulations", rows: 2,
    hint: "One certificate, licence or rule per line. The AI mentions only the certificates written here.",
    placeholder: "FSSAI licence\nISO 22000 certified" },
  { key: "pricing", label: "Pricing and positioning", rows: 2,
    hint: "A sentence or two: premium, mid-range or budget, how the client prices, and whether prices may be shown.",
    placeholder: "Premium. Quotes on request, never publish prices." },
  { key: "conversion", label: "Main conversion action", essential: true, rows: 2,
    hint: "One sentence: what a visitor should do next, and how. Used as the call to action in content and ads.",
    placeholder: "Fill in the quote form, or WhatsApp us between 10 am and 7 pm." },
  { key: "keywords", label: "Priority keywords", rows: 3,
    hint: "One search per line, the way a customer would type it. No commas. Used to choose topics.",
    placeholder: "leather bags for corporate gifting\nbulk laptop bags" },
  { key: "competitors", label: "Competitors", rows: 2,
    hint: "One name or website per line. SEO leaves out searches for these brands. The AI never makes claims about them.",
    placeholder: "branda.com\nBrand B" },
  { key: "languages", label: "Content languages", rows: 1,
    hint: "Each language and where to use it.",
    placeholder: "English for the website, Hinglish for Instagram" },
  { key: "avoid", label: "Never say or do", rows: 3,
    hint: "One claim, word, topic or promise per line. The AI treats each as a hard rule, and SEO leaves out searches that need it.",
    placeholder: "Never claim medical benefits\nNo price comparisons" },
] as const satisfies readonly { key: string; label: string; essential?: boolean; rows: number; hint: string; placeholder: string }[];

export type ProfileKey = (typeof PROFILE_FIELDS)[number]["key"];
/** How the fields are written, for the Claude connector. */
export const PROFILE_HOW = "Lists hold one entry per line: offerings, antiOffer, audience, markets (place names only, no sentences), differentiators, painPoints, keyFacts, compliance, keywords, competitors, avoid.";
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
