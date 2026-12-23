/**
 * The AI's reading of keywords against the client profile: does the business sell this, and what does the searcher want.
 * It only suggests; a person accepts. Pure (no server imports) so scripts/test-seo-fit.mjs can import it.
 */
import { profileKey } from "./seo-profile-rules";
import type { BusinessProfile } from "./business-profile";
import type { ExcludeReason, SopIntent } from "./seo-sop-keywords";

export type AiCheck = { fit: "yes" | "no" | "unsure"; reason: ExcludeReason | null; why: string; intent: SopIntent | null; key: string; at: string;
  /** From here on: the reading of the whole group. An old reading without `sure` counts as not read. */
  sure?: boolean; verdict?: "keep" | "exclude" | "hold"; service?: string | null; area?: string | null; main?: string };
/** Changes with the profile or the services, so an old reading is never used for a new profile. */
export const fitKey = (p: BusinessProfile | null | undefined, services: { name: string }[]) => `${profileKey(p)}|${services.map((s) => s.name.toLowerCase()).sort().join("~").slice(0, 400)}`;

export const SEEDS_SYSTEM = `You write seed searches for Google Keyword Planner. Give short phrases real buyers in this market type, 2 to 5 words each, for every service below: natural word order, common names people use for the product (not only the client's wording), Hindi in English letters where buyers search that way. For a "distributor leads" service write what someone looking for a dealership types (the product with "dealership", "distributorship" or "agency"). Never include brands, claims, anything the client never sells, or commas. Return JSON {"seeds":["…"]} with at most 30.`;
