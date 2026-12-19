"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, clients } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { parseKeywords, parseGroupedKeywords, cleanGroup, cleanGroupOrder, renameInOrder } from "@/lib/rank-math";
import { setMainKeywords } from "@/lib/target-keywords";
import { addKeywords, removeKeyword, removeKeywords, syncRanks, setKeywordGroup, setKeywordTarget, renameKeywordGroup, MAX_KEYWORDS } from "@/lib/rank-tracker";
import { refreshVolumes, postSerpChecks, collectSerpResults, setSerpTracking, setSerpLocation } from "@/lib/keyword-data";
import { cleanSerpLocation } from "@/lib/keyword-data-math";

const field = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const text = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.").slice(0, 300);
/** Back to the Rankings view the form came from (Current, Daily history or Compare dates). */
function keepView(q: URLSearchParams, fd: FormData) {
  const mode = field(fd, "mode"), date = (k: string) => /^\d{4}-\d{2}-\d{2}$/.test(field(fd, k));
  if (mode !== "history" && mode !== "compare") return;
  q.set("view", mode);
  if (["live", "gsc"].includes(field(fd, "src"))) q.set("src", field(fd, "src"));
  if (mode === "history" && ["7", "14", "30"].includes(field(fd, "days"))) q.set("days", field(fd, "days"));
  if (mode === "compare" && date("from") && date("to")) { q.set("from", field(fd, "from")); q.set("to", field(fd, "to")); }
}
function done(clientId: string, msg: { ok?: string; error?: string }, group?: string | null, layout?: string | null, fd?: FormData): never {
  const q = new URLSearchParams({ client: clientId });
  if (group) q.set("group", group);
  if (layout === "list") q.set("layout", "list");
  if (fd) keepView(q, fd);
  if (msg.ok) q.set("ok", msg.ok);
  if (msg.error) q.set("error", msg.error);
  revalidatePath("/seo/rankings");
  redirect(`/seo/rankings?${q}`);
}
async function client(fd: FormData) {
  const c = await db.query.clients.findFirst({ where: eq(clients.id, z.uuid().parse(field(fd, "clientId"))) });
  if (!c) throw new Error("Client not found.");
  return c;
}

