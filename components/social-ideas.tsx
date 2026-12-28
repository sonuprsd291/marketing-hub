import { OutArrow } from "./move-arrow";
import Link from "@/components/client-link";
import { ChooseClient } from "@/components/choose-client";
import { and, eq, inArray, desc } from "drizzle-orm";
import { db, contentIdeas, socialMedia } from "@/lib/db";
import { findClient, selectedClientId, one, type SP } from "@/lib/queries";
import { PageHeader, Card, Badge, Empty, Flash, Field } from "./ui";
import { SubmitButton } from "./client-widgets";
import { SOCIAL_IDEA, type SocialIdeaData } from "@/lib/social-ideas";
import { getTrendSettings } from "@/lib/social-trends";
import { scheduleLine } from "@/lib/tool-schedules";
import { getYoutubeKey } from "@/lib/service-config";
import { SOURCES, SCORE_LABEL, type IdeaScores } from "@/lib/social-ideas-math";
import { makeIdeaInContentHub } from "@/app/(app)/social/content-hub-actions/actions";
import { findSocialIdeas, addIdeaToCalendar, dismissSocialIdea, saveSocialTrendSettings } from "@/app/(app)/social/idea-actions/actions";
import { staleReason, TOP_IDEAS } from "@/lib/idea-queue-rules";
import { IdeaOpened } from "./idea-opened";
import { ArchiveNote, IdeaImpact, PutAway, TopNote } from "./idea-parts";
import { offers } from "@/lib/client-services";

const nowMs = () => Date.now();
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const tone = (n: number) => (n >= 75 ? "green" : n >= 55 ? "blue" : "gray") as "green" | "blue" | "gray";

