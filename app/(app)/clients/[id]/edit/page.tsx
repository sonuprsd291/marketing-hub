import {requirePermission} from "@/lib/auth";
import { getClientOr404, type SP } from "@/lib/queries";
import { PageHeader, Flash, Card, Badge } from "@/components/ui";
import { ClientForm } from "@/components/client-form";
import { ClientIntakeCard } from "@/components/client-intake-card";
import { SubmitButton } from "@/components/client-widgets";
import Link from "@/components/client-link";
import { deleteClient } from "../../../actions";
import { SiteConnections } from "@/components/site-connections";
import { getConnections, publicView } from "@/lib/site-connections";
import { OnpageRoutes } from "@/components/onpage-routes";
import { getRepo } from "@/lib/onpage/repos";
import { wordpressParts } from "@/lib/onpage/changes";
import { pluginVersion } from "@/lib/wp-plugin";
import { BUSINESS_TYPES, isEcommerce } from "@/lib/client-reporting";
import { LeadSources } from "@/components/lead-sources";
import { profileProgress } from "@/lib/business-profile";
import { websiteTypeLabel } from "@/lib/website-type";
import { servicesOf, servicesLabel } from "@/lib/client-services";
import { AutoLinkCard } from "@/components/auto-link-card";
import { SeoAutopilotPanel } from "@/components/seo-autopilot-panel";
import { PaidAutopilotPanel } from "@/components/paid-autopilot";
import { PaidLimitsPanel } from "@/components/ad-changes";

const NAV: [string, string, string][] = [
  ["onboarding", "Onboarding form", "Client details"],
  ["business", "Business", "Client details"],
  ["ai-profile", "AI profile", "Client details"],
  ["reporting", "Reporting", "Client details"],
  ["channels", "Analytics & ads", "Client details"],
  ["automation", "Automation & alerts", "Client details"],
  ["autopilot", "SEO autopilot", "Autopilot"],
  ["paid-autopilot", "Paid autopilot", "Autopilot"],
  ["paid-limits", "Paid limits", "Autopilot"],
  ["auto-link", "Auto-link accounts", "Connections"],
  ["site-connections", "Website & store", "Connections"],
  ["onpage-routes", "SEO publishing", "Connections"],
  ["lead-sources", "Leads & listings", "Connections"],
  ["danger", "Delete client", "Danger zone"],
];

