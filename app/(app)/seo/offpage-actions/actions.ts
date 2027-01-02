"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, clients, type Client } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { addBuilt, addSite, checkLink, fillJobs, markBuilt, putBack, skipSite, writeDraft, writeDrafts } from "@/lib/offpage";
import { LINK_STATE, MAX_TARGET, SITE_TYPE_LABEL, isSkipReason, SKIP_REASONS, type LinkState, type SiteType } from "@/lib/offpage-rules";

const f = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const rowId = (fd: FormData) => z.uuid().parse(f(fd, "id"));
const errText = (e: unknown) => (e instanceof z.ZodError ? "Something in the form was not understood. Reload the page and try again." : e instanceof Error ? e.message : "Something went wrong.").slice(0, 400);

/** Everyone who can draft works on the list: nothing here posts to another site. */
async function run(fd: FormData, work: (c: Client, userId: string) => Promise<string>) {
  const user = await requirePermission("edit_content");
  const q = new URLSearchParams();
  try {
    const c = await db.query.clients.findFirst({ where: eq(clients.id, z.uuid().parse(f(fd, "clientId"))) });
    if (!c) throw new Error("Client not found.");
    q.set("client", c.id);
    q.set("ok", await work(c, user.userId));
  } catch (e) { q.set("error", errText(e)); }
  revalidatePath("/seo/off-page");
  redirect(`/seo/off-page?${q}`);
}
const says = (s: LinkState) => (s === "live" ? "The link is live." : `${LINK_STATE[s].label}. ${LINK_STATE[s].help}`);

export async function findMoreSites(fd: FormData) {
  await run(fd, async (c) => { const n = await fillJobs(c); return n ? `${n} site${n === 1 ? "" : "s"} added to the list.` : "No new sites found right now. Add one by hand, or track more keywords in Rankings."; });
}
export async function writeOne(fd: FormData) {
  await run(fd, async (c) => { await writeDraft(c, rowId(fd)); return "Text written. Check every fact before you post it."; });
}
export async function writeToday(fd: FormData) {
  await run(fd, async (c) => {
    const ids = fd.getAll("ids").map((x) => z.uuid().parse(x)).slice(0, MAX_TARGET), r = await writeDrafts(c, ids);
    if (!r.written) throw new Error(r.errors[0] ?? "Nothing to write.");
    return `Text written for ${r.written} site${r.written === 1 ? "" : "s"}. Check every fact before you post it.${r.errors.length ? ` Not written for ${ids.length - r.written}: ${r.errors[0]}` : ""}`;
  });
}
export async function saveLink(fd: FormData) {
  await run(fd, async (c, u) => { const r = await markBuilt(c, rowId(fd), f(fd, "liveUrl"), u); return `Link saved${r.logged ? ` and logged on “${r.logged}”` : ""}. ${says(r.state)}`; });
}
export async function addBuiltLink(fd: FormData) {
  await run(fd, async (c, u) => { const r = await addBuilt(c, f(fd, "liveUrl"), f(fd, "targetUrl"), f(fd, "anchor"), u); return `Link saved${r.logged ? ` and logged on “${r.logged}”` : ""}. ${says(r.state)}`; });
}
export async function addOneSite(fd: FormData) {
  await run(fd, async (c) => { const type = f(fd, "type"); if (!Object.hasOwn(SITE_TYPE_LABEL, type)) throw new Error("Choose the kind of site."); return `${await addSite(c, f(fd, "site"), type as SiteType)} is at the top of the list.`; });
}
export async function skipOne(fd: FormData) {
  await run(fd, async (c) => { const reason = f(fd, "reason"); if (!isSkipReason(reason)) throw new Error("Choose why you are skipping this site."); return `${await skipSite(c, rowId(fd), reason)} skipped${SKIP_REASONS[reason].everyone ? " for every client" : ""}.`; });
}
export async function putOneBack(fd: FormData) {
  await run(fd, async (c) => `${await putBack(c, rowId(fd))} updated.`);
}
export async function checkOne(fd: FormData) {
  await run(fd, async (c) => { const row = await db.query.offpageLinks.findFirst({ where: (t, { and, eq }) => and(eq(t.id, rowId(fd)), eq(t.clientId, c.id)) }); if (!row) throw new Error("This link is no longer on the list."); return `${row.domain}: ${says(await checkLink(row.id))}`; });
}
