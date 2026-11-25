export const SETTINGS_TABS=[
 {id:"general",label:"Agency",description:"Agency identity, report branding and alert delivery preferences."},
 {id:"connections",label:"Connections",description:"Manage the agency’s Google and Meta connections. Website and store credentials remain on each client’s Edit page."},
 {id:"accounts",label:"Connected accounts",description:"Review which properties, ad accounts and social profiles your agency can access."},
 {id:"ai",label:"AI provider",description:"Choose the provider and model used for AI writing and analysis."},
 {id:"rules",label:"Opportunity rules",description:"Inspect every discovery check, trigger, AI prompt and performance-alert rule currently implemented."},
 {id:"email",label:"Email delivery",description:"Configure and test email delivery for reports and alerts."},
 {id:"updates",label:"Updates",description:"See the running version and install the latest update."},
 {id:"team",label:"Team & roles",description:"Manage agency-wide access and invitation links."},
 {id:"account",label:"Account settings",description:"Your profile, password, access level and sign-in sessions."},
] as const;
export type SettingsTab=typeof SETTINGS_TABS[number]["id"];
export function settingsTab(value:unknown,manager:boolean):SettingsTab {const selected=SETTINGS_TABS.find(t=>t.id===value)?.id??(manager?"general":"account");return !manager&&!["account","rules"].includes(selected)?"account":selected;}
export const settingsHref=(tab:SettingsTab)=>tab==="team"?"/settings/team":`/settings?tab=${tab}`;

/** Settings are grouped by purpose. Ids are unchanged, so existing /settings?tab=… links keep working. */
export const SETTINGS_GROUPS:{label:string;tabs:SettingsTab[]}[]=[
 {label:"Workspace",tabs:["general","team"]},
 {label:"Integrations",tabs:["connections","accounts","email","ai"]},
 {label:"Marketing",tabs:["rules"]},
 {label:"System",tabs:["updates"]},
 {label:"Your account",tabs:["account"]},
];
export const canSeeSettingsTab=(id:SettingsTab,manager:boolean)=>manager||id==="account"||id==="rules";
/** Groups with only the tabs this user may open; empty groups are dropped. */
export function settingsGroups(manager:boolean){return SETTINGS_GROUPS.map(g=>({label:g.label,tabs:g.tabs.filter(id=>canSeeSettingsTab(id,manager)).map(id=>SETTINGS_TABS.find(t=>t.id===id)!)})).filter(g=>g.tabs.length>0);}
