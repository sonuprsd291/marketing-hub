/*
 * Editing a Google Business Profile from the Hub: reading Google's values into plain text, and plain text back into what Google accepts.
 * Pure: no server imports, so scripts/test-gbp-profile.mjs can load it.
 */

export const PROFILE_EDITS = ["categories", "description", "services", "website", "phone", "hours", "holidays", "attributes", "opening"] as const;
export type ProfileEdit = (typeof PROFILE_EDITS)[number];
export const EDIT_LABEL: Record<ProfileEdit, string> = { categories: "Categories", description: "Description", services: "Services", website: "Website link", phone: "Phone number", hours: "Opening hours", holidays: "Holiday hours", attributes: "Features and social links", opening: "Opening date" };
export const MAX_DESCRIPTION = 750, MAX_SERVICES = 100;
/** Google's profile data may be kept 30 days, so old values (and the undo that needs them) go after that. */
export const UNDO_DAYS = 30;

type Time = { hours?: number; minutes?: number };
export type Period = { openDay: string; openTime?: Time; closeDay: string; closeTime?: Time };
type GDate = { year?: number; month?: number; day?: number };
export type Special = { startDate: GDate; endDate?: GDate; openTime?: Time; closeTime?: Time; closed?: boolean };
export type Service = { price?: unknown; structuredServiceItem?: { serviceTypeId?: string; description?: string }; freeFormServiceItem?: { category?: string; label?: { displayName?: string; description?: string; languageCode?: string } } };
export type Category = { name: string; displayName: string };
export type Categories = { primary: Category | null; additional: Category[] };
export type Phones = { primary: string; additional: string[] };
export type RawAttribute = { name?: string; valueType?: string; values?: unknown[]; repeatedEnumValue?: { setValues?: string[]; unsetValues?: string[] }; uriValues?: { uri?: string }[] };
export type AttributeMeta = { parent?: string; valueType?: string; displayName?: string; groupDisplayName?: string; deprecated?: boolean; repeatable?: boolean; valueMetadata?: { value?: unknown; displayName?: string }[] };
/** One feature of the profile ("Wheelchair accessible", an Instagram link). Null = not set. `show` is the value in words. */
export type Attribute = { name: string; label: string; value: boolean | string | string[] | null; show: string };
export type ProfileRaw = {
  title?: string; websiteUri?: string; profile?: { description?: string }; phoneNumbers?: { primaryPhone?: string; additionalPhones?: string[] }; storefrontAddress?: { regionCode?: string; addressLines?: string[]; locality?: string; administrativeArea?: string; postalCode?: string };
  regularHours?: { periods?: Period[] }; specialHours?: { specialHourPeriods?: Special[] }; serviceItems?: Service[]; categories?: { primaryCategory?: Partial<Category>; additionalCategories?: Partial<Category>[] };
  openInfo?: { status?: string; openingDate?: GDate }; attributes?: RawAttribute[];
  metadata?: { mapsUri?: string; canModifyServiceList?: boolean };
};
export type ProfileValues = { website: string; description: string; services: Service[]; hours: Period[]; holidays: Special[]; categories: Categories; phone: Phones; attributes: Attribute[]; opening: string };
export type ProfileValue = ProfileValues[ProfileEdit];

export const DAYS = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"] as const;
export type Day = (typeof DAYS)[number];
export const dayName = (d: Day) => d[0] + d.slice(1).toLowerCase();
const two = (n: number) => String(n).padStart(2, "0");
const clock = (t?: Time) => `${two(t?.hours ?? 0)}:${two(t?.minutes ?? 0)}`;
const isoOf = (d?: GDate) => `${d?.year ?? 0}-${two(d?.month ?? 0)}-${two(d?.day ?? 0)}`;
const dateOf = (iso: string): GDate => { const [year, month, day] = iso.split("-").map(Number); return { year, month, day }; };
const nextDate = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
const nextDay = (d: Day) => DAYS[(DAYS.indexOf(d) + 1) % 7];

