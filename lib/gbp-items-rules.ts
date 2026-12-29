/*
 * Posts, photos, products and keywords for a Google Business Profile: what Google accepts, and what is still missing.
 * Pure: no server imports, so scripts/test-gbp-items.mjs can load it.
 */
import { cleanWebsite, serviceTitle, trackedLink, type ProfileValues } from "./gbp-profile-rules";

// ── Posts ────────────────────────────────────────────────────────────────────
export const BUTTONS = { "": "No button", LEARN_MORE: "Learn more", CALL: "Call now", BOOK: "Book", ORDER: "Order online", SHOP: "Shop", SIGN_UP: "Sign up" } as const;
export type Button = keyof typeof BUTTONS;
export const TOPICS = { STANDARD: "Update", OFFER: "Offer", EVENT: "Event" } as const;
export type Topic = keyof typeof TOPICS;
export type PostData = { text: string; topic: Topic; button: Button; url: string; title?: string; start?: string; end?: string; coupon?: string; terms?: string };
export type PhotoData = { category: PhotoCategory };
export type ItemData = PostData | PhotoData;
export const MAX_POST = 1500;

const realDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;
/** Checks a post the way Google does, in plain words. */
export function cleanPost(raw: Partial<Record<keyof PostData, string>>, today: string): PostData {
  const f = (k: keyof PostData) => (raw[k] ?? "").replace(/\r/g, "").trim(), text = f("text"), topic = (f("topic") || "STANDARD") as Topic, button = f("button") as Button;
  if (!(topic in TOPICS)) throw new Error("Choose what kind of post this is.");
  if (!(button in BUTTONS)) throw new Error("Choose a button from the list.");
  if (text.length < 20) throw new Error("Write at least a sentence.");
  if (text.length > MAX_POST) throw new Error(`The post has ${text.length} characters. Google allows ${MAX_POST}.`);
  if (/(?:\+?\d[\s-]?){10,}/.test(text)) throw new Error("Google rejects posts with a phone number in the text. Use the Call now button.");
  if (/\[ADD\b|\[[A-Z][A-Z ]+\]/.test(text)) throw new Error("Fill in or remove the parts in [brackets] first.");
  const needsLink = button !== "" && button !== "CALL";
  if (needsLink && !f("url")) throw new Error(`The “${BUTTONS[button]}” button needs a link.`);
  const base: PostData = { text, topic, button: topic === "OFFER" ? "" : button, url: needsLink || (topic === "OFFER" && f("url")) ? cleanWebsite(f("url")) : "" };
  if (topic === "STANDARD") return base;
  const title = f("title"), start = f("start"), end = f("end") || start;
  if (!title || title.length > 58) throw new Error("Offers and events need a title of up to 58 characters.");
  if (!realDay(start) || !realDay(end) || end < start) throw new Error("Choose a start date and an end date after it.");
  if (end < today) throw new Error("The end date has passed.");
  return { ...base, title, start, end, ...(topic === "OFFER" ? { coupon: f("coupon").slice(0, 58), terms: f("terms").slice(0, 1000) } : {}) };
}
const gdate = (d: string) => { const [year, month, day] = d.split("-").map(Number); return { year, month, day }; };
/** The post as Google wants it. Links carry tags, so Analytics shows what posts bring. */
export function postBody(p: PostData, branch: string | null, imageUrl: string | null): Record<string, unknown> {
  const link = p.url ? postLink(p.url, branch) : undefined;
  return {
    languageCode: /[\u0900-\u097F]/.test(p.text) ? "hi" : "en", summary: p.text, topicType: p.topic,
    ...(p.button ? { callToAction: { actionType: p.button, ...(link ? { url: link } : {}) } } : {}),
    ...(p.topic !== "STANDARD" ? { event: { title: p.title, schedule: { startDate: gdate(p.start!), startTime: { hours: 0, minutes: 0 }, endDate: gdate(p.end!), endTime: { hours: 23, minutes: 59 } } } } : {}),
    ...(p.topic === "OFFER" ? { offer: { ...(p.coupon ? { couponCode: p.coupon } : {}), ...(link ? { redeemOnlineUrl: link } : {}), ...(p.terms ? { termsConditions: p.terms } : {}) } } : {}),
    ...(imageUrl ? { media: [{ mediaFormat: "PHOTO", sourceUrl: imageUrl }] } : {}),
  };
}
export function postLink(url: string, branch: string | null) { const u = new URL(trackedLink(url, branch)); u.searchParams.set("utm_campaign", "business-profile-post"); return u.toString(); }
/** "2027-01-05T10:30" typed in India → the moment. Empty = as soon as it is approved. */
export function whenOf(raw: string, now = new Date()): Date | null {
  if (!raw.trim()) return null;
  const d = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw.trim()) ? new Date(`${raw.trim()}:00+05:30`) : new Date(NaN);
  if (Number.isNaN(d.getTime())) throw new Error("Choose a valid date and time.");
  if (d.getTime() < now.getTime() - 60000) throw new Error("That time has passed. Leave it empty to post after approval.");
  if (d.getTime() > now.getTime() + 180 * 86400000) throw new Error("Choose a time within the next six months.");
  return d;
}
/** One post a week at 10:30 India time, starting tomorrow or a week after the last one planned. */
export function weeklySlots(n: number, last: Date | null, now = new Date()): Date[] {
  const day = 86400000, from = Math.max(now.getTime() + day, last ? last.getTime() + 7 * day : 0), ist = new Date(from + 19800000).toISOString().slice(0, 10), first = Date.parse(`${ist}T10:30:00+05:30`);
  return Array.from({ length: n }, (_, i) => new Date(first + i * 7 * day));
}

