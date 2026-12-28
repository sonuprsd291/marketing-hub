/*
 * Google Business Profile check: what is missing or wrong on each branch's profile, and the searches it showed up for.
 * Pure: no server imports, so scripts/test-gbp-check.mjs can load it.
 *
 * Why these checks: in expert surveys of local ranking (Whitespark 2026) the primary category is the top factor, with a
 * visible address, being open at the time of the search and listed services also scored. A missing phone or website loses customers directly.
 */
import { hoursText, isTracked, type Period, type ProfileEdit } from "./gbp-profile-rules";
import { hostOf } from "./keyword-data-math";

/** Google's API policy limits how long profile data may be kept, so each half is overwritten on every read and dropped after this. */
export const KEEP_DAYS = 30;
export const GBP_CHECK = {
  /** Days of activity looked at for "views but no calls", and how many of them must have data. */
  callDays: 28, minDays: 21,
  /** Views in that time before zero calls is suspicious. */
  minViews: 500,
  /** Below 1 website click in 200 views, something is likely putting people off. */
  minClickRate: 0.005,
  /** A page with fewer words than this was probably not readable, so nothing is said about what it lacks. */
  minWords: 80,
  /** Google allows 750 characters. */
  shortDescription: 250,
} as const;

type Raw = {
  title?: string; websiteUri?: string; phoneNumbers?: { primaryPhone?: string }; profile?: { description?: string }; openInfo?: { status?: string };
  categories?: { primaryCategory?: { displayName?: string; name?: string }; additionalCategories?: { displayName?: string; name?: string }[] };
  regularHours?: { periods?: Period[] }; storefrontAddress?: { addressLines?: string[]; locality?: string };
  serviceArea?: { businessType?: string; places?: { placeInfos?: unknown[] } };
  serviceItems?: { structuredServiceItem?: { serviceTypeId?: string }; freeFormServiceItem?: { label?: { displayName?: string } } }[];
  metadata?: { hasVoiceOfMerchant?: boolean; duplicateLocation?: string; hasGoogleUpdated?: boolean; canModifyServiceList?: boolean };
};
export type LinkFacts = { status: number; home: boolean; words: number; phone: boolean };
export type GbpFacts = {
  status: "open" | "closed" | "paused"; verified: boolean; duplicate: boolean; googleUpdated: boolean;
  category: string | null; otherCategories: string[]; phone: string | null; website: string | null; description: string | null;
  /** What the profile's website link opened, when the Hub could read it. */
  link?: LinkFacts | null;
  /** Compared day to day, to notice edits made outside the Hub. */
  watch?: { name: string; address: string; hours: string };
  openDays: number; address: boolean; area: boolean; services: string[]; canListServices: boolean;
};

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
/** "job_type_id:laptop_repair" → "laptop repair" */
const serviceName = (id: string | undefined) => text(id?.split(":").pop()?.replace(/_/g, " "));

function hoursLine(periods: Period[]) {
  const t = hoursText(periods);
  return t ? Object.entries(t).map(([d, h]) => `${d[0]}${d.slice(1, 3).toLowerCase()} ${h || "closed"}`).join("; ") : "Unusual hours";
}

export type OutsideChange = { what: string; from: string; to: string; at: string; edit?: ProfileEdit };
/** What customers see that differs from the last check. `mine` = parts the Hub itself just changed. */
export function outsideChanges(old: GbpFacts, now: GbpFacts, mine: ProfileEdit[], at: string): OutsideChange[] {
  if (!old.watch || !now.watch) return [];
  const STATUS = { open: "Open", paused: "Temporarily closed", closed: "Permanently closed" };
  const rows: [string, string, string, ProfileEdit?][] = [
    ["Business name", old.watch.name, now.watch.name], ["Address", old.watch.address, now.watch.address], ["Open or closed", STATUS[old.status], STATUS[now.status]],
    ["Phone number", old.phone ?? "", now.phone ?? "", "phone"], ["Website link", old.website ?? "", now.website ?? "", "website"], ["Main category", old.category ?? "", now.category ?? "", "categories"],
    ["Opening hours", old.watch.hours, now.watch.hours, "hours"], ["Description", old.description ?? "", now.description ?? "", "description"],
  ];
  return rows.filter(([, a, b, edit]) => a !== b && !(edit && mine.includes(edit))).map(([what, from, to, edit]) => ({ what, from, to, at, ...(edit ? { edit } : {}) }));
}
/** New differences added to the ones nobody has looked at. One that went back to how it was is dropped, and so is anything past the keep limit. */
export function mergeChanges(open: OutsideChange[], fresh: OutsideChange[], now = new Date()): OutsideChange[] {
  const out = open.filter((o) => now.getTime() - Date.parse(o.at) < KEEP_DAYS * 86400000).map((o) => { const f = fresh.find((x) => x.what === o.what); return f ? { ...f, from: o.from } : o; }).filter((o) => o.from !== o.to);
  return [...out, ...fresh.filter((f) => !open.some((o) => o.what === f.what))];
}