const catOf = (c?: Partial<Category>): Category | null => (c?.name ? { name: c.name, displayName: c.displayName ?? readable(c.name) } : null);
export const MAX_CATEGORIES = 10;
/** Ticked categories → the full set. Google allows one main and nine others. */
export function categoriesOf(primary: string, additional: string[], known: Category[]): Categories {
  const find = (n: string) => { const c = known.find((x) => x.name === n); if (!c) throw new Error("Choose categories from Google's list."); return c; };
  if (!primary) throw new Error("Choose a main category.");
  const rest = [...new Set(additional)].filter((n) => n !== primary);
  if (rest.length > MAX_CATEGORIES - 1) throw new Error(`Google allows ${MAX_CATEGORIES - 1} extra categories. You chose ${rest.length}.`);
  return { primary: find(primary), additional: rest.map(find) };
}
export function cleanPhones(primary: string, additional: string[]): Phones {
  const clean = (p: string) => { const s = p.trim().replace(/\s+/g, " "), n = s.replace(/\D/g, "").length; if (!/^\+?[\d\s()-]+$/.test(s) || n < 8 || n > 15) throw new Error(`“${s.slice(0, 30)}” isn't a phone number. Write it like +91 98765 43210.`); return s; };
  if (!primary.trim()) throw new Error("Enter the main phone number.");
  const rest = additional.filter((p) => p.trim()).map(clean);
  if (rest.length > 2) throw new Error("Google allows two extra numbers.");
  return { primary: clean(primary), additional: rest };
}
/** "2019", "2019-05" or "2019-05-12": Google needs at least the year and month. */
export function cleanOpening(raw: string, today: string): string {
  const s = raw.trim(), full = s.length === 7 ? `${s}-01` : s;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(full) || Number.isNaN(Date.parse(full)) || new Date(full).toISOString().slice(0, 10) !== full) throw new Error("Choose the month and year the business opened.");
  if (full > today) throw new Error("The opening date is in the future.");
  if (full < "1800-01-01") throw new Error("Choose the month and year the business opened.");
  return s;
}

export function attributeValue(a: RawAttribute): Attribute["value"] {
  if (a.uriValues?.length) return a.uriValues.flatMap((u) => u.uri ?? [])[0] ?? null;
  if (a.repeatedEnumValue) return a.repeatedEnumValue.setValues?.length ? [...a.repeatedEnumValue.setValues].sort() : null;
  const v = a.values?.[0];
  return typeof v === "boolean" || typeof v === "string" ? v : null;
}
/** "attributes/url_instagram" → its name; metadata calls the same thing `parent`. */
export const attributeName = (m: AttributeMeta) => (m.parent ? (m.parent.startsWith("attributes/") ? m.parent : `attributes/${m.parent}`) : "");
export const attributeChoices = (m: AttributeMeta) => (m.valueMetadata ?? []).flatMap((v) => (typeof v.value === "string" ? [{ value: v.value, label: v.displayName ?? readable(v.value) }] : []));
export function showAttribute(m: AttributeMeta, v: Attribute["value"]): string {
  if (v === null) return "Not set";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  const names = new Map(attributeChoices(m).map((c) => [c.value, c.label]));
  return (Array.isArray(v) ? v : [v]).map((x) => names.get(x) ?? x).join(", ");
}
/** The form's answers, only where they differ from Google. `get` returns every value sent for a feature. */
export function attributesFrom(metas: AttributeMeta[], now: Attribute[], get: (name: string) => string[] | null): { before: Attribute[]; after: Attribute[] } {
  const before: Attribute[] = [], after: Attribute[] = [];
  for (const m of metas) {
    const name = attributeName(m), sent = name ? get(name) : null;
    if (!sent) continue;
    const label = m.displayName ?? readable(name.split("/").pop()), filled = sent.map((s) => s.trim()).filter(Boolean), choices = new Set(attributeChoices(m).map((c) => c.value));
    let value: Attribute["value"] = null;
    if (m.valueType === "BOOL") value = filled[0] === "yes" ? true : filled[0] === "no" ? false : null;
    else if (m.valueType === "URL") { if (filled[0]) try { value = cleanWebsite(filled[0]); } catch { throw new Error(`${label}: enter the full link, starting with https://`); } }
    else {
      if (filled.some((v) => !choices.has(v))) throw new Error(`${label}: choose from the list.`);
      value = m.valueType === "REPEATED_ENUM" ? (filled.length ? [...new Set(filled)].sort() : null) : filled[0] ?? null;
    }
    const old = now.find((a) => a.name === name)?.value ?? null;
    if (JSON.stringify(old) === JSON.stringify(value)) continue;
    before.push({ name, label, value: old, show: showAttribute(m, old) }); after.push({ name, label, value, show: showAttribute(m, value) });
  }
  return { before, after };
}
/** The same features as `wanted`, with what Google has for them now. */
export const attributesNow = (now: Attribute[], wanted: Attribute[]): Attribute[] => wanted.map((w) => { const value = now.find((a) => a.name === w.name)?.value ?? null; return { ...w, value, show: JSON.stringify(value) === JSON.stringify(w.value) ? w.show : value === null ? "Not set" : typeof value === "boolean" ? (value ? "Yes" : "No") : [value].flat().join(", ") }; });
const rawAttribute = ({ name, value }: Attribute): RawAttribute => ({ name, ...(Array.isArray(value) ? { repeatedEnumValue: { setValues: value } } : typeof value === "string" && /^https?:/.test(value) ? { uriValues: [{ uri: value }] } : { values: [value] }) });

