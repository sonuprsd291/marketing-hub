/**
 * Does the live page answer a buyer's question? The words of the question are not enough: "What is the minimum order
 * for paper cups?" is only answered where the page speaks about a minimum order, and "Who is it for?" is not answered
 * by the product's name. So each question is read as a subject plus what is asked about it, and one part of the page
 * (a heading with its text) has to speak to the ask. Pure, tested in scripts/test-seo-answer-rules.mjs.
 */
export type Passage = { heading: string; text: string };

const norm = (s: string) => ` ${s.toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{M}\p{N}₹'.\s]/gu, " ").replace(/\.(?!\d)/g, " . ").replace(/\s+/g, " ").trim()} `;
/** What is asked → the wording in the question, and the wording that answers it. `head`: enough when it is in the heading. */
type Ask = { key: string; q: RegExp; a: RegExp; head?: RegExp };
const PRICE = "(?:price|prices|pricing|cost|costs|rate|rates|quote|quoted)";
const ASKS: Ask[] = [
  { key: "moq", q: /\b(minimum (order|quantity)( quantity)?|moq)\b/g, a: /\b(moq|min(imum)?\.? (order|quantity|qty))\b/ },
  { key: "affects", q: /\bwhat (does it |do(es)? )?(affects?|depends?( on)?|decides?|drives?)( the)?( price| cost)?( of)?\b|\bdepends? on\b/g, a: /\b(depends?|based on|affects?|factors?|drives?|decides?|var(y|ies))\b/ },
  { key: "cost", q: /\bhow much (does|do|is|are)\b|\b(price|prices|cost|costs)\b/g, a: new RegExp(`\\b${PRICE}\\b[^.]{0,160}(\\b(depends?|based on|starts?|from|var(y|ies)|factors?|per)\\b|₹|\\d)|(₹|\\brs\\.? ?|\\binr )\\d`), head: new RegExp(`\\b${PRICE}\\b`) },
  { key: "time", q: /\bhow (long|fast|soon|quickly)( (does|do|will|can) (it|they|you|i)( take)?)?\b|\blead time\b/g, a: /\blead time\b|\b\d+ ?(to |and )?\d* ?(working |business )?(hours?|days?|weeks?|months?)\b/ },
  { key: "deliver", q: /\bwhere do you (deliver|ship|supply)\b|\b(deliver|delivery|ship|shipping)\b/g, a: /\b(deliver\w*|ship(s|ped|ping)?|suppl(y|ies|ied)|dispatch\w*)\b/ },
  { key: "included", q: /\b(what is |what's )?included( in)?\b/g, a: /\b(includ(es?|ed|ing)|comes? with|you get)\b/ },
  { key: "work", q: /\bhow (does|do) (?=.*\bwork\b)|\bwork\b/g, a: /\b(step \d|steps|how it works|the process|first .{3,120} then)\b/, head: /\b(how .*\bworks?|process|steps)\b/ },
  { key: "quote", q: /\bhow (do|can) i (get|request)\b|\b(quote|sample)s?\b/g, a: /\b(quote|quotation|samples?|enquir\w+)\b/ },
  { key: "order", q: /\bhow (do|can|to|should) ?(i|we|you)? ?(place an )?(order|start|buy)\b|\b(what are the )?steps( to (start|order))?\b/g, a: /\b(place (an|your) order|order(ing)? process|to order\b.{0,60}\b(send|share|tell|choose|fill|call|contact)|step \d|get started)\b/, head: /\bhow (to|do i|can i|do we|you) (order|start|buy)|\b(order(ing)? (process|steps)|steps)\b/ },
  { key: "compare", q: /\b(what is the )?difference between\b|\bhow is\b(?=.*\bdifferent\b)|\bdifferent from( the)?( alternatives?)?\b|\bwhich is better\b|\b(vs|versus|better than|compared? (to|with)|difference)\b/g, a: /\b(vs|versus|unlike|compar(e|ed|es|ison)|differ(s|ent|ence)?|instead of|rather than|better (than|choice))\b/ },
  { key: "safe", q: /\b(safe|reliable|who else uses it|certifications?|certified)\b/g, a: /\b(safe|safety|certifi\w+|food grade|fssai|iso|bis|tested|approved)\b/ },
  { key: "limits", q: /\b(what are the )?(limits?|limitations?|disadvantages?|drawbacks?)( of)?\b/g, a: /\b(limits?|limitations?|disadvantages?|drawbacks?|not (suitable|suited|recommended|meant|designed)|can(no|')t|should not)\b/ },
  { key: "made", q: /\bhow (is|are)\b(?=.*\bmade\b)|\bmade\b(?=\s*$)/g, a: /\b(formed|manufactured|(is|are) produced)\b/, head: /\bhow .*\b(made|formed|produced|manufactured)\b/ },
  { key: "who", q: /\bwho (is|are)\b(?=.* for\s*$)|\bwho (should|can|buys|uses)\b/g, a: /\b(ideal|perfect|suited|suitable|suits|made|designed|meant|built) (for|to)\b|\b(used|chosen|bought|ordered) by\b|\bwho (it is|it's|should|can|buys|uses)\b/, head: /\bwho\b|\bfor (your )?(hotels?|restaurants?|caf[eé]s?|business(es)?|brands?|events?|homes?|offices?|schools?|weddings?|retail\w*|companies|corporates?)\b|\bby (business|industry)\b/ },
];
const FILLER = new Set("a an the of for in on at to and or with from by as is are was be been do does did can could will would should may i we you they he she it its this that these those my our your their me us them what which who whom whose where when why how there here any some all have has get got give offer offers provide available various much many more own one please used use using into about also else if so not no without".split(" "));
const terms = (s: string) => s.split(" ").map((w) => w.replace(/^'+|'+$|'s$|\.$/g, "")).filter((w) => w && w !== "." && !FILLER.has(w));
/** Singular or plural, and close endings: "cartons" and "carton", "recycling" and "recyclable". */
const stem = (w: string) => w.length <= 4 ? w.replace(/s$/, "") : w.replace(/(ability|able|ing|ies|es|ed|s|e|y)$/, "") || w;
const has = (hay: string, w: string) => (/^\d/.test(w) ? hay.includes(` ${w} `) : hay.includes(` ${stem(w)}`));

/** `about`: the page's title and H1. They can name the subject; what is asked has to be in the part itself. */
export function answered(question: string, page: { about: string; passages: Passage[] }): boolean {
  let q = norm(question.replace(/\?/g, " ")).trim();
  const asks: Ask[] = [];
  // Longest wording first within each ask; every ask found is taken out, what is left is the subject.
  for (const k of ASKS) { const next = q.replace(k.q, " "); if (next !== q) { asks.push(k); q = next.replace(/\s+/g, " ").trim(); } }
  const subject = [...new Set(terms(q))], about = norm(page.about);
  if (!asks.length && !subject.length) return false;
  const parts = page.passages.map((p) => ({ h: norm(p.heading), t: norm(p.text), all: `${norm(p.heading)}. ${norm(p.text)}`, words: p.text.split(/\s+/).filter(Boolean).length }));
  const names = (p: (typeof parts)[number]) => subject.every((w) => has(p.all, w) || has(about, w));
  if (asks.length) return asks.every((k) => parts.some((p) => p.words >= 2 && names(p) && (k.a.test(p.all) || Boolean(k.head?.test(p.h)))));
  // "What is X?", where X is all the page is about: a part has to say what it is.
  const phrase = subject.map((w) => `${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/s$/, "")}(?:s|es)?`).join(" ");
  if (/^\s*what('s| is| are| does)?\b/i.test(question) && subject.every((w) => has(about, w) || parts.some((p) => has(p.h, w)))) {
    const says = new RegExp(`(^ ?|\\. )(an? |the )?${phrase} (is|are|means|refers to) `);
    if (parts.some((p) => says.test(p.t) || (p.words >= 2 && /^ (what (is|are)|meaning of) /.test(p.h) && subject.every((w) => has(p.h, w)) && terms(p.h).length <= subject.length + 1))) return true;
    if (subject.every((w) => has(about, w))) return false;
  }
  // Any other question: one part covers it, with at least one word the title and H1 don't already have.
  return parts.some((p) => p.words >= 2 && names(p) && subject.some((w) => has(p.all, w) && !has(about, w)));
}
