import "server-only";
import { and, desc, eq, isNotNull, lt, ne } from "drizzle-orm";
import { aiComplete, aiJson, brandContext } from "./ai";
import { learnedContext } from "./ai-learning";
import { getLink } from "./client-integrations";
import { today } from "./dates";
import { db, clients, gbpChanges, seoServices, type Client, type GbpChange } from "./db";
import { syncGbpCheck } from "./gbp-check";
import { locationId, placeLabels, placeNames, placesOf } from "./gbp-locations-rules";
import { EDIT_LABEL, MAX_CATEGORIES, UNDO_DAYS, attributesFrom, attributesNow, categoriesOf, cleanDescription, mergeHolidays, patchOf, sameValue, serviceTitle, servicesOf, slug, trackedLink, valuesOf, type Attribute, type Category, type ProfileEdit, type ProfileRaw, type ProfileValue, type Service, type Special } from "./gbp-profile-rules";
import { gbpAttributeList, gbpAttributes, gbpEditable, gbpFindCategories, gbpUpdate, gbpUpdateAttributes } from "./integrations/google-business";
import { keywordNotes, type Keywords } from "./gbp-keywords";

/** Editing a Google Business Profile: every edit is a draft first. Google checks it, then it is sent, only when a person approves. */

export const plainError = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^\[[\w-]+\]\s*(\d+:\s*)?/, "").slice(0, 300);

/** Linked branches with the short id used in addresses, main first. */
export async function profilePlaces(clientId: string) {
  const places = placesOf((await getLink(clientId, "gbp"))?.config), labels = placeLabels(places), names = placeNames(places);
  return places.map((p) => ({ ...p, id: locationId(p.location), label: labels.get(p.location)!, short: places.length > 1 ? names.get(p.location) || p.title : p.title }));
}
export type ProfilePlace = Awaited<ReturnType<typeof profilePlaces>>[number];
export async function placeOf(clientId: string, id: string) {
  const all = await profilePlaces(clientId), place = all.find((p) => p.id === id);
  if (!place) throw new Error("That location isn't linked to this client any more.");
  return { place, all };
}

async function saveDraft(clientId: string, location: string, edit: ProfileEdit, before: ProfileValue, after: ProfileValue, source: string) {
  await db.transaction(async (tx) => {
    await tx.delete(gbpChanges).where(and(eq(gbpChanges.clientId, clientId), eq(gbpChanges.location, location), eq(gbpChanges.edit, edit), eq(gbpChanges.status, "draft")));
    await tx.insert(gbpChanges).values({ clientId, location, edit, before, after, source });
  });
}

/** Saves an edit as a draft, next to what Google has now. A newer draft of the same part replaces the older one. */
export async function draftProfileChange(c: Client, id: string, edit: ProfileEdit, make: (raw: ProfileRaw) => ProfileValue | Promise<ProfileValue>, source = "person") {
  await placeOf(c.id, id);
  const raw = await gbpEditable(id), before = valuesOf(raw, today())[edit], after = await make(raw);
  if (sameValue(edit, before, after, today())) throw new Error("Google already has this. Nothing to change.");
  await saveDraft(c.id, id, edit, before, after, source);
}

/** Features ("Wheelchair accessible", an Instagram link): only the ones that differ from Google become the draft. */
export async function draftAttributes(c: Client, id: string, get: (name: string) => string[] | null) {
  await placeOf(c.id, id);
  const [metas, raw] = await Promise.all([gbpAttributeList(id), gbpAttributes(id)]), d = attributesFrom(metas, valuesOf({ attributes: raw }, today()).attributes, get);
  if (!d.after.length) throw new Error("Google already has this. Nothing to change.");
  await saveDraft(c.id, id, "attributes", d.before, d.after, "person");
}
/** What Google has now for one part; for features, only the ones in this change. */
async function valueNow(location: string, edit: ProfileEdit, like: ProfileValue | null): Promise<ProfileValue> {
  if (edit === "attributes") return attributesNow(valuesOf({ attributes: await gbpAttributes(location) }, today()).attributes, (like ?? []) as Attribute[]);
  return valuesOf(await gbpEditable(location), today())[edit];
}