/** What Google has now, per editable part. Holiday dates already past are left out: they no longer matter and Google drops them. */
export function valuesOf(raw: ProfileRaw, today: string): ProfileValues {
  return {
    website: raw.websiteUri ?? "", description: raw.profile?.description ?? "", services: raw.serviceItems ?? [], hours: raw.regularHours?.periods ?? [],
    categories: { primary: catOf(raw.categories?.primaryCategory), additional: (raw.categories?.additionalCategories ?? []).flatMap((c) => catOf(c) ?? []) },
    phone: { primary: raw.phoneNumbers?.primaryPhone ?? "", additional: raw.phoneNumbers?.additionalPhones ?? [] },
    attributes: (raw.attributes ?? []).flatMap((a) => (a.name ? [{ name: a.name, label: a.name, value: attributeValue(a), show: "" }] : [])),
    opening: raw.openInfo?.openingDate?.year ? isoOf(raw.openInfo.openingDate).replace(/(-00)+$/, "") : "",
    holidays: (raw.specialHours?.specialHourPeriods ?? []).filter((p) => isoOf(p.startDate) >= today),
  };
}

type Span = { open: Time; close: Time; overnight: boolean };
/** "10:00-14:00, 16:00-20:00" → spans. Empty or "closed" = none. Throws in plain words. */
export function parseSpans(text: string): Span[] {
  const s = text.trim().toLowerCase();
  if (!s || s === "closed") return [];
  const mins = (h: string, m: string) => Number(h) * 60 + Number(m), time = (n: number): Time => ({ hours: Math.floor(n / 60), minutes: n % 60 });
  const spans = s.split(",").map((part) => {
    const m = /^(\d{1,2})[:.](\d{2})\s*(?:-|–|to)\s*(\d{1,2})[:.](\d{2})$/.exec(part.trim());
    if (!m) throw new Error(`“${part.trim()}” isn't a time range. Write it like 10:00-19:00.`);
    const from = mins(m[1], m[2]), to = mins(m[3], m[4]);
    if (from >= 1440 || to > 1440 || Number(m[2]) > 59 || Number(m[4]) > 59 || from === to) throw new Error(`“${part.trim()}” isn't a valid time range.`);
    return { from, to };
  }).sort((a, b) => a.from - b.from);
  spans.forEach((x, i) => { if (i && (spans[i - 1].to > x.from || spans[i - 1].to < spans[i - 1].from)) throw new Error("Two time ranges on the same day overlap."); });
  return spans.map((x) => ({ open: time(x.from), close: time(x.to), overnight: x.to < x.from }));
}

