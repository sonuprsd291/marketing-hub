import Link from "@/components/client-link";
import type { Client } from "@/lib/db";
import type { gbpCheckReport } from "@/lib/gbp-check";
import { countLabel, type Finding, type ProfileKeywords } from "@/lib/gbp-check-rules";
import { locationId } from "@/lib/gbp-locations-rules";
import { BranchBar, Reveal } from "./local-ui";
import { OutArrow } from "./move-arrow";
import { Badge, Card } from "./ui";

const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleString("en-IN", { month: "long", timeZone: "UTC" });
const SHOWN = 5;

/** Problems the Hub can fix itself, and the part of Local → Profile that does it. */
export const FIX_HERE: Record<string, string> = { website: "website", website_other: "website", website_home: "website", website_broken: "website", website_redirect: "website", website_untracked: "website", hours: "hours", description: "description", description_short: "description", services: "services", category: "categories", more_categories: "categories", phone: "phone", phone_differs: "phone" };
const Todo = ({ items, href, tone }: { items: Finding[]; href: string; tone: "red" | "amber" }) => <ul className="divide-y divide-slate-100">{items.map((f) => <li key={f.id} className="flex items-start gap-3 py-3 text-sm first:pt-0 last:pb-0"><span className={`mt-1.5 size-2 shrink-0 rounded-full ${tone === "red" ? "bg-red-500" : "bg-amber-500"}`} aria-hidden /><span className="min-w-0 flex-1"><strong className="font-semibold text-slate-900">{f.title}</strong><span className="block text-slate-600">{f.todo}</span></span>{FIX_HERE[f.id] ? <Link href={`${href}&edit=${FIX_HERE[f.id]}#${FIX_HERE[f.id]}`} className="btn btn-sm shrink-0">Fix</Link> : <a href="https://business.google.com/" target="_blank" rel="noreferrer" className="btn btn-sm shrink-0">On Google <OutArrow /></a>}</li>)}</ul>;

function Searches({ k }: { k: ProfileKeywords }) {
  if (!k.rows.length) return <p className="text-sm text-slate-500">Google lists no searches for {monthName(k.month)}.</p>;
  const list = (rows: ProfileKeywords["rows"]) => <ul className="divide-y divide-slate-100 text-sm">{rows.map((r) => <li key={r.keyword} className="flex justify-between gap-4 py-2"><span className="min-w-0 break-words text-slate-900">{r.keyword}</span><span className="shrink-0 tabular-nums text-slate-600">{countLabel(r)}</span></li>)}</ul>;
  return <>{list(k.rows.slice(0, SHOWN))}{k.rows.length > SHOWN && <Reveal label={`Show ${k.rows.length - SHOWN} more`} className="mt-3">{list(k.rows.slice(SHOWN))}</Reveal>}</>;
}

type Report = Awaited<ReturnType<typeof gbpCheckReport>>;
/** Local → Overview: what to fix on one branch's profile and the top searches that showed it. Read-only. */
export function GbpCheck({ client: c, branches, places, location, profileHref, branchHref }: { client: Client; branches: Report; places: { id: string; short: string }[]; location?: string; profileHref: string; branchHref: (id: string) => string }) {
  const b = branches.find((x) => locationId(x.location) === location) ?? branches[0];
  if (!b) return null;
  const id = locationId(b.location), href = `${profileHref}&loc=${id}`, notYet = <p className="text-sm text-slate-500">Press Update now above, or wait for the daily update.</p>;
  const of = (x: Report[number], severity: string) => x.result?.findings.filter((f) => f.severity === severity) ?? [], fixes = of(b, "fix"), ideas = of(b, "improve");
  return <div id="gbp-check" className="scroll-mt-24">
    <BranchBar c={c} places={places} id={id} part="overview" href={branchHref} badge={Object.fromEntries(branches.map((x) => [locationId(x.location), of(x, "fix").length]))} />
    <div className="mb-6 grid items-start gap-6 lg:grid-cols-2">
      <Card title="What to fix" actions={b.result && <Badge tone={fixes.length ? "red" : "green"}>{fixes.length ? `${fixes.length} to fix` : "Good"}</Badge>}>
        {b.factsError && <p className="mb-3 break-words rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">The profile could not be read last time: {b.factsError}</p>}
        {!b.result ? !b.factsError && notYet : <>
          {fixes.length ? <Todo items={fixes} href={href} tone="red" /> : <p className="text-sm text-slate-600">Nothing needs fixing.</p>}
          {ideas.length > 0 && <Reveal label={`${ideas.length} ${ideas.length === 1 ? "way" : "ways"} to improve`} className="mt-4"><Todo items={ideas} href={href} tone="amber" /></Reveal>}
        </>}
      </Card>
      <Card title={b.keywords ? `Searches that showed the profile · ${monthName(b.keywords.month)}` : "Searches that showed the profile"}>
        {b.keywordsError && <p className="mb-3 break-words rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">Searches could not be read last time: {b.keywordsError}</p>}
        {b.keywords ? <><p className="mb-1 flex justify-between text-xs text-slate-500"><span>Search on Google</span><span>People</span></p><Searches k={b.keywords} /></> : !b.keywordsError && notYet}
      </Card>
    </div>
  </div>;
}