/** The same holiday dates for every branch: each keeps the other dates it already has. */
export async function draftHolidaysEverywhere(c: Client, specials: Special[]) {
  let drafted = 0; const failed: string[] = [];
  for (const p of await profilePlaces(c.id)) {
    try {
      const before = valuesOf(await gbpEditable(p.id), today()).holidays, after = mergeHolidays(before, specials);
      if (!sameValue("holidays", before, after, today())) { await saveDraft(c.id, p.id, "holidays", before, after, "person"); drafted++; }
    } catch (e) { failed.push(`${p.short}: ${plainError(e)}`); }
  }
  return { drafted, failed };
}

/** The website link with tracking tags, named after the branch when there are several. `page` points the profile to another page as well. */
export async function draftTracking(c: Client, id: string, page?: string) {
  const { place, all } = await placeOf(c.id, id);
  await draftProfileChange(c, id, "website", (raw) => {
    const url = page ?? raw.websiteUri;
    if (!url) throw new Error("This profile has no website link yet. Add one first.");
    return trackedLink(url, all.length > 1 ? place.short : null);
  }, "hub");
}

/** Drafts waiting for approval and what was sent in the last 30 days, for branches still linked. */
export async function profileChanges(clientId: string) {
  const [rows, places] = await Promise.all([db.select().from(gbpChanges).where(eq(gbpChanges.clientId, clientId)).orderBy(desc(gbpChanges.createdAt)).limit(200), profilePlaces(clientId)]);
  const named = rows.flatMap((r) => { const p = places.find((x) => x.id === r.location); return p ? [{ ...r, label: places.length > 1 ? p.label : null }] : []; }), cutoff = Date.now() - UNDO_DAYS * 86400000;
  return { waiting: named.filter((r) => r.status === "draft"), sent: named.filter((r) => r.status !== "draft" && (r.appliedAt?.getTime() ?? 0) >= cutoff).sort((a, b) => b.appliedAt!.getTime() - a.appliedAt!.getTime()) };
}

async function changeOf(changeId: string, status: GbpChange["status"]) {
  const row = await db.query.gbpChanges.findFirst({ where: and(eq(gbpChanges.id, changeId), eq(gbpChanges.status, status)) });
  if (!row) throw new Error(status === "draft" ? "This draft is no longer waiting." : "This change can't be undone any more.");
  const c = await db.query.clients.findFirst({ where: eq(clients.id, row.clientId) });
  if (!c) throw new Error("Client not found.");
  return { row, c, place: (await placeOf(c.id, row.location)).place };
}
/** Google says whether it would accept the edit before anything is sent. */
async function send(location: string, edit: ProfileEdit, value: ProfileValue) {
  const p = patchOf(edit, value);
  if (edit === "attributes") { await gbpUpdateAttributes(location, p); return; }
  await gbpUpdate(location, p, true);
  await gbpUpdate(location, p);
}

export async function approveProfileChange(changeId: string, by: string) {
  const { row, c, place } = await changeOf(changeId, "draft"), now = await valueNow(row.location, row.edit, row.after);
  // Someone edited the profile on Google in between: approving would silently overwrite that.
  if (!sameValue(row.edit, now, row.before ?? (Array.isArray(now) ? [] : ""), today())) {
    await db.update(gbpChanges).set({ before: now }).where(eq(gbpChanges.id, row.id));
    throw new Error(`${EDIT_LABEL[row.edit]} changed on Google since this was drafted. Check the new comparison, then approve again.`);
  }
  // Holiday dates that passed while the draft waited are left out: Google refuses them.
  const value = row.edit === "holidays" ? valuesOf({ specialHours: { specialHourPeriods: row.after as Special[] } }, today()).holidays : row.after!;
  try { await send(row.location, row.edit, value); }
  catch (e) { await db.update(gbpChanges).set({ error: plainError(e) }).where(eq(gbpChanges.id, row.id)); throw new Error(`Google refused it: ${plainError(e)}`); }
  await db.update(gbpChanges).set({ status: "live", before: now, after: value, error: null, approvedBy: by, appliedAt: new Date() }).where(eq(gbpChanges.id, row.id));
  await syncGbpCheck(c.id, place, new Date(), [row.edit]).catch(() => undefined);
  return EDIT_LABEL[row.edit];
}

