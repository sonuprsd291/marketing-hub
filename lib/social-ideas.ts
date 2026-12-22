import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, clients, contentIdeas, socialPosts, type Client, type ContentIdea } from "./db";
import { aiJson, brandContext } from "./ai";
import { learnedContext } from "./ai-learning";
import { getSetting, setSetting } from "./settings";
import { offers } from "./client-services";
import { localDay, monday } from "./editorial-policy";
import { AUTOPILOT_TZ, autopilotReady } from "./seo-autopilot-policy";
import { gatherSignals, getTrendSettings, type TrendSignals } from "./social-trends";
import { cleanScores, ideaScore, pickDate, sameIdea, FORMATS, SOURCES, type IdeaSource } from "./social-ideas-math";
import { clientBestHour } from "./social-outcomes";

export const SOCIAL_IDEA = "social_idea";
export type SocialIdeaData = { format: string; hook: string; angle: string; why: string; source: IdeaSource; date: string; scores: ReturnType<typeof cleanScores>; score: number; caption: string; hashtags: string[]; visual: string; week?: string; postId?: string };

const SYSTEM = `You are a senior social media strategist for Instagram and Facebook in India. From the signals, write post ideas the client can make this week or for upcoming dates.
Rules:
- Every idea must come from a signal and say which in "source": own (the client's best posts), competitor, youtube, search (Google searches), festival, or news. Say the evidence in "why" in one sentence with the number.
- Copy what works, not the post: reuse the pattern (format, hook type, topic) of the client's or competitors' best posts, never their words.
- Festival ideas only when the festival fits the brand naturally, dated 1–3 days before it. Skip religious content that could offend.
- News ideas only if the client can comment credibly; no tragedies.
- Hook: the first line or first 3 seconds, max 12 words, using a proven type (question, bold claim, "stop doing X", myth vs fact, before/after, list, curiosity gap, POV).
- Facts, prices, certifications and claims only from the brand profile; otherwise write [ADD: …].
- Score each idea 1–5 honestly: relevance (fits what they sell and who buys), trend (topic rising now or dated), hook (stops the scroll), shareability (people will save or send it), proof (backed by real results in the signals), effort (1 = phone photo, 5 = shoot with people and props).
Return JSON {"ideas":[{"title":"short name","format":${FORMATS.map((f) => `"${f}"`).join("|")},"hook":"...","angle":"what the post says in 1–2 sentences","why":"evidence","source":"own|competitor|youtube|search|festival|news","date":"YYYY-MM-DD best day to post","caption":"ready caption 60–150 words with one call to action","hashtags":["5–8 relevant"],"visual":"what to shoot or design, with on-screen text","scores":{"relevance":1,"trend":1,"hook":1,"shareability":1,"proof":1,"effort":1}}]}`;

const block = (title: string, text: string) => (text.trim() ? `\n\n## ${title}\n${text}` : "");
export const signalsText = (s: TrendSignals) =>
  block("Client's own posts (what worked)", s.own) + block("Competitor posts that beat their usual results", s.competitors) + block("Rising YouTube videos in India (last 14 days)", s.youtube) +
  block("Google searches for the client", s.searches) + block("Upcoming festivals and days (next 45 days)", s.festivals) + block("Industry news (last 3 days)", s.news);

