import Link from "./client-link";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db, alerts, type Client } from "@/lib/db";
import { SECURITY } from "@/lib/alert-recheck-rules";
import { indiaDay, prettyDate } from "@/lib/dates";
import { count, num } from "@/lib/format";
import { findClient, selectedClientId, type SP } from "@/lib/queries";
import { SEO_PAGE } from "@/lib/seo-pages";
import { workflowRow } from "@/lib/seo-sop";
import type { Ticks } from "@/lib/seo-sop-steps";
import { getSetting } from "@/lib/settings";
import { getConnection } from "@/lib/site-connections";
import { healthNext, healthSays, linkKey, pageKey, pagesWithHidden, savedHealth, type Health, type HealthNext } from "@/lib/hack-check-rules";
import type { WpSnapshot } from "@/lib/site-security-rules";
import type { SpamPageRow } from "@/lib/spam-rules";
import { platformOf } from "@/lib/website-type";
import { healthCheck, markHealthFine, tickItem } from "@/app/(app)/seo/sop-actions/actions";
import { ChooseClient } from "./choose-client";
import { SubmitButton } from "./client-widgets";
import { OpenFold } from "./open-fold";
import { Can } from "./permissions";
import { Card, Flash, Fold, NextStepCard, PageHeader } from "./ui";

const here = "/seo/site-check", day = (iso: string) => prettyDate(indiaDay(new Date(iso)));
const moment = (iso: string) => `${day(iso)}, ${new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" })}`;
const decoded = (u: string) => { try { return decodeURI(u); } catch { return u; } };
const Out = ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href} target="_blank" rel="noreferrer nofollow" className="link break-all">{children} ↗</a>;
const ALERT_TITLE: Record<(typeof SECURITY)[number], string> = { wp_new_admin: "Check the new admin user", wp_plugins_changed: "Check what changed in the plugins", posts_unpublished: "Check the pages that were taken down" };

const SURE = "Is this page really the client's own? It won't be listed again.";
const Ids = ({ c }: { c: Client }) => <><input type="hidden" name="clientId" value={c.id} /><input type="hidden" name="back" value={here} /></>;
function FineButton({ c, of, why, on = true, sure }: { c: Client; of: string; why: string; on?: boolean; /** Asked first, where the finding is most likely right. */ sure?: string }) {
  return <Can permission="edit_content"><form action={markHealthFine}><Ids c={c} /><input type="hidden" name="key" value={of} /><input type="hidden" name="why" value={why} /><input type="hidden" name="on" value={on ? "1" : "0"} /><SubmitButton className="btn btn-sm" confirm={sure} pendingText="Saving…">{on ? "It's fine" : "List it again"}</SubmitButton></form></Can>;
}
const row = "flex flex-wrap items-start justify-between gap-x-6 gap-y-2 py-3 first:pt-0 last:pb-0";
/** Pages the check found, why each is listed, and a way to say it is the client's own. */
function Pages({ c, list, mine = true, sure }: { c: Client; list: SpamPageRow[]; mine?: boolean; sure?: string }) {
  const SHOWN = 30, line = (p: SpamPageRow) => <li key={p.url} className={row}><div className="min-w-0 flex-1 basis-64"><Out href={p.url}>{decoded(p.url)}</Out><p className="mt-0.5 text-slate-600">{p.why}{p.impressions ? ` Google showed it ${num(p.impressions)} times in 28 days.` : ""}</p></div>{mine && <FineButton c={c} of={pageKey(p.url)} why={p.why} sure={sure} />}</li>;
  return <><ul className="divide-y divide-slate-100 text-sm">{list.slice(0, SHOWN).map(line)}</ul>{list.length > SHOWN && <details className="mt-3"><summary>{num(list.length - SHOWN)} more</summary><ul className="divide-y divide-slate-100 pt-3 text-sm">{list.slice(SHOWN).map(line)}</ul></details>}</>;
}

