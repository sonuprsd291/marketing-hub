import Link from "./client-link";
import { and, desc, eq, inArray, notInArray, or, sql } from "drizzle-orm";
import { db, contentIdeas, editorialAutomations, editorialEntries, jobRuns, pageStats, siteConnections, siteContentSnapshots, type Client, type ContentIdea } from "@/lib/db";
import { articleProblems, ideaProblems } from "@/lib/advice";
import type { AdviceHit } from "@/lib/advice-rules";
import { articleToHtml } from "@/lib/article-html";
import { DEFAULT_ZONE, busyText, canEdit, clicksText, couldBeBetter, coveredText, draftsUrl, hasText, nextRun, openFactsText, orderTopics, passedOn, planText, remoteOf, sortArticles, stalled, todoText, topicHint, topicWhy, twinOf, whenText, whereSent, zoneLabel, type Article, type Coverage, type Website } from "@/lib/article-view-rules";
import { channelCondition } from "@/lib/channel-data";
import { contentMatches, titleKey, type ContentMatch, type PublishedArticle } from "@/lib/content-overlap";
import { indiaDay, prettyDate } from "@/lib/dates";
import { WEEKDAYS, localDay, shiftDay } from "@/lib/editorial-policy";
import { count, num, plural } from "@/lib/format";
import { ideaOnly, recentIdea } from "@/lib/idea-queue";
import { isFinished } from "@/lib/idea-queue-rules";
import { pagePath } from "@/lib/page-workbench-rules";
import { activeClients, findClient, one, selectedClientId, type SP } from "@/lib/queries";
import { autopilotKey, parseAutopilot } from "@/lib/seo-autopilot-policy";
import { SEO_PAGE } from "@/lib/seo-pages";
import { pageKeyOf } from "@/lib/seo-safe-rules";
import { getSetting, isConfigured } from "@/lib/settings";
import { addEditorialTopic, archiveEditorial, articleIsOnWebsite, askTheClient, bringBackEditorial, cancelEditorial, discoverTopics, existingArticleRefresh, generateArticle, hideMissedDays, openSavedIdea, planEditorial, refreshPublishedInventory, resolveEditorial, saveEditorialArticle, saveEditorialAutomation, swapEarlierText } from "@/app/(app)/seo/article-actions/actions";
import { ArticleEditor } from "./article-editor";
import { ChooseClient } from "./choose-client";
import { CopyText } from "./channel-tools";
import { SubmitButton } from "./client-widgets";
import { OutArrow } from "./move-arrow";
import { OpenFold } from "./open-fold";
import { Can } from "./permissions";
import { RuleProblems } from "./rule-problems";
import { Select } from "./select";
import { TickMore } from "./tick-group";
import { Badge, Card, Field, Flash, Fold, NextStepCard, PageHeader, Table } from "./ui";

/** How many articles and topics are listed at first. */
const SHOWN = 6;
const WRITING = "Writing the article… (up to 5 min)", NO_AI = "The AI isn't set up yet.";
/** A topic or text on this page. An idea somebody approved has no entry of its own yet: it gets one with the first thing done to it. */
type Item = Article & { ideaId?: string; /** Still undecided: working on it here means yes, also to a rule it breaks. */ undecided?: boolean };
type Site = { provider: string; siteUrl: string; blogs: { id: string; title: string }[] };
type Page = { c: Client; ai: boolean; sites: Site[]; tz: string; /** The first day a plan is offered for. */ tomorrow: string; website: Website; published: PublishedArticle[] };

const str = (v: unknown) => (typeof v === "string" ? v : "");
const day = (d: Date | string) => prettyDate(indiaDay(new Date(d)));
const out = { target: "_blank", rel: "noreferrer" };
const isArticleIdea = (i: Pick<ContentIdea, "type" | "data">) => i.type === "blog" || i.data.tool === "article";
const fromIdea = (i: ContentIdea): Item => {
  const article = str(i.data.article);
  return { id: i.id, ideaId: i.id, undecided: i.status === "new", title: i.title, status: article.trim() ? "review" : "topic", article, error: null, brief: i.brief ?? "", keywords: i.keywords, data: { source: "imported" }, scheduledAt: null, createdAt: i.createdAt, updatedAt: i.createdAt };
};

/** The first ones, and the rest behind a click. */
function Few({ rows, show, word }: { rows: Item[]; show: (e: Item) => React.ReactNode; word: string }) {
  const rest = rows.slice(SHOWN);
  return <><div className="fold-list is-close">{rows.slice(0, SHOWN).map(show)}</div>
    {rest.length > 0 && <details className="mt-3"><summary>{count(rest.length, `more ${word}`)}</summary><div className="fold-list is-close">{rest.map(show)}</div></details>}</>;
}
function Ids({ c, e }: { c: Client; e?: Item }) {
  return <><input type="hidden" name="clientId" value={c.id} />{e && <input type="hidden" name={e.ideaId ? "ideaId" : "id"} value={e.id} />}</>;
}
const Amber = ({ children }: { children: React.ReactNode }) => <div className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">{children}</div>;