/** Google leaves empty fields and false flags out of its answer, so a missing one means "not set". */
export function factsOf(raw: Raw): GbpFacts {
  const cat = (c?: { displayName?: string; name?: string }) => text(c?.displayName) ?? text(c?.name), s = raw.openInfo?.status, m = raw.metadata;
  return {
    status: s === "CLOSED_PERMANENTLY" ? "closed" : s === "CLOSED_TEMPORARILY" ? "paused" : "open",
    verified: m?.hasVoiceOfMerchant === true, duplicate: !!text(m?.duplicateLocation), googleUpdated: m?.hasGoogleUpdated === true,
    category: cat(raw.categories?.primaryCategory), otherCategories: (raw.categories?.additionalCategories ?? []).map(cat).filter((x) => x !== null),
    phone: text(raw.phoneNumbers?.primaryPhone), website: text(raw.websiteUri), description: text(raw.profile?.description),
    openDays: new Set((raw.regularHours?.periods ?? []).map((p) => p.openDay).filter(Boolean)).size,
    address: !!(raw.storefrontAddress?.addressLines?.some((l) => text(l)) || text(raw.storefrontAddress?.locality)), area: !!raw.serviceArea?.places?.placeInfos?.length,
    services: (raw.serviceItems ?? []).map((i) => text(i.freeFormServiceItem?.label?.displayName) ?? serviceName(i.structuredServiceItem?.serviceTypeId)).filter((x) => x !== null).slice(0, 100),
    canListServices: m?.canModifyServiceList === true,
    watch: { name: raw.title?.trim() ?? "", address: [...(raw.storefrontAddress?.addressLines ?? []), raw.storefrontAddress?.locality].filter(Boolean).join(", "), hours: hoursLine(raw.regularHours?.periods ?? []) },
  };
}

