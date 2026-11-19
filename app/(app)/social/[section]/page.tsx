import {notFound} from "next/navigation";
import {ChannelWorkbench} from "@/components/channel-workbench";
import type {SP} from "@/lib/queries";
import {SocialPlanner} from "@/components/social-planner";
export default async function ChannelSection({params,searchParams}:{params:Promise<{section:string}>;searchParams:SP}) {
 const {section}=await params;
 if(section==="calendar"||section==="create")return <SocialPlanner searchParams={searchParams} mode={section}/>;
 if(!["opportunities", "tasks"].includes(section))notFound();
 return <ChannelWorkbench channel="social" mode={section as "opportunities"|"tasks"} searchParams={searchParams}/>;
}