/** What the website already has for it: the same title, mostly the same text, or a page that ranks for the search. */
function OnSiteAlready({ p, e, copied }: { p: Page; e: Item; copied?: ContentMatch }) {
  const twin = twinOf(e, p.website), cover = e.data.coverage as Coverage | null | undefined, url = twin ?? copied?.url;
  return <>
    {url && <Amber><p>{twin ? <>The website already has an article with this title: <a href={twin} {...out} className="link break-all">{pagePath(twin)}</a>. {hasText(e) ? "If that isn't this article, change" : "Change"} the title, or improve that article instead.</> : <>Most of this text stands on <a href={url} {...out} className="link break-all">{pagePath(url)}</a> already. Google shows only one of the two.</>}</p>
      <div className="mt-2 flex flex-wrap gap-2">{twin && hasText(e) && <form action={articleIsOnWebsite}><Ids c={p.c} e={e} /><input type="hidden" name="url" value={twin} /><SubmitButton className="btn btn-sm">That is this article</SubmitButton></form>}
        <form action={existingArticleRefresh}><Ids c={p.c} e={e} /><input type="hidden" name="existingUrl" value={url} /><SubmitButton className="btn btn-sm" pendingText="Opening…">Improve that article</SubmitButton></form></div></Amber>}
    {cover && <Amber><p>{coveredText(cover)}</p><Link href={`/seo/page-improve?${new URLSearchParams({ client: p.c.id, page: cover.page, keyword: cover.query })}`} className="link">Improve that page</Link></Amber>}
  </>;
}

/** Title, text and everything that goes with them. Saving a topic with a text makes it an article. */
function ArticleForm({ p, e, hits }: { p: Page; e: Item; hits?: AdviceHit[] }) {
  const text = hasText(e), earlier = e.data.earlier as { at?: string } | undefined, host = (p.c.website ?? "").replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const save = p.sites.length ? <SubmitButton name="then" value="approve" className="btn-primary" pendingText="Saving…">Save and open Approvals</SubmitButton> : null;
  const write = <SubmitButton formAction={generateArticle} className={text ? "btn" : "btn-primary"} pendingText={WRITING} blockedReason={p.ai ? undefined : NO_AI} confirm={text ? "The AI writes the whole article again, from the topic and its facts. The text you have now is kept, so you can bring it back." : undefined}>{text ? "Write again with AI" : "Write it with AI"}</SubmitButton>;
  return <form action={saveEditorialArticle} className="space-y-4"><Ids c={p.c} e={e} />
    {e.undecided && <RuleProblems hits={hits} accept />}
    <Field label="Title" hint="The headline on the website. Best under 70 characters."><input name="title" required minLength={5} maxLength={180} defaultValue={e.title} className="input" /></Field>
    <div><span className="label">Article</span><ArticleEditor value={e.article} /></div>
    <details><summary>Title and description for Google</summary><div className="mt-3 space-y-4">
      <Field label="Title in Google" hint="Best under 60 characters. Empty: the title of the article."><input name="seoTitle" maxLength={90} defaultValue={str(e.data.seoTitle)} className="input" /></Field>
      <Field label="Description in Google" hint="Best between 120 and 160 characters."><textarea name="metaDescription" rows={2} maxLength={200} defaultValue={str(e.data.metaDescription)} className="input" /></Field>
      <Field label="End of its address" hint={`Small letters and hyphens, for example ${host || "example.com"}/how-to-choose. Empty: the website makes it from the title.`}><input name="slug" maxLength={180} defaultValue={str(e.data.slug)} className="input" /></Field>
    </div></details>
    <details open={!text}><summary>Topic, facts and keywords</summary><div className="mt-3 space-y-4">
      <Field label="Keywords" hint="Up to 12, separated by commas. The first one matters most."><input name="keywords" defaultValue={e.keywords.join(", ")} className="input" /></Field>
      <Field label="What it should tell, and facts the AI may use" hint="Who it is for, prices, sizes, dates, what the reader should do next. The AI must not invent any."><textarea name="brief" rows={5} maxLength={18000} defaultValue={e.brief} className="input" /></Field>
    </div></details>
    <div className="flex flex-wrap gap-2">{text ? <>{save}<SubmitButton className={save ? "btn" : "btn-primary"} pendingText="Saving…">{save ? "Save only" : "Save"}</SubmitButton>{write}{earlier && <SubmitButton formAction={swapEarlierText} className="btn" pendingText="Saving…">Bring the earlier text back</SubmitButton>}</> : <>{write}<SubmitButton className="btn" pendingText="Saving…">Save</SubmitButton></>}</div>
    {!p.sites.length && text && <p className="text-slate-600">The website isn&apos;t connected, so the Hub can&apos;t send this article. Copy it and publish it there by hand.</p>}
  </form>;
}

/** One action at a set time: the AI writes a topic, or a text somebody has read goes to the website as a draft. */
function PlanForm({ p, e, send = false }: { p: Page; e: Item; send?: boolean }) {
  return <form action={planEditorial} className="mt-3 space-y-4"><Ids c={p.c} e={e} /><input type="hidden" name="intent" value={send ? "delivery" : "generate"} />
    <div className="grid gap-4 sm:grid-cols-2"><Field label="Day"><input name="day" type="date" required defaultValue={p.tomorrow} className="input" /></Field><Field label="Time" hint={zoneLabel(p.tz)}><input name="time" type="time" required defaultValue="09:00" className="input" /></Field></div>
    {send && <Destination sites={p.sites} />}
    {send && <label className="flex items-start gap-2"><input type="checkbox" name="reviewed" required className="mt-1" /> I have read the saved article, its facts and its links.</label>}
    <SubmitButton permission="run_automation" className="btn" pendingText="Saving…">{send ? "Send it then" : "Write it then"}</SubmitButton>
    <p className="text-slate-500">{send ? "The saved text goes to the website as a draft. Somebody publishes it there." : "The AI writes it at that time. Then it waits here for you to read."}</p>
  </form>;
}
/** Asked only where there is a choice. */
function Destination({ sites, provider, blogId }: { sites: Site[]; provider?: string | null; blogId?: string | null }) {
  const blogs = sites.find((s) => s.provider === "shopify")?.blogs ?? [];
  return <>{sites.length > 1 && <Field label="Website"><Select name="provider" defaultValue={provider ?? sites[0].provider} menuLabel="Website" className="input">{sites.map((s) => <option key={s.provider} value={s.provider}>{s.provider === "shopify" ? "Shopify" : "WordPress"}</option>)}</Select></Field>}
    {blogs.length > 1 && <Field label="Blog in Shopify"><Select name="blogId" defaultValue={blogId ?? blogs[0].id} menuLabel="Blog" className="input">{blogs.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}</Select></Field>}</>;
}
const PutAway = ({ p, e, big }: { p: Page; e: Item; big?: boolean }) => <form action={archiveEditorial}><Ids c={p.c} e={e} /><SubmitButton className={big ? "btn" : "btn btn-sm"}>Put away</SubmitButton></form>;

