import { CreatorLoginCard } from "@/components/creator-login-card";
import { creatorLogin } from "@/lib/creator-login";
import { claudePrice } from "@/lib/ai-anthropic-shared";
import { isBilled } from "@/lib/ai-usage-shared";
import {db,clients,users} from "@/lib/db";
import { Select } from "@/components/select";
import { autoPrice } from "@/lib/ai-prices";
import { AiUsageCard } from "@/components/ai-usage-card";
import { AI_FEATURES, featureOn } from "@/lib/ai-features-rules";
import { getAiFeatureToggles } from "@/lib/ai-features";
import {isEcommerce,reportingFor} from "@/lib/client-reporting";
import {redirect} from "next/navigation";
import {AccountSettings} from "@/components/account-settings";
import {hasPermission} from "@/lib/permissions";
import { getAiProviders, getEmailConfig, providerReady, emailReady, AI_PRESETS } from "@/lib/service-config";
import { cachedModels, lastUsedProvider } from "@/lib/ai";
import { PasswordInput } from "@/components/password-input";
import { getGoogleConfig } from "@/lib/google-config";
import { getIntegration, getSetting, getSettings, isConfigured, SETTING_KEYS } from "@/lib/settings";
import { googleRedirectUri } from "@/lib/integrations/google";
import { missingGoogleScopes, storedGranted } from "@/lib/google-scopes";
import { googleAssets, metaAssets } from "@/lib/asset-discovery";
import { requireUser } from "@/lib/auth";
import type { SP } from "@/lib/queries";
import { PageHeader, Card, Badge, Flash, Field, Table } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import {updateNow} from "./update-actions";
import {readUpdateStatus,readUpdateProgress} from "@/lib/updates";
import {isActive} from "@/lib/update-progress";
import {UpdateProgressCard} from "@/components/update-progress";
import { saveBingSettings, testBingSettings, removeBingSettings } from "./bing-actions";
import { saveKeywordData, testDataforseo, removeDataforseo } from "./keyword-data-actions";
import { getKeywordDataConfig } from "@/lib/keyword-data-config";
import { spentThisMonth } from "@/lib/keyword-data";
import { dataforseoReady, dataforseoSaved, LOCATIONS, LANGUAGES, usd } from "@/lib/keyword-data-math";
import { getBingKey, getYoutubeKey, getLinkedinConfig } from "@/lib/service-config";
import { saveLinkedinApp, disconnectLinkedin } from "./linkedin-actions";
import { prettyDate } from "@/lib/dates";
import { CopyText } from "@/components/channel-tools";
import { activeConnections, baseUrl, getWriteMode, hasWrite } from "@/lib/oauth";
import { cookies, headers as getHeaders } from "next/headers";
import { eq } from "drizzle-orm";
import { NotificationSettings } from "@/components/notification-settings";
import { NOTIFY_FEATURES, NOTIFY_EMAILS, featureAllowed, featureOn as notifyOn } from "@/lib/notify-rules";
import { getEmailSwitches } from "@/lib/notify-settings";
import { activeDevices, pushKeys } from "@/lib/push";
import { PUSH_COOKIE } from "@/lib/push-cookie";
import { revokeClaudeConnection, saveClaudeWriteMode } from "./claude/actions";
import { checkMetaPermissions, missingPermissions, META_PERMISSIONS } from "@/lib/meta-permissions";
import { saveYoutubeSettings } from "../social/idea-actions/actions";
import { saveAiProvider, removeAiProvider, saveAiGlobal, testAiProvider, loadAiModels, testAiChain, saveAiFeatures } from "./ai-actions";
import { saveEmailSettings, testEmailConnection, saveGoogleCredentials, saveMetaToken, disconnect, saveAgencySettings, sendTestEmail } from "../actions";

