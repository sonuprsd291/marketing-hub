import {CtrRewriter} from "@/components/ctr-rewriter";
import {RankTracker} from "@/components/rank-tracker";
import {PageImprover} from "@/components/page-improver";
import {InternalLinks} from "@/components/internal-links";
import {ProductSeo} from "@/components/product-seo";
import {TechnicalSeo} from "@/components/technical-seo";
import {IndexCoverage} from "@/components/index-coverage";
import {MissingImages} from "@/components/missing-images";
import {OnpageChanges} from "@/components/onpage-page";
import {SeoQueuePage} from "@/components/seo-queue";

import {websiteApprovalsRedirect} from "@/lib/workspace-nav";
import {ContentHub} from "@/components/content-hub";
import {ArticleWorkspace} from "@/components/article-workspace";
import {notFound,redirect} from "next/navigation";
import {ChannelWorkbench} from "@/components/channel-workbench";
import {ChannelReports} from "@/components/channel-reports";
import type {SP} from "@/lib/queries";
export const maxDuration=600;
export default async function ChannelSection({params,searchParams}:{params:Promise<{section:string}>;searchParams:SP}) {
 const {section}=await params;
 if(section==="queue")return <SeoQueuePage searchParams={searchParams}/>;
 if(section==="ctr-rewriter")return <CtrRewriter searchParams={searchParams}/>;
 if(section==="page-improve")return <PageImprover searchParams={searchParams}/>;
 if(section==="rankings")return <RankTracker searchParams={searchParams}/>;
 if(section==="internal-links")return <InternalLinks searchParams={searchParams}/>;
 if(section==="products")return <ProductSeo searchParams={searchParams}/>;
 if(section==="article-drafting")return <ArticleWorkspace searchParams={searchParams}/>;
 if(section==="technical")return <TechnicalSeo searchParams={searchParams}/>;
 if(section==="indexing")return <IndexCoverage searchParams={searchParams}/>;
 if(section==="missing-images")return <MissingImages searchParams={searchParams}/>;
 if(section==="changes")return <OnpageChanges searchParams={searchParams}/>;
 if(section==="approvals")redirect(websiteApprovalsRedirect(await searchParams));
 if(section==="content")return <ContentHub searchParams={searchParams}/>;
 if(section==="reports")return <ChannelReports channel="seo" searchParams={searchParams}/>;
 if(!["opportunities", "tasks", "article-drafting", "content-refresh", "gmb"].includes(section))notFound();
 return <ChannelWorkbench channel="seo" mode={section as "opportunities"|"tasks"|"article-drafting"|"content-refresh"|"gmb"} searchParams={searchParams}/>;
}