/** An article to read: what is left to do, then the text. Approving it happens in Approvals. */
function TextFold({ p, e, hits }: { p: Page; e: Item; hits?: AdviceHit[] }) {
  const facts = openFactsText(e), better = couldBeBetter(e), wanted = Array.isArray(e.data.factsNeeded) ? e.data.factsNeeded.map(String) : [], twin = twinOf(e, p.website);
  const copied = ((e.data.duplicateReview as { matches?: ContentMatch[] } | undefined)?.matches ?? []).find((m) => m.level === "duplicate" && m.url !== twin && titleKey(m.title) !== titleKey(e.title));
  const similar = contentMatches(e.title, [], "", p.published).filter((m) => m.level === "overlap" && m.url !== copied?.url);
  const todo = todoText(e, { breaksRule: !!hits?.length, twin: !!twin });
  return <Fold id={`article-${e.id}`} title={e.title} hint={[...(todo.length ? todo : [passedOn(e) ? "waits in Approvals" : "ready to read"]), `saved on ${day(e.updatedAt)}`].join(" · ")}><div className="space-y-4 text-sm">
    {(e.error || facts) && <Amber>{e.error && e.error !== facts && <p>{e.error}</p>}{facts && <p>{facts}</p>}</Amber>}
    {!e.undecided && <RuleProblems hits={hits} />}
    <OnSiteAlready p={p} e={{ ...e, data: { ...e.data, coverage: null } }} copied={copied} />
    {better.length > 0 && <details><summary>What would make it better · {better.length}</summary><ul className="mt-2 list-disc space-y-1 pl-5">{better.map((b) => <li key={b}>{b}</li>)}</ul></details>}
    {wanted.length > 0 && <details><summary>Facts only the client knows · {wanted.length}</summary><p className="mt-2 text-slate-600">The AI had no answer to these. With them the article says more than others do.</p><ul className="mt-2 list-disc space-y-1 pl-5">{wanted.map((w) => <li key={w}>{w}</li>)}</ul>
      <div className="mt-3">{e.data.factsAsked ? <Link href={`/seo/facts?client=${p.c.id}`} className="link">They are in {SEO_PAGE.facts}</Link> : <form action={askTheClient}><Ids c={p.c} e={e} /><SubmitButton className="btn btn-sm">Ask the client</SubmitButton></form>}</div></details>}
    {similar.length > 0 && <details><summary>Similar articles on the website · {similar.length}</summary><p className="mt-2 text-slate-600">If one of them answers the same search, improve that one instead. If not, link to them in the text.</p>
      <ul className="mt-2 space-y-2">{similar.map((m) => <li key={m.url} className="flex flex-wrap items-center justify-between gap-2"><a href={m.url} {...out} className="link min-w-0 break-words">{m.title}</a><form action={existingArticleRefresh}><Ids c={p.c} e={e} /><input type="hidden" name="existingUrl" value={m.url} /><SubmitButton className="btn btn-sm" pendingText="Opening…">Improve this one</SubmitButton></form></li>)}</ul></details>}
    <ArticleForm p={p} e={e} hits={hits} />
    {p.sites.length > 0 && !e.undecided && !facts && <Can permission="run_automation"><details><summary>Send it later</summary><PlanForm p={p} e={e} send /></details></Can>}
    {!e.undecided && !twin && <Can permission="edit_content"><details><summary>I published it myself</summary><form action={articleIsOnWebsite} className="mt-3 space-y-4"><Ids c={p.c} e={e} />
      <Field label="Its address on the website" hint="Copy it from the browser. Then it is listed under “On the website”, with its clicks."><input name="url" type="url" required className="input" /></Field><SubmitButton className="btn" pendingText="Saving…">It is published</SubmitButton></form></details></Can>}
    <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4"><CopyText text={`${e.title}\n\n${e.article}`} label="Copy the article" /><PutAway p={p} e={e} /></div>
  </div></Fold>;
}