export async function undoProfileChange(changeId: string) {
  const { row, c, place } = await changeOf(changeId, "live");
  if (row.before === null) throw new Error(`The old value is kept for ${UNDO_DAYS} days only.`);
  const now = await valueNow(row.location, row.edit, row.after);
  if (!sameValue(row.edit, now, row.after!, today()) && !sameValue(row.edit, now, row.before, today())) throw new Error(`${EDIT_LABEL[row.edit]} changed on Google after this. Undoing would remove the newer edit.`);
  await send(row.location, row.edit, row.edit === "holidays" ? valuesOf({ specialHours: { specialHourPeriods: row.before as Special[] } }, today()).holidays : row.before);
  await db.update(gbpChanges).set({ status: "undone" }).where(eq(gbpChanges.id, row.id));
  await syncGbpCheck(c.id, place, new Date(), [row.edit]).catch(() => undefined);
  return EDIT_LABEL[row.edit];
}

export const discardProfileChange = (changeId: string) => db.delete(gbpChanges).where(and(eq(gbpChanges.id, changeId), eq(gbpChanges.status, "draft")));

/** Google's values may be kept 30 days: old drafts go, and sent changes lose the value they replaced. */
export async function tidyProfileChanges() {
  const cutoff = new Date(Date.now() - UNDO_DAYS * 86400000);
  await db.delete(gbpChanges).where(and(eq(gbpChanges.status, "draft"), lt(gbpChanges.createdAt, cutoff)));
  await db.update(gbpChanges).set({ before: null }).where(and(ne(gbpChanges.status, "draft"), lt(gbpChanges.appliedAt, cutoff), isNotNull(gbpChanges.before)));
}

export const FACTS = "Use ONLY the supplied facts. Never invent prices, offers, awards, years in business, brands, certifications or guarantees. No links, phone numbers, e-mail addresses, emoji, capitals for emphasis or superlatives such as best, leading or No. 1. Plain text only.";
/** AI writes from what the profile and the client's saved details say. Saved as a draft like any other edit. */
export async function writeWithAi(c: Client, id: string, edit: "description" | "services", notes: string, plan?: Keywords) {
  const { place } = await placeOf(c.id, id), saved = await db.select({ name: seoServices.name }).from(seoServices).where(eq(seoServices.clientId, c.id));
  // Loaded here because local-growth reads the linked places from this file.
  const learned = await learnedContext(c.id, "gmb_post"), praise = await import("./local-growth").then((m) => m.customerNotes(c.id));
  await draftProfileChange(c, id, edit, async (raw) => {
    const facts = `${brandContext(c)}\nBranch: ${place.title}, ${place.address}\nMain category: ${raw.categories?.primaryCategory?.displayName ?? "not set"}\nServices on the profile: ${(raw.serviceItems ?? []).map(serviceTitle).join(", ") || "none"}\nServices saved in the Hub: ${saved.map((s) => s.name).join(", ") || "none"}\nNotes from the team: ${notes || "none"}${plan ? keywordNotes(plan) : ""}${praise}${learned}`;
    if (edit === "description") {
      let why = "";
      for (let i = 0; i < 2; i++) {
        const text = await aiComplete(`Write the description of one Google Business Profile. ${FACTS} 450 to 700 characters, one or two short paragraphs. Say first what the branch does and where, then who it is for and how it works. Return only the description.`, `${facts}${why}`, { maxTokens: 800, timeoutMs: 120000, feature: "website_copy" });
        try { return cleanDescription(text); } catch (e) { why = `\nThe last try was refused: ${(e as Error).message}`; }
      }
      throw new Error("AI didn't write a description Google accepts. Try again, or write it yourself.");
    }
    const now: Service[] = raw.serviceItems ?? [], have = new Set(now.map((s) => slug(serviceTitle(s)))), custom = now.filter((s) => s.freeFormServiceItem);
    // Only services the client is known to offer; ones that already have a description keep it.
    const names = [...custom.filter((s) => !s.freeFormServiceItem!.label?.description).map(serviceTitle), ...saved.map((s) => s.name).filter((n) => !have.has(slug(n)))].slice(0, 30);
    if (!names.length) throw new Error("Every known service already has a description. Type new services below, one per line.");
    const out = await aiComplete(`Write one line per service for a Google Business Profile, in the form "Name | description". ${FACTS} Use exactly the names given, in that order. Each description is 80 to 220 characters: what is included and who it is for. Return only the lines.`, `${facts}\n\nServices to describe:\n${names.join("\n")}`, { maxTokens: 3000, timeoutMs: 120000, feature: "website_copy" });
    const wanted = new Map(names.map((n) => [slug(n), n]));
    const lines = out.split("\n").map((l) => l.replace(/^[\s\-*\d.]+/, "")).flatMap((l) => { const [n, ...d] = l.split("|"), name = wanted.get(slug(n)); return name && d.length ? [`${name} | ${d.join("|").trim().slice(0, 250)}`] : []; });
    if (!lines.length) throw new Error("AI returned no usable services. Try again.");
    const kept = custom.filter((s) => !lines.some((l) => slug(l.split("|")[0]) === slug(serviceTitle(s)))).map((s) => [serviceTitle(s), s.freeFormServiceItem!.label?.description].filter(Boolean).join(" | "));
    return servicesOf([...kept, ...lines].join("\n"), now, raw.categories?.primaryCategory?.name ?? null);
  }, "ai");
}

