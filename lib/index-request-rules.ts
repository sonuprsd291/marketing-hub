/** What Google answered when a person asked it to index a page in URL Inspection. Pure, so scripts/test-index-requests.mjs can import it. */
const DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" });
const day = (iso: string) => DAY.format(new Date(iso));

/** inspectedAt = Google accepted the request; quotaAt = Google's daily limit was used up; markBefore = the marks the last one replaced. */
export type RequestMarks = { inspectedAt?: string; quotaAt?: string; markBefore?: { inspectedAt?: string; quotaAt?: string } };
export type RequestMark = "accepted" | "quota" | "undo";
export const isRequestMark = (v: unknown): v is RequestMark => v === "accepted" || v === "quota" || v === "undo";

/** today = the limit was used up on an earlier day, so ask now; tomorrow = it was used up today. */
export type RequestList = "today" | "tomorrow" | "open" | "accepted";
export const REQUEST_LISTS: RequestList[] = ["today", "tomorrow", "open", "accepted"];
export const REQUEST_LABEL: Record<RequestList, string> = { today: "Ask Google today", tomorrow: "Tomorrow's list", open: "Not asked yet", accepted: "Google accepted" };

export function requestList(ix: RequestMarks, today: string): RequestList {
  if (ix.quotaAt) return day(ix.quotaAt) < today ? "today" : "tomorrow";
  return ix.inspectedAt ? "accepted" : "open";
}

/** The page's indexing record after a mark. Undo puts back what the last mark replaced. */
export function markRequest<T extends RequestMarks>(ix: T, mark: RequestMark, at: string): T {
  const { inspectedAt, quotaAt, markBefore, ...rest } = ix;
  if (mark === "undo") return { ...rest, ...markBefore } as T;
  const before = { ...(inspectedAt ? { inspectedAt } : {}), ...(quotaAt ? { quotaAt } : {}) };
  return { ...rest, ...(mark === "accepted" ? { inspectedAt: at } : { quotaAt: at }), markBefore: before } as T;
}
