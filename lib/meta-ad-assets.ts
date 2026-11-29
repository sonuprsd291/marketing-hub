/** Every Meta (Facebook + Instagram) ad text asset the ad-copy tool writes, with Meta's limits. */

export const META_CTAS = ["SHOP_NOW", "LEARN_MORE", "SIGN_UP", "CONTACT_US", "GET_QUOTE", "SEND_WHATSAPP_MESSAGE", "SEND_MESSAGE", "CALL_NOW", "BOOK_NOW", "ORDER_NOW", "GET_OFFER", "APPLY_NOW", "SUBSCRIBE", "DOWNLOAD"] as const;
export const ctaLabel = (c: string) => c.toLowerCase().replace(/_/g, " ").replace(/^\w/, (x) => x.toUpperCase()).replace("Whatsapp", "WhatsApp");

export type CarouselCard = { headline: string; description: string; url: string };
export type CreativeIdea = { format: string; idea: string; onImageText: string };
export type MetaLeadForm = { headline: string; description: string; questions: string[]; thankYouHeadline: string; thankYouText: string };
export type MetaMessage = { greeting: string; questions: string[] };

export type MetaAssets = {
  primaryTexts: string[];
  headlines: string[];
  descriptions?: string[];
  cta?: string;
  ctaAlt?: string;
  displayLink?: string;
  hooks?: string[];
  carousel?: CarouselCard[];
  creatives?: CreativeIdea[];
  leadForm?: MetaLeadForm | null;
  message?: MetaMessage | null;
  audiences?: string[];
};

export const META_LIMIT = {
  primaryVisible: 125, primary: 500, headline: 40, description: 30, hook: 60, cardHeadline: 40, cardDescription: 20,
  onImageText: 40, leadHeadline: 60, leadDescription: 700, thankYouHeadline: 60, greeting: 300, icebreaker: 80,
} as const;

/** JSON shape the AI must return for Meta. */
export const META_SHAPE = `"primaryTexts":[5 variations, each <=${META_LIMIT.primary} chars with the hook in the first ${META_LIMIT.primaryVisible} chars: 1 short and punchy, 1 story-led, 1 benefit list with line breaks, 1 proof/trust-led, 1 offer or urgency-led],
"headlines":[5 items, each <=${META_LIMIT.headline} chars, ideally <=27],
"descriptions":[5 link descriptions, each <=${META_LIMIT.description} chars],
"cta":best call-to-action button, one of ${META_CTAS.join(", ")},
"ctaAlt":a second CTA from the same list to A/B test,
"displayLink":the website domain only, e.g. "example.com", or "",
"hooks":[5 opening lines for the first 3 seconds of a video or Reel, each <=${META_LIMIT.hook} chars],
"carousel":[5 cards {"headline":<=${META_LIMIT.cardHeadline} chars,"description":<=${META_LIMIT.cardDescription} chars,"url":a URL from the WEBSITE PAGES list or ""}],
"creatives":[3 objects {"format":"Image" or "Video" or "Reel" or "Carousel","idea":what to show in one or two sentences,"onImageText":<=${META_LIMIT.onImageText} chars}],
"leadForm":{"headline":<=${META_LIMIT.leadHeadline},"description":<=${META_LIMIT.leadDescription},"questions":[3 to 5 questions: standard fields like Full name, Phone number, City plus up to 2 qualifying questions],"thankYouHeadline":<=${META_LIMIT.thankYouHeadline},"thankYouText":what happens next},
"message":{"greeting":<=${META_LIMIT.greeting} chars for a WhatsApp/Messenger ad,"questions":[3 tap-to-ask questions, each <=${META_LIMIT.icebreaker} chars]},
"audiences":[5 targeting ideas: interests, behaviours, job titles or lookalike sources that fit the profile]`;

const str = (v: unknown, max = 800) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const list = (v: unknown, n: number, max = 800) => (Array.isArray(v) ? v.map((x) => str(x, max)).filter(Boolean).slice(0, n) : []);
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null);
const cta = (v: unknown) => { const x = str(v).toUpperCase().replace(/[\s-]+/g, "_"); return (META_CTAS as readonly string[]).includes(x) ? x : ""; };

