/*
 * Auto-link: propose which discovered accounts belong to a client, by website domain and business name.
 * Pure logic (no server imports) so scripts/test-client-match.mjs can import it.
 * It only proposes. Nothing is linked until a person ticks the matches and confirms.
 */

export type MatchSlot = "gsc" | "ga4" | "google_ads" | "meta_ads" | "facebook" | "instagram" | "gbp" | "merchant" | "linkedin";
export const SLOT_LABEL: Record<MatchSlot, string> = {
  gsc: "Search Console", ga4: "Google Analytics (GA4)", google_ads: "Google Ads", meta_ads: "Meta ad account",
  facebook: "Facebook Page", instagram: "Instagram", gbp: "Google Business Profile", merchant: "Merchant Center", linkedin: "LinkedIn page",
};
export const SLOTS = Object.keys(SLOT_LABEL) as MatchSlot[];

export type MatchAssets = {
  gscSites?: { siteUrl: string }[];
  ga4?: { id: string; name: string; account?: string }[];
  googleAds?: { id: string; name: string; manager?: boolean }[];
  metaAdAccounts?: { account_id: string; name: string }[];
  pages?: { id: string; name: string; instagram_business_account?: { id: string; username?: string } }[];
  gbp?: { name: string; title: string; address?: string; websiteUri?: string | null; mapsUri?: string | null }[];
  merchant?: { id: string; name: string }[];
  linkedin?: { id: string; name: string; vanity?: string | null }[];
};

export type Proposal = {
  slot: MatchSlot;
  assetId: string;
  assetName: string;
  why: string;
  /** strong = domain or exact name; likely = name overlap. Strong ones start ticked. */
  strength: "strong" | "likely";
  /** Extra settings saved with the link (Business Profile, Merchant, LinkedIn). */
  config?: Record<string, string>;
};
export type MatchResult = { proposals: Proposal[]; notes: { slot: MatchSlot; text: string }[] };

