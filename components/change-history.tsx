import Link from "@/components/client-link";
import type { Client, SeoChange } from "@/lib/db";
import { changeHistory, changeTexts, teamNames } from "@/lib/change-history";
import { byName, cameFrom, fieldName, FILTERS, filterLines, filterOf, nextNeed, STATE, type Filter, type HistoryChange, type Line, type State } from "@/lib/change-history-rules";
import { indiaDay } from "@/lib/dates";
import { num } from "@/lib/format";
import { changePairs } from "@/lib/onpage/change-view";
import { textOf } from "@/lib/onpage/blocks";
import { FIELDS } from "@/lib/onpage/fields";
import { SEO_PLUGIN } from "@/lib/onpage/approval-rules";
import { siteAnswer } from "@/lib/onpage/live-rules";
import { getRepo } from "@/lib/onpage/repos";
import { pagePath } from "@/lib/page-workbench-rules";
import { activeClients, findClient, one, selectedClientId, type SP } from "@/lib/queries";
import { SEO_PAGE } from "@/lib/seo-pages";
import { getConnection, publicView } from "@/lib/site-connections";
import { checkWpPlugin, proposeManualChange, rejectOnpage, reopenOnpage, resubmitOnpage, rollbackOnpage, sendPrNow, verifyOnpage } from "@/app/(app)/onpage/actions";
import { undoSeoIdea } from "@/app/(app)/channels/actions";
import { ChangePair } from "./change-pair";
import { CopyText } from "./channel-tools";
import { SubmitButton } from "./client-widgets";
import { Value } from "./onpage";
import { OpenFold } from "./open-fold";
import { Can } from "./permissions";
import { Select } from "./select";
import { Badge, Card, Empty, Field, Flash, Fold, NextStepCard, Numbers, PageHeader } from "./ui";

