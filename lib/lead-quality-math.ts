/**
 * Lead quality: puts CRM leads on the Meta campaign, ad set and ad that brought them, and counts how many qualified or were won.
 * Pure: no server imports, so scripts/test-lead-quality.mjs can import it. Works without any personal data.
 */
import { sameCampaign } from "./crm-attribution-math";

/** One CRM lead from Meta. `day` = the day it came in, `known` = the day its stage last changed (both India time). */
export type QualityLead = { day: string; known: string; campaignId: string | null; campaign: string | null; adsetId: string | null; adset: string | null; adId: string | null; ad: string | null; qualified: boolean; won: boolean; value: number };
export type Quality = { crmLeads: number; qualified: number; won: number; wonValue: number };
export const NO_QUALITY: Quality = { crmLeads: 0, qualified: 0, won: 0, wonValue: 0 };
export const tally = (leads: Pick<QualityLead, "qualified" | "won" | "value">[]): Quality => ({
  crmLeads: leads.length, qualified: leads.filter((l) => l.qualified || l.won).length, won: leads.filter((l) => l.won).length, wonValue: leads.reduce((n, l) => n + (l.won ? l.value : 0), 0),
});

const JUNK = /junk|spam|fake|duplicate|invalid|wrong/i;
/**
 * Whether a lead counts as qualified. The CRM decides: its stage is of type "qualified", or the lead was won.
 * A lead that qualified and was lost later still counts, unless it was lost as junk.
 */
export function isQualified(stage: { name: string; type: string }, stages: { name: string; type: string }[], before: boolean): boolean {
  if (stage.type === "won") return true;
  if (stage.type === "lost") return before && !JUNK.test(stage.name);
  return stage.type === "qualified" || stages.some((s) => s.type === "qualified" && s.name.trim() === stage.name.trim());
}

type Node = { id: string; name: string };
export type AdTree = { campaigns: Node[]; adsets: (Node & { campaignId: string })[]; ads: (Node & { campaignId: string; adsetId: string })[] };
export type Place = { campaignId: string; adsetId: string | null; adId: string | null };
/** Lead forms and exports sometimes write IDs like "ag:120…". */
const bare = (id: string | null) => id?.trim().replace(/^[a-z]+:/i, "") || null;
const isMetaId = (id: string | null) => !!id && /^\d{10,}$/.test(id);

/** Finds a lead's place in the ad account: by ID first, then by name where only one item has that name. Never guesses between two. */
export function placer(tree: AdTree): (l: QualityLead) => Place | null {
  const ads = new Map(tree.ads.map((a) => [a.id, a])), sets = new Map(tree.adsets.map((s) => [s.id, s])), camps = new Map(tree.campaigns.map((c) => [c.id, c]));
  const named = <T extends Node>(list: T[], name: string | null) => { const hit = name ? list.filter((x) => sameCampaign(x.name, name)) : []; return hit.length === 1 ? hit[0] : null; };
  const pick = <T extends Node>(byId: Map<string, T>, list: () => T[], id: string | null, name: string | null) => {
    const found = byId.get(id ?? "") ?? byId.get(bare(name) ?? "");
    // A real Meta ID that isn't here belongs to something else, even if the name is the same.
    return found ?? (isMetaId(id) ? null : named(list(), name));
  };
  return (l) => {
    const adId = bare(l.adId), ad = ads.get(adId ?? "");
    if (ad) return { campaignId: ad.campaignId, adsetId: ad.adsetId, adId: ad.id };
    const set0 = sets.get(bare(l.adsetId) ?? ""), camp = set0 ? camps.get(set0.campaignId) : pick(camps, () => tree.campaigns, bare(l.campaignId), l.campaign);
    if (!camp) return null;
    const set = set0 ?? pick(new Map(), () => tree.adsets.filter((s) => s.campaignId === camp.id), bare(l.adsetId), l.adset);
    const one = set ? pick(new Map(), () => tree.ads.filter((a) => a.adsetId === set.id), adId, l.ad) : null;
    return { campaignId: camp.id, adsetId: set?.id ?? null, adId: one?.id ?? null };
  };
}

/** Adds each row's CRM numbers. `unplaced` = Meta leads in the CRM that match no campaign here. */
export function addQuality<C extends Node, S extends Node & { campaignId: string }, A extends Node & { campaignId: string; adsetId: string }>(d: { campaigns: C[]; adsets: S[]; ads: A[] }, leads: QualityLead[]) {
  const place = placer(d), by = { c: new Map<string, QualityLead[]>(), s: new Map<string, QualityLead[]>(), a: new Map<string, QualityLead[]>() }, placed: QualityLead[] = [];
  const put = (m: Map<string, QualityLead[]>, id: string | null, l: QualityLead) => { if (id) m.set(id, [...(m.get(id) ?? []), l]); };
  for (const l of leads) { const p = place(l); if (!p) continue; placed.push(l); put(by.c, p.campaignId, l); put(by.s, p.adsetId, l); put(by.a, p.adId, l); }
  const add = <T extends Node>(rows: T[], m: Map<string, QualityLead[]>) => rows.map((r) => ({ ...r, ...tally(m.get(r.id) ?? []) }));
  return { campaigns: add(d.campaigns, by.c), adsets: add(d.adsets, by.s), ads: add(d.ads, by.a), total: tally(placed), unplaced: leads.length - placed.length };
}

/** Fewer qualified leads than this say nothing about which ad is better. */
export const MIN_QUALIFIED = 5;
/** What to know before trusting the numbers. */
export function qualityNote(total: Quality, unplaced: number): string | null {
  const out: string[] = [];
  if (total.crmLeads >= 20 && total.qualified < MIN_QUALIFIED) out.push(`Only ${total.qualified} of ${total.crmLeads.toLocaleString("en-IN")} CRM leads ${total.qualified === 1 ? "is" : "are"} marked qualified or won. If the sales team hasn’t moved good leads to a qualified stage, these numbers look worse than they are.`);
  if (unplaced) out.push(`${unplaced.toLocaleString("en-IN")} Meta lead${unplaced === 1 ? "" : "s"} in the CRM couldn’t be matched to a campaign in this period and ${unplaced === 1 ? "is" : "are"} left out.`);
  return out.join(" ") || null;
}
