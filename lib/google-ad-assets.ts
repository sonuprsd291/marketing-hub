/** Every Google Ads text asset the ad-copy tool writes, with Google's character limits. */

export const SNIPPET_HEADERS = ["Amenities", "Brands", "Courses", "Degree programs", "Destinations", "Featured hotels", "Insurance coverage", "Models", "Neighborhoods", "Service catalog", "Shows", "Styles", "Types"] as const;

export type Sitelink = { text: string; line1: string; line2: string; url: string };
export type Snippet = { header: string; values: string[] };
export type Price = { header: string; description: string; price: string };
export type Promotion = { item: string; offer: string; code?: string };
export type LeadForm = { headline: string; description: string };

export type GoogleAssets = {
  headlines: string[];
  longHeadlines?: string[];
  descriptions?: string[];
  paths?: string[];
  businessName?: string;
  sitelinks?: Sitelink[];
  callouts?: string[];
  snippets?: Snippet[];
  call?: string;
  prices?: Price[];
  promotion?: Promotion | null;
  leadForm?: LeadForm | null;
  keywords?: string[];
  negativeKeywords?: string[];
};

export const LIMIT = {
  headline: 30, longHeadline: 90, description: 90, shortDescription: 60, path: 15, businessName: 25,
  sitelinkText: 25, sitelinkLine: 35, callout: 25, snippetValue: 25, priceHeader: 25, priceDescription: 25,
  promotionItem: 20, leadHeadline: 30, leadDescription: 200,
} as const;

/** JSON shape the AI must return for Google. */
export const GOOGLE_SHAPE = `"headlines":[15 items, each <=${LIMIT.headline} chars; include the brand, main keyword, benefits, proof and a call to action; no two alike],
"longHeadlines":[5 items, each <=${LIMIT.longHeadline} chars, for Performance Max and Demand Gen],
"descriptions":[5 items, each <=${LIMIT.description} chars; the FIRST must be <=${LIMIT.shortDescription} chars (Performance Max short description)],
"paths":[2 display-URL path words, each <=${LIMIT.path} chars, no spaces, e.g. "Bulk-Orders"],
"businessName":"<=${LIMIT.businessName} chars",
"sitelinks":[6 objects {"text":<=${LIMIT.sitelinkText} chars,"line1":<=${LIMIT.sitelinkLine} chars,"line2":<=${LIMIT.sitelinkLine} chars,"url":a URL from the WEBSITE PAGES list only, or "" if none fits}],
"callouts":[8 items, each <=${LIMIT.callout} chars, short facts like "Free Samples" or "Since 2012", only from the profile],
"snippets":[2 objects {"header":one of ${SNIPPET_HEADERS.join(", ")},"values":[3 to 8 items, each <=${LIMIT.snippetValue} chars]}],
"call":phone number exactly as written in the profile, or "",
"prices":[up to 8 objects {"header":<=${LIMIT.priceHeader},"description":<=${LIMIT.priceDescription},"price":"₹1,200"}] ONLY if exact prices are in the profile, else [],
"promotion":{"item":<=${LIMIT.promotionItem} chars,"offer":"e.g. 10% off or ₹500 off","code":""} ONLY if the offer text states a discount, else null,
"leadForm":{"headline":<=${LIMIT.leadHeadline},"description":<=${LIMIT.leadDescription}},
"keywords":[15 search keywords to bid on, buyer intent, from the profile and search data],
"negativeKeywords":[10 negative keywords to block wrong searches, e.g. jobs, free, DIY, things the client does not sell]`;

const str = (v: unknown, max = 400) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const list = (v: unknown, n: number) => (Array.isArray(v) ? v.map((x) => str(x)).filter(Boolean).slice(0, n) : []);