// ── Photos ───────────────────────────────────────────────────────────────────
export const PHOTO_CATEGORIES = { EXTERIOR: "Outside", INTERIOR: "Inside", AT_WORK: "At work", TEAMS: "Team", PRODUCT: "Product", ADDITIONAL: "Other", COVER: "Cover photo", PROFILE: "Logo" } as const;
export type PhotoCategory = keyof typeof PHOTO_CATEGORIES;
export const MAX_PHOTO = 5 * 1024 * 1024;
/** Width and height from a JPEG or PNG's own header. */
export function imageSize(b: Uint8Array): { w: number; h: number } | null {
  const u16 = (i: number) => (b[i] << 8) | b[i + 1];
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50) return { w: u16(16) * 65536 + u16(18), h: u16(20) * 65536 + u16(22) };
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: u16(i + 7), h: u16(i + 5) };
    i += 2 + u16(i + 2);
  }
  return null;
}
export function checkPhoto(bytes: Uint8Array) {
  const s = imageSize(bytes);
  if (!s) throw new Error("Only JPG and PNG photos work on Google.");
  if (bytes.length > MAX_PHOTO) throw new Error("The photo is larger than 5 MB. Use a smaller file.");
  if (bytes.length < 10240 || Math.min(s.w, s.h) < 250) throw new Error("The photo is too small. Google needs at least 250 × 250 pixels and 10 KB; 1200 × 900 looks good.");
}
export type PhotoNeed = { category: PhotoCategory; have: number; want: number; tip: string };
const WANT: Omit<PhotoNeed, "have">[] = [
  { category: "PROFILE", want: 1, tip: "Your logo, square" }, { category: "COVER", want: 1, tip: "The one photo that shows best what you do, wide" },
  { category: "EXTERIOR", want: 3, tip: "The front from the street, by day, with the sign visible" }, { category: "INTERIOR", want: 3, tip: "The counter, waiting area or workspace" },
  { category: "AT_WORK", want: 3, tip: "Staff doing the job customers pay for" }, { category: "PRODUCT", want: 3, tip: "Your main products, one per photo" }, { category: "TEAMS", want: 2, tip: "The people customers will meet" },
];
/** Which photos are still missing, and whether anything new was added in the last month. */
export function photoPlan(items: { category?: string; at?: string }[], now = new Date()): { needs: PhotoNeed[]; newest: string | null; stale: boolean } {
  const newest = items.map((i) => i.at ?? "").sort().at(-1) || null, n = (c: string) => items.filter((i) => i.category === c || (c === "PROFILE" && i.category === "LOGO")).length;
  return { needs: WANT.map((w) => ({ ...w, have: n(w.category) })).filter((w) => w.have < w.want), newest, stale: !newest || now.getTime() - Date.parse(newest) > 30 * 86400000 };
}

