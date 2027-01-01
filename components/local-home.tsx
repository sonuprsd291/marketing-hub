import Link from "@/components/client-link";
import { and, between, eq, sql } from "drizzle-orm";
import { db, gbpDaily, type Client } from "@/lib/db";
import { getLink } from "@/lib/client-integrations";
import { gbpSummary, gbpWaiting } from "@/lib/gbp";
import { gbpCheckReport } from "@/lib/gbp-check";
import { itemsOf } from "@/lib/gbp-items";
import { profileChanges, profilePlaces } from "@/lib/gbp-profile";
import { locationId, reviewsUnread } from "@/lib/gbp-locations-rules";
import { localNext } from "@/lib/local-parts";
import type { Range } from "@/lib/dates";
import { TrendChart } from "./charts";
import { DateToolbar } from "./date-toolbar";
import { FIX_HERE, GbpCheck } from "./gbp-check";
import { GbpBranches, GbpNumbers } from "./gbp-live";
import { Can } from "./permissions";
import { NextStepCard } from "./ui";

/** The Local overview, read in the same order as the SEO one: what to do next, how it is going, then what to fix. */
export async function LocalHome({ client: c, range, prev, here, href, location }: { client: Client; range: Range; prev: Range; here: string; location?: string; href: (part: string) => string }) {
  const link = await getLink(c.id, "gbp");
  if (!link?.config.location) return <NextStepCard label="Do this first" title="Connect the Google Business Profile" action={<Can permission="manage_clients"><Link href={`/clients/${c.id}/edit#lead-sources`} className="btn-primary">Connect →</Link></Can>}>Calls, directions, reviews and everything else here need it.</NextStepCard>;
  const [s, places, replies, branches, items, edits, days] = await Promise.all([
    gbpSummary(c.id, range, prev), profilePlaces(c.id),
    gbpWaiting(c.id), gbpCheckReport(c), itemsOf(c.id), profileChanges(c.id),
    db.select({ date: gbpDaily.date, actions: sql<number>`sum(${gbpDaily.calls} + ${gbpDaily.websiteClicks} + ${gbpDaily.directions})::int` }).from(gbpDaily).where(and(eq(gbpDaily.clientId, c.id), between(gbpDaily.date, range.start, range.end))).groupBy(gbpDaily.date).orderBy(gbpDaily.date),
  ]);
  const drafts = (kind: string) => items.waiting.filter((i) => i.kind === kind).length;
  const next = localNext({
    drafts: { details: edits.waiting.length, photos: drafts("photo"), posts: drafts("post") }, replies: replies.length,
    fixes: branches.flatMap((b) => (b.result?.findings ?? []).filter((f) => f.severity === "fix").map((f) => ({ title: f.title, todo: f.todo, branch: branches.length > 1 ? b.label : null, loc: locationId(b.location), edit: FIX_HERE[f.id] }))),
  });
  return <>
    {next && <NextStepCard title={next.title} action={<Link href={`${href(next.part)}${next.loc ? `&loc=${next.loc}` : ""}${next.edit ? `&edit=${next.edit}` : ""}${next.hash ? `#${next.hash}` : ""}`} className="btn-primary">{next.action} →</Link>}>{next.text}</NextStepCard>}
    <DateToolbar defaultDays={30} description="2–3 days behind" />
    <GbpNumbers client={c} range={range} s={s} lastError={link.lastError} unread={reviewsUnread(link)} here={here} href={href}>
      {days.length >= 7 && <div className="mt-6"><p className="mb-2 text-xs text-slate-500">Calls, directions and website clicks per day</p><TrendChart height={180} data={days.map((d) => ({ date: d.date.slice(5), actions: d.actions }))} series={[{ key: "actions", label: "Customer actions", color: "#1746ff" }]} /></div>}
    </GbpNumbers>
    <GbpBranches s={s} synced={!!link.lastSyncAt} fixes={new Map(branches.flatMap((b) => (b.result ? [[b.location, b.result.findings.filter((f) => f.severity === "fix").length] as const] : [])))} fixHref={(l) => `${href("overview")}&loc=${locationId(l)}#gbp-check`} />
    <GbpCheck client={c} branches={branches} places={places} location={location} profileHref={href("profile")} branchHref={(id) => `${href("overview")}&loc=${id}#gbp-check`} />
  </>;
}