/** How many lines are shown at first, and how many more with each press. */
const SHOWN = 30;
const TREND: Partial<Record<string, string>> = { improved: "trend-good", worse: "trend-bad" };
const out = { target: "_blank", rel: "noreferrer", className: "link" } as const;
const IST = { timeZone: "Asia/Kolkata" } as const;
/** The year only when it is not the one that is clear from the screen. */
const shortDay = (d: Date, year = indiaDay(new Date()).slice(0, 4)) => d.toLocaleDateString("en-IN", { ...IST, day: "numeric", month: "short", ...(indiaDay(d).startsWith(year) ? {} : { year: "numeric" }) });
const clock = (d: Date) => d.toLocaleString("en-IN", { ...IST, day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
const monthOf = (d: Date) => d.toLocaleDateString("en-IN", { ...IST, month: "long", year: "numeric" });
const small = (t: string) => (/^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t);

type Text = { before: string; after: string };
type Ctx = { c: Pick<Client, "id" | "name">; back: string; people: Map<string, string> };
/** The way back after a button: the same list, with this change open. */
const Ids = ({ ids, back }: { ids: string[]; back: string }) => <>{ids.map((id) => <input key={id} type="hidden" name="id" value={id} />)}<input type="hidden" name="back" value={`${back}#h-${ids[0]}`} /></>;

/** What stands left and right: a text that is not on the site yet has no "before". */
const sidesOf = (state: State): [string, string] => (["live", "checking", "not_seen", "replaced", "undone"].includes(state) ? ["Before", "After"] : state === "rejected" ? ["On the page", "Suggested"] : ["Now", "New"]);
/** What was there and what came in its place. */
function BeforeAfter({ r, t, sides }: { r: HistoryChange; t: Text; sides: [string, string] }) {
  if (r.field === "redirect") return <p className="text-sm">{pagePath(r.target.from ?? r.url)} sends visitors to <a href={t.after} {...out} className="link break-all">{t.after}</a></p>;
  const pairs = changePairs({ field: r.field, source: r.source, ...t }), one = (p: { before: string; after: string }, n: number, all = true) => <ChangePair key={n} label={all ? `Paragraph ${n + 1}` : "Paragraph"} before={p.before} after={p.after} sides={sides} />;
  if (pairs.length) return <div className="space-y-3">{pairs.slice(0, 3).map((p, n) => one(p, n, pairs.length > 1))}
    {pairs.length > 3 && <details><summary>{pairs.length - 3} more {pairs.length === 4 ? "paragraph" : "paragraphs"}</summary><div className="space-y-3">{pairs.slice(3).map((p, n) => one(p, n + 3))}</div></details>}</div>;
  const both = <div className="grid gap-2 md:grid-cols-2"><div className="change-box"><div className="change-side">{sides[0]}</div><Value v={t.before} field={r.field} /></div><div className="change-box is-new"><div className="change-side">{sides[1]}</div><Value v={t.after} field={r.field} /></div></div>;
  // Code is only read when something is wrong with it.
  return r.field === "schema" || r.field === "site_file" ? <details><summary>Show the code</summary>{both}</details> : both;
}

/** The buttons that belong to one change alone. */
function ChangeButtons({ r, t, l, back }: { r: HistoryChange; t?: Text; l: Line; back: string }) {
  const live = ["live", "checking", "not_seen"].includes(l.state), again = l.state === "rejected" || (l.state === "undone" && !r.applied.revertPrUrl);
  const undo = r.route !== "manual" && !!r.route && (live || (l.state === "pull_request" && !!r.applied.edit));
  const copy = l.state === "by_hand" && t ? changePairs({ field: r.field, source: r.source, ...t }).map((p) => textOf(p.after)).join("\n\n") || t.after : null;
  return <>
    {copy && <CopyText text={copy} label="Copy the new text" />}
    {l.state === "by_hand" && <form action={rejectOnpage}><Ids ids={[r.id]} back={back} /><SubmitButton className="btn btn-sm" confirm="Take this off the list? Nothing changes on the website, and it can go back to Approvals later.">Not needed</SubmitButton></form>}
    {undo && <form action={rollbackOnpage}><Ids ids={[r.id]} back={back} /><SubmitButton permission="publish_content" className="btn btn-sm" pendingText="Rolling back…" confirm={live ? `Put the earlier ${small(fieldName(r.field))} back on the website?` : "Take this change out of the pull request?"}>{live ? "Roll back" : "Take out"}</SubmitButton></form>}
    {again && <form action={reopenOnpage}><Ids ids={[r.id]} back={back} /><SubmitButton className="btn btn-sm" pendingText="…">Back to Approvals</SubmitButton></form>}
  </>;
}

/** The picture an alt text belongs to. */
const Picture = ({ r }: { r: HistoryChange }) => (r.target.src ? <a href={r.target.src} {...out} className="link break-all">{r.target.src.split("/").pop()}</a> : <>Image</>);
/** The changes of a line: what each one did to the page, and what can be done about it. */
function Changes({ l, texts, back }: { l: Line; texts: Map<string, Text>; back: string }) {
  const many = l.changes.length > 1, check = ["by_hand", "checking", "not_seen"].includes(l.state), read = l.state === "live";
  return <>
    {l.changes.map((r, n) => { const t = texts.get(r.id); return <div key={r.id} id={n ? `h-${r.id}` : undefined} className="space-y-2">
      {many && <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">{r.field === "alt" ? <Picture r={r} /> : fieldName(r.field)}</h3><div className="flex flex-wrap gap-2"><ChangeButtons r={r} t={t} l={l} back={back} /></div></div>}
      {r.error && ["by_hand", "failed", "not_seen"].includes(l.state) && <p className="text-sm text-amber-700">{siteAnswer(r.error)}</p>}
      {!many && r.field === "alt" && <p className="text-sm"><Picture r={r} /></p>}
      {t && <BeforeAfter r={r} t={t} sides={sidesOf(l.state)} />}
    </div>; })}
    <div className="flex flex-wrap gap-2 empty:hidden">
      {check && <form action={verifyOnpage}><Ids ids={l.changes.map((r) => r.id)} back={back} /><SubmitButton className={l.state === "checking" ? "btn btn-sm" : "btn-primary btn-sm"} pendingText="Checking…">Check now</SubmitButton></form>}
      {!many && <ChangeButtons r={l.changes[0]} t={texts.get(l.changes[0].id)} l={l} back={back} />}
      {read && <form action={resubmitOnpage}><Ids ids={[l.id]} back={back} /><SubmitButton permission="run_automation" className="btn btn-sm" pendingText="Sending…">Ask Google and Bing to read it again</SubmitButton></form>}
    </div>
  </>;
}

/** What the change did to the clicks, or when that can be seen. */
function Result({ l }: { l: Line }) {
  const on = l.state === "live" || l.state === "done", bad = on && l.result?.verdict === "worse";
  if (l.result) return <p className="text-sm"><strong className={TREND[l.result.verdict]}>{l.result.label}</strong>: {l.result.text}. {l.result.more}{bad && <> <Link href={`/seo/page-improve?${new URLSearchParams({ client: l.clientId, page: l.page })}`} className="link">Write a better one</Link>{l.changes.length > 0 && ", or roll it back"}.</>}</p>;
  if (!l.due) return null;
  return <p className="text-sm text-slate-600">{l.due > new Date() ? `The first result can be there on ${shortDay(l.due)}.` : "Long enough ago for a result. It comes with the next daily check."}</p>;
}

const THROUGH = { wordpress: "through the WordPress plugin", shopify: "through Shopify", github: "through a pull request on GitHub", manual: "" };
/** Who and how, in one line. */
function Trail({ l, people }: { l: Line; people: Ctx["people"] }) {
  const r = l.changes[0], no = l.state === "rejected", who = byName(no ? String(r.applied.rejectedBy ?? "") : r.approvedBy, people), undoneBy = l.state === "undone" ? byName(String(r.applied.undoneBy ?? ""), people) : "";
  const parts = [cameFrom(r), no ? (who ? `rejected by ${who}` : "") : r.approvedAt ? `approved${who ? ` by ${who}` : ""} on ${clock(r.approvedAt)}` : "", r.route && !no ? THROUGH[r.route] : ""].filter(Boolean);
  return <p className="text-xs text-slate-500">{parts.join(", ")}.{undoneBy && ` Rolled back by ${undoneBy}.`}</p>;
}

/** Work that was marked as done without going through Approvals. */
function DoneByHand({ l, c, back }: Ctx & { l: Line }) {
  const i = l.ideas[0], d = i.data, pick = d.selected as { title?: string; description?: string } | undefined, shop = d.applied as { undoneAt?: string; before?: { title?: string; description?: string }; after?: { title?: string; description?: string } } | undefined;
  const title = shop?.after?.title ?? pick?.title ?? d.title, text = shop?.after?.description ?? pick?.description ?? d.metaDescription;
  const box = (label: string, t: unknown, s: unknown, isNew = false) => <div className={`change-box${isNew ? " is-new" : ""}`}><div className="change-side">{label}</div><p className="font-semibold">{String(t ?? "")}</p><p>{String(s ?? "")}</p></div>;
  return <>
    {i.type !== "refresh" && !!(title || text) && <div className="grid gap-2 md:grid-cols-2">{shop?.before && box("Before", shop.before.title, shop.before.description)}{box(shop?.before ? "After" : "New title and description", title, text, true)}</div>}
    {shop && !shop.undoneAt && <Can permission="edit_content"><form action={undoSeoIdea}><input type="hidden" name="channel" value="seo" /><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="id" value={i.id} /><input type="hidden" name="returnTo" value={back} /><SubmitButton className="btn btn-sm" pendingText="Undoing…" confirm="Put the earlier title and description back on Shopify?">Undo on Shopify</SubmitButton></form></Can>}
  </>;
}

/** One line of the list: what changed where, its state, its result. Everything else is behind the click. */
function HistoryLine({ l, texts, several, open, ...x }: Ctx & { l: Line; texts: Map<string, Text>; /** Lines of more than one client. */ several: boolean; open: boolean }) {
  const s = STATE[l.state], pr = l.changes.map((r) => r.applied.prUrl).find((u): u is string => typeof u === "string"), undoPr = l.changes.map((r) => r.applied.revertPrUrl).find((u): u is string => typeof u === "string");
  const unseen = l.state === "undone" && l.changes.some((r) => r.applied.undoSeen === false);
  return <Fold id={`h-${l.id}`} open={open} title={<>{l.what} · <span className="font-medium [overflow-wrap:anywhere]">{pagePath(l.page)}</span></>} hint={<>{several && `${x.c.name} · `}<Badge tone={s.tone}>{s.label}</Badge> {s.since} {shortDay(l.at, indiaDay(l.at).slice(0, 4))}{l.result && <> · <span className={TREND[l.result.verdict]}>{l.result.label}</span>{l.result.verdict !== "not_enough_data" && `: ${l.result.text}`}</>}</>}>
    <div className="space-y-4">
      <p className="text-sm"><a href={l.page} {...out}>Open the page</a> · <Link href={`/seo/page-improve?${new URLSearchParams({ client: l.clientId, page: l.page })}`} className="link">Everything about it</Link></p>
      {l.state === "failed" && <p className="text-sm">Not on the website. <Link href={`/inbox?tab=website&client=${l.clientId}`} className="link">Open it in Approvals</Link></p>}
      {l.state === "held" && <p className="text-sm">Approved, not on the website yet. <Link href={`/inbox?tab=website&client=${l.clientId}#ready-to-go-live`} className="link">Press Go live in Approvals</Link></p>}
      {l.state === "waiting" && <p className="text-sm text-slate-600">{l.changes.some((r) => r.status === "queued") ? "Goes out with the next pull request." : "Being sent to the website."}</p>}
      {l.state === "not_seen" && !l.changes.some((r) => r.error) && <p className="text-sm text-amber-700">Sent more than a day ago, but the live page doesn&apos;t show it. A cache, the theme or a page builder may be in the way.</p>}
      {l.state === "pull_request" && pr && <p className="text-sm"><a href={pr} {...out}>Open the pull request</a>. It goes live once your developer merges it.</p>}
      {l.state === "replaced" && l.later && <p className="text-sm text-slate-600">A newer {small(fieldName(l.later.field))} went live on {shortDay(l.later.appliedAt ?? l.later.verifiedAt ?? l.later.createdAt)}, so this one is no longer on the page.</p>}
      {unseen && <p className="text-sm text-amber-700">After the undo the live page still showed the newer text. Open the page and look.</p>}
      {undoPr && <p className="text-sm"><a href={undoPr} {...out}>Open the pull request of the undo</a>. The earlier text is back once your developer merges it.</p>}
      <Result l={l} />
      {l.changes.length ? <><Changes l={l} texts={texts} back={x.back} /><Trail l={l} people={x.people} /></> : <DoneByHand l={l} {...x} />}
    </div>
  </Fold>;
}

/** What one client's website is connected through, and a change typed in by hand. */
async function ClientTools({ c, back, queued }: { c: Client; back: string; queued: number }) {
  const [wp, shop, repo] = await Promise.all([getConnection(c.id, "wordpress"), getConnection(c.id, "shopify"), getRepo(c.id)]);
  const plugin = wp ? publicView(wp).data.dbsPlugin ?? null : null, hid = <><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="back" value={back} /></>;
  const ways = [wp && plugin && "the DBS plugin on WordPress", shop && "Shopify", repo && "pull requests on GitHub"].filter((w): w is string => !!w);
  return <div className="fold-list">
    <Can permission="edit_content"><Fold title="Add a change by hand" hint="Any title, heading, redirect or other spot. It goes to Approvals first"><form action={proposeManualChange} className="grid gap-4 sm:grid-cols-2">{hid}
      <Field label="Page address" hint="The full address of one page on the client's website."><input name="url" required className="input" placeholder={c.website ?? "https://"} /></Field>
      <Field label="What to change"><Select name="field" aria-label="What to change" className="input">{(["title", "meta", "h1", "alt", "canonical", "noindex", "og_title", "og_description", "schema", "redirect"] as const).map((f) => <option key={f} value={f}>{FIELDS[f].label}</option>)}</Select></Field>
      <div className="sm:col-span-2"><Field label="New value" hint="The full new text. For a redirect: the page to send visitors to. For indexing: index or noindex."><textarea name="after" required rows={2} className="input" /></Field></div>
      <Field label="Image address" hint="For alt text only: the full address of the picture."><input name="src" className="input" /></Field>
      <Field label="Reason" hint="Why it is worth changing, in one line. The approver reads it."><input name="reason" className="input" /></Field>
      <label className="flex items-start gap-2 text-sm text-slate-600 sm:col-span-2"><input type="checkbox" name="acceptRisk" value="1" className="mt-1" />Redirects only: save it even if the old page loses clicks or rankings. Leave empty to check first.</label>
      <div><SubmitButton className="btn-primary" pendingText="Saving…">Send to Approvals</SubmitButton></div>
    </form></Fold></Can>
    <Fold id="route" title="How changes reach the website" hint={ways.length ? `Through ${ways.join(" and ")}` : "By hand: no website is connected"}><div className="space-y-3 text-sm">
      <p>{ways.length ? `Approved changes go live through ${ways.join(" and ")}.` : "Approved changes become tasks to make by hand, until the website is connected."} <Link href={`/clients/${c.id}/edit#onpage-routes`} className="link">{ways.length ? "Change the connections" : "Connect the website"}</Link></p>
      {plugin && <p>Plugin version {plugin.version}{SEO_PLUGIN[plugin.engine] ? `. It writes titles and descriptions into ${SEO_PLUGIN[plugin.engine]}` : ""}.</p>}
      {wp && !plugin && <p className="text-amber-700">WordPress is connected, but the DBS plugin was not found on it. <a href="/api/wp-plugin" className="link">Download the plugin</a>, install it, then press Check plugin.</p>}
      {repo && <p>Pull requests go to {repo.repo} ({repo.branch}), {repo.batching === "each" ? "one for each change" : "one a week with everything approved"}.{repo.lastError && <span className="block text-red-700">{repo.lastError}</span>}</p>}
      <div className="flex flex-wrap gap-2">
        {wp && <form action={checkWpPlugin}>{hid}<SubmitButton permission="manage_clients" className="btn btn-sm" pendingText="Checking…">Check plugin</SubmitButton></form>}
        {repo && queued > 0 && <form action={sendPrNow}>{hid}<SubmitButton permission="publish_content" className="btn btn-sm" pendingText="Sending…">Send the pull request now ({queued})</SubmitButton></form>}
      </div>
    </div></Fold>
  </div>;
}

/** Search > History & results: every website change on one line, what still needs a person, and what each one did to the clicks. */
export async function ChangeHistory({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams, client = await findClient(await selectedClientId(sp)), list = client ? [client] : await activeClients();
  const [{ lines, drafts: waiting }, people] = await Promise.all([changeHistory(list), teamNames()]), drafts = [...waiting.values()].reduce((a, n) => a + n, 0), byId = new Map(list.map((c) => [c.id, c]));
  const filter = filterOf(one(sp.status)), rows = filterLines(lines, filter), limit = Math.min(1000, Math.max(SHOWN, Number(one(sp.n)) || 0)), shown = rows.slice(0, limit);
  const texts = await changeTexts(shown.flatMap((l) => l.changes.map((r) => r.id)));
  const href = (f: Filter, n?: number) => `/seo/changes?${new URLSearchParams({ ...(client ? { client: client.id } : {}), status: f, ...(n ? { n: String(n) } : {}) })}`, back = href(filter, limit > SHOWN ? limit : undefined);
  const count = (f: Filter) => filterLines(lines, f).length, measured = (["improved", "worse", "same", "little", "later"] as const).map((f) => ({ f, n: count(f) })), need = nextNeed(lines);
  const inbox = `/inbox?tab=website${client ? `&client=${client.id}` : ""}`, pr = need?.where === "github" ? need.lines.flatMap((l) => l.changes).map((r) => r.applied.prUrl).find((u): u is string => typeof u === "string") : undefined;
  const queued = lines.flatMap((l) => l.changes).filter((r: Pick<SeoChange, "status" | "applied">) => r.status === "queued" && !r.applied.prUrl).length;
  const months = [...new Set(shown.map((l) => monthOf(l.at)))];
  return <>
    <PageHeader title={SEO_PAGE.changes} description={`${client ? `${client.name} · ` : ""}What changed on the website, and what it did to the clicks from Google.`} />
    <Flash sp={sp} /><OpenFold />
    {need ? <NextStepCard title={`${!client && new Set(need.lines.map((l) => l.clientId)).size === 1 ? `${byId.get(need.lines[0].clientId)?.name}: ` : ""}${need.title}`} action={pr ? <a href={pr} target="_blank" rel="noreferrer" className="btn-primary">Open the pull request</a> : <Link href={need.where === "approvals" ? `${inbox}${need.state === "held" ? "#ready-to-go-live" : ""}` : href(need.state === "worse" ? "worse" : "open")} className="btn-primary">{need.where === "approvals" ? "Open Approvals" : need.lines.length === 1 ? "Show it" : "Show them"}</Link>}>{need.text}</NextStepCard>
      : drafts > 0 && <NextStepCard title={drafts === 1 ? "One change waits for your approval" : `${drafts} changes wait for your approval`} action={<Link href={inbox} className="btn-primary">Open Approvals</Link>}>Nothing goes on the website before that.</NextStepCard>}
    {client && !client.gscSiteUrl ? lines.length > 0 && <div role="note" className="setup-notice"><span><strong>No results yet</strong> for {client.name}. Search Console shows what a change did to the clicks.</span><Link href={`/clients/${client.id}/edit#channels`}>Connect it</Link></div>
      : measured.some((m) => m.n) && <Numbers className="mb-5" cells={measured.map(({ f, n }) => ({ label: FILTERS[f], value: num(n), ...(n ? { href: href(f) } : {}), ...(f === "later" && n ? { hint: "First result about five weeks after it went live" } : {}) }))} />}
    {lines.length > 0 && <nav className="queue-filters" aria-label="Filter the history">{(["all", "open", "live", "undone", ...(measured.some((m) => m.f === filter) ? [filter] : [])] as Filter[]).map((f) => ({ f, n: count(f) })).filter(({ f, n }) => f === "all" || f === filter || n > 0).map(({ f, n }) => <Link key={f} href={href(f)} aria-current={f === filter ? "page" : undefined}>{FILTERS[f]} <span>{num(n)}</span></Link>)}</nav>}
    {!shown.length ? <Card><Empty title={lines.length ? "Nothing here" : "No changes yet"}>{lines.length ? <Link href={href("all")} className="link">Show everything</Link> : <>A change is listed here once it is approved. The <Link href="/seo/queue" className="link">to-do list</Link> says what to change first.</>}</Empty></Card>
      : months.map((m) => <section key={m}><h2 className="mb-2 mt-5 text-sm font-semibold text-slate-500">{m}</h2><div className="grid gap-2.5">{shown.filter((l) => monthOf(l.at) === m).map((l) => <HistoryLine key={l.id} l={l} c={byId.get(l.clientId)!} texts={texts} back={back} people={people} several={!client} open={rows.length === 1} />)}</div></section>)}
    {rows.length > shown.length && <p className="mt-4 text-center"><Link href={href(filter, limit + SHOWN)} scroll={false} className="btn">{rows.length - shown.length > SHOWN ? `Show ${SHOWN} older (${num(rows.length - shown.length)} left)` : rows.length - shown.length === 1 ? "Show the oldest" : `Show the other ${rows.length - shown.length}`}</Link></p>}
    {client && <ClientTools c={client} back={back} queued={queued} />}
  </>;
}
