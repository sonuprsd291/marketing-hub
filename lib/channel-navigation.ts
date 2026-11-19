export type Channel = "seo" | "paid" | "social";
export const CHANNELS = [
  { key:"seo" as const, label:"SEO", root:"/seo", description:"Search visibility, content and local presence.", items:[
    {slug:"",label:"Overview"},{slug:"reports",label:"Reports"},{slug:"opportunities",label:"Opportunities (AI)"},{slug:"tasks",label:"Tasks (AI)"},{slug:"article-drafting",label:"Article Drafting"},{slug:"ctr-rewriter",label:"CTR Rewriter"},{slug:"content-refresh",label:"Content Refresh"},{slug:"gmb",label:"GMB"},
  ]},
  { key:"paid" as const, label:"Paid", root:"/ads", description:"Paid media performance and creative operations.", items:[
    {slug:"",label:"Overview"},{slug:"reports",label:"Reports"},{slug:"google",label:"Google Ads"},{slug:"meta",label:"Meta Ads"},{slug:"opportunities",label:"Opportunities (AI)"},{slug:"tasks",label:"Tasks (AI)"},{slug:"ad-copy",label:"Ad Copy"},
  ]},
  { key:"social" as const, label:"Social Media", root:"/social", description:"Connected platforms, content and publishing.", items:[
    {slug:"",label:"Overview"},{slug:"opportunities",label:"Opportunities (AI)"},{slug:"tasks",label:"Tasks (AI)"},{slug:"calendar",label:"Content Calendar"},{slug:"create",label:"Content Creation"},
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
