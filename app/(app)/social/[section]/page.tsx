import {notFound,redirect} from "next/navigation";
import {ChannelWorkbench} from "@/components/channel-workbench";
import type {SP} from "@/lib/queries";
import {SocialPlanner} from "@/components/social-planner";
export default async function ChannelSection({params,searchParams}:{params:Promise<{section:string}>;searchParams:SP}) {
 const {section}=await params;
 if(section==="calendar"||section==="create")return <SocialPlanner searchParams={searchParams} mode={section}/>;
 if(section==="tasks")redirect("/social/opportunities");
 if(!["opportunities"].includes(section))notFound();
 return <ChannelWorkbench channel="social" mode="opportunities" searchParams={searchParams}/>;
}
