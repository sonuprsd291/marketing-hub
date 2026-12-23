import "server-only";
import type { Client } from "./db";
import { aiJson, brandContext } from "./ai";
import { aiReady } from "./keyword-research";
import { listServices, ownSeedsOf, saveOwnSeeds, workflowRow } from "./seo-sop";
import { SEEDS_SYSTEM } from "./seo-fit-rules";
import { kindOf, SERVICE_KIND_LABEL } from "./seo-sop-keywords";

type Ask = (system: string, user: string, maxTokens: number) => Promise<unknown>;
const ask: Ask = (s, u, n) => aiJson(s, u, n, { timeoutMs: 90000 });
/** Adds natural seed searches to the team's own seeds, for a person to read before searching Keyword Planner. */
export async function suggestSeeds(c: Client, o: { ask?: Ask } = {}) {
  if (!o.ask && !(await aiReady())) throw new Error("AI isn't set up. Add a provider in Settings → AI provider.");
  const services = await listServices(c.id), own = ownSeedsOf(await workflowRow(c.id));
  if (!services.length) throw new Error("Add a service first.");
  const list = services.map((s) => `- ${s.name} [${SERVICE_KIND_LABEL[kindOf(s)]}]${s.segments.length ? ` for ${s.segments.join(", ")}` : ""}`).join("\n");
  const raw = await (o.ask ?? ask)(SEEDS_SYSTEM, `${brandContext(c)}\n\nServices:\n${list}\n\nAlready used: ${own.join(", ") || "none"}`, 1500) as { seeds?: unknown };
  const fresh = (Array.isArray(raw?.seeds) ? raw.seeds : []).filter((x): x is string => typeof x === "string").slice(0, 30);
  if (!fresh.length) throw new Error("The AI had no new seeds. Try again, or type your own.");
  const r = await saveOwnSeeds(c.id, [...own, ...fresh].join("\n"));
  return r.seeds.length - own.length;
}