/** Hours typed per day → Google's periods. */
export function periodsOf(days: Partial<Record<Day, string>>): Period[] {
  return DAYS.flatMap((d) => { try { return parseSpans(days[d] ?? "").map((s) => ({ openDay: d, openTime: s.open, closeDay: s.overnight ? nextDay(d) : d, closeTime: s.close })); } catch (e) { throw new Error(`${dayName(d)}: ${(e as Error).message}`); } });
}
/** Google's periods → text per day, or null when they can't be shown that way (they are then left alone). */
export function hoursText(periods: Period[]): Record<Day, string> | null {
  const out = Object.fromEntries(DAYS.map((d) => [d, [] as string[]])) as Record<Day, string[]>;
  for (const p of periods) {
    const d = p.openDay as Day, midnight = p.closeDay === nextDay(d) && clock(p.closeTime) === "00:00";
    if (!out[d]) return null;
    const text = `${clock(p.openTime)}-${midnight ? "24:00" : clock(p.closeTime)}`;
    // Open past midnight must close before it opens again; anything longer isn't one day's hours.
    if (p.closeDay !== d && !midnight && !(p.closeDay === nextDay(d) && clock(p.closeTime) < clock(p.openTime))) return null;
    out[d].push(text);
  }
  return Object.fromEntries(DAYS.map((d) => [d, out[d].sort().join(", ")])) as Record<Day, string>;
}

export type HolidayRow = { date: string; hours: string };
/** Dates with their hours ("" = closed all day) → Google's special hours, in date order. */
export function specialsOf(rows: HolidayRow[], today: string): Special[] {
  const seen = new Set<string>();
  return [...rows].filter((r) => r.date).sort((a, b) => a.date.localeCompare(b.date)).flatMap((r) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date) || Number.isNaN(Date.parse(r.date)) || new Date(r.date).toISOString().slice(0, 10) !== r.date) throw new Error("Choose a valid date.");
    if (r.date < today) throw new Error(`${r.date} is in the past.`);
    if (seen.has(r.date)) throw new Error(`${r.date} is listed twice.`);
    seen.add(r.date);
    const spans = parseSpans(r.hours);
    return spans.length ? spans.map((s): Special => ({ startDate: dateOf(r.date), openTime: s.open, endDate: dateOf(s.overnight ? nextDate(r.date) : r.date), closeTime: s.close })) : [{ startDate: dateOf(r.date), closed: true }];
  });
}
export function holidayRows(specials: Special[]): HolidayRow[] {
  const by = new Map<string, string[]>();
  for (const s of specials) { const d = isoOf(s.startDate); by.set(d, [...(by.get(d) ?? []), ...(s.closed ? [] : [`${clock(s.openTime)}-${s.endDate && isoOf(s.endDate) !== d && clock(s.closeTime) === "00:00" ? "24:00" : clock(s.closeTime)}`])]); }
  return [...by].sort(([a], [b]) => a.localeCompare(b)).map(([date, h]) => ({ date, hours: h.sort().join(", ") }));
}
/** Another branch gets these dates too; dates only it has stay. */
export const mergeHolidays = (own: Special[], shared: Special[]) => { const dates = new Set(shared.map((s) => isoOf(s.startDate))); return [...own.filter((s) => !dates.has(isoOf(s.startDate))), ...shared].sort((a, b) => isoOf(a.startDate).localeCompare(isoOf(b.startDate))); };