export default async function EditClientPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  await requirePermission("manage_clients");
  const c = await getClientOr404((await params).id);
  const sp = await searchParams;
  const [conns, repo] = await Promise.all([getConnections(c.id), getRepo(c.id)]);
  const progress = profileProgress(c.businessProfile ?? {});
  const wp = conns.find((x) => x.provider === "wordpress"), shop = conns.find((x) => x.provider === "shopify");
  const plugin = wp ? publicView(wp).data.dbsPlugin : null;
  const sv = servicesOf(c), seo = sv.includes("seo"), social = sv.includes("social") || sv.includes("meta_ads");
  // Only the channels that matter for the services provided count.
  const relevant: [boolean, unknown, string][] = [[seo, c.gscSiteUrl, "Search Console"], [true, c.ga4PropertyId, "GA4"], [sv.includes("google_ads"), c.googleAdsCustomerId, "Google Ads"], [sv.includes("meta_ads"), c.metaAdAccountId, "Meta Ads"], [social, c.facebookPageId, "Facebook"], [social, c.instagramAccountId, "Instagram"]];
  const wanted = relevant.filter((r) => r[0]), channels = wanted.filter((r) => r[1]).map((r) => r[2]);
  const publishing = c.websiteType === "hybrid" ? `${plugin ? "WordPress plugin" : "WordPress (no plugin)"} + ${repo?.status === "ok" ? "GitHub" : "manual"}` : plugin ? `WordPress plugin v${plugin.version}` : shop ? "Shopify" : repo?.status === "ok" ? "GitHub" : wp ? "WordPress (plugin not installed)" : "Manual";
  const ads = sv.includes("google_ads") || sv.includes("meta_ads");
  const nav = NAV.filter((n) => (seo || !["onpage-routes", "autopilot"].includes(n[0])) && (ads || !["paid-autopilot", "paid-limits"].includes(n[0])));
  const groups = [...new Set(nav.map((n) => n[2]))];
  return (
    <div className="max-w-6xl">
      <PageHeader title={`Edit ${c.name}`} description={c.website ? <a href={c.website} target="_blank" rel="noreferrer" className="hover:underline">{c.website.replace(/^https?:\/\//, "")} ↗</a> : "No website set"} actions={<Link href={`/clients/${c.id}`} className="btn">Open client dashboard</Link>} />
      <Flash sp={sp} />
      <div className="mb-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Summary label="Status" value={c.active ? "Active" : "Paused"} tone={c.active ? "green" : "gray"} sub={`${servicesLabel(sv)} · ${websiteTypeLabel(c.websiteType) || "platform not set"}`} href="#business" />
        <Summary label="AI profile" value={`${progress.done} of ${progress.total} essentials`} tone={progress.done >= progress.total ? "green" : "amber"} sub={progress.done >= progress.total ? "Complete" : "Fill in for less generic AI output"} href="#ai-profile" />
        <Summary label="Channels" value={`${channels.length} of ${wanted.length} connected`} tone={channels.length ? "blue" : "gray"} sub={channels.join(", ") || "None yet"} href="#channels" />
        {seo ? <Summary label="SEO fixes go live via" value={publishing} tone={publishing === "Manual" || /not installed|no plugin|manual/.test(publishing) ? "amber" : "green"} sub="Always after your approval" href="#onpage-routes" /> : <Summary label="Business" value={BUSINESS_TYPES.find((t) => t.id === c.businessType)?.label ?? "Business"} tone="gray" sub="No SEO service, so no SEO publishing" href="#business" />}
      </div>
      <div className="grid gap-8 lg:grid-cols-[190px_minmax(0,1fr)]">
        <nav aria-label="Client setup sections" className="hidden lg:block">
          <div className="sticky top-24 space-y-5 text-sm">
            {groups.map((g) => (
              <div key={g}>
                <p className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-[.14em] text-slate-400">{g}</p>
                {nav.filter((n) => n[2] === g).map(([id, label]) => <a key={id} href={`#${id}`} className={`block rounded-md px-2 py-1.5 hover:bg-slate-100 ${id === "danger" ? "text-red-600" : "text-slate-700"}`}>{label}</a>)}
              </div>
            ))}
          </div>
        </nav>
        <div className="min-w-0 space-y-12">
          <ClientIntakeCard client={c} />
          <ClientForm client={c} />
          {(seo || ads) && <section aria-label="Autopilot" className="space-y-6">
            <div><h2 className="text-lg font-semibold text-slate-900">Autopilot</h2><p className="text-sm text-slate-500">What runs every Monday for {c.name}, and how far it may go on its own. Each part saves on its own.</p></div>
            {seo && <Card title="SEO weekly autopilot"><SeoAutopilotPanel clients={[c]} back={`/clients/${c.id}/edit#autopilot`} /></Card>}
            {ads && <PaidAutopilotPanel client={c} back={`/clients/${c.id}/edit`} />}
            {ads && <PaidLimitsPanel client={c} back={`/clients/${c.id}/edit`} />}
          </section>}
          <AutoLinkCard client={c} run={sp.automatch === "1"} refresh={sp.refresh === "1"} />
          <SiteConnections clientId={c.id} connections={conns} websiteType={c.websiteType} services={sv} />
          {seo && <OnpageRoutes clientId={c.id} connections={conns} repo={repo} websiteType={c.websiteType} latestPlugin={await pluginVersion()} wordpressParts={c.websiteType === "hybrid" ? await wordpressParts(c.id, conns.find((x) => x.provider === "wordpress")?.siteUrl, c.website) : []} />}
          <LeadSources clientId={c.id} change={typeof sp.change === "string" ? sp.change : undefined} services={sv} ecommerce={isEcommerce(c)} />
          <div id="danger" className="scroll-mt-24">
            <Card title="Danger zone">
              <form action={deleteClient} className="flex flex-wrap items-center justify-between gap-4">
                <input type="hidden" name="id" value={c.id} />
                <p className="text-sm text-gray-600">Deletes the client and all of its data, reports, posts and alerts. This cannot be undone.</p>
                <SubmitButton className="btn-danger" confirm={`Delete ${c.name} and all its data?`}>Delete client</SubmitButton>
              </form>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}

function Summary({ label, value, sub, tone, href }: { label: string; value: string; sub: string; tone: "green" | "amber" | "blue" | "gray"; href: string }) {
  return (
    <a href={href} className="rounded-xl border border-slate-200 bg-white p-4 transition hover:border-slate-300 hover:shadow-sm">
      <p className="text-[10px] font-semibold uppercase tracking-[.14em] text-slate-400">{label}</p>
      <div className="mt-1"><Badge tone={tone}>{value}</Badge></div>
      <p className="mt-2 truncate text-xs text-slate-500" title={sub}>{sub}</p>
    </a>
  );
}
