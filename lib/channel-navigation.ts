export type Channel = "seo" | "paid" | "social";
export type ChannelItem = { slug: string; label: string; hidden?: boolean; match?: string[] };
export const CHANNELS: { key: Channel; label: string; root: string; description: string; items: ChannelItem[] }[] = [
  { key:"seo", label:"SEO", root:"/seo", description:"Search visibility, content and local presence.", items:[
    {slug:"",label:"SEO Home",match:["approvals"]},{slug:"performance",label:"Search performance"},{slug:"rankings",label:"Rankings",match:["page-improve"]},{slug:"approvals",label:"To approve",hidden:true},{slug:"content",label:"Content",match:["article-drafting","content-refresh","ctr-rewriter","gmb","internal-links","products"]},{slug:"technical",label:"Technical SEO"},{slug:"indexing",label:"Index coverage"},{slug:"changes",label:"History & results"},{slug:"reports",label:"SEO report",hidden:true},
    // Tools opened from cards on SEO Home and in Content; kept out of the menu.
    {slug:"article-drafting",label:"Article studio",hidden:true},{slug:"content-refresh",label:"Content refresh",hidden:true},{slug:"ctr-rewriter",label:"CTR rewriter",hidden:true},{slug:"opportunities",label:"SEO ideas",hidden:true},{slug:"gmb",label:"Google Business Profile",hidden:true},{slug:"internal-links",label:"Internal links",hidden:true},{slug:"page-improve",label:"Improve this page",hidden:true},{slug:"products",label:"Product SEO",hidden:true},
  ]},
  { key:"paid", label:"Paid", root:"/ads", description:"Paid media performance and creative operations.", items:[
    {slug:"",label:"Ads overview"},{slug:"google",label:"Google Ads"},{slug:"meta",label:"Meta Ads"},{slug:"opportunities",label:"Ad ideas",hidden:true},{slug:"changes",label:"Paid changes"},{slug:"ad-copy",label:"Ad copy"},{slug:"reports",label:"Ads report",hidden:true},
  ]},
  { key:"social", label:"Social Media", root:"/social", description:"Connected platforms, content and publishing.", items:[
    {slug:"",label:"Social overview"},{slug:"calendar",label:"Content calendar"},{slug:"create",label:"Create posts"},{slug:"opportunities",label:"Social ideas",hidden:true},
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
/** Which menu entry should look active for a path (tools highlight their parent, e.g. Article Drafting → Content). */
export function activeMenuHref(root: string, items: ChannelItem[], path: string) {
  const slug = path === root ? "" : path.startsWith(root + "/") ? path.slice(root.length + 1).split("/")[0] : null;
  if (slug === null) return null;
  const direct = items.find((i) => !i.hidden && i.slug === slug) ?? items.find((i) => !i.hidden && i.match?.includes(slug));
  return direct ? `${root}${direct.slug ? `/${direct.slug}` : ""}` : null;
}