/** "https://www.Acme.co.in/shop" → "acme.co.in"; "sc-domain:acme.com" → "acme.com". */
export function domainOf(url: string | null | undefined): string | null {
  if (!url) return null;
  const s = url.trim().toLowerCase();
  if (s.startsWith("sc-domain:")) return s.slice(10).replace(/^www\./, "") || null;
  try { return new URL(/^[a-z]+:\/\//.test(s) ? s : `https://${s}`).hostname.replace(/^www\./, "") || null; } catch { return null; }
}

const SECOND_LEVEL = new Set(["co", "com", "net", "org", "gov", "ac", "edu", "firm", "gen", "ind"]);
/** The brand part of a domain: "shop.acme-tools.co.in" → "acmetools". */
export function domainLabel(domain: string | null): string | null {
  if (!domain) return null;
  const parts = domain.split(".");
  if (parts.length < 2) return compact(parts[0]);
  const i = parts.length >= 3 && SECOND_LEVEL.has(parts[parts.length - 2]) ? parts.length - 3 : parts.length - 2;
  return compact(parts[i]) || null;
}

const STOP = new Set(["the", "and", "of", "pvt", "private", "ltd", "limited", "llp", "llc", "inc", "co", "company", "corp", "corporation", "india", "group", "official", "page", "account", "ads", "ad", "ga4", "analytics", "website", "site", "www", "com", "in", "properties", "property"]);
export const tokens = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, " and ").split(/[^a-z0-9]+/).filter((t) => t && !STOP.has(t));
const compact = (s: string) => tokens(s).join("");

type Score = { score: number; why: string; strength: "strong" | "likely" } | null;

/** How well an account name fits the client. 0 = no match. */
export function nameScore(assetName: string, clientName: string, label: string | null): Score {
  const a = tokens(assetName), c = tokens(clientName);
  const ac = a.join(""), cc = c.join("");
  if (!ac) return null;
  if (cc && ac === cc) return { score: 90, why: `Name “${assetName}” is the same as the client name`, strength: "strong" };
  if (label && label.length >= 4 && (ac === label || a.includes(label))) return { score: 85, why: `Name “${assetName}” matches the website name “${label}”`, strength: "strong" };
  if (c.length && c.every((t) => a.includes(t)) && cc.length >= 4) return { score: 70, why: `Name “${assetName}” contains the client name`, strength: "likely" };
  if (label && label.length >= 5 && ac.includes(label)) return { score: 65, why: `Name “${assetName}” contains the website name “${label}”`, strength: "likely" };
  if (c.length && a.length) {
    const shared = c.filter((t) => t.length >= 3 && a.includes(t));
    const ratio = shared.length / new Set([...a, ...c]).size;
    if (shared.length && ratio >= 0.5) return { score: 50, why: `Name “${assetName}” shares “${shared.join(" ")}” with the client name`, strength: "likely" };
  }
  return null;
}

function nameOrDomain(text: string, clientName: string, domain: string | null, label: string | null): Score {
  if (domain && text.toLowerCase().includes(domain)) return { score: 95, why: `Name “${text}” includes the website ${domain}`, strength: "strong" };
  return nameScore(text, clientName, label);
}

type Candidate = Proposal & { score: number };

/** Best candidate per slot. A tie at the top is not guessed; it becomes a note. */
function pick(slot: MatchSlot, cands: Candidate[], out: MatchResult) {
  if (!cands.length) return;
  cands.sort((x, y) => y.score - x.score);
  const top = cands.filter((c) => c.score === cands[0].score);
  if (top.length > 1) { out.notes.push({ slot, text: `${top.length} accounts match equally (${top.slice(0, 3).map((c) => c.assetName).join(", ")}${top.length > 3 ? "…" : ""}). Pick one by hand.` }); return; }
  const { score: _s, ...p } = cands[0]; void _s;
  out.proposals.push(p);
}

export type MatchClient = { name: string; website: string | null };

/**
 * Propose links for the slots in `open` (the empty ones the client needs).
 * `taken` holds asset ids already linked to another client, per slot; those are never proposed.
 */
export function proposeMatches(client: MatchClient, assets: MatchAssets, open: MatchSlot[], taken: Partial<Record<MatchSlot, Set<string>>> = {}): MatchResult {
  const out: MatchResult = { proposals: [], notes: [] };
  const domain = domainOf(client.website), label = domainLabel(domain);
  const want = new Set(open);
  const free = (slot: MatchSlot, id: string) => !taken[slot]?.has(id);
  const byName = <T,>(slot: MatchSlot, list: T[] | undefined, id: (x: T) => string, name: (x: T) => string, config?: (x: T) => Record<string, string>) => {
    if (!want.has(slot) || !list) return;
    const cands: Candidate[] = [];
    for (const x of list) {
      if (!free(slot, id(x))) continue;
      const s = nameOrDomain(name(x), client.name, domain, label);
      if (s) cands.push({ slot, assetId: id(x), assetName: name(x), ...s, ...(config ? { config: config(x) } : {}) });
    }
    pick(slot, cands, out);
  };

  // Search Console: by domain only. A domain property beats a URL-prefix one; https/www beats the rest.
  if (want.has("gsc") && assets.gscSites && domain) {
    const cands: Candidate[] = [];
    for (const s of assets.gscSites) {
      if (!free("gsc", s.siteUrl) || domainOf(s.siteUrl) !== domain) continue;
      const isDomain = s.siteUrl.startsWith("sc-domain:");
      const sameAsSite = !isDomain && client.website && s.siteUrl.replace(/\/+$/, "").toLowerCase() === client.website.trim().replace(/\/+$/, "").toLowerCase();
      cands.push({ slot: "gsc", assetId: s.siteUrl, assetName: s.siteUrl, strength: "strong",
        score: isDomain ? 100 : sameAsSite ? 98 : s.siteUrl.startsWith("https://www.") || s.siteUrl.startsWith("https://") ? 96 : 94,
        why: isDomain ? `Domain property for ${domain}, the client's website` : `Property URL is on ${domain}, the client's website` });
    }
    pick("gsc", cands, out);
  }

  byName("ga4", assets.ga4, (p) => p.id, (p) => p.name);
  byName("google_ads", assets.googleAds?.filter((a) => !a.manager), (a) => a.id, (a) => a.name);
  byName("meta_ads", assets.metaAdAccounts, (a) => a.account_id, (a) => a.name);
  byName("merchant", assets.merchant, (a) => a.id, (a) => a.name, (a) => ({ accountId: a.id, name: a.name }));

  // LinkedIn: the page's public URL name counts like a name.
  if (want.has("linkedin") && assets.linkedin) {
    const cands: Candidate[] = [];
    for (const o of assets.linkedin) {
      if (!free("linkedin", o.id)) continue;
      const s = nameOrDomain(o.name, client.name, domain, label) ?? (o.vanity && label && compact(o.vanity) === label ? { score: 85, why: `Page address linkedin.com/company/${o.vanity} matches the website name`, strength: "strong" as const } : null);
      if (s) cands.push({ slot: "linkedin", assetId: o.id, assetName: o.name, ...s, config: { orgId: o.id, name: o.name, ...(o.vanity ? { vanity: o.vanity } : {}) } });
    }
    pick("linkedin", cands, out);
  }

  // Business Profile: the listing's website is the strongest signal.
  if (want.has("gbp") && assets.gbp) {
    const cands: Candidate[] = [];
    for (const l of assets.gbp) {
      if (!free("gbp", l.name)) continue;
      const config = { location: l.name, title: l.title, address: l.address ?? "", ...(l.mapsUri ? { mapsUri: l.mapsUri } : {}) };
      const shown = l.address ? `${l.title} (${l.address})` : l.title;
      const s: Score = domain && domainOf(l.websiteUri) === domain ? { score: 97, why: `Listing's website is ${domain}`, strength: "strong" } : nameScore(l.title, client.name, label);
      if (s) cands.push({ slot: "gbp", assetId: l.name, assetName: shown, ...s, config });
    }
    pick("gbp", cands, out);
  }

  // Facebook Page by name; Instagram follows the matched Page (that's how Meta links them).
  let page: NonNullable<MatchAssets["pages"]>[number] | undefined;
  if (assets.pages && (want.has("facebook") || want.has("instagram"))) {
    const cands: Candidate[] = [];
    for (const p of assets.pages) {
      const s = nameOrDomain(p.name, client.name, domain, label);
      if (s) cands.push({ slot: "facebook", assetId: p.id, assetName: p.name, ...s });
    }
    const tmp: MatchResult = { proposals: [], notes: [] };
    pick("facebook", cands, tmp);
    page = tmp.proposals[0] && assets.pages.find((p) => p.id === tmp.proposals[0].assetId);
    if (want.has("facebook")) {
      if (page && !free("facebook", page.id)) out.notes.push({ slot: "facebook", text: `“${page.name}” is already linked to another client.` });
      else { out.proposals.push(...tmp.proposals); out.notes.push(...tmp.notes); }
    }
  }
  if (want.has("instagram") && page?.instagram_business_account) {
    const ig = page.instagram_business_account;
    if (free("instagram", ig.id)) out.proposals.push({ slot: "instagram", assetId: ig.id, assetName: ig.username ? `@${ig.username}` : ig.id, why: `Connected to the Facebook Page “${page.name}”`, strength: "strong" });
  }

  out.proposals.sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot));
  return out;
}

/** Form value for a ticked proposal, and back. Asset ids can contain ":" and "/", so only the first "|" splits. */
export const pickValue = (p: Pick<Proposal, "slot" | "assetId">) => `${p.slot}|${p.assetId}`;
export function parsePick(v: string): { slot: MatchSlot; assetId: string } | null {
  const i = v.indexOf("|");
  if (i < 1) return null;
  const slot = v.slice(0, i) as MatchSlot, assetId = v.slice(i + 1);
  return SLOTS.includes(slot) && assetId ? { slot, assetId } : null;
}