import {OpportunityRules} from "@/components/opportunity-rules";
import {AutomationSummary} from "@/components/automation-summary";
import {AdsWriteCard} from "@/components/ads-write-card";
import {SETTINGS_TABS,settingsTab} from "@/lib/settings-navigation";
import {AutomationParts} from "@/components/automation-parts";
import {SectionSwitch} from "@/components/section-nav";
export default async function SettingsPage({searchParams}:{searchParams:SP}) {
  const user=await requireUser(),sp=await searchParams,nextHeaders=await getHeaders();
  const manager=hasPermission(user.role,"manage_settings");
  const tab=settingsTab(Array.isArray(sp.tab)?sp.tab[0]:sp.tab,manager);
  if(tab==="team")redirect("/settings/team");
  if(tab==="addons")redirect("/settings/addons");
  if(tab==="automation")redirect("/settings/automation");
  if(tab==="tools")redirect("/settings/tools");
  const selected=SETTINGS_TABS.find(t=>t.id===tab)!;
  if(tab==="rules"){
    const list=await db.select({id:clients.id,name:clients.name,currency:clients.currency,businessType:clients.businessType,reporting:clients.reporting,services:clients.services,active:clients.active,thresholds:clients.thresholds}).from(clients).orderBy(clients.name);
    return <><PageHeader title={selected.label} description={selected.description}/><AutomationParts current="rules"/>{(()=>{const rows=list.map(c=>({...c,ecommerce:isEcommerce(c),alertsEnabled:reportingFor(c).sections.includes("alerts")}));return <OpportunityRules clients={rows} summary={<AutomationSummary clients={rows}/>}/>;})()}</>;
  }
  if(tab==="account")return <><PageHeader title={selected.label} description={selected.description}/><Flash sp={sp}/><AccountSettings user={user}/></>;
  if(tab==="notifications"){
    const [keys,devices,emails,to,smtp,me,jar]=await Promise.all([pushKeys().catch(()=>null),activeDevices(user.userId),manager?getEmailSwitches():null,manager?getSetting(SETTING_KEYS.alertEmail):null,manager?isConfigured.smtp():false,db.query.users.findFirst({where:eq(users.id,user.userId),columns:{notifications:true}}),cookies()]);
    const address=to||process.env.ALERT_EMAIL,ready=Boolean(address&&smtp);
    return <div className="settings-page"><PageHeader title={selected.label} description={selected.description}/><NotificationSettings publicKey={keys?.publicKey??null} currentId={jar.get(PUSH_COOKIE)?.value??null}
      devices={devices.map(d=>({id:d.id,label:d.label,added:d.createdAt.toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric",timeZone:"Asia/Kolkata"})}))}
      features={NOTIFY_FEATURES.filter(f=>featureAllowed(f.id,p=>hasPermission(user.role,p))).map(f=>({id:f.id,label:f.label,text:f.text,on:notifyOn(me?.notifications,f.id)}))}
      emails={emails&&NOTIFY_EMAILS.map(f=>({id:f.id,label:f.label,text:f.text,on:emails[f.id]!==false}))}
      emailNote={ready?`Sent to ${address} for the whole agency. Change the address in Agency details.`:"No emails are sent yet: set up Email delivery and add an alert address in Agency details."}/></div>;
  }
  if(tab==="updates"){
    const u=await readUpdateStatus(),prog=await readUpdateProgress(),busy=!!prog&&isActive(prog.stage);
    return <div className="settings-page"><PageHeader title={selected.label} description={selected.description}/><Flash sp={sp}/><div className="settings-form-panel"><Card title="Software version" actions={!u?<Badge tone="amber">Not set up</Badge>:busy?<Badge tone="amber">Updating</Badge>:u.state==="error"?<Badge tone="red">Error</Badge>:u.behind>0?<Badge tone="amber">Update available</Badge>:<Badge tone="green">Up to date</Badge>}>
      {!u?<p className="text-sm text-muted">Updates are managed by the VPS updater (deploy/update.sh), which isn&apos;t running for this install.</p>:<div className="space-y-3">
        <p className="text-sm">Running <code>{u.current}</code>{u.behind>0&&<> · latest <code>{u.latest}</code>{u.latestTitle&&<> — {u.latestTitle}</>}</>}</p>
        {u.state==="error"&&<p className="text-sm">{u.message}</p>}
        <p className="text-xs text-muted">Last checked {new Date(u.checkedAt).toLocaleString()}. The server also updates itself automatically every 10 minutes.</p>
        {busy&&prog?<UpdateProgressCard initial={prog}/>:<form action={updateNow}><SubmitButton className="btn-primary" pendingText="Requesting…">Update now</SubmitButton></form>}
      </div>}
    </Card></div></div>;
  }
  const [google,meta,s]=await Promise.all([tab==="connections"?getIntegration("google"):null,tab==="connections"?getIntegration("meta"):null,tab==="general"?getSettings():{} as Record<string,string>]);
  const googleOn=Boolean(google?.refreshToken),googleMissing=googleOn?missingGoogleScopes(storedGranted(google?.data)):[],googleChecked=googleOn&&storedGranted(google?.data)!==null,metaOn=Boolean(meta?.accessToken||process.env.META_ACCESS_TOKEN);
  const creators=tab==="connections"?await creatorLogin():null;
  const bingOn=tab==="connections"?Boolean(await getBingKey()):false;
  const ytOn=tab==="connections"?Boolean(await getYoutubeKey()):false;
  const kw=tab==="connections"?await getKeywordDataConfig():null, dfsOn=Boolean(kw&&dataforseoReady(kw)), dfsSaved=Boolean(kw&&dataforseoSaved(kw)), kwSpent=dfsOn?await spentThisMonth().catch(()=>null):null;
  const li=tab==="connections"?await getLinkedinConfig():{}, liApp=Boolean(li.clientId&&li.clientSecret), liOn=Boolean(li.accessToken);
  const hubBase=tab==="connections"?(()=>{try{return baseUrl(nextHeaders);}catch{return "";}})():"";
  const mcpEndpoint=`${hubBase}/api/mcp`;
  const claudeWrite=tab==="connections"?await getWriteMode():"off";
  const claudeConns=tab==="connections"?(await activeConnections()).filter(c=>c.userId===user.userId||hasPermission(user.role,"manage_settings")):[];
  const metaPerms=tab==="connections"&&metaOn?await checkMetaPermissions().catch(()=>null):null;
  const metaMissing=metaPerms?missingPermissions(metaPerms):[];
  const [config,ai,email,aiToggles]=await Promise.all([tab==="connections"?getGoogleConfig():null,tab==="ai"?getAiProviders():null,tab==="email"?getEmailConfig():null,tab==="ai"?getAiFeatureToggles():Promise.resolve({})]);
  const aiModels:Record<string,string[]>=ai?Object.fromEntries(await Promise.all(ai.providers.map(async p=>[p.id,await cachedModels(p.id)]))):{};
  const aiLast=ai?await lastUsedProvider():null;
  const aiAuto:Record<string,{in:number;out:number}|null>=ai?Object.fromEntries(await Promise.all(ai.providers.map(async p=>[p.id,await autoPrice(p).catch(()=>null)]))):{};
  const [assets,metaDiscovery]=await Promise.all([tab==="connections"?googleAssets(Boolean(sp.refresh)):null,tab==="connections"?metaAssets(Boolean(sp.refresh)):null]);
  const adAccounts=metaDiscovery?.adAccounts??{},pages=metaDiscovery?.pages??{};
  return <div className={`settings-page${tab==="connections"&&config?" conn-switch":""}`}><PageHeader title={selected.label} description={selected.description}/><Flash sp={sp}/>
{tab==="connections"&&config&&<nav aria-label="Connections overview" className="conn-overview">{([
  ["#settings-google","Google","Search Console · GA4 · Ads · Business Profile · Merchant",googleOn?(googleMissing.length?"warn":"on"):"off",googleOn?(googleMissing.length?`${googleMissing.length} permission${googleMissing.length===1?"":"s"} missing`:"Connected"):"Not connected"],
  ["#settings-meta","Meta","Ads · Pages · Instagram",metaOn?(metaMissing.length?"warn":"on"):"off",metaOn?(metaMissing.length?`${metaMissing.length} permission${metaMissing.length===1?"":"s"} missing`:"Connected"):"Not connected"],
  ["#settings-creators","Creator login","Creator search · Messages",creators?.state==="ok"?"on":creators?.state==="none"?"idle":"warn",creators?.state==="ok"?"Connected":creators?.state==="ended"?"Ended":creators?.state==="ending"?"Ends soon":"Optional"],
  ["#settings-bing","Bing","Webmaster Tools",bingOn?"on":"idle",bingOn?"Connected":"Optional"],
  ["#settings-keyword-data","Keyword data","Search volume · Live rankings",dfsOn||kw?.plannerCustomerId?"on":"idle",dfsOn?"Connected":kw?.plannerCustomerId?"Volumes on":"Optional"],
  ["#settings-youtube","YouTube","Social trends",ytOn?"on":"idle",ytOn?"Connected":"Optional"],
  ["#linkedin","LinkedIn","Company pages",liOn?"on":"idle",liOn?"Connected":"Optional"],
  ["#settings-claude","Claude","Connector (MCP)",claudeConns.length?"on":"idle",claudeConns.length?`${claudeConns.length} connected`:"Not connected"],
  ["#ads-write","Ads write","Apply approved ad changes","idle","Setup"],
  ["#accounts","Accounts","Properties, ad accounts & Pages","idle",googleOn||metaOn?"View":"None yet"],
] as const).map(([href,name,sub,state,label])=><a key={href} href={href} className="conn-tile"><span className={`conn-dot ${state==="on"?"is-on":state==="warn"?"is-warn":state==="off"?"is-off":""}`}/><span className="min-w-0 flex-1"><span className="flex items-center justify-between gap-2"><b>{name}</b><span className={`conn-tile-state ${state}`}>{label}</span></span><span className="block truncate text-xs text-slate-500">{sub}</span></span></a>)}</nav>}
{tab==="connections"&&config&&<SectionSwitch ids={["settings-google","settings-meta","settings-creators","settings-bing","settings-keyword-data","settings-youtube","linkedin","settings-claude","ads-write","accounts"]}/>}
{tab==="connections"&&config&&<div className="grid gap-6 xl:grid-cols-2">        <Card id="settings-google" title="Google" actions={googleOn ? (googleMissing.length ? <Badge tone="amber">{googleMissing.length} permission{googleMissing.length===1?"":"s"} missing</Badge> : <Badge tone="green">Connected</Badge>) : <Badge tone="amber">Not connected</Badge>}>
          <div className="space-y-4 text-sm">
            <p className="text-gray-600">Search Console, Analytics (GA4), Google Ads, Business Profile and Merchant Center for all clients, through one agency Google account.{googleOn && !googleChecked && " Connected before December 2026? Reconnect once so the Hub can check every permission and allow Business Profile and Merchant Center."}</p>
            {googleOn ? <div className="conn-status"><span className={`conn-dot ${googleMissing.length?"is-warn":"is-on"}`}/><div className="min-w-0"><p className="font-medium text-slate-900">Signed in as {google?.accountLabel ?? "Google account"}</p><p className="text-xs text-slate-500">{assets ? `${assets.sites.length} Search Console sites · ${assets.properties.length} GA4 properties · ${assets.ads.length} Google Ads accounts` : "Choose properties per client below."}</p></div></div>
              : <div className="conn-status"><span className="conn-dot"/><p className="text-slate-700">{config.clientId && config.clientSecret ? "Credentials saved. Connect the agency Google account to start syncing." : "Step 1: save your Google Cloud OAuth credentials. Step 2: connect."}</p></div>}
            {googleMissing.length > 0 && <div className="rounded-lg border border-amber-200 bg-amber-50 p-3"><p className="mb-1 font-medium text-amber-900">Missing permissions</p><ul className="space-y-1 text-xs text-amber-900">{googleMissing.map(p=><li key={p.scope}>{p.label} won’t work.</li>)}</ul><p className="mt-2 text-xs text-amber-800">Click Reconnect and tick {googleMissing.length===1?"this":"these"} on Google’s permission screen.</p></div>}
            {config.clientId && config.clientSecret && <div className="flex flex-wrap gap-2">
              <a href="/api/google/connect" className={googleOn ? "btn" : "btn-primary"}>{googleOn ? "Reconnect" : `Connect ${config.accountEmail || "Google"}`}</a>
              {googleOn && <a href="/settings?tab=connections&refresh=1#accounts" className="btn">Refresh accounts</a>}
              {googleOn && <form action={disconnect}><input type="hidden" name="returnTo" value={`/settings?tab=${tab}`}/><input type="hidden" name="provider" value="google" /><SubmitButton className="btn" confirm="Disconnect Google? Syncing stops for all clients.">Disconnect</SubmitButton></form>}
            </div>}
            <details className="conn-more" open={!(config.clientId && config.clientSecret) || undefined}>
              <summary>Google Cloud credentials{config.clientId && config.clientSecret ? <span className="conn-more-hint">saved · {config.accountEmail}</span> : null}</summary>
              <div className="mt-3 space-y-3">
            <form action={saveGoogleCredentials} className="space-y-3"><input type="hidden" name="returnTo" value={`/settings?tab=${tab}`}/>
              <Field label="Agency Google email" hint="The Google account the agency works with. It needs access to each client's Search Console, GA4 and Google Ads.">
                <input name="googleAccountEmail" type="email" required defaultValue={config.accountEmail} className="input" autoComplete="off" />
              </Field>
              <Field label="OAuth client ID" hint="Google Cloud → APIs & Services → Credentials → Web application">
                <input name="googleClientId" required defaultValue={config.clientId} className="input" autoComplete="off" placeholder="…apps.googleusercontent.com" />
              </Field>
              <Field label="OAuth client secret" hint={config.clientSecret ? "Saved. Leave blank to keep the current secret." : "Paste the secret for this OAuth client."}>
                <input name="googleClientSecret" type="password" autoComplete="new-password" className="input" placeholder={config.clientSecret ? "Secret saved" : "Paste OAuth client secret"} />
              </Field>
              <Field label="Google Ads manager account ID (optional)" hint="Your MCC ID, e.g. 123-456-7890. Leave blank for directly accessible accounts.">
                <input name="googleLoginCustomerId" defaultValue={config.loginCustomerId} className="input" />
              </Field>
              <SubmitButton className="btn-primary" pendingText="Saving…">Save Google credentials</SubmitButton>
              <p className="text-xs text-gray-500">Saved credentials are encrypted. Secrets are never filled back into this form.</p>
            </form>
            <details className="setup-details rounded-lg bg-gray-50 p-3 text-xs text-gray-600">
              <summary>One-time Google Cloud setup</summary>
              <ol className="mt-2 list-decimal space-y-2 pl-4">
                <li>Enable Search Console API, Google Analytics Data API, Google Analytics Admin API and Google Ads API in your Google Cloud project.</li>
                <li>Create a Web application OAuth client. Add this exact authorised redirect URI: <code className="mt-1 block break-all">{googleRedirectUri()}</code></li>
                <li>If the OAuth app is in Testing, add {config.accountEmail} as a test user. Google testing authorisations may expire after seven days; use production publishing for ongoing syncs.</li>
                <li>For Google Ads, open Google Ads API Overview in this same Cloud project. Real accounts need Explorer, Basic or Standard access. If it shows Test, expand Upgrade access level and apply for Explorer. A developer token is no longer needed.</li>
                <li>Save the credentials above, connect Google below and grant the requested permissions.</li>
              </ol>
              <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer" className="link mt-3 inline-block">Open Google Cloud credentials</a>
            </details>
              </div>
            </details>
          </div>
        </Card>

        <Card id="settings-meta" title="Meta" actions={metaOn ? (metaMissing.length ? <Badge tone="amber">{metaMissing.length} permission{metaMissing.length===1?"":"s"} missing</Badge> : <Badge tone="green">Connected</Badge>) : <Badge tone="amber">Not connected</Badge>}>
          <div className="space-y-4 text-sm">
            <p className="text-gray-600">Meta Ads, Facebook Pages and Instagram for all clients, through one System User token.</p>
            {metaOn ? <div className="conn-status"><span className={`conn-dot ${metaMissing.length||metaPerms?.error?"is-warn":"is-on"}`}/><div className="min-w-0"><p className="font-medium text-slate-900">Connected as {meta?.accountLabel ?? "Meta"}</p><p className="text-xs text-slate-500">{metaPerms?.error ? metaPerms.error : metaPerms?.granted ? `${META_PERMISSIONS.length-metaMissing.length} of ${META_PERMISSIONS.length} permissions${metaPerms.expires?` · token expires ${prettyDate(metaPerms.expires.toISOString().slice(0,10))}`:" · token does not expire"}` : "Permissions could not be listed."} · {Object.keys(adAccounts).length} ad accounts · {Object.keys(pages).length} Pages</p></div></div>
              : <div className="conn-status"><span className="conn-dot"/><p className="text-slate-700">Paste a System User token to connect. See “How to get the token” below.</p></div>}
            {metaOn && metaMissing.length > 0 && <div className="rounded-lg border border-amber-200 bg-amber-50 p-3"><p className="mb-1 font-medium text-amber-900">Missing permissions</p><ul className="space-y-1 text-xs text-amber-900">{metaMissing.map(p=><li key={p.perm}><code>{p.perm}</code> · {p.feature} won’t work.</li>)}</ul><p className="mt-2 text-xs text-amber-800">Generate a new token with these ticked and paste it below.</p></div>}
            {metaOn && metaPerms?.granted && <details className="conn-more"><summary>All permissions<span className="conn-more-hint">what each one powers</span></summary><ul className="mt-2 space-y-1">{META_PERMISSIONS.map(p=>{const ok=metaPerms.granted!.has(p.perm);return <li key={p.perm} className="flex items-start gap-2 text-xs"><span className={ok?"text-green-700":"font-semibold text-red-700"}>{ok?"✓":"✗"}</span><span className="min-w-0"><code className={ok?"text-slate-700":"text-red-700"}>{p.perm}</code> <span className="text-slate-500">· {p.feature}</span></span></li>;})}</ul></details>}
            <details className="conn-more" open={!metaOn || metaMissing.length > 0 || undefined}>
              <summary>{metaOn ? "Replace token" : "Connect Meta"}</summary>
              <form action={saveMetaToken} className="mt-3 space-y-2"><input type="hidden" name="returnTo" value={`/settings?tab=${tab}`}/>
                <input name="token" type="password" placeholder="Paste System User access token" aria-label="System User access token" className="input" autoComplete="off" />
                <small className="field-note">The whole token, without spaces. It is stored encrypted. The steps to get it are below.</small>
                <SubmitButton className="btn-primary" pendingText="Testing…">Save &amp; test</SubmitButton>
              </form>
              <details className="setup-details mt-3 rounded-lg bg-gray-50 p-3 text-xs text-gray-600"><summary>How to get the token</summary>
                <ol className="mt-2 list-decimal space-y-1 pl-4"><li>Meta Business Settings → Users → System Users → Add (Admin).</li><li>Assign assets: each client’s ad account, Facebook Page and Instagram account (full control).</li><li>Generate new token → pick your app → never expires → tick: <code className="break-words">{META_PERMISSIONS.map(p=>p.perm).join(", ")}</code>.</li><li>Paste it above and Save &amp; test. The permission check runs automatically.</li></ol>
              </details>
            </details>
            {meta?.accessToken && <form action={disconnect}><input type="hidden" name="returnTo" value={`/settings?tab=${tab}`}/><input type="hidden" name="provider" value="meta" /><SubmitButton className="btn btn-sm" confirm="Disconnect Meta? Ads, Pages and Instagram stop syncing for all clients.">Disconnect</SubmitButton></form>}
          </div>
        </Card>

        {creators&&<CreatorLoginCard login={creators}/>}

</div>}

{tab==="connections"&&<><h2 className="conn-section-title">Optional data sources</h2><div className="grid gap-6 xl:grid-cols-2"><Card id="settings-bing" title="Bing Webmaster Tools" actions={bingOn ? <Badge tone="green">Connected</Badge> : <Badge tone="gray">Optional</Badge>}>
  <div className="space-y-3 text-sm">
    <p className="text-gray-600">Adds Bing clicks and impressions to SEO. Clients are matched by website automatically.</p>
    <details className="setup-details rounded-lg bg-gray-50 p-3 text-xs text-gray-600"><summary>How to get the key</summary><p className="mt-2">Bing Webmaster Tools → Settings → API access → API Key → Generate. Each client’s site must be verified in the same Bing account.</p></details>
    <form action={saveBingSettings} className="flex flex-wrap items-end gap-3"><div className="min-w-72 flex-1"><Field label="API key"><PasswordInput name="apiKey" placeholder={bingOn?"Saved. Paste a new key to replace it":"Paste API key"} /></Field></div><SubmitButton className="btn btn-primary" pendingText="Checking…">{bingOn?"Replace key":"Connect"}</SubmitButton><small className="field-note is-row">Letters and numbers only. Paste it as Bing shows it.</small></form>
    {bingOn&&<div className="flex gap-2"><form action={testBingSettings}><SubmitButton className="btn btn-sm" pendingText="Testing…">Test connection</SubmitButton></form><form action={removeBingSettings}><SubmitButton className="btn btn-sm" confirm="Disconnect Bing Webmaster?">Disconnect</SubmitButton></form></div>}
  </div>
</Card>{kw&&<Card id="settings-keyword-data" title="Keyword data (search volume + live rankings)" actions={dfsOn ? <Badge tone="amber">DataForSEO on (paid)</Badge> : <Badge tone="green">Free sources only</Badge>}>
  <form action={saveKeywordData} className="space-y-4 text-sm">
    <p className="text-gray-600"><strong>Search volume</strong> is free from Google Ads Keyword Planner, through the Google connection above (needs Basic API access), or from an uploaded Keyword Planner file. <strong>Positions</strong> come free from Search Console. DataForSEO (paid live checks and fallback volumes) is used only while it is switched on below.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2"><Field label="Google Ads account for volumes" hint="10 digits, with or without dashes. Leave empty to use each client's own Ads account."><input name="plannerCustomerId" className="input" defaultValue={kw.plannerCustomerId} placeholder="123-456-7890" inputMode="numeric" /></Field></div>
      <Field label="Location" hint="Google location ID; type another to use a city."><Select name="locationCode" aria-label="Location" allowCustom searchable defaultValue={String(kw.locationCode)}>{[...LOCATIONS, ...(LOCATIONS.some(l=>l.code===kw.locationCode)?[]:[{code:kw.locationCode,label:`Location ${kw.locationCode}`}])].map(l=><option key={l.code} value={String(l.code)}>{l.label}</option>)}</Select></Field>
      <Field label="Language"><Select name="languageCode" aria-label="Language" defaultValue={kw.languageCode}>{Object.entries(LANGUAGES).map(([k,v])=><option key={k} value={k}>{v.label}</option>)}</Select></Field>
    </div>
    <details className="setup-details rounded-lg bg-gray-50 p-3 text-xs text-gray-600"><summary>How to get DataForSEO access</summary><p className="mt-2">Sign up at dataforseo.com → Dashboard → API Access. Copy the API login and API password (not your website password). Your API login is the generated name shown there, not your email. A $50 top-up lasts a long time: one daily check of 30 results costs about $0.002 per keyword.</p></details>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="DataForSEO API login" hint="The login shown under DataForSEO → API Access."><input name="dataforseoLogin" className="input" defaultValue={kw.dataforseoLogin} autoComplete="off" placeholder="you@example.com" /></Field>
      <Field label="DataForSEO API password" hint="The API password from the same page, not the one you sign in with."><PasswordInput name="dataforseoPassword" placeholder={dfsSaved?"Saved":"Paste API password"} /></Field>
      <label className="flex items-start gap-2 sm:col-span-2"><input type="checkbox" name="dataforseoOn" value="on" defaultChecked={kw.dataforseoOn} className="mt-0.5" /><span><span className="font-medium text-gray-800">Use DataForSEO (paid)</span><span className="block text-xs text-gray-500">Off = no DataForSEO calls at all: positions come from Search Console, volumes from Keyword Planner or an uploaded file. The saved login is kept.</span></span></label>
      <p className="text-xs text-gray-500 sm:col-span-2">Spending limits, how many results to read and when to check are in <a href="/settings/tools#rankings" className="link">Tools &amp; schedules → Keyword ranking check</a>.{kwSpent&&` ${usd(kwSpent.costUsd)} of ${usd(kw.monthlyCapUsd)} used this month.`}</p>
    </div>
    <SubmitButton className="btn btn-primary" pendingText="Saving…">Save</SubmitButton>
  </form>
  {dfsSaved&&<div className="mt-3 flex gap-2"><form action={testDataforseo}><SubmitButton className="btn btn-sm" pendingText="Testing…">Test DataForSEO</SubmitButton></form><form action={removeDataforseo}><SubmitButton className="btn btn-sm" confirm="Remove DataForSEO? Live position checks stop for every client.">Remove DataForSEO</SubmitButton></form></div>}
</Card>}<Card id="settings-youtube" title="YouTube (social trends)" actions={ytOn ? <Badge tone="green">Connected</Badge> : <Badge tone="gray">Optional</Badge>}>
  <div className="space-y-3 text-sm">
    <p className="text-gray-600">Lets Social ideas see which YouTube videos in India are rising for each client’s topics. Free.</p>
    <details className="setup-details rounded-lg bg-gray-50 p-3 text-xs text-gray-600"><summary>How to get the key</summary><p className="mt-2">Google Cloud (same project as Google above) → APIs &amp; Services → Library → enable “YouTube Data API v3” → Credentials → Create credentials → API key. Restrict the key to YouTube Data API v3.</p></details>
    <form action={saveYoutubeSettings} className="flex flex-wrap items-end gap-3"><div className="min-w-72 flex-1"><Field label="API key"><PasswordInput name="apiKey" placeholder={ytOn?"Saved. Paste a new key to replace it":"AIza…"} /></Field></div><SubmitButton className="btn btn-primary" pendingText="Testing…">Save &amp; test</SubmitButton><small className="field-note is-row">One long key that starts with AIza.</small></form>
    {ytOn&&<form action={saveYoutubeSettings}><input type="hidden" name="remove" value="1"/><SubmitButton className="btn btn-sm" confirm="Remove the YouTube key?">Remove</SubmitButton></form>}
  </div>
</Card><Card id="linkedin" title="LinkedIn (company pages)" actions={liOn ? <Badge tone="green">Connected</Badge> : <Badge tone="gray">Optional</Badge>}>
  <div className="space-y-3 text-sm">
    <p className="text-gray-600">Page followers, post impressions, clicks and reactions per client, and posting to company pages from Social. Pick each client&apos;s page in Client setup → Leads &amp; listings.</p>
    {liOn&&<div className="conn-status"><span className="conn-dot is-on"/><p className="text-slate-700">Signed in · {li.name ?? "LinkedIn"}{li.refreshExpiresAt?` · renew by ${new Date(li.refreshExpiresAt).toLocaleDateString("en-IN",{dateStyle:"medium"})}`:li.expiresAt?` · expires ${new Date(li.expiresAt).toLocaleDateString("en-IN",{dateStyle:"medium"})}`:""}</p></div>}
    <details className="setup-details rounded-lg bg-gray-50 p-3 text-xs text-gray-600" open={!liApp}><summary>How to set it up (once)</summary><ol className="mt-2 list-decimal space-y-1 pl-4">
      <li>linkedin.com/developers → Create app, linked to your agency&apos;s LinkedIn page.</li>
      <li>Products tab → request <strong>Community Management API</strong> (LinkedIn reviews it; it needs a registered business).</li>
      <li>Auth tab → add this redirect URL: <code className="break-all">{`${process.env.APP_URL || "http://localhost:3000"}/api/linkedin/callback`}</code></li>
      <li>Paste the Client ID and Client Secret below, save, then Connect with a LinkedIn account that is an admin of the client pages.</li>
    </ol></details>
    <form action={saveLinkedinApp} className="grid gap-3 sm:grid-cols-2"><Field label="Client ID" hint="From the Auth tab of your LinkedIn app."><input name="clientId" defaultValue={li.clientId ?? ""} className="input" autoComplete="off"/></Field><Field label="Client Secret" hint="From the same tab. It is stored encrypted."><PasswordInput name="clientSecret" placeholder={liApp?"Saved. Paste a new one to replace it":""} autoComplete="new-password"/></Field><div className="sm:col-span-2"><SubmitButton permission="manage_settings" className="btn">Save app</SubmitButton></div></form>
    <div className="flex flex-wrap gap-2">{liApp&&<a href="/api/linkedin/connect" className="btn btn-primary">{liOn?"Reconnect LinkedIn":"Connect LinkedIn"}</a>}{liOn&&<form action={disconnectLinkedin}><SubmitButton permission="manage_settings" className="btn" confirm="Sign out of LinkedIn? Syncing and LinkedIn posts stop until you reconnect.">Sign out</SubmitButton></form>}</div>
  </div>
</Card></div></>}
{tab==="connections"&&<h2 className="conn-section-title">Claude</h2>}
{tab==="connections"&&<Card id="settings-claude" title="Claude connector (MCP)" actions={claudeConns.length?<Badge tone="green">{claudeConns.length} connected</Badge>:<Badge tone="gray">Not connected</Badge>}>
  <div className="space-y-3 text-sm">
    <p className="text-gray-600">Use this Hub’s clients, results, SEO, paid and social data in any Claude chat. Each person signs in with their own Hub account; their role applies.</p>
    {(!hubBase.startsWith("https://")||!process.env.APP_URL)&&<p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800">{!hubBase.startsWith("https://")?"Claude needs this Hub on HTTPS with a public domain. ":""}{!process.env.APP_URL?"Set APP_URL in the server’s .env to this Hub’s public address (e.g. https://hub.youragency.com) so sign-in always points to the right place.":""}</p>}
    <div className="flex flex-wrap items-center gap-2"><code className="rounded bg-slate-100 px-2 py-1 text-xs">{mcpEndpoint}</code><CopyText text={mcpEndpoint} label="Copy URL"/></div>
    <ol className="list-decimal space-y-1 pl-5 text-gray-600">
      <li><b>Claude app</b> (web, desktop, phone): Settings → Connectors → Add custom connector → name “Marketing Hub”, paste the URL above → Add → Connect → sign in and allow.</li>
      <li><b>Claude Code</b>: <code className="text-xs">claude mcp add --transport http marketing-hub {mcpEndpoint}</code>, then run <code className="text-xs">/mcp</code> and sign in.</li>
    </ol>
    {claudeConns.length>0&&<ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">{claudeConns.map(c=><li key={c.id} className="flex flex-wrap items-center gap-3 px-3 py-2"><span className="min-w-0 flex-1"><b>{c.clientName}</b> · {c.email} · {hasWrite(c.scope)?"read + changes":"read only"}<span className="block text-xs text-slate-500">Connected {prettyDate(c.createdAt.toISOString().slice(0,10))}{c.lastUsedAt?` · last used ${prettyDate(c.lastUsedAt.toISOString().slice(0,10))}`:" · not used yet"}</span></span><form action={revokeClaudeConnection}><input type="hidden" name="id" value={c.id}/><SubmitButton className="btn btn-sm" permission="edit_profile" confirm="Disconnect this Claude connection?">Disconnect</SubmitButton></form></li>)}</ul>}
    <form action={saveClaudeWriteMode} className="rounded-lg border border-slate-200 p-3"><p className="mb-2 font-medium text-slate-800">What may Claude change? <span className="font-normal text-slate-500">· now: {claudeWrite==="off"?"nothing (read only)":claudeWrite==="drafts"?"drafts":"drafts + approve"}</span></p>
      <div className="grid gap-2">{([["off","Nothing (read only)","Claude can only look things up."],["drafts","Create drafts","Tasks, social post drafts, ad copy, social ideas, add ideas to the calendar. Everything still waits for approval in the Hub."],["approve","Drafts + approve","Also approve or reject waiting website, ad-account and social changes. Client limits and checks still apply; ad changes can be undone."]] as const).map(([v,l,d])=><label key={v} className="flex cursor-pointer gap-2"><input type="radio" name="mode" value={v} defaultChecked={claudeWrite===v} disabled={!manager}/><span><b>{l}</b> <span className="text-xs text-slate-500">· {d}</span></span></label>)}</div>
      <p className="mt-2 text-xs text-slate-500">Each person still chooses “Also let Claude make changes” when connecting, and needs a role that can edit (approve needs publish rights). Lowering this applies to existing connections immediately.</p>
      {manager&&<SubmitButton className="btn btn-sm btn-primary mt-2" permission="manage_settings" pendingText="Saving…">Save</SubmitButton>}
    </form>
    <details className="conn-more"><summary>Self-hosting notes</summary><p className="mt-2 text-xs text-gray-500">The address above is this server’s own (from APP_URL), so every self-hosted Hub has its own connector. Claude connects from Anthropic’s servers (IP range 160.79.104.0/21): if this server has a firewall or IP allow-list, allow that range for /api/mcp, /api/oauth and /.well-known.</p></details>
  </div>
</Card>}

{tab==="ai"&&ai&&<div className="settings-form-panel">        <Card id="settings-ai" title="AI providers" actions={ai.enabled&&ai.providers.some(providerReady) ? <Badge tone="green">{ai.providers.filter(providerReady).length} active</Badge> : <Badge tone="amber">Off</Badge>}>
          <p className="mb-3 text-sm text-gray-600">Add Claude, Gemini, OpenAI or any OpenAI-compatible provider. Requests go to the <strong>free</strong> providers first, in priority order; <strong>paid</strong> providers are used only as a fallback when a free one is rate-limited, down or out of quota.</p>
          <form action={saveAiGlobal} className="mb-4 flex flex-wrap items-center gap-4"><label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={ai.enabled}/> Enable AI</label><SubmitButton className="btn btn-sm" pendingText="Saving…">Save</SubmitButton><span className="text-xs text-gray-500">{aiLast?`Last answered by ${aiLast.label} (${aiLast.model}).`:"No AI request recorded yet."}</span></form>
          <div className="space-y-3">{ai.providers.map(p=><details key={p.id} className="rounded-lg border border-gray-200 p-3" open={ai.providers.length===1}>
            <summary>{p.label}<Badge tone={isBilled(p)?"amber":"green"}>{p.tier==="paid"?"Paid · fallback":isBilled(p)?"Paid · tried first":"Free"}</Badge><span className="text-xs font-normal text-gray-500">{p.model}</span>{!providerReady(p)&&<Badge tone="gray">Inactive</Badge>}</summary>
            <form action={saveAiProvider} className="mt-3 space-y-3"><input type="hidden" name="providerId" value={p.id}/>
              <div className="grid gap-3 sm:grid-cols-2"><Field label="Name" hint="What the Hub calls this provider. Up to 40 characters."><input name="label" defaultValue={p.label} maxLength={40} className="input"/></Field>
              <Field label="Type" hint="The company that runs the AI."><Select name="preset" defaultValue={p.preset} className="input">{Object.entries(AI_PRESETS).map(([k,v])=><option key={k} value={k}>{v.label}</option>)}</Select></Field></div>
              <div><label htmlFor={`key-${p.id}`} className="label">API key</label><PasswordInput id={`key-${p.id}`} name="apiKey" autoComplete="new-password" placeholder={p.apiKey?"Key saved. Leave blank to keep it":"Paste the API key"}/><small className="field-note">The whole key from the provider&apos;s website. It is stored encrypted.</small></div>
              <Field label="API base URL" hint="Starts with https://. Keep what is filled in, unless the provider gave you another address."><input name="baseUrl" type="url" defaultValue={p.baseUrl} className="input"/></Field>
              <Field label="Model" hint={aiModels[p.id]?.length?`${aiModels[p.id].length} models loaded. Click to search the list, or type a name and choose “Use”.`:"Press “Load models” to list what this key can use, or type the exact model name and choose “Use”."}><Select aria-label={`Model for ${p.label}`} name="model" required searchable allowCustom defaultValue={p.model}>{[...new Set([p.model,...(aiModels[p.id]??[])])].filter(Boolean).map(m=>{const c=p.preset==="anthropic"?claudePrice(m):null;return <option key={m} value={m}>{c?`${m} · $${c.in} in / $${c.out} out`:m}</option>;})}</Select></Field>
              <Field label="Light model (optional)" hint="A cheaper model on the same key for small jobs: alert explanations, review replies and AI lessons. Blank = use the main model."><input name="lightModel" defaultValue={p.lightModel??""} placeholder={p.preset==="anthropic"?"e.g. claude-haiku-5-5":p.preset==="openai"?"e.g. gpt-4o-mini":"Leave blank"} maxLength={120} className="input"/></Field>
              <div className="grid gap-3 sm:grid-cols-3"><Field label="Cost"><Select name="tier" defaultValue={p.tier} className="input"><option value="free">Free (tried first)</option><option value="paid">Paid (fallback only)</option></Select></Field>
              <Field label="Priority" hint="Lower is tried first."><input type="number" name="priority" min={1} max={99} defaultValue={p.priority} className="input"/></Field>
              <label className="flex items-center gap-2 self-start text-sm sm:mt-[35px]"><input type="checkbox" name="enabled" defaultChecked={p.enabled}/> Enabled</label></div>
              <div className="rounded-lg bg-gray-50 p-3"><p className="mb-2 text-xs font-semibold text-gray-600">Billing {isBilled(p)?"":"(only used if you mark this provider Paid)"}</p>{aiAuto[p.id]&&p.priceIn==null&&<p className="mb-2 text-xs text-emerald-700">{p.preset==="anthropic"?"Anthropic’s list prices are filled in automatically. Claude has no free plan, so its cost and cap count even when it is tried first.":"Prices are filled in automatically from the public model price list (updated daily)."} Type your own only if your rate is different.</p>}<div className="grid gap-3 sm:grid-cols-3">
                <Field label="Input price" hint={aiAuto[p.id]?`US$ per 1M tokens. Blank = automatic (${aiAuto[p.id]!.in} for ${p.model})`:"US$ per 1M tokens, from the provider's pricing page"}><input name="priceIn" type="number" step="0.0001" min={0} defaultValue={p.priceIn??""} placeholder={aiAuto[p.id]?`Auto: ${aiAuto[p.id]!.in}`:""} className="input"/></Field>
                <Field label="Output price" hint={aiAuto[p.id]?`Blank = automatic (${aiAuto[p.id]!.out})`:"US$ per 1M tokens"}><input name="priceOut" type="number" step="0.0001" min={0} defaultValue={p.priceOut??""} placeholder={aiAuto[p.id]?`Auto: ${aiAuto[p.id]!.out}`:""} className="input"/></Field>
                <Field label="Monthly cap" hint="US$. Stops using this provider for the month when reached. Blank = no cap."><input name="monthlyCapUsd" type="number" step="0.5" min={0} defaultValue={p.monthlyCapUsd??""} className="input"/></Field></div>
                {p.preset==="openai"&&<div className="mt-3"><label htmlFor={`admin-${p.id}`} className="label">OpenAI Admin key (optional)</label><PasswordInput id={`admin-${p.id}`} name="adminKey" autoComplete="new-password" placeholder={p.adminKey?"Admin key saved. Leave blank to keep, or type - to remove":"sk-admin-… only to read your real billed cost"}/><p className="mt-1 text-xs text-gray-500">OpenAI → Settings → Organization → Admin keys. It is only used to read costs, never to make requests, and is stored encrypted.</p></div>}
                {p.preset==="anthropic"&&<div className="mt-3"><label htmlFor={`admin-${p.id}`} className="label">Claude Admin key (optional)</label><PasswordInput id={`admin-${p.id}`} name="adminKey" autoComplete="new-password" placeholder={p.adminKey?"Admin key saved. Leave blank to keep, or type - to remove":"sk-ant-admin… only to read your real billed cost"}/><p className="mt-1 text-xs text-gray-500">An organisation admin creates it in Claude Console → Settings → Admin keys. The Hub only uses it to read costs, and stores it encrypted.</p></div>}
              </div>
              <div className="flex flex-wrap gap-2"><SubmitButton className="btn-primary btn-sm" pendingText="Saving…">Save provider</SubmitButton><SubmitButton className="btn btn-sm" formAction={testAiProvider} pendingText="Testing…">Test</SubmitButton><SubmitButton className="btn btn-sm" formAction={loadAiModels} pendingText="Loading…">Load models</SubmitButton><SubmitButton className="btn btn-sm" formAction={removeAiProvider} pendingText="Removing…">Remove</SubmitButton></div>
            </form></details>)}</div>
          <details className="mt-4 rounded-lg border border-dashed border-gray-300 p-3" open={ai.providers.length===0}><summary>Add a provider</summary>
            <form action={saveAiProvider} className="mt-3 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2"><Field label="Provider" hint="Base URL and a starter model are filled in for you; change the model after saving with Load models."><Select name="preset" defaultValue="gemini" className="input">{Object.entries(AI_PRESETS).map(([k,v])=><option key={k} value={k}>{v.label}</option>)}</Select></Field>
              <Field label="Name (optional)" hint="What the Hub calls this provider. Leave blank to use the provider's own name."><input name="label" maxLength={40} className="input" placeholder="e.g. Gemini free"/></Field></div>
              <div><label htmlFor="key-new" className="label">API key</label><PasswordInput id="key-new" name="apiKey" autoComplete="new-password" placeholder="Paste the API key"/><small className="field-note">The whole key from the provider&apos;s website. It is stored encrypted.</small></div>
              <div className="grid gap-3 sm:grid-cols-2"><Field label="API base URL (custom only)" hint="Only for a provider that isn't in the list. Starts with https://."><input name="baseUrl" type="url" className="input" placeholder="Blank: provider default"/></Field><Field label="Model (optional)" hint="The exact model name, as the provider writes it."><input name="model" className="input" placeholder="Blank: starter model"/></Field></div>
              <div className="grid gap-3 sm:grid-cols-2"><Field label="Cost"><Select name="tier" defaultValue="" className="input"><option value="">Provider default (Claude and OpenAI are paid)</option><option value="free">Free (tried first)</option><option value="paid">Paid (fallback only)</option></Select></Field><Field label="Priority" hint="Lower is tried first."><input type="number" name="priority" min={1} max={99} defaultValue={ai.providers.length+1} className="input"/></Field></div>
              <SubmitButton className="btn-primary" pendingText="Saving…">Add provider</SubmitButton>
            </form></details>
          {ai.providers.some(providerReady)&&<form action={testAiChain} className="mt-4"><SubmitButton className="btn" pendingText="Testing…">Test the full fallback chain</SubmitButton><p className="mt-1 text-xs text-gray-500">Sends one small request the way the app does and shows which provider answered.</p></form>}
          <p className="mt-3 text-xs text-gray-500">API keys are encrypted and never shown again. A provider that fails is skipped for a minute. Free tiers are rate-limited, and a paid provider is charged per use, so check its balance. Models listed by “Load models” come from the provider itself.</p>
        </Card>
        <Card id="settings-ai-features" title="AI features">
          <p className="mb-3 text-sm text-gray-600">These run on their own and use AI credit. Untick one to stop it. Features you start by clicking a button are always available once AI is connected.</p>
          <form action={saveAiFeatures} className="space-y-3">
            {AI_FEATURES.map(f=><label key={f.id} className="flex items-start gap-3 text-sm"><input type="checkbox" name="feature" value={f.id} defaultChecked={featureOn(aiToggles,f.id)} className="mt-1"/><span><span className="font-medium text-gray-900">{f.label}</span> <span className="text-xs text-gray-500">· {f.where}</span><span className="block text-gray-600">{f.unlocks}</span></span></label>)}
            {!(ai.enabled&&ai.providers.some(providerReady))&&<p className="text-xs text-amber-700">No AI provider is active, so none of these run yet.</p>}
            <SubmitButton className="btn" pendingText="Saving…">Save AI features</SubmitButton>
          </form>
        </Card>
        <AiUsageCard providers={ai.providers} period={typeof sp.usage==="string"?sp.usage:undefined}/>

</div>}
        {tab==="email"&&email&&<div className="settings-form-panel">        <Card id="settings-email" title="Email delivery" actions={emailReady(email) ? <Badge tone="green">Configured</Badge> : <Badge tone="amber">Off</Badge>}>
          <p className="mb-4 text-sm text-gray-600">Set the email account used for client reports and your alert digest.</p>
          <form action={saveEmailSettings} className="space-y-3"><input type="hidden" name="returnTo" value={`/settings?tab=${tab}`}/>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="emailEnabled" defaultChecked={email.enabled} /> Enable email delivery</label>
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2"><Field label="SMTP host" hint="Your email provider's outgoing mail server. For Gmail: smtp.gmail.com."><input name="smtpHost" defaultValue={email.host} placeholder="smtp.gmail.com" className="input" /></Field></div>
              <Field label="Port" hint="587, or 465 for SSL."><input name="smtpPort" type="number" min={1} max={65535} required defaultValue={email.port} className="input" /></Field>
            </div>
            <Field label="SMTP username" hint="Usually the full email address."><input name="smtpUser" defaultValue={email.user} placeholder="you@youragency.com" autoComplete="off" className="input" /></Field>
            <div><label htmlFor="smtp-password" className="label">SMTP password / app password</label>
              <PasswordInput id="smtp-password" name="smtpPassword" autoComplete="new-password" placeholder={email.password ? "Password saved. Leave blank to keep it" : "Paste the password"} />
              <small className="field-note">For Gmail, an app password, not the one you sign in with.</small>
            </div>
            <Field label="From name and email" hint="Example: Your Agency <reports@youragency.com>">
              <input name="smtpFrom" defaultValue={email.from} className="input" />
            </Field>
            <SubmitButton className="btn-primary" pendingText="Saving…">Save email settings</SubmitButton>
          </form>
          {emailReady(email) && <div className="mt-3 space-y-3">
            <form action={testEmailConnection}><input type="hidden" name="returnTo" value={`/settings?tab=${tab}`}/><SubmitButton className="btn" pendingText="Testing…">Test SMTP connection</SubmitButton></form>
            <form action={sendTestEmail} className="flex flex-wrap items-end gap-2"><input type="hidden" name="returnTo" value={`/settings?tab=${tab}`}/>
              <Field label="Test email recipient"><input name="to" type="email" required defaultValue={user.email} className="input" /></Field>
              <SubmitButton className="btn" pendingText="Sending…">Send test email</SubmitButton>
              <small className="field-note is-row">One email address. The test is sent there now.</small>
            </form>
          </div>}
          <p className="mt-3 text-xs text-gray-500">Your password is encrypted. Leave it blank to keep it. Tests use saved settings.</p>
        </Card>
</div>}
{tab==="general"&&<>      <Card id="settings-agency" title="Agency" className="mt-6">
        <form action={saveAgencySettings} className="grid gap-4 md:grid-cols-3"><input type="hidden" name="returnTo" value={`/settings?tab=${tab}`}/>
          <Field label="Agency name" hint="Shown on client reports, in emails and in the app.">
            <input name="agencyName" defaultValue={s[SETTING_KEYS.agencyName] ?? ""} className="input" />
          </Field>
          <Field label="Alert digest email" hint="One address. Daily alerts are sent there.">
            <input name="alertEmail" type="email" defaultValue={s[SETTING_KEYS.alertEmail] ?? ""} className="input" />
          </Field>
          <Field label="Report footer" hint="One line at the end of every client report.">
            <input name="reportFooter" defaultValue={s[SETTING_KEYS.reportFooter] ?? ""} className="input" placeholder="WhatsApp us: +91…" />
          </Field>
          <div className="md:col-span-3">
            <SubmitButton className="btn-primary">Save</SubmitButton>
          </div>
        </form>
      </Card>

</>}
{tab==="connections"&&<AdsWriteCard/>}
{tab==="connections"&&<section id="accounts" className="scroll-mt-24"><h2 className="mt-8 mb-3 text-sm font-semibold text-slate-900">Connected accounts</h2><div className="settings-account-note"><p>Account lists are cached for 5 minutes. Refresh to check newly granted access.</p><a href="/settings?tab=connections&refresh=1#accounts" className="btn">Refresh accounts ↻</a></div>      <div id="settings-accounts" className="section-anchor"/>
      {assets && <>
        {assets.errors.length > 0 && <Card title="Google connection checks" className="mt-6">
          <ul className="list-disc space-y-2 pl-4 text-sm text-amber-700">{assets.errors.map(e => <li key={e}>{e}</li>)}</ul>
          <p className="mt-3 text-xs text-gray-500">Other channels remain available. Check API access or reconnect Google if permissions have changed.</p>
        </Card>}
        <Card title="Search Console properties" className="mt-6" padded={false}>
          <Table head={["Property", "Permission"]}>{assets.sites.map(x => <tr key={x.siteUrl}><td className="font-mono text-xs">{x.siteUrl}</td><td>{x.permissionLevel}</td></tr>)}</Table>
          {!assets.sites.length && <p className="p-5 text-sm text-gray-500">No properties loaded. Check access and connection messages above.</p>}
        </Card>
        <Card title="GA4 properties" className="mt-6" padded={false}>
          <Table head={["Property", "Property ID", "Analytics account"]}>{assets.properties.map(x => <tr key={x.id}><td>{x.name}</td><td className="font-mono text-xs">{x.id}</td><td>{x.account}</td></tr>)}</Table>
          {!assets.properties.length && <p className="p-5 text-sm text-gray-500">No properties loaded. Enable Analytics Admin API and check this Google account has property access.</p>}
        </Card>
        <Card title="Google Ads accounts" className="mt-6" padded={false}>
          <Table head={["Account", "Customer ID", "Currency", "Type"]}>{assets.ads.map(x => <tr key={x.id}><td>{x.name}</td><td className="font-mono text-xs">{x.id}</td><td>{x.currency}</td><td>{x.manager ? "Manager" : "Client"}</td></tr>)}</Table>
          {!assets.ads.length && <p className="p-5 text-sm text-gray-500">No accounts loaded. Check this Cloud project has Explorer access or higher for Google Ads, and enter the manager account ID above if needed.</p>}
        </Card>
        <p className="mt-3 text-sm text-gray-600">Open Clients → Add client or Edit to choose from these properties and accounts.</p>
      </>}
      {(adAccounts.data || adAccounts.error) && (
        <Card title="Meta ad accounts" className="mt-6" padded={false}>
          {adAccounts.error ? <p className="p-5 text-sm text-red-600">{adAccounts.error}</p> : (
            <Table head={["Name", "Ad account ID", "Currency"]}>
              {adAccounts.data!.map((a) => <tr key={a.id}><td>{a.name}</td><td className="font-mono text-xs">{a.account_id}</td><td className="text-xs">{a.currency}</td></tr>)}
            </Table>
          )}
        </Card>
      )}
      {(pages.data || pages.error) && (
        <Card title="Facebook Pages & Instagram accounts" className="mt-6" padded={false}>
          {pages.error ? <p className="p-5 text-sm text-red-600">{pages.error}</p> : (
            <Table head={["Page", "Page ID", "Instagram account ID"]}>
              {pages.data!.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td className="font-mono text-xs">{p.id}</td>
                  <td className="font-mono text-xs">{p.instagram_business_account ? `${p.instagram_business_account.id}${p.instagram_business_account.username ? ` (@${p.instagram_business_account.username})` : ""}` : "—"}</td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      )}</section>}
</div>;
}
