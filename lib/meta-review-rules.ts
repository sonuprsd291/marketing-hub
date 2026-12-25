/* The login Meta's app reviewers use. Pure (no server imports). It is not a team account: it opens /review and nothing else. */

/** Meta asks for test logins that work for a year after the request is sent. */
export const REVIEW_DAYS = 365;
export const reviewEnds = (now = Date.now()) => new Date(now + REVIEW_DAYS * 86400000).toISOString();
/** Messages a reviewer may send in 24 hours. */
export const REVIEW_SENDS = 10;
export const REVIEWER = "Meta reviewer";
/** Token subject. Team sessions use a user id here, so neither kind of token opens the other's pages. */
export const REVIEW_SUBJECT = "meta-review";

export type ReviewLogin = { id: string; email: string; passwordHash: string; clientId: string; creator: string; endsAt: string };

/** The saved login, or null when there is none, it is damaged, or it has ended. */
export function openReview(saved: string | null, now = Date.now()): ReviewLogin | null {
  let r: Partial<ReviewLogin> | null;
  try { r = JSON.parse(saved ?? "null"); } catch { return null; }
  if (!r || typeof r !== "object") return null;
  const whole = (["id", "email", "passwordHash", "clientId", "creator", "endsAt"] as const).every((k) => typeof r[k] === "string" && r[k]);
  return whole && Date.parse(r.endsAt!) > now ? (r as ReviewLogin) : null;
}

/** Whether a token's contents belong to this login. A replaced or ended login has another id. */
export const reviewTokenFits = (p: { sub?: unknown; rid?: unknown }, r: ReviewLogin | null) => !!r && p.sub === REVIEW_SUBJECT && p.rid === r.id;

/** Of the messages waiting, only those to the test creator. Anything else is treated as not found. */
export const forTestCreator = <T extends { c: { clientId: string; username: string } }>(rows: T[], r: Pick<ReviewLogin, "clientId" | "creator">) =>
  rows.filter((x) => x.c.clientId === r.clientId && x.c.username === r.creator);
