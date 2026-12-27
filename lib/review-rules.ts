/*
 * Google reviews: the review link, a compliant "please review us" message and review flow (velocity).
 * Pure: no server imports, so scripts/test-review-rules.mjs can load it.
 *
 * Why flow and not only the rating: in local-pack surveys, reviews with text, review recency and a steady flow of new
 * reviews rank far above owner replies, and rankings have been seen to slip when new reviews stop. Google shows the
 * lifetime average, but most people read the last few months.
 * Policy: Google bans review gating (asking only happy customers) and incentives; India's rules bar deceptive reviews.
 */

const DAY = 86400000;

export const REVIEW_FLOW = {
  /** Window for "recent" counts and the slowing/growing comparison. */
  windowDays: 90,
  /** A stall needs at least this many reviews in the 180 days before the gap, so a business that never had a flow is not flagged. */
  stallMinPrior: 3,
  /** And a gap of at least this many days, or 3× the usual gap between reviews, whichever is longer. */
  stallDays: 30,
  /** Slowing/growing only when the 90-day count moves by more than 2·√(previous) (Poisson noise) and the larger side has this many. */
  minForTrend: 6,
  /** A sudden drop: the last 30 days have under half of a usual month (the average of the 60 days before), when that is at least this many. */
  dropMinUsual: 5, dropRatio: 0.5,
} as const;

const GOOGLE_HOSTS = /^(?:[\w-]+\.)*(?:google\.(?:[a-z]{2,3}|com?\.[a-z]{2})|g\.page|goo\.gl|maps\.app\.goo\.gl)$/i;

/** A review link must be https on a Google host, so a typo or a lookalike site is never sent to customers. */
export function isGoogleReviewUrl(u: string): boolean {
  try { const x = new URL(u); return x.protocol === "https:" && GOOGLE_HOSTS.test(x.hostname); } catch { return false; }
}

/** Best review link: a link the team pasted, then Google's own "write a review" link, then one built from the Place ID. */
export function reviewLink(o: { reviewUrl?: string | null; newReviewUri?: string | null; placeId?: string | null }): string | null {
  if (o.reviewUrl && isGoogleReviewUrl(o.reviewUrl)) return o.reviewUrl;
  if (o.newReviewUri && isGoogleReviewUrl(o.newReviewUri)) return o.newReviewUri;
  if (o.placeId && /^[\w-]{10,}$/.test(o.placeId)) return `https://search.google.com/local/writereview?placeid=${o.placeId}`;
  return null;
}

export type AskLang = "en" | "hi";
const ASK: Record<AskLang, string> = {
  en: "Hi {name}, thank you for choosing {business}. Could you take a minute to share your honest experience on Google? It helps other customers decide and helps us improve: {link}",
  hi: "नमस्ते {name}, {business} चुनने के लिए धन्यवाद। क्या आप एक मिनट निकालकर Google पर अपना सच्चा अनुभव लिख सकते हैं? इससे दूसरे ग्राहकों को फ़ैसला लेने में मदद मिलती है और हमें बेहतर होने में: {link}",
};

/** The message the client sends to every customer. {name} stays for the client to fill in; business and link are filled. */
export function askMessage(business: string, link: string, lang: AskLang = "en"): string {
  return ASK[lang].replace("{business}", business.trim() || "us").replace("{link}", link);
}

/** wa.me with no number opens WhatsApp's contact picker with the message filled in. */
export const whatsappShare = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;

const PROBLEMS: [RegExp, string][] = [
  [/\b(?:if|when)\s+(?:you\s+(?:were|are|was|felt)\s+)?(?:happy|satisfied|pleased|delighted)|\bif\s+you\s+(?:liked|loved|enjoyed)|\bhappy customers?\b|\bonly\s+(?:if|happy|satisfied)|\bnot happy\b.*\b(?:call|contact|message|tell)\b|\b(?:call|contact|message|tell)\b.*\bnot happy\b/i,
    "Asks only happy customers (review gating). Google bans this: ask every customer the same way."],
  [/\b(?:discount|coupon|voucher|cash\s?back|gift|reward|free\s+(?!to\b)\w+|\d+\s?%\s?off|in exchange|lucky draw|prize)\b/i,
    "Offers something in return. Google removes incentivised reviews and can suspend the profile."],
  [/\b(?:5|five)[\s-]*(?:star|★)|★{5}/i,
    "Asks for a 5-star rating. Ask for an honest review instead; steering the rating breaks Google's policy."],
];

