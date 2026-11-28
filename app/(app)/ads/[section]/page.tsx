import {notFound} from "next/navigation";
import {ChannelWorkbench} from "@/components/channel-workbench";
import {ChannelReports} from "@/components/channel-reports";
import {findClient,selectedClientId,type SP} from "@/lib/queries";
import {PaidAutopilotPanel} from "@/components/paid-autopilot";
import {PaidOverview} from "@/components/paid-overview";
export default async function ChannelSection({params,searchParams}:{params:Promise<{section:string}>;searchParams:SP}) {
 const {section}=await params;
 if(section==="google"||section==="meta")return <PaidOverview searchParams={searchParams} platform={section==="google"?"google_ads":"meta"}/>;
 if(section==="reports")return <ChannelReports channel="paid" searchParams={searchParams}/>;
 if(!["opportunities", "tasks", "ad-copy"].includes(section))notFound();
 const view=<ChannelWorkbench channel="paid" mode={section as "opportunities"|"tasks"|"ad-copy"} searchParams={searchParams}/>;
 if(section!=="opportunities")return view;
 const c=await findClient(await selectedClientId(await searchParams));
 return <>{view}{c&&<PaidAutopilotPanel client={c} back={`/ads/opportunities?client=${c.id}`}/>}</>;
}