/** What the daily check looked at, in words: what was not read is said, never counted as clean. */
function Looked({ h }: { h: Health }) {
  const s = h.spam;
  return <p className="text-sm text-slate-600">{[
    `The Hub looked at the address, title and heading of ${count(s.pages, "page")}${s.opened ? ` and opened ${num(s.opened)} that looked unusual` : ""}.`,
    s.notOpened ? `${num(s.notOpened)} more look unusual but were not opened this time.` : "",
    s.sources.search === "off" ? "Search Console is not connected, so pages only Google knows are missing here." : s.sources.search === "none" ? "Search Console has no data yet." : "",
    s.sources.newest === "failed" ? "Google's newest 3 days could not be read." : "", s.sources.sitemap === "none" ? "No page is known from a sitemap." : "",
  ].filter(Boolean).join(" ")}</p>;
}

/** Checks the Hub can't do: who has access, and the files on the server. It shows what it does know, so the check is quick. */
async function byHandChecks(c: Client) {
  const platform = platformOf(c.websiteType), [wp, shop] = await Promise.all([getConnection(c.id, "wordpress"), getConnection(c.id, "shopify")]);
  const kind = wp || (platform === "wordpress" && !shop) ? "wordpress" : shop || platform === "shopify" ? "shopify" : "other";
  const raw = wp ? await getSetting(`wp_security_${c.id}`) : null, seen = raw ? JSON.parse(raw) as WpSnapshot : null;
  const admin = (path: string, label: string) => (kind === "wordpress" && wp ? <Out href={`${wp.siteUrl.replace(/\/+$/, "")}/wp-admin/${path}`}>{label}</Out> : null), store = (path: string, label: string) => (kind === "shopify" && shop ? <Out href={`https://${shop.siteUrl.replace(/^https?:\/\//, "").replace(/\/+$/, "")}/admin/settings/${path}`}>{label}</Out> : null);
  const newest = seen?.admins?.map((a) => a.since).filter((d): d is string => !!d).sort().at(-1);
  return [
    { key: "health.plugins", id: "access", title: kind === "shopify" ? "Staff and apps" : kind === "wordpress" ? "Admin users and plugins" : "Who can log in",
      text: kind === "shopify" ? "Look for staff nobody knows and for apps nobody uses." : kind === "wordpress" ? "Look for an admin nobody knows, and for a plugin nobody installed or that is a free copy of a paid one." : "Look for admin users and extensions nobody knows.",
      links: [admin("users.php?role=administrator", "Admin users"), admin("plugins.php", "Plugins"), store("account", "Staff"), store("apps", "Apps")].filter(Boolean),
      known: seen && <>{seen.admins && <p>{count(seen.admins.length, "admin user")}{newest ? `, the newest since ${day(newest)}` : ""}.</p>}{seen.plugins && <details><summary>{count(seen.plugins.length, "plugin")}</summary><ul className="columns-1 gap-8 py-2 sm:columns-2">{seen.plugins.map((p) => <li key={p.plugin}>{p.plugin.split("/")[0]} {p.version}{p.active ? "" : " (off)"}</li>)}</ul></details>}<p className="text-slate-500">Read from the website on {moment(seen.at)}. The Hub raises an alert when an admin or a plugin is added.</p></> },
    { key: "health.files", id: "files", title: kind === "shopify" ? "Theme code" : "Website files",
      text: kind === "shopify" ? "In the theme's code, look for scripts and links nobody added." : kind === "wordpress" ? "Over FTP or the host's file manager: no .php files in uploads, and nothing unknown in mu-plugins and themes." : "Over FTP or the host's file manager: no code nobody added.", links: [], known: null },
  ];
}

const GO: Partial<Record<HealthNext["kind"], string>> = { spam: "#spam", links: "#links", words: "#words", look: "#look", people: "#by-hand" };

