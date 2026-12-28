import {notFound,redirect} from "next/navigation";
import type {SP} from "@/lib/queries";
import {SocialPlanner} from "@/components/social-planner";
import {SocialIdeas} from "@/components/social-ideas";
import {ContentHubPage} from "@/components/content-hub-page";
import {CreatorsPage} from "@/components/creators-page";
import {ChannelResultsPage} from "@/components/channel-results-page";
export default async function ChannelSection({params,searchParams}:{params:Promise<{section:string}>;searchParams:SP}) {
 const {section}=await params;
 if(section==="calendar"||section==="create")return <SocialPlanner searchParams={searchParams} mode={section}/>;
 if(section==="tasks")redirect("/social/opportunities");
 if(section==="opportunities")return <SocialIdeas searchParams={searchParams}/>;
 if(section==="content-hub")return <ContentHubPage searchParams={searchParams}/>;
 if(section==="creators")return <CreatorsPage searchParams={searchParams}/>;
 if(section==="linkedin")return <ChannelResultsPage part="linkedin" searchParams={searchParams}/>;
 notFound();
}