export async function SocialIdeas({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams, c = await findClient(await selectedClientId(sp));
  if (!c) return <><PageHeader title="Social ideas" description="Weekly post ideas from what works for the client, competitors and trends." /><ChooseClient path="/social/opportunities" why="Post ideas are found for one client at a time." /></>;
  const back = `/social/opportunities?client=${c.id}`;
  const [when, settings, ytKey, ideas, posts] = await Promise.all([
    scheduleLine("social_ideas"),
    getTrendSettings(c.id), getYoutubeKey(),
    db.select().from(contentIdeas).where(and(eq(contentIdeas.clientId, c.id), eq(contentIdeas.type, SOCIAL_IDEA), inArray(contentIdeas.status, ["new", "approved", "archived", "merged"]))).orderBy(desc(contentIdeas.createdAt)).limit(200),
    db.select({ id: socialMedia.id }).from(socialMedia).where(eq(socialMedia.clientId, c.id)),
  ]);
  const byScore = ideas.map((i) => ({ i, d: i.data as SocialIdeaData })).sort((a, b) => b.d.score - a.d.score), all = one(sp.all) === "1";
  const open = byScore.filter((x) => x.i.status === "new" && !staleReason(x.i, new Date(nowMs()))), away = byScore.filter((x) => x.i.status === "archived" || x.i.status === "merged");
  const top = all ? open : open.slice(0, TOP_IDEAS), list = [...top, ...byScore.filter((x) => x.i.status === "approved")];
  const sources: [string, boolean, string][] = [
    ["Your best posts", posts.length >= 4, posts.length >= 4 ? `${posts.length} posts` : "Refresh post results in Social overview"],
    ["Competitors", settings.competitors.length > 0, settings.competitors.length ? settings.competitors.map((h) => `@${h}`).join(", ") : "Add usernames below"],
    ["YouTube", !!ytKey, ytKey ? "Rising videos in India" : "Add a key in Settings → Connections"],
    ["Google searches", !!c.gscSiteUrl, c.gscSiteUrl ? "Rising and question searches" : "Link Search Console"],
    ["Festivals & days", true, "Next 45 days"], ["News", true, "Last 3 days"],
  ];
  return <>
    <PageHeader title="Social ideas" description={`${c.name} · post ideas scored by relevance, trend timing, hook, save/share potential and proof. Best first.`} />
    <Flash sp={sp} />
    {!offers(c, "social") && <p className="mb-4 rounded bg-amber-50 px-3 py-2 text-sm text-amber-800">Social media isn’t switched on for this client in Client setup.</p>}
    <Card id="social-ideas" title="Find ideas" className="mb-6">
      <ul className="mb-4 flex flex-wrap gap-2">{sources.map(([l, on, hint]) => <li key={l} title={hint} className={`rounded-full border px-3 py-1 text-xs ${on ? "border-green-200 bg-green-50 text-green-800" : "border-slate-200 bg-slate-50 text-slate-500"}`}>{on ? "✓" : "○"} {l}<span className="ml-1 text-[11px] opacity-75">· {hint}</span></li>)}</ul>
      <form action={findSocialIdeas} className="flex flex-wrap items-end gap-3"><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="back" value={back} />
        <div className="min-w-64 flex-1"><Field label="Focus (optional)"><input name="focus" className="input" placeholder="e.g. summer hydration, new 1 L bottle, Diwali gifting" /></Field></div>
        <SubmitButton className="btn-primary" pendingText="Reading trends and writing ideas… (about a minute)">Find ideas now</SubmitButton></form>
      <p className="mt-2 text-xs text-slate-500">{settings.weekly ? when === "Off" ? "Social ideas are off for all clients in Settings → Tools & schedules." : `Runs by itself ${when.charAt(0).toLowerCase()}${when.slice(1)} IST (${settings.perWeek} ideas).` : "Weekly ideas are off: switch them on below."} Ideas never post by themselves: “Add to calendar” makes a draft you approve.</p>
    </Card>

    <TopNote shown={top.length} total={open.length} all={all} href={`${back}${all ? "" : "&all=1"}`} />
    {list.length ? <ul className="mb-6 grid gap-3">{list.map(({ i, d }) => <li key={i.id} className="rounded-xl border border-slate-200 bg-white p-4"><IdeaOpened id={i.id}>
      <IdeaImpact data={i.data} />
      <div className="flex flex-wrap items-start gap-3">
        <div className={`grid h-12 w-12 shrink-0 place-items-center rounded-lg text-lg font-bold ${d.score >= 75 ? "bg-green-50 text-green-700" : d.score >= 55 ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-600"}`} title="Score out of 100">{d.score}</div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-semibold text-slate-900">{i.title}</h3><Badge tone={tone(d.score)}>{d.format}</Badge><span className="text-xs text-slate-500">{SOURCES[d.source] ?? d.source} · post {day(d.date)}</span></div>
          <p className="mt-1 text-sm text-slate-800"><b>Hook:</b> {d.hook}</p>
          <p className="mt-1 text-sm text-slate-600">{d.angle}</p>
          <p className="mt-1 text-xs text-slate-500"><b>Why:</b> {d.why}</p>
          <details className="mt-2 text-sm"><summary className="cursor-pointer text-xs font-medium text-blue-700">Caption, visual and scores</summary>
            <p className="mt-2 whitespace-pre-line text-slate-700">{d.caption}</p>
            {d.hashtags.length > 0 && <p className="mt-1 text-xs text-slate-500">{d.hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" ")}</p>}
            <p className="mt-2 text-xs text-slate-600"><b>Visual:</b> {d.visual}</p>
            <ul className="mt-2 flex flex-wrap gap-2 text-xs">{(Object.keys(SCORE_LABEL) as (keyof IdeaScores)[]).map((k) => <li key={k} className="rounded bg-slate-100 px-2 py-0.5 text-slate-700">{SCORE_LABEL[k]} {d.scores[k]}/5</li>)}</ul>
          </details>
        </div>
        <form className="flex flex-col gap-2"><input type="hidden" name="id" value={i.id} /><input type="hidden" name="back" value={back} />
          {d.postId ? <Link href={`/social/calendar?client=${c.id}`} className="btn btn-sm">In calendar <OutArrow /></Link> : !d.asked && <SubmitButton formAction={addIdeaToCalendar} className="btn btn-sm btn-primary" pendingText="Adding…">Add to calendar</SubmitButton>}
          {d.asked ? <Link href={`/social/content-hub?client=${c.id}`} className="btn btn-sm">In Content Hub <OutArrow /></Link> : !d.postId && <SubmitButton formAction={makeIdeaInContentHub} className="btn btn-sm" pendingText="Sending…">Make in Content Hub</SubmitButton>}
          {!d.postId && !d.asked && <SubmitButton formAction={dismissSocialIdea} className="btn btn-sm" pendingText="…">Dismiss</SubmitButton>}
        </form>
      </div>
    </IdeaOpened></li>)}</ul> : <Card className="mb-6"><Empty title="No ideas yet">Press “Find ideas now”, or switch on weekly ideas below.</Empty></Card>}

    {away.length > 0 && <details className="mb-6 rounded-xl border border-slate-200 bg-white p-4"><summary className="cursor-pointer text-sm font-medium">Archived ideas ({away.length})</summary><div className="mt-3"><ArchiveNote />
      <ul className="divide-y divide-slate-100">{away.map(({ i, d }) => <li key={i.id} className="py-3"><p className="text-sm font-semibold">{i.title}</p><p className="mt-1 text-xs text-slate-600">{d.hook}</p><PutAway id={i.id} status={i.status} data={i.data} back={back} /></li>)}</ul></div></details>}

    <Card id="idea-settings" title="Idea settings" className="mb-6">
      <form action={saveSocialTrendSettings} className="grid gap-4 sm:grid-cols-2"><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="back" value={back} />
        <Field label="Competitor Instagram accounts"><textarea name="competitors" rows={4} className="input" defaultValue={settings.competitors.map((h) => `@${h}`).join("\n")} placeholder={"@brandone\n@brandtwo"} /><span className="mt-1 block text-xs text-slate-500">Up to 10 public Business or Creator accounts. Their posts that did 2× their usual are used as patterns.</span></Field>
        <Field label="Topics and keywords to watch"><textarea name="keywords" rows={4} className="input" defaultValue={settings.keywords.join("\n")} placeholder={"packaged drinking water\nalkaline water\nhydration"} /><span className="mt-1 block text-xs text-slate-500">Up to 5. Used for YouTube and news. Blank uses the client’s industry and first product.</span></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="weekly" defaultChecked={settings.weekly} /> Find new ideas automatically</label>
        <Field label="Ideas per week"><input type="number" name="perWeek" min={3} max={10} defaultValue={settings.perWeek} className="input w-24" /></Field>
        <div className="sm:col-span-2"><SubmitButton className="btn btn-sm btn-primary" pendingText="Saving…">Save idea settings</SubmitButton></div>
      </form>
    </Card>
  </>;
}
