import "server-only";
import { eq, ne } from "drizzle-orm";
import { db, clients, clientIntegrations, type Client, type ExtraProvider } from "./db";
import { googleAssets, metaAssets } from "./asset-discovery";
import { gbpListLocations } from "./integrations/google-business";
import { merchantListAccounts } from "./integrations/google-merchant";
import { linkedinOrganizations } from "./integrations/linkedin";
import { getIntegration } from "./settings";
import { getLinkedinConfig } from "./service-config";
import { saveLink, linksOf } from "./client-integrations";
import { recordSourceLink } from "./data-history";
import { servicesOf } from "./client-services";
import { placesOf } from "./gbp-locations-rules";
import { isEcommerce } from "./client-reporting";
import { proposeMatches, SLOT_LABEL, type MatchAssets, type MatchResult, type MatchSlot } from "./client-match-rules";

/*
 * Auto-link accounts: discover every account the agency's sign-ins can see, propose the ones that fit this client,
 * and link only the ones a person ticked. Only empty slots are filled; an existing link is never replaced.
 */

const COLUMN = { gsc: "gscSiteUrl", ga4: "ga4PropertyId", google_ads: "googleAdsCustomerId", meta_ads: "metaAdAccountId", facebook: "facebookPageId", instagram: "instagramAccountId" } as const;
const HISTORY = { gsc: "gsc", ga4: "ga4", google_ads: "google_ads", meta_ads: "meta", facebook: "facebook", instagram: "instagram" } as const;
type ColumnSlot = keyof typeof COLUMN;
type ExtraSlot = Extract<MatchSlot, ExtraProvider>;
const isColumn = (s: MatchSlot): s is ColumnSlot => s in COLUMN;
const EXTRA: ExtraSlot[] = ["gbp", "merchant", "linkedin"];

/** Empty slots this client needs, given its services. */
async function openSlots(c: Client): Promise<{ open: MatchSlot[]; linked: Set<MatchSlot> }> {
  const sv = servicesOf(c), social = sv.includes("social") || sv.includes("meta_ads");
  const needed: [MatchSlot, boolean][] = [["gsc", sv.includes("seo")], ["ga4", true], ["google_ads", sv.includes("google_ads")], ["meta_ads", sv.includes("meta_ads")], ["facebook", social], ["instagram", social], ["gbp", true], ["merchant", isEcommerce(c)], ["linkedin", true]];
  const extras = new Set((await linksOf(c.id)).map((l) => l.provider));
  const linked = new Set<MatchSlot>(needed.filter(([s]) => isColumn(s) ? !!c[COLUMN[s]] : extras.has(s as ExtraProvider)).map(([s]) => s));
  return { open: needed.filter(([s, need]) => need && !linked.has(s)).map(([s]) => s), linked };
}

/** Asset ids already linked to other clients (all clients when `clientId` is omitted), per slot. */
export async function takenElsewhere(clientId?: string) {
  const taken: Partial<Record<MatchSlot, Set<string>>> = {};
  const add = (s: MatchSlot, v: string | null | undefined) => { if (v) (taken[s] ??= new Set()).add(v); };
  const others = await db.select({ gsc: clients.gscSiteUrl, ga4: clients.ga4PropertyId, google_ads: clients.googleAdsCustomerId, meta_ads: clients.metaAdAccountId, facebook: clients.facebookPageId, instagram: clients.instagramAccountId }).from(clients).where(clientId ? ne(clients.id, clientId) : undefined);
  for (const o of others) for (const s of Object.keys(COLUMN) as ColumnSlot[]) add(s, o[s]);
  for (const l of await db.select().from(clientIntegrations).where(clientId ? ne(clientIntegrations.clientId, clientId) : undefined)) {
    if (l.provider === "gbp") for (const p of placesOf(l.config)) add("gbp", p.location);
    if (l.provider === "merchant") add("merchant", l.config.accountId);
    if (l.provider === "linkedin") add("linkedin", l.config.orgId);
  }
  return taken;
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);

