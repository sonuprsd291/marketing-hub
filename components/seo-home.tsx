import Link from "@/components/client-link";
import { and, gte, inArray, ne } from "drizzle-orm";
import { db, seoChanges, seoIssues, type Client } from "@/lib/db";
import { getSeoAutopilot } from "@/lib/onpage/autopilot-settings";
import { healthScore, changeResults } from "@/lib/onpage/scores";
import { Card, Badge } from "@/components/ui";
import { Steps, withCurrent } from "@/components/steps";
import { ThisWeek } from "@/components/this-week";

const daysAgo = (n: number) => new Date(Date.now() - n * 86400000);
const tone = (n: number) => (n >= 80 ? "text-emerald-700" : n >= 50 ? "text-amber-700" : "text-red-700");

/** Top of SEO Home: how healthy the site is, what's waiting on you, and what the fixes achieved. */
export async function SeoHome({ clients }: { clients: Client[] }) {
  const ids = clients.map((c) => c.id);
  if (!ids.length) return null;
  const since = daysAgo(90);
  const [issues, changes, autopilot] = await Promise.all([
    db.select({ clientId: seoIssues.clientId, kind: seoIssues.kind, source: seoIssues.source, severity: seoIssues.severity }).from(seoIssues).where(and(inArray(seoIssues.clientId, ids), inArray(seoIssues.status, ["open", "awaiting_approval"]))),
    db.select().from(seoChanges).where(and(inArray(seoChanges.clientId, ids), ne(seoChanges.status, "rejected"), gte(seoChanges.createdAt, since))),
    clients.length === 1 ? getSeoAutopilot(clients[0].id) : null,
  ]);
  const one = clients.length === 1 ? clients[0] : null;
  const q = one ? `?client=${one.id}` : "";
  const health = healthScore(issues);
  const waiting = changes.filter((c) => c.status === "draft" || c.status === "failed").length;
  const moving = changes.filter((c) => ["approved", "queued", "live", "manual"].includes(c.status)).length;
  const verified = changes.filter((c) => c.status === "verified").length;
  const results = changeResults(changes);
  const JOBS = ["technical", "ctr", "refresh", "links", "products", "articles", "ideas", "gmb"] as const;
  const on = autopilot ? JOBS.filter((k) => autopilot[k]).length : null;
  const steps = withCurrent([
    { title: "Autopilot prepares", text: "Every Monday: fixes, rewrites, links, products, articles", href: one ? `/clients/${one.id}/edit#autopilot` : "/settings?tab=rules", count: on === null ? undefined : on ? `${on}/${JOBS.length} on` : undefined },
    { title: "You approve", text: "Before → after, edit, approve", href: `/inbox?tab=website${q.replace("?", "&")}`, count: waiting },
    { title: "It goes live", text: "Plugin, Shopify or pull request", href: `/seo/changes${q}`, count: moving },
    { title: "Verified", text: "Checked on the live page", href: `/seo/changes${q}${q ? "&" : "?"}status=done`, count: verified || undefined },
    { title: "Results", text: "Clicks gained after 28 days", href: `/seo/changes${q}${q ? "&" : "?"}status=done` },
  ], [on === null ? waiting + moving + verified > 0 : on > 0, waiting === 0 && (verified + moving) > 0, moving === 0 && verified > 0, verified > 0 && moving === 0, results.pages > 0]);
  return (
    <div className="mb-6 space-y-4">
      {one && <ThisWeek clientId={one.id} />}
      <Steps steps={steps} label="Your weekly SEO flow" />
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Card title="Technical health">
          <div className={`text-3xl font-semibold ${tone(health.score)}`}>{issues.length ? health.score : "—"}<span className="text-base text-gray-400">/100</span></div>
          <p className="text-xs text-gray-500">{issues.length ? `${health.groups} issue types open · ${health.high} high priority` : "No scan yet or nothing open"}</p>
          <Link href={`/seo/technical${q}`} className="mt-2 inline-block text-xs text-blue-700 hover:underline">Open Technical →</Link>
        </Card>
        <Card title="Waiting for you">
          <div className={`text-3xl font-semibold ${waiting ? "text-amber-700" : "text-gray-900"}`}>{waiting}</div>
          <p className="text-xs text-gray-500">website changes to approve</p>
          <Link href={`/inbox?tab=website${q.replace("?", "&")}`} className="mt-2 inline-block text-xs text-blue-700 hover:underline">Open Approvals →</Link>
        </Card>
        <Card title="Live on the sites (90 days)">
          <div className="text-3xl font-semibold text-emerald-700">{verified}</div>
          <p className="text-xs text-gray-500">verified{moving ? ` · ${moving} on the way (pull requests, caches, manual tasks)` : ""}</p>
          <Link href={`/seo/changes${q}${q ? "&" : "?"}status=done`} className="mt-2 inline-block text-xs text-blue-700 hover:underline">History &amp; results →</Link>
        </Card>
        <Card title="Results after 28 days">
          {results.pages ? <>
            <div className={`text-3xl font-semibold ${results.clicks >= 0 ? "text-emerald-700" : "text-red-700"}`}>{results.clicks >= 0 ? "+" : ""}{results.clicks}</div>
            <p className="text-xs text-gray-500">clicks per 28 days on {results.pages} fixed page{results.pages === 1 ? "" : "s"} · {results.improved} better, {results.worse} worse</p>
          </> : <><div className="text-3xl font-semibold text-gray-300">—</div><p className="text-xs text-gray-500">Measured 28 days after each fix goes live (needs Search Console).</p></>}
        </Card>
      </div>
      <Card>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
          <span className="font-medium text-gray-900">Weekly autopilot</span>
          {on === null ? <span className="text-gray-600">Choose a client to see its settings.</span> : <Badge tone={on ? "green" : "gray"}>{on ? `${on} of ${JOBS.length} jobs on` : "Off"}</Badge>}
          <Link href={one ? `/clients/${one.id}/edit#autopilot` : "/settings?tab=rules"} className="text-blue-700 hover:underline">Settings</Link>
          <span className="hidden h-4 w-px bg-gray-200 md:block" />
          <span className="text-gray-500">Tools:</span>
          {[["Rankings", "rankings"], ["CTR rewriter", "ctr-rewriter"], ["Improve a page", "content?tab=refresh"], ["Write an article", "content?tab=articles"], ["Internal links", "internal-links"], ...(!one || ["shopify", "woocommerce"].includes(one.websiteType ?? "") ? [["Product SEO", "products"]] : []), ["Google Business Profile", "gmb"], ["SEO ideas", "opportunities"]].map(([label, slug]) => (
            <Link key={slug} href={`/seo/${slug}${one ? `${slug.includes("?") ? "&" : "?"}client=${one.id}` : ""}`} className="btn btn-sm">{label}</Link>
          ))}
        </div>
      </Card>
    </div>
  );
}
