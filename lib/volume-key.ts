import { createHash } from "node:crypto";
/** The same number with the same twelve months gives the same key (migration 0064 fills older rows the same way). Null without history: then nothing shows two keywords share one figure. */
export const volumeKey = (searches: number | null | undefined, trend: number[] | null | undefined) =>
  searches && trend?.length ? createHash("md5").update(`${searches}:[${trend.join(", ")}]`).digest("hex").slice(0, 10) : null;