export async function trackKeywords(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  let msg: { ok?: string; error?: string };
  try {
    const group = cleanGroup(field(fd, "group"));
    const list = [...parseGroupedKeywords(field(fd, "keywords"), group), ...parseKeywords(fd.getAll("keyword").map(String).join("\n")).map((keyword) => ({ keyword, group }))];
    if (!list.length) throw new Error("Type at least one keyword.");
    const r = await addKeywords(c, list, field(fd, "main") === "1");
    // Search volumes for the new keywords; free, and the daily sync retries anything missed.
    if (r.added) await refreshVolumes(c, list.map((k) => k.keyword)).catch(() => null);
    const moved = r.moved ? ` ${r.moved} already tracked, moved to ${r.moved === 1 ? "its" : "their"} group.` : "";
    msg = r.added
      ? { ok: `Tracking ${r.added} new keyword${r.added === 1 ? "" : "s"}${!c.gscSiteUrl ? " · connect Search Console to see positions" : r.syncError ? "" : " · last 90 days loaded from Search Console"}.${moved}${r.skipped ? ` ${r.skipped} already tracked or over the ${MAX_KEYWORDS} limit.` : ""}${r.syncError ? ` Positions couldn't be loaded yet (${r.syncError}); they fill in after the next sync.` : ""}` }
      : r.moved ? { ok: moved.trim() }
      : { error: `Nothing added: already tracked or over the ${MAX_KEYWORDS}-keyword limit.` };
  } catch (e) { msg = { error: text(e) }; }
  done(c.id, msg);
}

export async function untrackKeyword(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  await removeKeyword(c.id, z.uuid().parse(field(fd, "id")));
  done(c.id, { ok: "Keyword removed." });
}

/** Moves the ticked keywords into a group; a blank name takes them out of their group. */
export async function moveKeywords(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  const ids = fd.getAll("id").map((v) => z.uuid().parse(String(v)));
  const group = cleanGroup(field(fd, "group"));
  if (!ids.length) done(c.id, { error: "Tick at least one keyword to move." }, field(fd, "view"), field(fd, "layout"), fd);
  const n = await setKeywordGroup(c.id, ids, group);
  done(c.id, { ok: `${n} keyword${n === 1 ? "" : "s"} ${group ? `moved to “${group}”` : "taken out of their group"}.` }, field(fd, "view"), field(fd, "layout"), fd);
}

/** Sets (or clears) the target page of the ticked keywords. A path is made a full address on the client's website. */
export async function setTargetTicked(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  const ids = fd.getAll("id").map((v) => z.uuid().parse(String(v)));
  if (!ids.length) done(c.id, { error: "Tick at least one keyword first." }, field(fd, "view"), field(fd, "layout"), fd);
  const raw = field(fd, "target");
  let url: string | null = null;
  if (raw) {
    try {
      const u = new URL(raw, c.website || undefined);
      if (c.website && u.host.replace(/^www\./, "") !== new URL(c.website).host.replace(/^www\./, "")) throw new Error();
      url = u.toString();
    } catch { done(c.id, { error: `“${raw.slice(0, 80)}” isn't a page on ${c.website || "the client's website"}.` }, field(fd, "view"), field(fd, "layout"), fd); }
  }
  const n = await setKeywordTarget(c.id, ids, url);
  done(c.id, { ok: url ? `Target page set for ${n} keyword${n === 1 ? "" : "s"}.` : `Target page cleared for ${n} keyword${n === 1 ? "" : "s"}.` }, field(fd, "view"), field(fd, "layout"), fd);
}

/** Marks keywords as main targets (or back to normal). Main keywords come first in every SEO list and AI brief. */
export async function untrackTicked(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  const ids = fd.getAll("id").map((v) => z.uuid().parse(String(v)));
  if (!ids.length) done(c.id, { error: "Tick at least one keyword first." }, field(fd, "view"), field(fd, "layout"), fd);
  const n = await removeKeywords(c.id, ids);
  done(c.id, { ok: `Stopped tracking ${n} keyword${n === 1 ? "" : "s"}.` }, field(fd, "view"), field(fd, "layout"), fd);
}
export async function markMain(fd: FormData, set?: boolean) {
  await requirePermission("edit_content");
  const c = await client(fd);
  const ids = fd.getAll("id").map((v) => z.uuid().parse(String(v)));
  const main = set ?? field(fd, "main") === "1";
  if (!ids.length) done(c.id, { error: "Tick at least one keyword first." }, field(fd, "view"), field(fd, "layout"), fd);
  const n = await setMainKeywords(c.id, ids, main);
  done(c.id, { ok: main ? `${n} keyword${n === 1 ? "" : "s"} marked as main. They now come first in the SEO queue, rewrites, refreshes, links and article ideas.` : `${n} keyword${n === 1 ? "" : "s"} no longer main (still tracked targets).` }, field(fd, "view"), field(fd, "layout"), fd);
}

/** Bulk buttons: a button with its own server action cannot also send name/value, so each direction is its own action. */
export async function markMainTicked(fd: FormData) { await markMain(fd, true); }
export async function unmarkMainTicked(fd: FormData) { await markMain(fd, false); }

export async function renameGroup(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  const from = cleanGroup(field(fd, "from")), to = cleanGroup(field(fd, "to"));
  if (!from) done(c.id, { error: "Pick a group first." });
  if (from === to) done(c.id, {}, from);
  const n = await renameKeywordGroup(c.id, from, to);
  if (c.rankGroupOrder?.length) await db.update(clients).set({ rankGroupOrder: renameInOrder(c.rankGroupOrder, from, to) }).where(eq(clients.id, c.id));
  done(c.id, { ok: to ? `Group renamed to “${to}” (${n} keyword${n === 1 ? "" : "s"}).` : `Group removed; ${n} keyword${n === 1 ? " is" : "s are"} now ungrouped.` }, to);
}

/** Saves the order the team dragged the keyword groups into (Rankings, Groups view). Called from the page, not a form. */
export async function saveGroupOrder(clientId: string, order: string[]): Promise<{ error?: string }> {
  await requirePermission("edit_content");
  try {
    const id = z.uuid().parse(clientId), next = cleanGroupOrder(order);
    const r = await db.update(clients).set({ rankGroupOrder: next.length ? next : null }).where(eq(clients.id, id)).returning({ id: clients.id });
    if (!r.length) return { error: "Client not found." };
    revalidatePath("/seo/rankings");
    return {};
  } catch (e) { return { error: text(e) }; }
}

export async function resetGroupOrder(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  await db.update(clients).set({ rankGroupOrder: null }).where(eq(clients.id, c.id));
  done(c.id, { ok: "Groups sorted A–Z." }, null, field(fd, "layout"), fd);
}

export async function refreshRanks(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  let msg: { ok?: string; error?: string };
  try { const r = await syncRanks(c, 30); msg = r === null ? { error: "Connect Search Console for this client first." } : { ok: `Positions updated: ${r}.` }; }
  catch (e) { msg = { error: text(e) }; }
  done(c.id, msg);
}

/** Owner/admin only: live checks are paid per keyword, so turning them on is a settings decision. */
export async function toggleSerpTracking(fd: FormData) {
  await requirePermission("manage_clients");
  const c = await client(fd);
  const on = field(fd, "on") === "1";
  await setSerpTracking(c.id, on);
  done(c.id, { ok: on ? "Live Google positions turned on. The first check runs with the next daily sync, or use “Check live positions now”." : "Live Google positions turned off. Saved history is kept." });
}

export async function saveSerpLocation(fd: FormData) {
  await requirePermission("manage_clients");
  const c = await client(fd);
  const raw = field(fd, "location");
  const location = cleanSerpLocation(raw);
  if (raw && !location) done(c.id, { error: "Write the place as City,State,Country, for example Mumbai,Maharashtra,India." });
  await setSerpLocation(c.id, location);
  done(c.id, { ok: location ? `Live checks will read Google as seen in ${location.split(",")[0]}.` : "Live checks will read Google for the whole country." });
}

export async function checkLiveNow(fd: FormData) {
  await requirePermission("manage_clients");
  const c = await client(fd);
  let msg: { ok?: string; error?: string };
  try {
    const got = await collectSerpResults();
    const r = await postSerpChecks(c, { force: true });
    msg = r === null ? { error: "Turn on live positions for this client and add DataForSEO in Settings → Connections first." } : { ok: `${r}. Results usually arrive within 15–45 minutes.${got.saved ? ` ${got.saved} earlier result${got.saved === 1 ? "" : "s"} saved.` : ""}` };
  } catch (e) { msg = { error: text(e) }; }
  done(c.id, msg);
}

export async function updateVolumes(fd: FormData) {
  await requirePermission("edit_content");
  const c = await client(fd);
  let msg: { ok?: string; error?: string };
  try { const r = await refreshVolumes(c); msg = r === null ? { error: "Set a Google Ads account or connect DataForSEO in Settings → Connections → Keyword data to get search volumes." } : { ok: `Search volumes: ${r}.` }; }
  catch (e) { msg = { error: text(e) }; }
  done(c.id, msg);
}

/** One-off live check of the ticked keywords (paid, within the monthly DataForSEO limit), even when daily checks are off. */
export async function checkLiveTicked(fd: FormData) {
  await requirePermission("manage_clients");
  const c = await client(fd);
  const ids = fd.getAll("id").map(String).filter((x) => z.uuid().safeParse(x).success).slice(0, MAX_KEYWORDS);
  let msg: { ok?: string; error?: string };
  try {
    if (!ids.length) throw new Error("Tick the keywords to check first.");
    const got = await collectSerpResults();
    const r = await postSerpChecks(c, { only: ids });
    msg = r === null ? { error: "Add DataForSEO in Settings → Connections → Keyword data first." } : { ok: `${r}. Results usually arrive within 15–45 minutes and show in the Live Google column.${got.saved ? ` ${got.saved} earlier result${got.saved === 1 ? "" : "s"} saved.` : ""}` };
  } catch (e) { msg = { error: text(e) }; }
  done(c.id, msg, field(fd, "view") || null, field(fd, "layout"), fd);
}
