export const SETTINGS_TABS=[
 {id:"general",label:"Agency",description:"Agency identity, report branding and alert delivery preferences."},
 {id:"connections",label:"Connections",description:"Google, Meta and Bing connections, and the properties, ad accounts and social profiles they give you access to. Website and store credentials stay on each client’s settings page."},
 {id:"ai",label:"AI provider",description:"Choose the provider and model used for AI writing and analysis."},
 {id:"rules",label:"Automation & rules",description:"What runs on its own for each client, and what every check and alert looks for."},
 {id:"automation",label:"Schedules & run history",description:"When the daily, weekly and monthly jobs run, what they did, and a button to run one now."},
 {id:"email",label:"Email delivery",description:"Configure and test email delivery for reports and alerts."},
 {id:"updates",label:"Updates",description:"See the running version and install the latest update."},
 {id:"team",label:"Team & roles",description:"Manage agency-wide access and invitation links."},
 {id:"account",label:"Account settings",description:"Your profile, password, access level and sign-in sessions."},
] as const;
export type SettingsTab=typeof SETTINGS_TABS[number]["id"];
export function settingsTab(value:unknown,manager:boolean):SettingsTab {const selected=SETTINGS_TABS.find(t=>t.id===(value==="accounts"?"connections":value))?.id??(manager?"general":"account");return !manager&&!["account","rules","automation"].includes(selected)?"account":selected;}
export const settingsHref=(tab:SettingsTab)=>tab==="team"?"/settings/team":tab==="automation"?"/settings/automation":`/settings?tab=${tab}`;
/** Settings sections that live on their own route rather than /settings?tab=… */
export const settingsRouteTab=(path:string):SettingsTab|null=>path==="/settings/team"?"team":path==="/settings/automation"?"automation":null;

/** Settings are grouped by purpose. Ids are unchanged, so existing /settings?tab=… links keep working. */
export const SETTINGS_GROUPS:{label:string;tabs:SettingsTab[]}[]=[
 {label:"Workspace",tabs:["general","team"]},
 {label:"Integrations",tabs:["connections","email","ai"]},
 {label:"Automation",tabs:["rules","automation"]},
 {label:"System",tabs:["updates"]},
 {label:"Your account",tabs:["account"]},
];
export const canSeeSettingsTab=(id:SettingsTab,manager:boolean)=>manager||id==="account"||id==="rules"||id==="automation";
/** Groups with only the tabs this user may open; empty groups are dropped. */
export function settingsGroups(manager:boolean){return SETTINGS_GROUPS.map(g=>({label:g.label,tabs:g.tabs.filter(id=>canSeeSettingsTab(id,manager)).map(id=>SETTINGS_TABS.find(t=>t.id===id)!)})).filter(g=>g.tabs.length>0);}