/** Categories chosen by AI from Google's own list, for what the client is known to offer. The main one stays unless there is none. */
export async function suggestCategories(c: Client, id: string, plan?: Keywords) {
  await placeOf(c.id, id);
  const raw = await gbpEditable(id), now = valuesOf(raw, today()).categories, saved = await db.select({ name: seoServices.name }).from(seoServices).where(eq(seoServices.clientId, c.id));
  const facts = `${brandContext(c)}\nCategories now: ${[now.primary, ...now.additional].map((x) => x?.displayName).filter(Boolean).join(", ") || "none"}\nServices: ${[...saved.map((s) => s.name), ...(raw.serviceItems ?? []).map(serviceTitle)].slice(0, 40).join(", ") || "none"}${plan ? keywordNotes(plan) : ""}`;
  const ask = await aiJson<{ words?: unknown }>('Google Business Profile has a fixed list of about 4,000 categories, such as "Computer repair service" or "Packaging company". Give up to 8 short search terms (one or two words) that would find the categories that name what this business IS. Return {"words":["..."]}.', facts, 400, { feature: "website_copy", timeoutMs: 60000 });
  const terms = (Array.isArray(ask.words) ? ask.words : []).map((w) => String(w).slice(0, 40)).filter(Boolean).slice(0, 8);
  const found = new Map<string, Category>();
  for (const list of await Promise.all(terms.map((t) => gbpFindCategories(t, raw.storefrontAddress?.regionCode).catch(() => [])))) for (const x of list) found.set(x.name, x);
  const own = [now.primary, ...now.additional].flatMap((x) => x ?? []);
  for (const x of own) found.delete(x.name);
  if (!found.size) throw new Error("No other category on Google's list matches this business.");
  const list = [...found.values()].slice(0, 120);
  const pick = await aiJson<{ primary?: unknown; additional?: unknown }>('Choose Google Business Profile categories from the numbered list only. Choose the fewest that together describe what this business truly is. Leave out anything it only uses, sells to, or merely resembles; an unfitting category can get a profile suspended. An empty list is a good answer. Return {"primary": <number or null>, "additional": [<numbers, at most 5>]}. "primary" only matters when there is no main category yet.', `${facts}\n\nList:\n${list.map((x, i) => `${i + 1}. ${x.displayName}`).join("\n")}`, 300, { feature: "website_copy", timeoutMs: 60000 });
  const at = (n: unknown) => list[Number(n) - 1], primary = now.primary ?? at(pick.primary) ?? null, more = (Array.isArray(pick.additional) ? pick.additional : []).flatMap((n) => at(n) ?? []).slice(0, 5);
  if (!primary || (!more.length && now.primary)) throw new Error("No other category fits this business.");
  await draftProfileChange(c, id, "categories", () => categoriesOf(primary.name, [...now.additional, ...more].map((x) => x.name).slice(0, MAX_CATEGORIES - 1), [...own, ...list]), "ai");
}