// ── Products ─────────────────────────────────────────────────────────────────
export type ProductInput = { name: string; category: string; price: string; description: string; link: string };
/** Google's product form: a name of 58 characters and a description of 1,000. */
export function cleanProduct(raw: Partial<ProductInput>): ProductInput {
  const f = (k: keyof ProductInput) => (raw[k] ?? "").replace(/\r/g, "").trim(), name = f("name"), description = f("description");
  if (!name || name.length > 58) throw new Error(name ? `“${name.slice(0, 40)}…” is too long. Product names can have 58 characters.` : "Every product needs a name.");
  if (description.length > 1000) throw new Error(`The description has ${description.length} characters. Google allows 1,000.`);
  return { name, category: f("category").slice(0, 58), price: f("price").slice(0, 40), description, link: f("link") ? cleanWebsite(f("link")) : "" };
}

// ── Keywords ─────────────────────────────────────────────────────────────────
const SMALL = new Set("a an and at by for from i in is me my near nearby nearest of on or the to with your".split(" "));
const stem = (w: string) => (w.length > 3 && w.endsWith("ies") ? `${w.slice(0, -3)}y` : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);
export const words = (s: string) => [...new Set((s.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).filter((w) => !SMALL.has(w)).map(stem))];
export type KeywordRow = { keyword: string; searches: number | null; priority?: string | null; page?: string | null };
export type PlannedKeyword = KeywordRow & { usedIn: string[] };
const RANK: Record<string, number> = { high: 0, medium: 1, low: 2 };
/** The keywords worth using, best first. "paper water bottles" and "water in paper bottle" are one search, so only the best is kept. */
export function keywordPlan(rows: KeywordRow[], places: { label: string; texts: string[] }[], max = 15): PlannedKeyword[] {
  const seen = new Set<string>(), text = places.map((p) => ({ label: p.label, sets: p.texts.map((t) => new Set(words(t))) }));
  return [...rows].sort((a, b) => (RANK[a.priority ?? ""] ?? 1) - (RANK[b.priority ?? ""] ?? 1) || (b.searches ?? 0) - (a.searches ?? 0)).filter((r) => { const k = words(r.keyword).sort().join(" "); return k && !seen.has(k) && !!seen.add(k); }).slice(0, max)
    .map((r) => { const w = words(r.keyword); return { ...r, usedIn: text.filter((p) => p.sets.some((s) => w.every((x) => s.has(x)))).map((p) => p.label) }; });
}
/** Where a profile's words are, for keywordPlan. */
export const profileTexts = (v: Pick<ProfileValues, "categories" | "services" | "description">) => [
  { label: "Categories", texts: [v.categories.primary, ...v.categories.additional].flatMap((c) => c?.displayName ?? []) },
  { label: "Services", texts: v.services.map((s) => `${serviceTitle(s)} ${s.freeFormServiceItem?.label?.description ?? s.structuredServiceItem?.description ?? ""}`) },
  { label: "Description", texts: v.description ? v.description.split(/(?<=[.!?])\s+/) : [] },
];