/** A topic: why it is here, what speaks against it, then one click to have it written. */
function TopicFold({ p, e, hits }: { p: Page; e: Item; hits?: AdviceHit[] }) {
  const reason = str(e.data.reason), twin = twinOf(e, p.website);
  return <Fold id={`article-${e.id}`} title={e.title} hint={topicHint(e, { breaksRule: !!hits?.length, twin: !!twin })}><div className="space-y-4 text-sm">
    {e.error && <Amber><p>{e.error}</p></Amber>}
    <div className="space-y-1 text-slate-600"><p>{topicWhy(e)} {reason}</p>{e.brief && <p className="line-clamp-4 whitespace-pre-line">{e.brief}</p>}{e.keywords.length > 0 && <p>Keywords: {e.keywords.join(", ")}</p>}</div>
    <OnSiteAlready p={p} e={e} />
    {!e.undecided && <RuleProblems hits={hits} />}
    <Can permission="edit_content"><div className="flex flex-wrap items-end gap-2">
      <form action={generateArticle} className={e.undecided && hits?.length ? "w-full" : ""}><Ids c={p.c} e={e} />{e.undecided && <RuleProblems hits={hits} accept />}<SubmitButton className="btn-primary" pendingText={WRITING} blockedReason={p.ai ? undefined : NO_AI}>Write it with AI</SubmitButton></form>
      <PutAway p={p} e={e} big />
    </div></Can>
    <details><summary>Change the topic, or write it yourself</summary><div className="mt-3"><ArticleForm p={p} e={e} hits={hits} /></div></details>
    {p.ai && !e.undecided && <Can permission="run_automation"><details><summary>Let the AI write it later</summary><PlanForm p={p} e={e} /></details></Can>}
  </div></Fold>;
}

/** The website never said whether it got the draft. Only a person can look, and sending it again blindly could make a second one. */
function DidItArrive({ p, e }: { p: Page; e: Item }) {
  const site = p.sites.find((s) => s.provider === (e as { provider?: string | null }).provider) ?? p.sites[0];
  return <Fold id={`article-${e.id}`} title={e.title} hint="look whether it arrived" open><div className="space-y-4 text-sm">
    {e.error && <p>{e.error}</p>}
    {site && <p><a href={draftsUrl(site)} {...out} className="link">Open the drafts of the website <OutArrow /></a></p>}
    <form action={resolveEditorial} className="space-y-4"><Ids c={p.c} e={e} />
      <Field label="Address of the draft" hint="Only if it is there, and only if you want a link to it. It starts with https://."><input name="remoteUrl" type="url" className="input" /></Field>
      <div className="flex flex-wrap gap-2"><SubmitButton permission="run_automation" name="resolution" value="found" className="btn-primary">It is there</SubmitButton><SubmitButton permission="run_automation" name="resolution" value="absent" className="btn" confirm="Did you look among the drafts and the published articles of the website? After this it can be sent again, and a second copy would be made if the first one is there.">It isn&apos;t there</SubmitButton></div>
    </form>
  </div></Fold>;
}

/** New topics: from the AI, or a person's own. `keyword`: what somebody came here to plan. */
function AddTopic({ p, keyword, open }: { p: Page; keyword: string; open: boolean }) {
  return <Can permission="edit_content"><Fold id="add-topic" title="Add a topic" hint="Let the AI suggest some, or type your own" open={open}><div className="grid gap-8 lg:grid-cols-2">
    <form action={addEditorialTopic} className={`space-y-4 ${keyword ? "" : "order-2"}`}><Ids c={p.c} />
      <h3 className="text-sm font-semibold">Your own topic</h3>
      <Field label="Keywords" hint="Up to 12, separated by commas. The first one matters most."><input name="keywords" defaultValue={keyword} className="input" /></Field>
      <Field label="Topic or title" hint="The question the article answers. Leave it empty to start from the first keyword."><input name="title" maxLength={180} className="input" /></Field>
      <Field label="Facts the AI may use" hint="Optional. Who it is for, prices, sizes, dates, what the reader should do next. The AI must not invent any."><textarea name="brief" rows={3} maxLength={18000} className="input" /></Field>
      <div className="flex flex-wrap gap-2"><SubmitButton name="then" value="write" className={keyword ? "btn-primary" : "btn"} pendingText={WRITING} blockedReason={p.ai ? undefined : NO_AI}>Add and write with AI</SubmitButton><SubmitButton className="btn" pendingText="Saving…">Add to the list</SubmitButton></div>
    </form>
    <form action={discoverTopics} className="space-y-4"><Ids c={p.c} />
      <h3 className="text-sm font-semibold">Let the AI suggest topics</h3>
      <p className="text-sm text-slate-600">It looks at {p.c.gscSiteUrl ? "what people search for in Google, " : ""}the client&apos;s goals and what is on the website already.</p>
      <Field label="What they should be about" hint="Optional. A sentence or two. Empty: the client's goals."><textarea name="focus" rows={2} maxLength={2500} className="input" /></Field>
      <SubmitButton className={keyword ? "btn" : "btn-primary"} pendingText="Looking for topics… (up to 3 min)" blockedReason={p.ai ? undefined : NO_AI}>Suggest 3 topics</SubmitButton>
    </form>
  </div></Fold></Can>;
}