export function normalizeMeta(raw: Record<string, unknown>): MetaAssets {
  const lf = obj(raw.leadForm), msg = obj(raw.message);
  return {
    primaryTexts: list(raw.primaryTexts, 5, 2200),
    headlines: list(raw.headlines, 5),
    descriptions: list(raw.descriptions, 5),
    cta: cta(raw.cta),
    ctaAlt: cta(raw.ctaAlt),
    displayLink: str(raw.displayLink, 100).replace(/^https?:\/\//, "").replace(/\/.*$/, ""),
    hooks: list(raw.hooks, 5),
    carousel: (Array.isArray(raw.carousel) ? raw.carousel : []).map(obj).filter((x): x is Record<string, unknown> => !!x).slice(0, 10)
      .map((c) => ({ headline: str(c.headline), description: str(c.description), url: /^https?:\/\//.test(str(c.url)) ? str(c.url) : "" })).filter((c) => c.headline),
    creatives: (Array.isArray(raw.creatives) ? raw.creatives : []).map(obj).filter((x): x is Record<string, unknown> => !!x).slice(0, 5)
      .map((c) => ({ format: str(c.format, 20) || "Image", idea: str(c.idea), onImageText: str(c.onImageText) })).filter((c) => c.idea),
    leadForm: lf && str(lf.headline) ? { headline: str(lf.headline), description: str(lf.description, 1000), questions: list(lf.questions, 8), thankYouHeadline: str(lf.thankYouHeadline), thankYouText: str(lf.thankYouText) } : null,
    message: msg && str(msg.greeting) ? { greeting: str(msg.greeting), questions: list(msg.questions, 5) } : null,
    audiences: list(raw.audiences, 8),
  };
}

export function metaSections(a: MetaAssets): { title: string; hint: string; lines: string[] }[] {
  return [
    { title: "Primary text", hint: `${a.primaryTexts.length} variations · first ${META_LIMIT.primaryVisible} characters show before “See more”`, lines: a.primaryTexts },
    { title: "Headlines", hint: `max ${META_LIMIT.headline} · 27 or less shows in full`, lines: a.headlines },
    { title: "Descriptions", hint: `max ${META_LIMIT.description} · shown under the headline on some placements`, lines: a.descriptions ?? [] },
    { title: "Call-to-action button", hint: "pick in Ads Manager", lines: [a.cta, a.ctaAlt].filter((x): x is string => !!x).map((c, i) => `${ctaLabel(c)}${i ? " (to test)" : ""}`) },
    { title: "Display link", hint: "shown instead of the full URL", lines: a.displayLink ? [a.displayLink] : [] },
    { title: "Video and Reel hooks", hint: `first 3 seconds · max ${META_LIMIT.hook}`, lines: a.hooks ?? [] },
    { title: "Carousel cards", hint: `headline max ${META_LIMIT.cardHeadline} · description max ${META_LIMIT.cardDescription}`, lines: (a.carousel ?? []).map((c) => `${c.headline} | ${c.description} | ${c.url || "add a page URL"}`) },
    { title: "Creative ideas", hint: `with on-image text (max ${META_LIMIT.onImageText})`, lines: (a.creatives ?? []).map((c) => `${c.format}: ${c.idea} — Text: “${c.onImageText}”`) },
    { title: "Instant form (lead ads)", hint: "intro, questions, thank-you screen", lines: a.leadForm ? [a.leadForm.headline, a.leadForm.description, ...a.leadForm.questions.map((q) => `Q: ${q}`), `Thank you: ${a.leadForm.thankYouHeadline}`, a.leadForm.thankYouText].filter(Boolean) : [] },
    { title: "WhatsApp / Messenger", hint: "greeting and tap-to-ask questions", lines: a.message ? [a.message.greeting, ...a.message.questions.map((q) => `Q: ${q}`)] : [] },
    { title: "Audience ideas", hint: "for targeting or lookalikes", lines: a.audiences ?? [] },
  ].filter((x) => x.lines.length);
}

export const metaBrief = (a: MetaAssets) => metaSections(a).map((x) => [`${x.title}:`, ...x.lines.map((l) => `- ${l}`)].join("\n")).join("\n\n");

export function metaLimited(a: MetaAssets): { text: string; max: number; label: string }[] {
  const out: { text: string; max: number; label: string }[] = [];
  const add = (texts: (string | undefined)[], max: number, label: string) => { for (const t of texts) if (t) out.push({ text: t, max, label }); };
  add(a.primaryTexts, META_LIMIT.primary, "Primary text");
  add(a.headlines, META_LIMIT.headline, "Headline");
  add(a.descriptions ?? [], META_LIMIT.description, "Description");
  add(a.hooks ?? [], META_LIMIT.hook, "Hook");
  for (const c of a.carousel ?? []) { add([c.headline], META_LIMIT.cardHeadline, "Carousel headline"); add([c.description], META_LIMIT.cardDescription, "Carousel description"); }
  add((a.creatives ?? []).map((c) => c.onImageText), META_LIMIT.onImageText, "On-image text");
  if (a.leadForm) { add([a.leadForm.headline], META_LIMIT.leadHeadline, "Form headline"); add([a.leadForm.description], META_LIMIT.leadDescription, "Form description"); add([a.leadForm.thankYouHeadline], META_LIMIT.thankYouHeadline, "Thank-you headline"); }
  if (a.message) { add([a.message.greeting], META_LIMIT.greeting, "Greeting"); add(a.message.questions, META_LIMIT.icebreaker, "Message question"); }
  return out;
}