/** Cleans whatever the AI returned into the expected shape (lengths are checked separately, not cut). */
export function normalizeGoogle(raw: Record<string, unknown>): GoogleAssets {
  const objs = (v: unknown, n: number) => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object").slice(0, n) : []);
  const promo = raw.promotion && typeof raw.promotion === "object" ? raw.promotion as Record<string, unknown> : null;
  const lead = raw.leadForm && typeof raw.leadForm === "object" ? raw.leadForm as Record<string, unknown> : null;
  return {
    headlines: list(raw.headlines, 15),
    longHeadlines: list(raw.longHeadlines, 5),
    descriptions: list(raw.descriptions, 5),
    paths: list(raw.paths, 2).map((p) => p.replace(/\s+/g, "-")),
    businessName: str(raw.businessName, 60),
    sitelinks: objs(raw.sitelinks, 8).map((s) => ({ text: str(s.text), line1: str(s.line1), line2: str(s.line2), url: /^https?:\/\//.test(str(s.url)) ? str(s.url) : "" })).filter((s) => s.text),
    callouts: list(raw.callouts, 10),
    snippets: objs(raw.snippets, 3).map((s) => ({ header: (SNIPPET_HEADERS as readonly string[]).includes(str(s.header)) ? str(s.header) : "Types", values: list(s.values, 10) })).filter((s) => s.values.length >= 3),
    call: str(raw.call, 40),
    prices: objs(raw.prices, 8).map((p) => ({ header: str(p.header), description: str(p.description), price: str(p.price, 30) })).filter((p) => p.header && p.price),
    promotion: promo && str(promo.item) && str(promo.offer) ? { item: str(promo.item), offer: str(promo.offer, 60), code: str(promo.code, 15) } : null,
    leadForm: lead && str(lead.headline) ? { headline: str(lead.headline), description: str(lead.description, 300) } : null,
    keywords: list(raw.keywords, 25),
    negativeKeywords: list(raw.negativeKeywords, 25),
  };
}

/** Plain-text version: one block per asset type, ready to paste. */
export function googleSections(a: GoogleAssets): { title: string; hint: string; lines: string[] }[] {
  const s = [
    { title: "Headlines", hint: `${a.headlines.length} · max ${LIMIT.headline}`, lines: a.headlines },
    { title: "Long headlines", hint: `Performance Max / Demand Gen · max ${LIMIT.longHeadline}`, lines: a.longHeadlines ?? [] },
    { title: "Descriptions", hint: `max ${LIMIT.description} · first one is the ${LIMIT.shortDescription}-character short description`, lines: a.descriptions ?? [] },
    { title: "Display path", hint: `2 parts · max ${LIMIT.path} each`, lines: a.paths?.length ? [`/${a.paths.join("/")}`] : [] },
    { title: "Business name", hint: `max ${LIMIT.businessName}`, lines: a.businessName ? [a.businessName] : [] },
    { title: "Sitelinks", hint: `text max ${LIMIT.sitelinkText} · lines max ${LIMIT.sitelinkLine}`, lines: (a.sitelinks ?? []).map((x) => `${x.text} | ${x.line1} | ${x.line2} | ${x.url || "add a page URL"}`) },
    { title: "Callouts", hint: `max ${LIMIT.callout}`, lines: a.callouts ?? [] },
    { title: "Structured snippets", hint: `values max ${LIMIT.snippetValue}`, lines: (a.snippets ?? []).map((x) => `${x.header}: ${x.values.join(", ")}`) },
    { title: "Call", hint: "from the client profile", lines: a.call ? [a.call] : [] },
    { title: "Price", hint: "only prices from the client profile", lines: (a.prices ?? []).map((x) => `${x.header} | ${x.description} | ${x.price}`) },
    { title: "Promotion", hint: "only when the offer states a discount", lines: a.promotion ? [`${a.promotion.item} | ${a.promotion.offer}${a.promotion.code ? ` | code ${a.promotion.code}` : ""}`] : [] },
    { title: "Lead form", hint: `headline max ${LIMIT.leadHeadline} · description max ${LIMIT.leadDescription}`, lines: a.leadForm ? [a.leadForm.headline, a.leadForm.description] : [] },
    { title: "Keywords", hint: "to bid on", lines: a.keywords ?? [] },
    { title: "Negative keywords", hint: "to block", lines: a.negativeKeywords ?? [] },
  ];
  return s.filter((x) => x.lines.length);
}

export const googleBrief = (a: GoogleAssets) => googleSections(a).map((x) => [`${x.title}:`, ...x.lines.map((l) => `- ${l}`)].join("\n")).join("\n\n");

/** Every text that has a Google limit, with that limit and a label, for the checker. */
export function googleLimited(a: GoogleAssets): { text: string; max: number; label: string }[] {
  const out: { text: string; max: number; label: string }[] = [];
  const add = (texts: (string | undefined)[], max: number, label: string) => { for (const t of texts) if (t) out.push({ text: t, max, label }); };
  add(a.headlines, LIMIT.headline, "Headline");
  add(a.longHeadlines ?? [], LIMIT.longHeadline, "Long headline");
  add((a.descriptions ?? []).slice(0, 1), LIMIT.shortDescription, "Short description");
  add((a.descriptions ?? []).slice(1), LIMIT.description, "Description");
  add(a.paths ?? [], LIMIT.path, "Path");
  add([a.businessName], LIMIT.businessName, "Business name");
  for (const s of a.sitelinks ?? []) { add([s.text], LIMIT.sitelinkText, "Sitelink text"); add([s.line1, s.line2], LIMIT.sitelinkLine, "Sitelink line"); }
  add(a.callouts ?? [], LIMIT.callout, "Callout");
  for (const s of a.snippets ?? []) add(s.values, LIMIT.snippetValue, "Snippet value");
  for (const p of a.prices ?? []) { add([p.header], LIMIT.priceHeader, "Price header"); add([p.description], LIMIT.priceDescription, "Price description"); }
  if (a.promotion) add([a.promotion.item], LIMIT.promotionItem, "Promotion item");
  if (a.leadForm) { add([a.leadForm.headline], LIMIT.leadHeadline, "Lead form headline"); add([a.leadForm.description], LIMIT.leadDescription, "Lead form description"); }
  return out;
}