/** Articles the AI writes by itself on fixed days. */
function Automation({ p, config, live }: { p: Page; config?: typeof editorialAutomations.$inferSelect; live: boolean }) {
  const on = !!config?.enabled, next = on ? nextRun(config, new Date()) : null, zones = [...new Set([DEFAULT_ZONE, p.tz, ...Intl.supportedValuesOf("timeZone")])];
  return <Fold id="every-week" title="Automatic articles" hint={on ? `On${next ? ` · next one on ${whenText(next, p.tz)}` : ""}${config.deliver ? ` · ${live ? "goes live by itself" : "goes to the website as a draft"}` : ""}` : "Off"}>
    <form action={saveEditorialAutomation} className="space-y-4 text-sm"><Ids c={p.c} />
      <TickMore name="enabled" defaultChecked={on} label={<><strong>Write articles automatically.</strong> On the days you choose, the AI finds one topic and writes the article. It waits here for you to read.</>}>
      <fieldset><legend className="label">Days</legend><div className="flex flex-wrap gap-x-4 gap-y-2">{[1, 2, 3, 4, 5, 6, 0].map((d) => <label key={d} className="flex items-center gap-1.5"><input type="checkbox" name="days" value={d} defaultChecked={config?.days.length ? config.days.includes(d) : d === 1} /> {WEEKDAYS[d].slice(0, 3)}</label>)}</div></fieldset>
      <div className="grid gap-4 sm:grid-cols-2"><Field label="Time"><input name="time" type="time" required defaultValue={config?.time ?? "09:00"} className="input" /></Field>
        <Field label="Time zone"><Select name="timezone" searchable defaultValue={p.tz} menuLabel="Time zone" className="input">{zones.map((z) => <option key={z} value={z}>{z === DEFAULT_ZONE ? "India" : z.replaceAll("_", " ")}</option>)}</Select></Field></div>
      <Field label="What the articles should help with" hint="Optional. Empty: the client's goals."><textarea name="focus" rows={2} maxLength={2500} defaultValue={config?.focus ?? ""} className="input" /></Field>
      {p.sites.length > 0 && <TickMore name="deliver" defaultChecked={config?.deliver ?? false} label="Send each finished article to the website without waiting for me">
        <div className="space-y-4 rounded-lg bg-slate-50 p-4">
          <Destination sites={p.sites} provider={config?.provider} blogId={config?.blogId} />
          <label className="flex items-start gap-2"><input type="checkbox" name="consent" required className="mt-1" /> <span>{live ? <>I agree. <strong>Auto go-live is on for articles, so they are published without anybody reading them.</strong></> : "I agree. The articles arrive as drafts, and somebody publishes them on the website."}</span></label>
          {live && <p><Link href={`/clients/${p.c.id}/edit#autopilot`} className="link">Change that in the autopilot</Link></p>}
        </div></TickMore>}
      </TickMore>
      <SubmitButton permission="run_automation" className="btn-primary" pendingText="Saving…">Save</SubmitButton>
    </form>
  </Fold>;
}

/** Without a client: where an article waits for somebody. */
async function AllClients() {
  const rows = await db.select().from(editorialEntries).where(inArray(editorialEntries.status, ["review", "error", "needs_review"])).orderBy(desc(editorialEntries.updatedAt)).limit(500);
  const waiting = (await activeClients()).map((c) => ({ c, s: sortArticles(rows.filter((r) => r.clientId === c.id)) })).map(({ c, s }) => ({ c, read: [...s.unsure, ...s.read.filter((e) => !passedOn(e))] })).filter((x) => x.read.length);
  return <><ChooseClient path="/seo/article-drafting" why="Articles are planned and written for one client at a time." />
    {waiting.length > 0 && <Card title="Articles to read" className="mt-5" padded={false}><Table head={["Client", "To read", "Waiting since"]}>{waiting.map(({ c, read }) => <tr key={c.id}><td><Link href={`/seo/article-drafting?client=${c.id}`} className="link">{c.name}</Link></td><td>{read.length}</td><td>{day(read.reduce((a, i) => (i.updatedAt < a ? i.updatedAt : a), read[0].updatedAt))}</td></tr>)}</Table></Card>}</>;
}