const readable = (id?: string) => { const t = (id ?? "").split(":").pop()!.replace(/_/g, " ").trim(); return t ? t[0].toUpperCase() + t.slice(1) : "Service"; };
export const serviceTitle = (s: Service) => s.freeFormServiceItem?.label?.displayName ?? readable(s.structuredServiceItem?.serviceTypeId);
/** The services a person typed, one per line ("Name | description"). Google's own suggested ones aren't listed here. */
export const servicesText = (all: Service[]) => all.filter((s) => s.freeFormServiceItem).map((s) => [serviceTitle(s), s.freeFormServiceItem!.label?.description].filter(Boolean).join(" | ")).join("\n");
/** Typed lines → the full list Google needs. Google's own services and saved prices are kept. */
export function servicesOf(text: string, now: Service[], category: string | null): Service[] {
  const key = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim(), custom = now.filter((s) => s.freeFormServiceItem), seen = new Set<string>();
  const cat = custom.find((s) => s.freeFormServiceItem?.category)?.freeFormServiceItem?.category ?? category;
  const typed = text.split("\n").map((l) => l.trim()).filter(Boolean).flatMap((line) => {
    const [n, ...rest] = line.split("|"), name = n.replace(/\s+/g, " ").trim(), description = rest.join("|").trim();
    if (!name) throw new Error("Every service needs a name before the | sign.");
    if (name.length > 140) throw new Error(`“${name.slice(0, 40)}…” is too long. Names can have up to 140 characters.`);
    if (description.length > 250) throw new Error(`The description of “${name}” has ${description.length} characters. The limit is 250.`);
    if (seen.has(key(name))) return [];
    seen.add(key(name));
    const old = custom.find((s) => key(serviceTitle(s)) === key(name));
    if (!old && !cat) throw new Error("Choose a main category on Google first; services belong to it.");
    const { description: _was, ...label } = old?.freeFormServiceItem?.label ?? {};
    void _was;
    return [{ ...old, freeFormServiceItem: { category: old?.freeFormServiceItem?.category ?? cat!, label: { ...label, displayName: name, ...(description ? { description } : {}) } } }];
  });
  const all = [...now.filter((s) => !s.freeFormServiceItem), ...typed];
  if (all.length > MAX_SERVICES) throw new Error(`Up to ${MAX_SERVICES} services. You have ${all.length}.`);
  return all;
}

/** Google rejects links and phone numbers in a description. */
export function cleanDescription(raw: string): string {
  const s = raw.replace(/\r/g, "").trim();
  if (!s) throw new Error("Write a description first.");
  if (s.length > MAX_DESCRIPTION) throw new Error(`The description has ${s.length} characters. Google allows ${MAX_DESCRIPTION}.`);
  if (/https?:\/\/|www\.|\b[\w-]+\.(?:com|in|org|net)\b/i.test(s)) throw new Error("Google doesn't allow links in the description.");
  if (/(?:\+?\d[\s-]?){10,}/.test(s)) throw new Error("Google doesn't allow phone numbers in the description.");
  return s;
}
export function cleanWebsite(raw: string): string {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { throw new Error("Enter the full link, starting with https://"); }
  if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".") || u.username || u.password) throw new Error("Enter the full link, starting with https://");
  return u.toString();
}

export const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const isTracked = (url: string) => { try { return new URL(url).searchParams.has("utm_source"); } catch { return false; } };
/** The same link with tags, so Analytics shows visits from the profile (and which branch) apart from other Google visits. */
export function trackedLink(url: string, branch: string | null): string {
  const u = new URL(cleanWebsite(url));
  for (const [k, v] of Object.entries({ utm_source: "google", utm_medium: "organic", utm_campaign: "business-profile", ...(branch && slug(branch) ? { utm_content: slug(branch) } : {}) })) u.searchParams.set(k, v);
  return u.toString();
}