/** Policy problems in a review request, in plain English. Empty means it is fine to send. */
export function askProblems(text: string): string[] {
  return PROBLEMS.filter(([re]) => re.test(text)).map(([, why]) => why);
}

export type FlowStatus = "none" | "steady" | "slowing" | "stalled" | "growing";
export type ReviewFlow = {
  last30: number; last90: number; prev90: number;
  /** Oldest first, 12 calendar months ending with the current one (YYYY-MM). */
  months: { month: string; n: number }[];
  daysSinceLast: number | null;
  /** Median days between reviews over the last year (needs 4+ reviews). */
  typicalGap: number | null;
  status: FlowStatus;
  message: string;
};

const ymd = (d: Date) => d.toISOString().slice(0, 7);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** This calendar month against the target the team set. */
export function targetProgress(got: number, target: number, now: Date) {
  const day = now.getUTCDate(), days = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate(), left = Math.max(0, target - got), daysLeft = days - day;
  return { left, daysLeft, onTrack: got >= Math.floor((target * day) / days), text: !left ? "Target reached." : daysLeft ? `${left} to go in ${plural(daysLeft, "day")}.` : `${left} to go today.` };
}

/** Review flow from review dates (any order). `now` is injectable for tests. */
export function reviewFlow(dates: Date[], now: Date = new Date()): ReviewFlow {
  const t = now.getTime(), W = REVIEW_FLOW.windowDays * DAY;
  const ts = dates.map((d) => d.getTime()).filter((x) => x <= t).sort((a, b) => b - a);
  const within = (from: number, to: number) => ts.filter((x) => x > t - to && x <= t - from).length;
  const last30 = within(0, 30 * DAY), last90 = within(0, W), prev90 = within(W, 2 * W);
  const months: { month: string; n: number }[] = [];
  for (let i = 11; i >= 0; i--) { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)); months.push({ month: ymd(d), n: 0 }); }
  for (const x of ts) { const m = months.find((r) => r.month === ymd(new Date(x))); if (m) m.n++; }
  const daysSinceLast = ts.length ? Math.floor((t - ts[0]) / DAY) : null;
  const year = ts.filter((x) => x > t - 365 * DAY);
  const gaps = year.slice(1).map((x, i) => (year[i] - x) / DAY).sort((a, b) => a - b);
  const typicalGap = year.length >= 4 ? Math.max(1, Math.round(gaps[Math.floor(gaps.length / 2)])) : null;

  let status: FlowStatus = "steady", message: string;
  const priorToGap = daysSinceLast === null ? 0 : ts.filter((x) => x <= ts[0] && x > ts[0] - 180 * DAY).length;
  const stallAfter = Math.max(REVIEW_FLOW.stallDays, (typicalGap ?? 0) * 3);
  const usual = within(30 * DAY, W) / 2;
  const noise = (n: number) => 2 * Math.sqrt(Math.max(n, 1));
  if (!ts.length) { status = "none"; message = "No Google reviews yet. Start sending the review link to every customer."; }
  else if (daysSinceLast! >= stallAfter && priorToGap >= REVIEW_FLOW.stallMinPrior) {
    status = "stalled";
    message = `No new review for ${plural(daysSinceLast!, "day")}${typicalGap ? ` (usually one every ${plural(typicalGap, "day")})` : ""}. Recent reviews help local rankings; send the review link to recent customers.`;
  } else if (usual >= REVIEW_FLOW.dropMinUsual && last30 < usual * REVIEW_FLOW.dropRatio && usual - last30 > noise(usual)) {
    status = "slowing"; message = `${plural(last30, "review")} in the last 30 days, usually about ${Math.round(usual)}. Ask every customer again.`;
  } else if (prev90 >= REVIEW_FLOW.minForTrend && prev90 - last90 > noise(prev90)) {
    status = "slowing"; message = `${last90} reviews in the last 90 days, down from ${prev90} in the 90 days before. Ask more customers.`;
  } else if (last90 >= REVIEW_FLOW.minForTrend && last90 - prev90 > noise(prev90)) {
    status = "growing"; message = `${last90} reviews in the last 90 days, up from ${prev90} in the 90 days before.`;
  } else message = `${plural(last90, "review")} in the last 90 days (${prev90} in the 90 days before).`;
  return { last30, last90, prev90, months, daysSinceLast, typicalGap, status, message };
}
