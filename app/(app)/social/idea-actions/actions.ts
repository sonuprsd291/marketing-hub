"use server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, clients, contentIdeas } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { generateSocialIdeas, ideaToPost, SOCIAL_IDEA } from "@/lib/social-ideas";
import { saveTrendSettings } from "@/lib/social-trends";
import { saveYoutubeKey } from "@/lib/service-config";

const f = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
function done(back: string, msg: { ok?: string; error?: string }, hash = "social-ideas"): never {
  const u = new URL(back.startsWith("/") ? back : "/social/opportunities", "http://x");
  u.searchParams.delete("ok"); u.searchParams.delete("error");
  if (msg.ok) u.searchParams.set("ok", msg.ok);
  if (msg.error) u.searchParams.set("error", msg.error.slice(0, 300));
  revalidatePath("/social");
  redirect(`${u.pathname}${u.search}#${hash}`);
}
const err = (e: unknown) => (e instanceof Error ? e.message.slice(0, 240) : "Failed");
const client = async (fd: FormData) => { const c = await db.query.clients.findFirst({ where: eq(clients.id, z.uuid().parse(f(fd, "clientId"))) }); if (!c) throw new Error("Client not found."); return c; };

export async function findSocialIdeas(fd: FormData) {
  await requirePermission("run_automation");
  let msg: { ok?: string; error?: string };
  try { const n = (await generateSocialIdeas(await client(fd), { focus: f(fd, "focus").slice(0, 1000) || undefined })).length; msg = n ? { ok: `${n} new idea${n === 1 ? "" : "s"}, best first.` } : { error: "No new ideas: they matched ideas already waiting. Add a focus or dismiss old ones." }; }
  catch (e) { msg = { error: err(e) }; }
  done(f(fd, "back"), msg);
}

export async function addIdeaToCalendar(fd: FormData) {
  await requirePermission("edit_content");
  let msg: { ok?: string; error?: string };
  try {
    const idea = await db.query.contentIdeas.findFirst({ where: and(eq(contentIdeas.id, z.uuid().parse(f(fd, "id"))), eq(contentIdeas.type, SOCIAL_IDEA)) });
    if (!idea) throw new Error("Idea not found.");
    await ideaToPost(idea);
    msg = { ok: "Added to the calendar as a draft on its suggested date. Approve it there to schedule." };
  } catch (e) { msg = { error: err(e) }; }
  done(f(fd, "back"), msg);
}

export async function dismissSocialIdea(fd: FormData) {
  await requirePermission("edit_content");
  await db.update(contentIdeas).set({ status: "dismissed" }).where(and(eq(contentIdeas.id, z.uuid().parse(f(fd, "id"))), eq(contentIdeas.type, SOCIAL_IDEA)));
  done(f(fd, "back"), { ok: "Dismissed." });
}

export async function saveSocialTrendSettings(fd: FormData) {
  await requirePermission("manage_clients");
  let msg: { ok?: string; error?: string };
  try {
    const c = await client(fd);
    const list = (k: string, max: number) => f(fd, k).split(/[\n,]+/).map((x) => x.trim()).filter(Boolean).slice(0, max);
    const competitors = list("competitors", 10).map((h) => h.replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/^@/, "").replace(/\/.*$/, ""));
    if (competitors.some((h) => !/^[A-Za-z0-9._]{1,30}$/.test(h))) throw new Error("Competitors: use Instagram usernames like @brandname.");
    await saveTrendSettings(c.id, { competitors, keywords: list("keywords", 5).map((k) => k.slice(0, 60)), weekly: fd.get("weekly") === "on", perWeek: Math.min(10, Math.max(3, Number(f(fd, "perWeek")) || 6)) });
    msg = { ok: `Saved for ${c.name}.` };
  } catch (e) { msg = { error: err(e) }; }
  done(f(fd, "back"), msg, "idea-settings");
}

export async function saveYoutubeSettings(fd: FormData) {
  await requirePermission("manage_settings");
  const key = f(fd, "apiKey");
  let msg: { ok?: string; error?: string };
  if (fd.get("remove") === "1") { await saveYoutubeKey(""); msg = { ok: "YouTube key removed." }; }
  else try {
    if (!/^[A-Za-z0-9_-]{30,60}$/.test(key)) throw new Error("Paste a Google Cloud API key (starts with AIza).");
    const res = await fetch(`https://www.googleapis.com/youtube/v3/videos?${new URLSearchParams({ part: "id", chart: "mostPopular", regionCode: "IN", maxResults: "1", key })}`, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`YouTube rejected the key (${res.status}). Enable “YouTube Data API v3” for it in Google Cloud.`);
    await saveYoutubeKey(key); msg = { ok: "YouTube connected. Social ideas will use rising videos." };
  } catch (e) { msg = { error: err(e) }; }
  const p = new URLSearchParams({ tab: "connections" }); if (msg.ok) p.set("ok", msg.ok); if (msg.error) p.set("error", msg.error);
  revalidatePath("/settings"); redirect(`/settings?${p}#settings-youtube`);
}
