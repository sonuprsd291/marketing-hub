import {notFound,redirect} from "next/navigation";
import {ChannelWorkbench} from "@/components/channel-workbench";
import {ChannelReports} from "@/components/channel-reports";
import {findClient,selectedClientId,type SP} from "@/lib/queries";
import Link from "@/components/client-link";
import {PaidOverview} from "@/components/paid-overview";
import {AdStandardsPage} from "@/components/ad-standards";
import {AdSetupPage,AdStepCheck} from "@/components/ad-workflow";
import {AdRulesPage} from "@/components/ad-rules";
import {AdChangesView} from "@/components/ad-changes";
import {PageHeader,Flash} from "@/components/ui";
import {ChannelResultsPage} from "@/components/channel-results-page";
export const maxDuration=600;
export default async function ChannelSection({params,searchParams}:{params:Promise<{section:string}>;searchParams:SP}) {
 const {section}=await params;
 if(section==="google"||section==="meta")return <PaidOverview searchParams={searchParams} platform={section==="google"?"google_ads":"meta"}/>;
 if(section==="changes"){const sp=await searchParams;const c=await findClient(await selectedClientId(sp));const back=`/ads/changes${c?`?client=${c.id}`:""}`;return <><PageHeader title="Ad changes" description={`${c?`${c.name} · `:"All clients · "}Changes to Meta, Google Ads and Merchant Center: waiting for approval, applied, and undone.`}/><Flash sp={sp}/>{c&&<AdStepCheck client={c} step="changes"/>}<AdChangesView clientId={c?.id??null} back={back}/>{c&&<p className="mt-6 text-sm text-slate-500">Limits and automatic switches for {c.name} are in <Link href={`/clients/${c.id}/edit#paid-limits`} className="link">Client setup → Paid limits</Link>.</p>}</>;}
 if(section==="workflow")redirect("/ads"); // The old workflow page: its steps are now the bar on every Ads page.
 if(section==="setup")return <AdSetupPage searchParams={searchParams}/>;
 if(section==="rules")return <AdRulesPage searchParams={searchParams}/>;
 if(section==="standards")return <AdStandardsPage searchParams={searchParams}/>;
 if(section==="reports")return <ChannelReports channel="paid" searchParams={searchParams}/>;
 if(section==="shopping")return <ChannelResultsPage part="merchant" searchParams={searchParams}/>;
 if(!["opportunities", "tasks", "ad-copy"].includes(section))notFound();
 const view=<ChannelWorkbench channel="paid" mode={section as "opportunities"|"tasks"|"ad-copy"} searchParams={searchParams}/>;
 if(section!=="opportunities")return view;
 const c=await findClient(await selectedClientId(await searchParams));
 return <>{view}{c&&<p className="mt-6 text-sm text-slate-500">Which checks run every Monday for {c.name} is set in <Link href={`/clients/${c.id}/edit#paid-autopilot`} className="link">Client setup → Paid autopilot</Link>.</p>}</>;
}