/** What a customer sees after tapping the website link: does it open, where it ends up, and is this branch's number on it. */
export function linkFacts(r: { status: number; url: string; html: string }, phone: string | null): LinkFacts {
  const words = r.html.replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  return { status: r.status, home: isHome(r.url), words, phone: !!phone && r.html.replace(/&nbsp;|&#160;|[\s().–-]/g, "").includes(digits(phone)) };
}

export type Finding = { id: string; severity: "fix" | "improve"; title: string; todo: string };
export type CheckContext = {
  /** The client's own website, and how many branches are linked. */
  site?: string | null; branches?: number;
  /** The public phone saved in the Hub for this branch, when there is one. */
  savedPhone?: string | null;
  /** The last GBP_CHECK.callDays days: days with data, profile views and taps on Call. */
  activity?: { days: number; views: number; calls: number; clicks?: number } | null;
};

const digits = (p: string) => p.replace(/\D/g, "").slice(-10);
const sameSite = (a: string, b: string) => a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
const isHome = (u: string) => { try { return new URL(u).pathname.replace(/\/+$/, "") === ""; } catch { return false; } };

/** What to fix on one branch's profile (fixes first) and what is already fine. */
export function checkProfile(f: GbpFacts, ctx: CheckContext = {}): { findings: Finding[]; passed: string[] } {
  const findings: Finding[] = [], passed: string[] = [];
  const fix = (id: string, title: string, todo: string) => findings.push({ id, severity: "fix", title, todo });
  const improve = (id: string, title: string, todo: string) => findings.push({ id, severity: "improve", title, todo });

  if (f.status === "closed") fix("status", "Marked permanently closed", "If this branch is open, mark it open in Google Business Profile. If it has closed, unlink it here.");
  else if (f.status === "paused") fix("status", "Marked temporarily closed", "Mark it open again as soon as the branch takes customers.");
  else passed.push("Marked open");
  if (!f.verified) fix("verified", "Google doesn't confirm this profile as verified", "Open the profile in Google and finish verification, or check for a suspension notice.");
  else passed.push("Verified");
  if (f.duplicate) fix("duplicate", "Google sees this as a duplicate of another profile", "Find the other profile on Maps and ask Google to merge the two.");

  if (!f.category) fix("category", "No main category", "Choose the category that names the main service. It is the strongest thing you control for Maps rankings.");
  else {
    passed.push(`Main category: ${f.category}`);
    if (!f.otherCategories.length) improve("more_categories", "Only one category", "Add the other services this branch really offers as extra categories.");
  }

  if (!f.phone) fix("phone", "No phone number", "Add this branch's number so people can tap Call.");
  else {
    if (ctx.savedPhone && digits(ctx.savedPhone).length === 10 && digits(ctx.savedPhone) !== digits(f.phone)) improve("phone_differs", "Phone differs from the one saved in the Hub", `Google shows ${f.phone}, the Hub has ${ctx.savedPhone}. Use one number everywhere.`);
    else passed.push("Phone number added");
    const a = ctx.activity;
    if (a && a.days >= GBP_CHECK.minDays && a.views >= GBP_CHECK.minViews && a.calls === 0)
      fix("no_calls", `No calls from ${a.views.toLocaleString("en-IN")} profile views in ${a.days} days`, "Open the profile on a phone and tap Call to check the button and the number. If both work, Google may not be counting calls for this profile.");
  }
  const act = ctx.activity, enough = !!act && act.days >= GBP_CHECK.minDays && act.views >= GBP_CHECK.minViews;

  const site = hostOf(ctx.site);
  if (!f.website) fix("website", "No website link", "Add the website, ideally the page about this branch.");
  else if (site && !sameSite(hostOf(f.website), site)) improve("website_other", "Links to a different website", `The profile links to ${hostOf(f.website)}, not ${site}. Check that this is intended.`);
  else if ((ctx.branches ?? 1) > 1 && isHome(f.website)) improve("website_home", "Links to the homepage", "Link to this branch's own page, so visitors see the right address and number.");
  else passed.push("Website linked");
  if (f.website) {
    const l = f.link;
    if (l && (l.status === 404 || l.status === 410)) fix("website_broken", "The website link opens a missing page", "Everyone who taps Website sees an error. Point it to a page that works.");
    else if (l && l.status < 400) {
      if (l.home && !isHome(f.website)) improve("website_redirect", "The website link ends up on the homepage", "The page it points to sends visitors to the homepage. Link to a page that exists.");
      if (f.phone && l.words >= GBP_CHECK.minWords && !l.phone) improve("website_phone", "The linked page doesn't show this number", `Visitors can't find ${f.phone} there. Add it at the top of the page, so people can call.`);
    }
    if (enough && act.clicks !== undefined && act.clicks / act.views < GBP_CHECK.minClickRate) fix("few_clicks", `Only ${act.clicks} website click${act.clicks === 1 ? "" : "s"} from ${act.views.toLocaleString("en-IN")} profile views`, "Give people a reason to tap: list your services with a line on each, add a clear description and recent photos, and link to a page about this branch.");
    if (!isTracked(f.website)) improve("website_untracked", "Visits from this profile aren't tracked", "Add tracking to the website link, so Analytics shows which visits and leads came from this profile.");
  }

  if (!f.openDays) fix("hours", "No opening hours", "Add the hours. Google favours businesses that are open when someone searches.");
  else passed.push(`Opening hours for ${f.openDays} day${f.openDays === 1 ? "" : "s"} a week`);
  if (!f.address && !f.area) fix("address", "No address or service area", "Add the address customers visit, or the areas you serve if you go to them.");
  else passed.push(f.address ? "Address added" : "Service area added");

  if (!f.description) improve("description", "No description", "Write up to 750 characters on what this branch does and who it serves.");
  else if (f.description.length < GBP_CHECK.shortDescription) improve("description_short", "Short description", `It has ${f.description.length} of the 750 characters allowed. Add the main services and areas served.`);
  else passed.push("Description added");
  // Some categories have no service list, so an empty one is only raised where Google allows it.
  if (f.services.length) passed.push(`${f.services.length} service${f.services.length === 1 ? "" : "s"} listed`);
  else if (f.canListServices) improve("services", "No services listed", "List each service with a short description.");
  if (f.googleUpdated) improve("google_updated", "Google has changed some details", "Open the profile and accept or reject Google's suggested changes.");
  return { findings: [...findings.filter((x) => x.severity === "fix"), ...findings.filter((x) => x.severity === "improve")], passed };
}

// ── Searches that showed the profile ─────────────────────────────────────────
export type RawKeyword = { searchKeyword?: string; insightsValue?: { value?: string; threshold?: string } };
/** people = Google's count. Rare searches only get `under`: the real figure is below it. */
export type KeywordCount = { people: number | null; under: number | null };
export type KeywordRow = KeywordCount & { keyword: string; before: KeywordCount | null };
export type ProfileKeywords = { month: string; previousMonth: string; rows: KeywordRow[] };
export const MAX_KEYWORDS = 300;

const count = (r: RawKeyword): KeywordCount => {
  const n = (v: string | undefined) => (v !== undefined && Number.isFinite(Number(v)) ? Number(v) : null), people = n(r.insightsValue?.value);
  return { people, under: people === null ? n(r.insightsValue?.threshold) : null };
};
/** This month's searches, most people first, each with the month before when Google listed it. */
export function keywordRows(now: RawKeyword[], before: RawKeyword[]): KeywordRow[] {
  const old = new Map(before.flatMap((r) => (text(r.searchKeyword) ? [[text(r.searchKeyword)!.toLowerCase(), count(r)] as const] : [])));
  return now.flatMap((r) => { const keyword = text(r.searchKeyword); return keyword ? [{ keyword, ...count(r), before: old.get(keyword.toLowerCase()) ?? null }] : []; })
    .sort((a, b) => (b.people ?? -1) - (a.people ?? -1) || a.keyword.localeCompare(b.keyword)).slice(0, MAX_KEYWORDS);
}
export const countLabel = (c: KeywordCount | null) => (!c ? "—" : c.people !== null ? c.people.toLocaleString("en-IN") : c.under !== null ? `under ${c.under}` : "—");

/** The month `back` whole months before `now`: 1 = last month. YYYY-MM. */
export const monthBack = (now: Date, back: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1)).toISOString().slice(0, 7);
export const tooOld = (at: Date | null | undefined, now = new Date()) => !at || now.getTime() - at.getTime() > KEEP_DAYS * 86400000;