const stable = (v: unknown): unknown => (Array.isArray(v) ? v.map(stable) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined && x !== 0 && x !== false).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, stable(x)])) : v);
const sorted = (v: ProfileValue) => (Array.isArray(v) ? (v as unknown[]).map((x) => JSON.stringify(stable(x))).sort().join("\n") : typeof v === "string" ? v.trim() : JSON.stringify(v));
/** Same meaning, whatever order Google lists things in and though it leaves zeros out. Past holidays are ignored. */
export function sameValue(edit: ProfileEdit, a: ProfileValue, b: ProfileValue, today: string): boolean {
  if (edit === "attributes") { const key = (v: ProfileValue) => (v as Attribute[]).map((x) => `${x.name}=${JSON.stringify(x.value)}`).sort().join("\n"); return key(a) === key(b); }
  if (edit === "categories") { const key = (v: ProfileValue) => { const c = v as Categories; return [c.primary?.name, ...c.additional.map((x) => x.name).sort()].join("\n"); }; return key(a) === key(b); }
  if (edit === "phone") { const key = (v: ProfileValue) => { const p = v as Phones; return [p.primary, ...p.additional].map((x) => x.replace(/\D/g, "").replace(/^0+/, "").slice(-10)).join("\n"); }; return key(a) === key(b); }
  const live = (v: ProfileValue) => (edit === "holidays" ? (v as Special[]).filter((s) => isoOf(s.startDate) >= today).map((s) => (s.closed ? { startDate: s.startDate, closed: true } : { ...s, endDate: s.endDate ?? s.startDate })) : v);
  return sorted(live(a) as ProfileValue) === sorted(live(b) as ProfileValue);
}

/** What to send Google, and which part of the profile it replaces. */
export function patchOf(edit: ProfileEdit, v: ProfileValue): { mask: string; body: Record<string, unknown> } {
  switch (edit) {
    case "website": return { mask: "websiteUri", body: { websiteUri: v } };
    case "description": return { mask: "profile", body: { profile: { description: v } } };
    case "services": return { mask: "serviceItems", body: { serviceItems: v } };
    case "categories": { const c = v as Categories; return { mask: "categories", body: { categories: { primaryCategory: { name: c.primary?.name }, additionalCategories: c.additional.map((x) => ({ name: x.name })) } } }; }
    case "phone": { const p = v as Phones; return { mask: "phoneNumbers", body: { phoneNumbers: { primaryPhone: p.primary, additionalPhones: p.additional } } }; }
    case "opening": { const [year, month, day] = String(v).split("-").map(Number); return { mask: "openInfo.openingDate", body: v ? { openInfo: { openingDate: { year, month, ...(day ? { day } : {}) } } } : {} }; }
    // Features have their own address at Google. One named in the mask but left out of the list is cleared.
    case "attributes": { const list = v as Attribute[]; return { mask: list.map((a) => a.name).join(","), body: { attributes: list.filter((a) => a.value !== null).map(rawAttribute) } }; }
    case "hours": return { mask: "regularHours", body: { regularHours: { periods: v } } };
    case "holidays": return { mask: "specialHours", body: { specialHours: { specialHourPeriods: v } } };
  }
}

/** A value as short lines a person can compare. */
export function showValue(edit: ProfileEdit, v: ProfileValue): string[] {
  if (edit === "hours") { const t = hoursText(v as Period[]); return t ? DAYS.map((d) => `${dayName(d)}: ${t[d] || "Closed"}`) : ["Unusual hours, shown on Google only"]; }
  if (edit === "holidays") return holidayRows(v as Special[]).map((r) => `${r.date}: ${r.hours || "Closed"}`);
  if (edit === "services") return (v as Service[]).map((s) => { const d = s.freeFormServiceItem?.label?.description ?? s.structuredServiceItem?.description; return `${serviceTitle(s)}${d ? `: ${d}` : ""}`; });
  if (edit === "categories") { const c = v as Categories; return [...(c.primary ? [`Main: ${c.primary.displayName}`] : []), ...c.additional.map((x) => x.displayName)]; }
  if (edit === "phone") { const p = v as Phones; return [p.primary, ...p.additional].filter(Boolean); }
  if (edit === "attributes") return (v as Attribute[]).map((a) => `${a.label}: ${a.show || "Not set"}`);
  return v ? [v as string] : [];
}