/** Writes new scored ideas for one client. Returns the saved ideas. */
export async function generateSocialIdeas(c: Client, opts: { count?: number; focus?: string; week?: string } = {}) {
  const settings = await getTrendSettings(c.id);
  const signals = await gatherSignals(c, settings);
  const today = localDay(new Date(), AUTOPILOT_TZ), count = Math.min(Math.max(opts.count ?? settings.perWeek, 3), 10);
  const text = signalsText(signals);
  const res = await aiJson<{ ideas: Record<string, unknown>[] }>(`${SYSTEM}\nWrite ${count} ideas, mixing formats and sources. Today is ${today}.`,
    `${brandContext(c)}${opts.focus ? `\n\nFocus from the team: ${opts.focus}` : ""}${text || "\n\nNo signals available yet: use the brand profile and upcoming dates only, and score proof 1."}${await learnedContext(c.id, "social_post")}`, 6000);
  const open = await db.select({ title: contentIdeas.title, data: contentIdeas.data }).from(contentIdeas).where(and(eq(contentIdeas.clientId, c.id), eq(contentIdeas.type, SOCIAL_IDEA), inArray(contentIdeas.status, ["new", "approved"])));
  const taken = new Set(open.map((o) => String((o.data as SocialIdeaData).date ?? "")));
  const rows = [];
  for (const i of (res.ideas ?? []).slice(0, count)) {
    const title = String(i.title ?? "").trim().slice(0, 180);
    if (title.length < 3 || open.some((o) => sameIdea(o.title, title))) continue;
    const scores = cleanScores(i.scores as Record<string, unknown>);
    const source = (Object.keys(SOURCES) as IdeaSource[]).includes(i.source as IdeaSource) ? i.source as IdeaSource : "own";
    const date = pickDate(String(i.date ?? ""), today, taken); taken.add(date);
    const data: SocialIdeaData = { format: (FORMATS as readonly string[]).includes(String(i.format)) ? String(i.format) : "Image", hook: String(i.hook ?? "").slice(0, 200), angle: String(i.angle ?? "").slice(0, 600), why: String(i.why ?? "").slice(0, 400), source, date, scores, score: ideaScore(scores),
      caption: String(i.caption ?? "").slice(0, 2200), hashtags: Array.isArray(i.hashtags) ? i.hashtags.map(String).slice(0, 10) : [], visual: String(i.visual ?? "").slice(0, 600), ...(opts.week ? { week: opts.week } : {}) };
    rows.push({ clientId: c.id, type: SOCIAL_IDEA, title, brief: data.angle, keywords: [], status: "new" as const, data: { ...data, channel: "social" } });
  }
  return rows.length ? db.insert(contentIdeas).values(rows).returning() : [];
}

/** Turns an idea into a draft post on its suggested date, at the client's best hour (IST). */
export async function ideaToPost(idea: ContentIdea) {
  const d = idea.data as SocialIdeaData;
  if (d.postId) return d.postId;
  const c = await db.query.clients.findFirst({ where: eq(clients.id, idea.clientId) });
  if (!c) throw new Error("Client not found.");
  const hour = (await clientBestHour(c.id)) ?? 19;
  const at = new Date(`${d.date}T${String(hour).padStart(2, "0")}:00:00+05:30`);
  const platforms = [c.facebookPageId ? "facebook" : null, c.instagramAccountId ? "instagram" : null].filter((x): x is string => !!x);
  const content = [d.caption || d.hook, d.hashtags.length ? d.hashtags.map((h) => (h.startsWith("#") ? h : `#${h.replace(/\s+/g, "")}`)).join(" ") : ""].filter(Boolean).join("\n\n");
  const [post] = await db.insert(socialPosts).values({ clientId: c.id, platforms: platforms.length ? platforms : ["facebook"], content, scheduledAt: at, status: "draft", source: "ai",
    results: { ideaId: idea.id, format: d.format, hook: d.hook, visualBrief: d.visual, angle: d.angle, planned: true, aiOriginal: content } }).returning();
  await db.update(contentIdeas).set({ status: "approved", data: { ...idea.data, postId: post.id } }).where(eq(contentIdeas.id, idea.id));
  return post.id;
}

const doneKey = (id: string, week: string) => `social_ideas_done:${id}:${week}`;
/** Monday from 9:00 IST: ideas for clients with weekly ideas switched on, up to 3 clients per run. */
export async function runSocialAutopilot(now = new Date()) {
  const day = localDay(now, AUTOPILOT_TZ), week = monday(day);
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: AUTOPILOT_TZ, hour: "2-digit", hourCycle: "h23" }).format(now));
  if (!autopilotReady(day, week, hour)) return { generated: 0, errors: [] as string[] };
  const list = await db.select().from(clients).where(eq(clients.active, true));
  const todo: Client[] = [];
  for (const c of list) if (offers(c, "social") && (await getTrendSettings(c.id)).weekly && !(await getSetting(doneKey(c.id, week)))) todo.push(c);
  const out = await Promise.all(todo.slice(0, 3).map(async (c) => {
    try { const n = (await generateSocialIdeas(c, { week })).length; await setSetting(doneKey(c.id, week), `done: ${n}`); return { n, err: null }; }
    catch (e) { await setSetting(doneKey(c.id, week), `error: ${e instanceof Error ? e.message.slice(0, 150) : "failed"}`); return { n: 0, err: `${c.name}: ${e instanceof Error ? e.message.slice(0, 100) : "failed"}` }; }
  }));
  return { generated: out.reduce((a, b) => a + b.n, 0), errors: out.flatMap((o) => (o.err ? [o.err] : [])) };
}
