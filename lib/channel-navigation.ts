export type Channel = "seo" | "paid" | "social";
export type ChannelItem = { slug: string; label: string; hidden?: boolean; match?: string[]; menu?: string; href?: string };
export const CHANNELS: { key: Channel; label: string; root: string; description: string; items: ChannelItem[] }[] = [
  { key:"seo", label:"SEO", root:"/seo", description:"Google search: keywords, pages, site health, content and results.", items:[
    // The menu groups Search by what you work on (lib/seo-workflow.ts SEARCH_GROUPS): each group opens its first page; its other pages are tabs on that group.
    {slug:"",label:"Overview"},
    {slug:"steps",label:"SEO steps",menu:"Steps",match:["queue"]},
    {slug:"services",label:"Keyword research",menu:"1–3 Keywords",match:["sheet","review","keywords","search-data","rankings","insights","competitors"]},
    {slug:"site-check",label:"Health & security",menu:"Site check",match:["technical"]},
    {slug:"briefs",label:"Briefs & content",menu:"4–6 Pages",match:["facts","pages","page-improve","content-refresh","internal-links","missing-images","products","content","article-drafting"]},
    {slug:"ai-search",label:"AI search",menu:"7 AI search"},
    {slug:"ctr-rewriter",label:"Titles & descriptions",menu:"8–9 On-page",match:["schema"]},
    {slug:"indexing",label:"Indexing",menu:"10 Indexing"},
    {slug:"performance",label:"Search performance",menu:"Results",match:["changes","reports"]},
    {slug:"queue",label:"To-do list",hidden:true},{slug:"sheet",label:"Keyword sheet",hidden:true},{slug:"review",label:"Keyword Review",hidden:true},{slug:"technical",label:"Site problems",hidden:true},
    {slug:"facts",label:"Open facts",hidden:true},{slug:"pages",label:"All pages",hidden:true},{slug:"content",label:"New articles",hidden:true},{slug:"schema",label:"Schema",hidden:true},{slug:"rankings",label:"Rankings",hidden:true},
    {slug:"search-data",label:"Search terms",hidden:true},{slug:"insights",label:"Insights & competing pages",hidden:true},{slug:"keywords",label:"Keyword research",hidden:true},{slug:"competitors",label:"Competitors",hidden:true},
    {slug:"page-improve",label:"Page workbench",hidden:true},{slug:"content-refresh",label:"Pages to refresh",hidden:true},{slug:"internal-links",label:"Internal links",hidden:true},{slug:"missing-images",label:"Image alt text",hidden:true},{slug:"products",label:"Product pages",hidden:true},{slug:"opportunities",label:"Search ideas",hidden:true},
    {slug:"article-drafting",label:"New articles",hidden:true},{slug:"changes",label:"History & results",hidden:true},
    {slug:"reports",label:"Search report",hidden:true},
  ]},
  { key:"paid", label:"Ads", root:"/ads", description:"Paid media performance and creative operations.", items:[
    {slug:"",label:"Overview"},{slug:"google",label:"Google Ads"},{slug:"meta",label:"Meta Ads"},{slug:"opportunities",label:"Ad ideas",hidden:true},{slug:"shopping",label:"Shopping (Merchant Center)"},{slug:"changes",label:"Ad changes"},{slug:"ad-copy",label:"Write ads"},{slug:"reports",label:"Ads report",hidden:true},
  ]},
  { key:"social", label:"Social", root:"/social", description:"Connected platforms, content and publishing.", items:[
    {slug:"",label:"Overview"},{slug:"calendar",label:"Content calendar"},{slug:"create",label:"Create posts"},{slug:"linkedin",label:"LinkedIn"},{slug:"opportunities",label:"Social ideas",hidden:true},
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