/** Is the website hacked? What the daily check found, what to do first, and the checks only a person can do. */
export async function SiteHealth({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams, c = await findClient(await selectedClientId(sp)), what = "Spam pages, hidden links and unknown logins: the usual signs of a hacked website. Checked every day.";
  if (!c) return <><PageHeader title={SEO_PAGE["site-check"]} description={what} /><ChooseClient path={here} why="Each website is checked on its own." /></>;
  const [wf, open, hand] = await Promise.all([workflowRow(c.id), db.select({ type: alerts.type, message: alerts.message }).from(alerts).where(and(eq(alerts.clientId, c.id), eq(alerts.resolved, false), inArray(alerts.type, [...SECURITY]))).orderBy(desc(alerts.createdAt)), byHandChecks(c)]);
  const h = savedHealth(wf.audits as Record<string, unknown>), ticks = wf.ticks as Ticks, s = h?.spam, links = h ? pagesWithHidden(h) : null;
  const next = healthNext(h, { alerts: open.map((a) => ({ title: ALERT_TITLE[a.type as (typeof SECURITY)[number]], message: a.message })), byHand: hand.filter((x) => !ticks[x.key]).length });
  const check = (primary: boolean) => <Can permission="edit_content"><form action={healthCheck}><Ids c={c} /><SubmitButton className={primary ? "btn-primary" : "btn"} pendingText="Checking…">Check now</SubmitButton></form></Can>;
  const go = next && GO[next.kind], missing = h && h.pagesKnown && h.pagesKnown > h.pagesRead ? h.pagesKnown - h.pagesRead : 0;
  return <><OpenFold />
    <PageHeader title={SEO_PAGE["site-check"]} description={<>{c.name} · {what}</>} actions={h && next?.kind !== "connect" ? check(false) : undefined} />
    <Flash sp={sp} />
    {next && <NextStepCard title={next.title} action={next.kind === "first" ? check(true) : next.kind === "alert" ? <Link href={`/dashboard?client=${c.id}&tab=alerts`} className="btn-primary">Open the alert →</Link>
      : next.kind === "connect" ? (c.gscSiteUrl || !c.website ? c.website ? <Link href={`/seo/indexing?client=${c.id}`} className="btn-primary">Read the website →</Link> : <Link href={`/clients/${c.id}/edit`} className="btn-primary">Add the website →</Link> : <Link href={`/clients/${c.id}/edit#channels`} className="btn-primary">Connect Search Console →</Link>)
      : go && <a href={go} className="btn-primary">Show me</a>}>{next.text}</NextStepCard>}
    {h && s && <p className="text-sm text-slate-600">{(!next || next.kind === "people") && healthSays(h)} Checked on {moment(h.at)}.</p>}
    {h && s && <div className="fold-list is-close">
      <Fold id="spam" title="Spam pages" open={s.live.length > 0} hint={s.live.length ? `${count(s.live.length, "page")} on the website now` : s.pages ? `None on ${count(s.pages, "page")}` : "Not checked: no page is known yet"}>{s.live.length > 0 && <Pages c={c} list={s.live} sure={SURE} />}<div className={s.live.length ? "mt-4 border-t border-slate-100 pt-4" : ""}><Looked h={h} /></div></Fold>
      {s.cleanWords.length > 0 && <Fold id="words" title="Your pages with spam words in them" open hint={count(s.cleanWords.length, "page")}><Pages c={c} list={s.cleanWords} sure={SURE} /></Fold>}
      {s.check.length > 0 && <Fold id="look" title="Pages to look at" open={next?.kind === "look"} hint={`${count(s.check.length, "page")} the Hub isn't sure about`}><Pages c={c} list={s.check} /></Fold>}
      <Fold id="links" title="Hidden links" open={!!links} hint={links === null ? "Not checked yet" : links ? `On ${count(links, "page")}` : `None on ${count(h.pagesRead, "page")} read${missing ? ` of ${num(h.pagesKnown!)}` : ""}`}>
        {links ? <ul className="divide-y divide-slate-100 text-sm">{h.hidden!.map((x) => <li key={x.host} className={row}><div className="min-w-0 flex-1 basis-64"><p><strong className="break-all">{x.host}</strong> is linked where no visitor sees it, on {count(x.n, "page")}:</p>
          <ul className="mt-1 space-y-0.5">{x.pages.slice(0, 5).map((u) => <li key={u}><Out href={u}>{decoded(u)}</Out></li>)}</ul>{x.pages.length > 5 && <details><summary>{num(x.n - 5)} more</summary><ul className="space-y-0.5 py-2">{x.pages.slice(5).map((u) => <li key={u}><Out href={u}>{decoded(u)}</Out></li>)}{x.n > x.pages.length && <li>and {num(x.n - x.pages.length)} more</li>}</ul></details>}</div><FineButton c={c} of={linkKey(x.host)} why={`Linked on ${count(x.n, "page")}.`} sure="Did your team put this link there? It won't be listed again." /></li>)}</ul> : null}
        <p className={links ? "mt-4 border-t border-slate-100 pt-4 text-sm text-slate-600" : "text-sm text-slate-600"}>{links ? "To find one: open the page, press Ctrl+U and search for the website's name. " : ""}{links === null ? "Pages are read for hidden links with the daily page check, a part of the website each day." : missing ? `${count(missing, "page")} not read yet. They follow with the daily page check.` : "Every page the Hub knows was read."}</p></Fold>
      {s.searches.length > 0 && <Fold title="Searches with spam words" hint={count(s.searches.length, "search", "searches")}><p className="text-sm text-slate-600">Google showed the website for these. If no page above explains it, the site may show spam to Google only: in Search Console, inspect the page and look at “View tested page”.</p><ul className="mt-3 columns-1 gap-8 text-sm sm:columns-2">{s.searches.map((x) => <li key={x}>{x}</li>)}</ul></Fold>}
      {s.removed.length > 0 && <Fold title="Removed, still shown by Google" hint={count(s.removed.length, "page")}><p className="mb-4 text-sm text-slate-600">Nothing to do. Google drops removed pages by itself, usually within weeks.</p><Pages c={c} list={s.removed} mine={false} /></Fold>}
      {h.fine.length > 0 && <Fold title="Marked as fine" hint={num(h.fine.length)}><ul className="divide-y divide-slate-100 text-sm">{[...h.fine].reverse().map((x) => <li key={x.key} className={row}><div className="min-w-0 flex-1 basis-64"><p className="break-all">{x.key.replace(/^\w+:/, "")}</p><p className="text-slate-500">{x.why} {x.by}, {day(x.at)}</p></div><FineButton c={c} of={x.key} why={x.why} on={false} /></li>)}</ul></Fold>}
    </div>}
    <Card id="by-hand" className="mt-6" title="Checks only a person can do"><ul className="divide-y divide-slate-100 text-sm">{hand.map((x) => { const t = ticks[x.key]; return <li key={x.key} className={row}>
      <div className="min-w-0 flex-1 basis-72 space-y-1"><h3 className="font-semibold">{x.title}</h3><p className="text-slate-600">{x.text}</p>{x.links.length > 0 && <p className="flex flex-wrap gap-x-4">{x.links.map((l, i) => <span key={i}>{l}</span>)}</p>}{x.known}{t && <p className="text-emerald-700">✓ Checked by {t.by} on {day(t.at)}</p>}</div>
      <Can permission="edit_content"><form action={tickItem}><Ids c={c} /><input type="hidden" name="key" value={x.key} /><input type="hidden" name="on" value={t ? "0" : "1"} /><SubmitButton className="btn btn-sm" pendingText="Saving…">{t ? "Check again" : "I checked, all known"}</SubmitButton></form></Can>
    </li>; })}</ul></Card>
  </>;
}
