export const SETTINGS_TABS=[
 {id:"general",label:"Agency details",description:"Agency identity, report branding and alert delivery preferences."},
 {id:"connections",label:"Connections",description:"Google, Meta and Bing connections, and the properties, ad accounts and social profiles they give you access to. Website and store credentials stay on each client’s settings page."},
 {id:"ai",label:"AI provider",description:"Choose the provider and model used for AI writing and analysis."},
 {id:"tools",label:"Tools & schedules",description:"Every tool that runs on its own: switch it on or off, choose how often and on which day, and set its limits."},
 {id:"rules",label:"Automation",description:"What runs on its own for each client, what every check and alert looks for, and when the jobs run."},
 {id:"automation",label:"Schedules & run history",description:"When the daily, weekly and monthly jobs run, what they did, and a button to run one now."},
 {id:"email",label:"Email delivery",description:"Configure and test email delivery for reports and alerts."},
 {id:"updates",label:"Updates",description:"See the running version and install the latest update."},
 {id:"addons",label:"Plugins & add-ons",description:"Download the plugins and add-ons we make for client websites, and add new ones."},
 {id:"team",label:"Team & roles",description:"Manage agency-wide access and invitation links."},
 {id:"notifications",label:"Notifications",description:"Choose what you are told about, and get it on your phone or computer."},
 {id:"account",label:"Account settings",description:"Your profile, password, access level and sign-in sessions."},
] as const;
export type SettingsTab=typeof SETTINGS_TABS[number]["id"];
export function settingsTab(value:unknown,manager:boolean):SettingsTab {const selected=SETTINGS_TABS.find(t=>t.id===(value==="accounts"?"connections":value))?.id??(manager?"general":"account");return !manager&&!["account","notifications","rules","automation"].includes(selected)?"account":selected;}
export const settingsHref=(tab:SettingsTab)=>tab==="team"?"/settings/team":tab==="addons"?"/settings/addons":tab==="automation"?"/settings/automation":tab==="tools"?"/settings/tools":`/settings?tab=${tab}`;
/** Settings sections that live on their own route rather than /settings?tab=… */
export const settingsRouteTab=(path:string):SettingsTab|null=>path==="/settings/team"?"team":path==="/settings/addons"?"addons":path==="/settings/automation"?"automation":path==="/settings/tools"?"tools":null;

/** Settings are grouped by purpose. Ids are unchanged, so existing /settings?tab=… links keep working. */
/** "Schedules & run history" is the second half of Automation (see AUTOMATION_PARTS), so it has no menu entry of its own. */
export const SETTINGS_GROUPS:{label:string;tabs:SettingsTab[]}[]=[
 {label:"Agency",tabs:["general","team","tools","rules"]},
 {label:"Connections",tabs:["connections","email","ai"]},
 {label:"Software",tabs:["addons","updates"]},
 {label:"Your account",tabs:["notifications","account"]},
];
/** The menu entry to light up: both halves of Automation light up "Automation". */
export const menuTab=(tab:SettingsTab):SettingsTab=>tab==="automation"?"rules":tab;
/** The two halves of the Automation settings, shown as tabs at the top of both pages. */
export const AUTOMATION_PARTS=[{id:"rules",label:"What runs & rules",href:"/settings?tab=rules"},{id:"automation",label:"Schedules & run history",href:"/settings/automation"}] as const;
export const canSeeSettingsTab=(id:SettingsTab,manager:boolean)=>manager||id==="account"||id==="notifications"||id==="rules"||id==="automation";
/** Groups with only the tabs this user may open; empty groups are dropped. */
export function settingsGroups(manager:boolean){return SETTINGS_GROUPS.map(g=>({label:g.label,tabs:g.tabs.filter(id=>canSeeSettingsTab(id,manager)).map(id=>SETTINGS_TABS.find(t=>t.id===id)!)})).filter(g=>g.tabs.length>0);}
