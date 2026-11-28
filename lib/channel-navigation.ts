export type Channel = "seo" | "paid" | "social";
export type ChannelItem = { slug: string; label: string; hidden?: boolean; match?: string[] };
export const CHANNELS: { key: Channel; label: string; root: string; description: string; items: ChannelItem[] }[] = [
  { key:"seo", label:"SEO", root:"/seo", description:"Search visibility, content and local presence.", items:[
    {slug:"",label:"SEO Home"},{slug:"performance",label:"Search performance"},{slug:"approvals",label:"To approve"},{slug:"content",label:"Content",match:["article-drafting","content-refresh"]},{slug:"technical",label:"Technical"},{slug:"changes",label:"History & results"},{slug:"reports",label:"Reports"},
    // Tools opened from cards on SEO Home and in Content; kept out of the menu.
    {slug:"article-drafting",label:"Article Drafting",hidden:true},{slug:"content-refresh",label:"Content Refresh",hidden:true},{slug:"ctr-rewriter",label:"CTR Rewriter",hidden:true},{slug:"opportunities",label:"SEO Inbox (AI)",hidden:true},{slug:"gmb",label:"GMB",hidden:true},
  ]},
  { key:"paid", label:"Paid", root:"/ads", description:"Paid media performance and creative operations.", items:[
    {slug:"",label:"Overview"},{slug:"reports",label:"Reports"},{slug:"google",label:"Google Ads"},{slug:"meta",label:"Meta Ads"},{slug:"opportunities",label:"Paid Inbox (AI)"},{slug:"ad-copy",label:"Ad Copy"},
  ]},
  { key:"social", label:"Social Media", root:"/social", description:"Connected platforms, content and publishing.", items:[
    {slug:"",label:"Overview"},{slug:"opportunities",label:"Social Inbox (AI)"},{slug:"calendar",label:"Content Calendar"},{slug:"create",label:"Content Creation"},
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

/** Menu entries only (tools reachable from cards are hidden). */
export const menuItems = (c: { items: ChannelItem[] }) => c.items.filter((i) => !i.hidden);
/** Which menu entry should look active for a path (tools highlight their parent, e.g. Article Drafting → Content). */
export function activeMenuHref(root: string, items: ChannelItem[], path: string) {
  const slug = path === root ? "" : path.startsWith(root + "/") ? path.slice(root.length + 1).split("/")[0] : null;
  if (slug === null) return null;
  const direct = items.find((i) => !i.hidden && i.slug === slug) ?? items.find((i) => !i.hidden && i.match?.includes(slug));
  return direct ? `${root}${direct.slug ? `/${direct.slug}` : ""}` : null;
}