/** Load the account lists the open slots need. A failing source becomes a note, never a page error. */
async function discover(open: MatchSlot[], force: boolean): Promise<{ assets: MatchAssets; errors: string[]; checked: number }> {
  const want = (...s: MatchSlot[]) => s.some((x) => open.includes(x));
  const [googleOn, liOn] = await Promise.all([getIntegration("google").then((g) => !!g?.refreshToken), getLinkedinConfig().then((l) => !!l.accessToken)]);
  const errors: string[] = [];
  let checked = 0;
  const safe = async <T,>(label: string, run: boolean, f: () => Promise<T>): Promise<T | undefined> => {
    if (!run) return undefined;
    checked++;
    try { return await f(); } catch (e) { errors.push(`${label}: ${msg(e)}`); return undefined; }
  };
  const metaOn = !!((await getIntegration("meta"))?.accessToken || process.env.META_ACCESS_TOKEN);
  const [g, m, gbp, merchant, linkedin] = await Promise.all([
    safe("Google", googleOn && want("gsc", "ga4", "google_ads"), () => googleAssets(force)),
    safe("Meta", metaOn && want("meta_ads", "facebook", "instagram"), () => metaAssets(force)),
    safe("Google Business Profile", googleOn && want("gbp"), gbpListLocations),
    safe("Merchant Center", googleOn && want("merchant"), merchantListAccounts),
    safe("LinkedIn", liOn && want("linkedin"), linkedinOrganizations),
  ]);
  if (g?.errors.length) errors.push(...g.errors);
  if (m?.adAccounts.error && want("meta_ads")) errors.push(`Meta ad accounts: ${m.adAccounts.error}`);
  if (m?.pages.error && want("facebook", "instagram")) errors.push(`Meta Pages: ${m.pages.error}`);
  return {
    assets: {
      gscSites: g?.sites, ga4: g?.properties, googleAds: g?.ads,
      metaAdAccounts: m?.adAccounts.data, pages: m?.pages.data,
      gbp, merchant, linkedin,
    },
    errors,
    checked,
  };
}

export type AutoLinkView = MatchResult & { open: MatchSlot[]; errors: string[]; /** Account sources looked at; 0 = no agency login can serve the open slots. */ checked: number };

export async function autoLinkProposals(c: Client, force = false): Promise<AutoLinkView> {
  const { open } = await openSlots(c);
  if (!open.length) return { open, proposals: [], notes: [], errors: [], checked: 0 };
  const [{ assets, errors, checked }, taken] = await Promise.all([discover(open, force), takenElsewhere(c.id)]);
  return { open, errors, checked, ...proposeMatches({ name: c.name, website: c.website }, assets, open, taken) };
}

/**
 * Link the ticked matches. Each one is re-checked against a fresh proposal run, so only an account
 * that was actually proposed, is still free and fills a still-empty slot can be linked.
 */
export async function applyAutoLinks(c: Client, picks: { slot: MatchSlot; assetId: string }[]) {
  const fresh = await autoLinkProposals(c);
  const linked: string[] = [], skipped: string[] = [];
  const columns: Partial<Record<ColumnSlot, string>> = {};
  for (const pick of picks) {
    const p = fresh.proposals.find((x) => x.slot === pick.slot && x.assetId === pick.assetId);
    if (!p) { skipped.push(SLOT_LABEL[pick.slot]); continue; }
    if (isColumn(p.slot)) columns[p.slot] = p.assetId;
    else if (EXTRA.includes(p.slot as ExtraSlot)) await saveLink(c.id, p.slot as ExtraSlot, p.config ?? {});
    linked.push(`${SLOT_LABEL[p.slot]}: ${p.assetName}`);
  }
  const set = Object.fromEntries(Object.entries(columns).map(([s, v]) => [COLUMN[s as ColumnSlot], v]));
  if (Object.keys(set).length) {
    await db.update(clients).set({ ...set, updatedAt: new Date() }).where(eq(clients.id, c.id));
    await Promise.all(Object.entries(columns).map(([s, v]) => recordSourceLink(c.id, HISTORY[s as ColumnSlot], v, null)));
  }
  return { linked, skipped };
}