// ── How complete the profile is ──────────────────────────────────────────────
export type CheckItem = { key: string; label: string; todo: string; part: "profile" | "photos" | "posts" | "products"; edit?: string; done: boolean };
export type ProfileState = {
  values: ProfileValues; tracked: boolean; keywords: PlannedKeyword[];
  /** Null = could not be read, so nothing is said about it. */
  attributes: { name: string; value: unknown }[] | null; photos: { needs: PhotoNeed[]; stale: boolean } | null; lastPost: Date | null | undefined; products: { listed: number; prepared: number };
};
/** Everything a full profile has, most useful for ranking first. */
export function checklist(s: ProfileState, now = new Date()): CheckItem[] {
  const v = s.values, out: CheckItem[] = [], add = (key: string, label: string, done: boolean, todo: string, part: CheckItem["part"] = "profile", edit?: string) => out.push({ key, label, done, todo, part, edit });
  const social = (s.attributes ?? []).filter((a) => /url_(facebook|instagram|youtube|linkedin|twitter|tiktok|pinterest)/.test(a.name)), used = s.keywords.filter((k) => k.usedIn.length).length;
  const described = v.services.filter((x) => x.freeFormServiceItem?.label?.description || x.structuredServiceItem?.description).length;
  add("categories", "Main and extra categories", !!v.categories.primary && v.categories.additional.length > 0, v.categories.primary ? "Add the other things this business really is." : "Choose a main category. It matters most for ranking.", "profile", "categories");
  add("services", "Services with descriptions", v.services.length >= 5 && described >= v.services.length * 0.8, v.services.length < 5 ? "List every service customers search for." : `${v.services.length - described} services have no description.`, "profile", "services");
  add("description", "Full description", v.description.length >= 400, v.description ? `Only ${v.description.length} of 750 characters are used.` : "Say what you do, where and for whom.", "profile", "description");
  if (s.keywords.length) add("keywords", "Keywords used", used >= s.keywords.length * 0.6, `${used} of your ${s.keywords.length} best keywords appear on the profile.`, "profile", "keywords");
  add("hours", "Opening hours", v.hours.length > 0, "Add them. Google shows open businesses first.", "profile", "hours");
  add("phone", "Phone number", !!v.phone.primary, "Add it so people can tap Call.", "profile", "phone");
  add("website", "Website link with tracking", !!v.website && s.tracked, v.website ? "Add tracking, so Analytics shows these visits." : "Add the page about this business.", "profile", "website");
  if (s.attributes) { add("attributes", "Features", s.attributes.length - social.length >= 3, "Tick what is true, such as payment types and accessibility.", "profile", "attributes"); add("social", "Social media links", social.length > 0, "Add Facebook, Instagram and other pages.", "profile", "attributes"); }
  add("opening", "Opening date", !!v.opening, "Google can show how many years you have been in business.", "profile", "opening");
  if (s.photos) add("photos", "Photos", !s.photos.needs.length && !s.photos.stale, s.photos.needs.length ? `Still missing: ${s.photos.needs.slice(0, 3).map((n) => PHOTO_CATEGORIES[n.category].toLowerCase()).join(", ")}.` : "Nothing new for a month. Add one.", "photos");
  if (s.lastPost !== undefined) add("posts", "A post in the last 2 weeks", !!s.lastPost && now.getTime() - s.lastPost.getTime() < 14 * 86400000, "Post every week.", "posts");
  add("products", "Products", s.products.listed > 0, s.products.prepared ? `${s.products.prepared} ready to add on Google.` : "Prepare your main products.", "products");
  return out;
}

// ── Other listing sites ──────────────────────────────────────────────────────
export const LISTING_SITES = [
  { id: "bing", name: "Bing Places", add: "https://www.bingplaces.com/" }, { id: "apple", name: "Apple Business Connect", add: "https://businessconnect.apple.com/" }, { id: "facebook", name: "Facebook", add: "https://www.facebook.com/pages/create" },
  { id: "justdial", name: "Justdial", add: "https://www.justdial.com/Free-Listing" }, { id: "indiamart", name: "IndiaMART", add: "https://seller.indiamart.com/" }, { id: "sulekha", name: "Sulekha", add: "https://www.sulekha.com/" }, { id: "tradeindia", name: "TradeIndia", add: "https://www.tradeindia.com/" },
] as const;
export type ListingResult = "same" | "differs" | "unread";
export type Listing = { url: string; skip?: boolean; result?: ListingResult; at?: string };
/** Whether a listing page shows this branch's own number. A page without any number says nothing. */
export function listingResult(html: string, phone: string): ListingResult {
  const plain = html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " "), own = phone.replace(/\D/g, "").slice(-10), squeezed = plain.replace(/&nbsp;|&#160;|[\s().–-]/g, "");
  if (own.length < 8) return "unread";
  if (squeezed.includes(own)) return "same";
  return /(?:tel:|\+91)0?\d{10}/.test(squeezed) ? "differs" : "unread";
}

/** Every kind of photo to choose from, the ones still missing first. Without an answer from Google (`null`) nothing is called missing. */
export function photoKinds(plan: ReturnType<typeof photoPlan> | null) {
  const need = new Map(plan?.needs.map((n) => [n.category as string, n]));
  return Object.entries(PHOTO_CATEGORIES).map(([key, label]) => { const n = need.get(key), want = plan && key !== "ADDITIONAL" ? n?.want ?? 1 : 0; return { key, label, tip: n?.tip, have: n?.have ?? want, want }; })
    .sort((a, b) => Number(b.have < b.want) - Number(a.have < a.want) || Number(b.want > 0) - Number(a.want > 0));
}