/** The published articles the Hub read last, without their texts. */
const titlesOf = sql<{ title: string; url: string }[]>`(select coalesce(jsonb_agg(jsonb_build_object('title', a->>'title', 'url', a->>'url')), '[]'::jsonb) from jsonb_array_elements(${siteContentSnapshots.articles}) a)`;
/** An address as Google may write it. */
const spellings = (url: string) => [...new Set([url, url.replace(/\/+$/, ""), url.replace(/\/*$/, "/")])];

/** Search › Pages › New articles: topics worth an article, texts to read, and what became of them. */
export async function ArticleWorkspace({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams, c = await findClient(await selectedClientId(sp));
  const head = <PageHeader title={SEO_PAGE.content} description={`${c ? `${c.name} · ` : ""}Topics worth an article, the texts to read, and what is on the website already.`} />;
  if (!c) return <>{head}<AllClients /></>;
  const asked = one(sp.brief) ?? "", wanted = /^[0-9a-f-]{36}$/i.test(asked) ? asked : null, typed = (one(sp.keyword) ?? "").trim().slice(0, 100);
  const ours = eq(editorialEntries.clientId, c.id), articleIdea = or(eq(contentIdeas.type, "blog"), sql`${contentIdeas.data}->>'tool' = 'article'`);
  const [ai, config, conns, rows, past, ideas, undecided, [run], snaps, autopilot] = await Promise.all([
    isConfigured.ai(),
    db.query.editorialAutomations.findFirst({ where: eq(editorialAutomations.clientId, c.id) }),
    db.select({ provider: siteConnections.provider, siteUrl: siteConnections.siteUrl, data: siteConnections.data }).from(siteConnections).where(eq(siteConnections.clientId, c.id)),
    db.select().from(editorialEntries).where(and(ours, notInArray(editorialEntries.status, ["delivered", "archived"]))).orderBy(desc(editorialEntries.updatedAt)).limit(300),
    // Sent and put away: only what their lines show. A day without a topic holds nothing to bring back.
    db.select({ id: editorialEntries.id, title: editorialEntries.title, status: editorialEntries.status, updatedAt: editorialEntries.updatedAt, occurrence: editorialEntries.occurrence, remote: sql<Record<string, unknown> | null>`${editorialEntries.data}->'remote'` }).from(editorialEntries).where(and(ours, inArray(editorialEntries.status, ["delivered", "archived"]), sql`not (${editorialEntries.article} = '' and ${editorialEntries.brief} = '' and coalesce(${editorialEntries.data}->>'source', '') = 'automation')`)).orderBy(desc(editorialEntries.updatedAt)).limit(300),
    db.select().from(contentIdeas).where(and(eq(contentIdeas.clientId, c.id), articleIdea, or(inArray(contentIdeas.status, ["new", "approved"]), wanted ? eq(contentIdeas.id, wanted) : undefined))).orderBy(desc(contentIdeas.createdAt)).limit(200),
    db.select({ n: sql<number>`count(*)::int` }).from(contentIdeas).where(and(eq(contentIdeas.clientId, c.id), articleIdea, channelCondition("seo"), eq(contentIdeas.status, "new"), ideaOnly(), recentIdea())),
    db.select({ startedAt: jobRuns.startedAt }).from(jobRuns).where(eq(jobRuns.job, "editorial")).orderBy(desc(jobRuns.startedAt)).limit(1),
    db.select({ provider: siteContentSnapshots.provider, siteUrl: siteContentSnapshots.siteUrl, complete: siteContentSnapshots.complete, checkedAt: siteContentSnapshots.checkedAt, error: siteContentSnapshots.error, titles: titlesOf }).from(siteContentSnapshots).where(eq(siteContentSnapshots.clientId, c.id)),
    getSetting(autopilotKey(c.id)),
  ]);

  // The website as it is connected today; a list read from an address the client left doesn't count.
  const read = snaps.filter((s) => (conns.length ? conns.some((x) => x.provider === s.provider && x.siteUrl === s.siteUrl) : s.provider === "public_wordpress" && s.siteUrl === c.website));
  const titles = read.flatMap((s) => s.titles), website: Website = { titles: new Map(titles.map((t) => [titleKey(t.title), t.url])), readAt: read.length && read.every((s) => s.complete) ? new Date(Math.min(...read.map((s) => s.checkedAt.getTime()))) : null }, unread = read.find((s) => !s.complete);
  const tz = config?.timezone ?? DEFAULT_ZONE, now = new Date();
  const p: Page = { c, ai, tz, tomorrow: shiftDay(localDay(now, tz), 1), website, published: titles.map((t) => ({ id: t.url, title: t.title, url: t.url, body: "", keywords: [], publishedAt: null })), sites: conns.map((x) => ({ provider: x.provider, siteUrl: x.siteUrl, blogs: (x.data.blogs ?? []) as Site["blogs"] })) };

  // An idea that became a topic is listed once, as that topic.
  const made = new Map([...rows, ...past].flatMap((e) => (e.occurrence?.startsWith("legacy:") ? [[e.occurrence.slice(7), e.id] as const] : [])));
  const loose = ideas.filter((i) => isArticleIdea(i) && !made.has(i.id) && !isFinished(i)), wantedIdea = loose.find((i) => i.id === wanted);
  const approved = loose.filter((i) => i.status === "approved" && !str(i.data.article).trim()), older = loose.filter((i) => str(i.data.article).trim() && i !== wantedIdea);
  const items: Item[] = [...rows, ...[...(wantedIdea ? [wantedIdea] : []), ...approved.filter((i) => i !== wantedIdea)].map(fromIdea)];
  const s = sortArticles(items), [entryHits, ideaHits, olderHits] = await Promise.all([articleProblems(rows.filter((e) => canEdit(e))), ideaProblems(ideas.filter((i) => items.some((x) => x.ideaId === i.id))), ideaProblems(older)]);
  const hitsOf = (e: Item) => (e.ideaId ? ideaHits : entryHits).get(e.id), against = (e: Item) => !!(e.error || e.data.coverage || hitsOf(e)?.length || twinOf(e, website));
  const topics = orderTopics(s.topics, against), drafts = older.filter((i) => !olderHits.has(i.id));
  const sent = past.filter((e) => e.status === "delivered").map((e) => ({ ...e, data: { remote: e.remote ?? {} } })).map((e) => ({ ...e, at: whereSent(e, website) })), away = past.filter((e) => e.status === "archived");
  const urls = sent.flatMap((e) => (e.at.url ? spellings(e.at.url) : []));
  const stats = new Map((urls.length ? await db.select({ page: pageStats.page, clicks: pageStats.clicks, impressions: pageStats.impressions }).from(pageStats).where(and(eq(pageStats.clientId, c.id), inArray(pageStats.page, urls))) : []).map((r) => [pageKeyOf(r.page), r]));

  // What somebody came here for goes first: the idea, article or keyword in the link.
  const here = (id: string | undefined) => items.find((e) => e.id === id && (s.read.includes(e) || s.topics.includes(e)));
  const opened = here(wantedIdea?.id ?? made.get(wanted ?? "") ?? one(sp.article)) ?? (typed ? items.find((e) => e.keywords.some((k) => titleKey(k) === titleKey(typed)) && (s.read.includes(e) || s.topics.includes(e))) : undefined);
  const keyword = typed && !opened ? typed : "", first = s.unsure[0], text = s.read.find((e) => !passedOn(e)), best = topics.find((e) => !against(e)), planned = s.planned.length > 0 || !!config?.enabled;
  const go = (e: Item, label: string) => <a href={`#article-${e.id}`} className="btn-primary">{label}</a>;
  const write = (e: Item) => (ai ? <form action={generateArticle}><Ids c={c} e={e} /><SubmitButton className="btn-primary" pendingText={WRITING}>Write it with AI</SubmitButton></form> : go(e, "Write it"));
  const readThis = (e: Item) => <NextStepCard title={`Read “${e.title}”`} action={go(e, "Read it")}>{todoText(e, { breaksRule: !!hitsOf(e)?.length, twin: !!twinOf(e, website) }).map((t) => `${t[0].toUpperCase()}${t.slice(1)}. `).join("")}{p.sites.length ? "Change what you like, then send it to Approvals." : "Change what you like, then copy it to the website."}</NextStepCard>;
  const topic = (e: Item) => <TopicFold key={e.id} p={p} e={e} hits={hitsOf(e)} />, article = (e: Item) => <TextFold key={`${e.id}:${e.updatedAt.getTime()}`} p={p} e={e} hits={hitsOf(e)} />;
  return <>
    {head}
    <Flash sp={sp} />
    {!ai && <div role="note" className="setup-notice"><span><strong>The AI isn&apos;t set up</strong>, so it can&apos;t suggest topics or write.</span><Link href="/settings?tab=ai">Set it up</Link></div>}
    {!conns.length && <div role="note" className="setup-notice"><span><strong>The website isn&apos;t connected</strong>, so an article has to be copied there by hand.</span><Link href={`/clients/${c.id}/edit#site-connections`}>Connect it</Link></div>}
    {conns.length > 0 && unread && <div role="note" className="setup-notice"><span><strong>The articles on the website can&apos;t be read</strong>, so the Hub can&apos;t warn you before a second one on the same subject.</span><Link href={`/clients/${c.id}/edit#site-connections`}>Check the connection</Link></div>}
    {planned && stalled(run?.startedAt ?? null, now) && <div role="note" className="setup-notice"><span><strong>Nothing planned happens at the moment.</strong> The Hub&apos;s schedule {run ? `last ran on ${prettyDate(run.startedAt)}` : "has not run yet"}.</span><Link href="/settings/automation">See why</Link></div>}
    {s.missed.length > 0 && <div role="note" className="setup-notice"><span><strong>No automatic article {s.missed.length === 1 ? `on ${day(s.missed[0].createdAt)}` : `on ${s.missed.length} days, last on ${day(s.missed[0].createdAt)}`}.</strong> {s.missed[0].error}</span><form action={hideMissedDays}><Ids c={c} /><SubmitButton className="btn btn-sm">OK, hide it</SubmitButton></form></div>}

    {opened && hasText(opened) ? readThis(opened)
      : opened ? <NextStepCard title={`Write “${opened.title}”`} action={against(opened) ? go(opened, "See the topic") : write(opened)}>{topicWhy(opened)}{against(opened) ? " Read first what speaks against it." : ""}</NextStepCard>
      : keyword ? <NextStepCard title={`Plan an article for “${keyword}”`} action={<a href="#add-topic" className="btn-primary">Add the topic</a>}>Say what it should tell, or let the AI write it right away.</NextStepCard>
      : first ? <NextStepCard title={`Look whether “${first.title}” arrived on the website`} action={go(first, "How to check")}>The website did not say whether it got this article. Nothing is sent again until you have looked.</NextStepCard>
      : text ? readThis(text)
      : best ? <NextStepCard title={`Write “${best.title}”`} action={write(best)}>{topicWhy(best)}</NextStepCard>
      : ai ? <NextStepCard title="Find a topic for the next article" action={<form action={discoverTopics}><Ids c={c} /><SubmitButton className="btn-primary" pendingText="Looking for topics… (up to 3 min)">Suggest 3 topics</SubmitButton></form>}>The AI looks at {c.gscSiteUrl ? "what people search for in Google, " : ""}the client&apos;s goals and what is on the website already.</NextStepCard>
      : <NextStepCard title="Add a topic for the next article" action={<a href="#add-topic" className="btn-primary">Add a topic</a>}>Type what it is about, then write it here.</NextStepCard>}

    {s.busy.length > 0 && <p className="mb-6 text-sm text-slate-600">{s.busy.map((e) => `${busyText(e)}.`).join(" ")} This takes a few minutes. Reload the page to see it.</p>}
    {s.unsure.length > 0 && <section id="unsure" aria-labelledby="unsure-title" className="mb-8"><h2 id="unsure-title" className="text-base font-semibold">Did these arrive on the website?</h2><div className="fold-list is-close">{s.unsure.map((e) => <DidItArrive key={e.id} p={p} e={e} />)}</div></section>}
    {s.read.length > 0 && <section aria-labelledby="articles-title" className="mb-8"><h2 id="articles-title" className="text-base font-semibold">Articles to read</h2><Few rows={s.read} show={article} word="article" /></section>}
    {(topics.length > 0 || (undecided[0]?.n ?? 0) > 0) && <section id="topics" aria-labelledby="topics-title" className="mb-8"><h2 id="topics-title" className="text-base font-semibold">Topics</h2>
      {(undecided[0]?.n ?? 0) > 0 && <p className="text-sm text-slate-500">{undecided[0].n} {plural(undecided[0].n, "idea")} for {undecided[0].n === 1 ? "an article waits" : "articles wait"} for a yes or no in <Link href={`/seo/opportunities?client=${c.id}`} className="link">{SEO_PAGE.opportunities}</Link>.</p>}
      {topics.length > 0 && <Few rows={topics} show={topic} word="topic" />}</section>}

    <div className="fold-list mb-6">
      <AddTopic p={p} keyword={keyword} open={!!keyword || (!items.length && !ai)} />
      {s.planned.length > 0 && <Fold id="planned" title="Planned" hint={`${s.planned.length} · next on ${s.planned[0].scheduledAt ? whenText(s.planned[0].scheduledAt, tz) : "its day"}`}><ul className="divide-y divide-slate-100 text-sm">{s.planned.map((e) => <li key={e.id} id={`article-${e.id}`} className="py-3 first:pt-0 last:pb-0">
        <div className="flex flex-wrap items-center justify-between gap-2"><div className="min-w-0 flex-1"><p className="font-semibold">{e.title}</p><p className="text-slate-600">{planText(e, tz)}</p></div><form action={cancelEditorial}><Ids c={c} e={e} /><SubmitButton permission="run_automation" className="btn btn-sm">Cancel</SubmitButton></form></div>
        {hasText(e) && <details className="mt-1"><summary>Read it</summary><div className="article-prose mt-2" dangerouslySetInnerHTML={{ __html: articleToHtml(e.article) }} /></details>}</li>)}</ul></Fold>}
      <Fold id="sent" title="On the website" hint={sent.length ? [`${count(sent.length, "article")} from here`, ...(sent.some((e) => e.at.state === "draft") ? [`${sent.filter((e) => e.at.state === "draft").length} still to publish there`] : [])].join(" · ") : titles.length ? `${count(titles.length, "article")} there, none from here yet` : "None from here yet"}><div className="space-y-4 text-sm">
        {sent.length > 0 && <ul className="divide-y divide-slate-100">{sent.slice(0, 50).map((e) => { const url = e.at.url, numbers = url ? stats.get(pageKeyOf(url)) : undefined, r = remoteOf(e), live = e.at.state === "live"; return <li key={e.id} className="py-3 first:pt-0 last:pb-0">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1"><strong>{url ? <a href={url} {...out} className="hover:underline">{e.title}</a> : e.title}</strong><Badge tone={live ? "green" : e.at.state === "draft" ? "amber" : "gray"}>{live ? "Live" : e.at.state === "draft" ? "Draft on the website" : "Sent"}</Badge><span className="text-slate-500">{r.byHand ? "published by hand" : r.at ? `${e.at.state === "sent" ? "" : live && !url ? "published " : "sent "}on ${day(r.at)}` : ""}</span>
            {url ? <Link href={`/seo/page-improve?${new URLSearchParams({ client: c.id, page: url })}`} className="link">Everything about it</Link> : r.url && /^https:\/\//.test(r.url) && <a href={r.url} {...out} className="link">{e.at.state === "draft" ? "Publish it there" : "Open it there"} <OutArrow /></a>}</div>
          {numbers && <p className="text-slate-600">{clicksText(numbers)}</p>}
          {!live && r.seo && !/ set\.$/.test(r.seo) && <p className="text-slate-600">{r.seo}</p>}</li>; })}</ul>}
        {sent.length > 50 && <p className="text-slate-500">The newest 50 are shown.</p>}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 first:border-0 first:pt-0"><p className="min-w-[14rem] flex-1 text-slate-600">{website.readAt ? `The Hub read ${count(titles.length, "published article")} there on ${prettyDate(website.readAt)}. New titles are compared with them.` : unread ? `The website could not be read on ${prettyDate(unread.checkedAt)}.${titles.length ? " New titles are compared with what was read before that." : ""}` : "The Hub has not read the published articles yet. It does so before it suggests or writes one."}</p>
          <form action={refreshPublishedInventory}><Ids c={c} /><SubmitButton className="btn btn-sm" pendingText="Reading the website…">{website.readAt || unread ? "Read the website again" : "Read the website now"}</SubmitButton></form></div>
      </div></Fold>
      <Automation p={p} config={config} live={parseAutopilot(autopilot).modes.articles.live} />
      {drafts.length > 0 && <Fold title="Older drafts" hint={`${drafts.length} · texts saved with older ideas`}><ul className="space-y-2 text-sm">{drafts.map((i) => <li key={i.id} className="flex flex-wrap items-center justify-between gap-2"><span className="min-w-0 flex-1">{i.title} <span className="text-slate-500">· {day(i.createdAt)}</span></span><div className="flex gap-2"><form action={openSavedIdea}><Ids c={c} e={fromIdea(i)} /><SubmitButton className="btn btn-sm" pendingText="Opening…">Read it here</SubmitButton></form><PutAway p={p} e={fromIdea(i)} /></div></li>)}</ul></Fold>}
      {away.length > 0 && <Fold title="Put away" hint={`${num(away.length)} · topics and articles you didn't want`}><ul className="space-y-2 text-sm">{away.slice(0, 50).map((e) => <li key={e.id} className="flex flex-wrap items-center justify-between gap-2"><span className="min-w-0 flex-1">{e.title} <span className="text-slate-500">· {day(e.updatedAt)}</span></span><form action={bringBackEditorial}><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="id" value={e.id} /><SubmitButton className="btn btn-sm">Bring back</SubmitButton></form></li>)}</ul>{away.length > 50 && <p className="mt-3 text-sm text-slate-500">The newest 50 are shown.</p>}</Fold>}
    </div>
    <OpenFold />
  </>;
}
