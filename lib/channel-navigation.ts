import { SEO_PAGE } from "./seo-pages";
export type Channel = "seo" | "paid" | "social";
export type ChannelItem = { slug: string; label: string; hidden?: boolean; match?: string[]; menu?: string; href?: string };
export const CHANNELS: { key: Channel; label: string; root: string; description: string; items: ChannelItem[] }[] = [
  { key:"seo", label:"SEO", root:"/seo", description:"Google search: keywords, pages, site health, content and results.", items:[
    // The menu groups Search by what you work on (lib/seo-workflow.ts SEARCH_GROUPS): each group opens its first page; its other pages are in the row below.
    {slug:"",label:"Overview",match:["steps","find"]},
    {slug:"queue",label:SEO_PAGE.queue,menu:"To do",match:["facts","page-improve","off-page"]},
    {slug:"services",label:SEO_PAGE.services,menu:"Keywords",match:["sheet","review","keywords","search-data","rankings","insights","competitors"]},
    {slug:"site-check",label:SEO_PAGE["site-check"],menu:"Site setup",match:["ai-search","technical","missing-images"]},
    {slug:"briefs",label:SEO_PAGE.briefs,menu:"Pages",match:["schema","pages","ctr-rewriter","content-refresh","internal-links","products","content","article-drafting"]},
    {slug:"indexing",label:SEO_PAGE.indexing,menu:"Go live",match:["performance","changes","reports"]},
    ...(Object.entries(SEO_PAGE).filter(([slug])=>!["queue","services","site-check","briefs","indexing"].includes(slug)).map(([slug,label])=>({slug,label,hidden:true}))),
  ]},
  { key:"paid", label:"Ads", root:"/ads", description:"Paid media performance and creative operations.", items:[
    // The bar groups these by phase (lib/ad-workflow-steps.ts AD_PHASES).
    {slug:"",label:"Overview"},{slug:"setup",label:"Accounts & tracking"},{slug:"standards",label:"Ad standards"},{slug:"ad-copy",label:"Write ads"},{slug:"meta",label:"Meta Ads"},{slug:"google",label:"Google Ads"},{slug:"shopping",label:"Shopping (Merchant Center)"},{slug:"changes",label:"Ad changes"},{slug:"rules",label:"Ad rules"},{slug:"opportunities",label:"Ad ideas",hidden:true},{slug:"reports",label:"Ads report",hidden:true},
  ]},
  { key:"social", label:"Social", root:"/social", description:"Connected platforms, content and publishing.", items:[
    {slug:"",label:"Overview"},{slug:"calendar",label:"Content calendar"},{slug:"create",label:"Create posts"},{slug:"content-hub",label:"Content Hub"},{slug:"creators",label:"Creators"},{slug:"linkedin",label:"LinkedIn"},{slug:"opportunities",label:"Social ideas",hidden:true},
  ]},
];
export const channelConfig=(channel:Channel)=>CHANNELS.find(c=>c.key===channel)!;
export function channelPage(path:string) {
  for(const c of CHANNELS)for(const item of c.items)if(path===`${c.root}${item.slug?`/${item.slug}`:""}`)return {channel:c,label:item.label,slug:item.slug};
  return null;
}
export function ideaChannel(idea:{type:string;data?:Record<string,unknown>|null}):Channel|null {
  if(["seo","paid","social"].includes(String(idea.data?.channel)))return idea.data!.channel as Channel;
  if(idea.type==="ad_copy")return "paid";
  if(["blog","refresh","ctr_fix"].includes(idea.type))return "seo";
  return null;
}
/** Spreadsheets must treat imported text as text rather than executable formulas. */
export function exportCsv(rows:(string|number)[][]) {
  return rows.map(row=>row.map(value=>{let text=String(value);if(typeof value==="string"&&/^[\s]*[=+@-]/.test(text))text="'"+text;return `"${text.replaceAll('"','""')}"`;}).join(",")).join("\r\n");
}

/** Menu entries only. Hidden: tools opened from cards, approval queues (in Approvals) and channel reports (in Reports). */
export const menuItems = (c: { items: ChannelItem[] }) => c.items.filter((i) => !i.hidden);
/** Where a menu entry goes (a step can live outside its channel, e.g. SEO Approve → the one Approvals page) and what it says. */
export const itemHref = (root: string, i: ChannelItem) => i.href ?? `${root}${i.slug ? `/${i.slug}` : ""}`;
export const menuLabel = (i: ChannelItem) => i.menu ?? i.label;
/** Which menu entry should look active for a path (tools highlight their parent, e.g. Article Drafting → Content). */
export function activeMenuHref(root: string, items: ChannelItem[], path: string) {
  const slug = path === root ? "" : path.startsWith(root + "/") ? path.slice(root.length + 1).split("/")[0] : null;
  if (slug === null) return null;
  const direct = items.find((i) => !i.hidden && i.slug === slug) ?? items.find((i) => !i.hidden && i.match?.includes(slug));
  return direct ? `${root}${direct.slug ? `/${direct.slug}` : ""}` : null;
}
