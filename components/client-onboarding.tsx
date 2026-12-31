"use client";
import {Select} from "@/components/select";


import { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Store, Target, MapPin, BriefcaseBusiness, ShieldCheck, Sparkles } from "lucide-react";
import type { Client } from "@/lib/db";
import type { googleAssets } from "@/lib/asset-discovery";
import { BUSINESS_TYPES, REPORT_SECTIONS, reportingDefaults, reportingFor, type BusinessType, type ReportingConfig } from "@/lib/client-reporting";
import { saveClient } from "@/app/(app)/actions";
import { WEBSITE_TYPES } from "@/lib/website-type";
import { PROFILE_FIELDS, profileProgress, type BusinessProfile } from "@/lib/business-profile";
import { SERVICES, servicesOf, sectionAllowed, type ServiceId } from "@/lib/client-services";
import { Card, Field } from "./ui";
import { SubmitButton } from "./client-widgets";
import { WizardMatchPanel } from "./wizard-match-panel";
import type { MatchAssets, MatchSlot } from "@/lib/client-match-rules";

const steps = ["Business", "Marketing profile", "Reporting", "Connections", "Review"];
const LAST = steps.length - 1;
const icons = {store: Store, target: Target, map: MapPin, briefcase: BriefcaseBusiness};
export function ClientOnboarding({client: c, assets, groups = [], match}: {client?: Client; assets: Awaited<ReturnType<typeof googleAssets>>; groups?: string[]; match?: {assets: MatchAssets; taken: Partial<Record<MatchSlot, string[]>>} | null}) {
  const [step, setStep] = useState(0);
  const [business, setBusiness] = useState<BusinessType>(c?.businessType ?? "lead_gen");
  const [reporting, setReporting] = useState<ReportingConfig>(reportingFor(c ?? {}));
  const [review, setReview] = useState<Record<string, string>>({});
  const [snap, setSnap] = useState<{ values: Record<string, string>; n: number } | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const th = c?.thresholds ?? {};
  const [profile, setProfile] = useState<BusinessProfile>(c?.businessProfile ?? {});
  const progress = profileProgress(profile);
  const edit = Boolean(c);
  const [services, setServices] = useState<ServiceId[]>(servicesOf(c));
  const has = (x: ServiceId) => services.includes(x), ads = has("google_ads") || has("meta_ads");
  const sections = reporting.sections.filter((x) => sectionAllowed(services, x));
  function move(next: number) {
    if (next > step) {
      const fields = form.current?.querySelectorAll<HTMLInputElement>(`[data-step="${step}"] input, [data-step="${step}"] select, [data-step="${step}"] textarea`);
      const invalid = [...(fields ?? [])].find(el => !el.checkValidity());
      if (invalid) { invalid.reportValidity(); return; }
      if (step === 2 && !sections.length) return;
    }
    if (next === 3 && form.current) setSnap({ values: Object.fromEntries([...new FormData(form.current)].map(([k,v])=>[k,String(v)])), n: (snap?.n ?? 0) + 1 });
    if (next === LAST && form.current) setReview(Object.fromEntries([...new FormData(form.current)].map(([k,v])=>[k,String(v)])));
    setStep(next);
    requestAnimationFrame(() => heading.current?.focus());
  }
  function chooseBusiness(type: BusinessType) { setBusiness(type); setReporting({...reporting, sections: reportingDefaults(type).sections}); }
  const connected = ["gscSiteUrl", "ga4PropertyId", "metaAdAccountId", "googleAdsCustomerId", "facebookPageId", "instagramAccountId"].filter(k => review[k]);
  return <form ref={form} action={saveClient} noValidate className={edit?"space-y-10":"space-y-6"} onSubmit={event => {
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    if (!edit && submitter?.name === "intake") {
      // Quick start: only the brand name is needed; the client fills in the rest through the onboarding form.
      const name = form.current?.querySelector<HTMLInputElement>('input[name="name"]');
      if (name && !name.value.trim()) { event.preventDefault(); setStep(0); requestAnimationFrame(()=>{ name.setCustomValidity("Enter the client or brand name."); name.reportValidity(); name.setCustomValidity(""); }); }
      return;
    }
    if (!edit && step < LAST) { event.preventDefault(); move(step + 1); return; }
    const invalid = [...(form.current?.querySelectorAll<HTMLInputElement>("input,select,textarea") ?? [])].find(el=>!el.checkValidity());
    if (invalid) { event.preventDefault(); if (edit) { invalid.reportValidity(); invalid.scrollIntoView({block:"center"}); } else { setStep(Number(invalid.closest<HTMLElement>("[data-step]")?.dataset.step ?? 0)); requestAnimationFrame(()=>invalid.reportValidity()); } }
    else if (!sections.length) { event.preventDefault(); if (edit) { history.replaceState(null, "", "#reporting"); dispatchEvent(new HashChangeEvent("hashchange")); } else setStep(2); }
  }}>
    {c && <input type="hidden" name="id" value={c.id}/>}
    {/* Enter in a field must never trigger the onboarding-link button: this decoy is the form's default button. */}
    {!edit&&<button type="submit" hidden aria-hidden="true" tabIndex={-1} disabled={step<LAST}/>}
    <input type="hidden" name="businessType" value={business}/>
    {sections.map(section=><input key={section} type="hidden" name="reportSections" value={section}/>)}{services.map(x=><input key={x} type="hidden" name="services" value={x}/>)}
    {!edit&&<><div className="onboarding-steps" aria-label="Client onboarding progress">
      {steps.map((label,i)=><button key={label} type="button" onClick={()=>move(i)} disabled={i>step} aria-current={step===i?"step":undefined} className={`onboarding-step ${step===i?"current":""}`}><span className="step-number">{i<step?<Check size={15}/>:i+1}</span><span>{label}</span></button>)}
    </div>
    <div className="flex items-center justify-between"><div><p className="mb-1 text-[10px] font-semibold uppercase tracking-[.18em] text-indigo-500">Step {step+1} of {steps.length}</p><h2 ref={heading} tabIndex={-1} className="text-xl font-semibold outline-none">{["Start with the business", "Teach the AI your business", "Build the right report", "Connect your channels", "Ready for your workspace"][step]}</h2></div><span className="hidden text-xs text-slate-400 sm:block">A workspace that fits your client</span></div></>}
    <div data-step="0" hidden={!edit&&step!==0} id={edit?"business":undefined} className="scroll-mt-24 space-y-6">
      {edit&&<SectionHead title="Business" desc="Who the client is and how the website is built."/>}
      {!edit&&<IntakeQuickStart/>}
      <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Business type">
        {BUSINESS_TYPES.map(type=>{const Icon=icons[type.icon];return <label key={type.id} className={`business-option ${business===type.id?"selected":""}`}><input type="radio" name="businessChoice" value={type.id} checked={business===type.id} onChange={()=>chooseBusiness(type.id)} className="sr-only"/><span className="workspace-avatar"><Icon size={18}/></span><span><span className="block text-sm font-semibold">{type.label}</span><span className="mt-1 block text-xs leading-relaxed text-slate-500">{type.detail}</span></span><span className="ml-auto text-indigo-500">{business===type.id&&<Check size={17}/>}</span></label>})}
      </div>
      <Card title="Services you provide"><p className="mb-3 text-xs text-slate-500">Only these appear for this client: menus, reports, dashboard panels and settings for other services are hidden.</p><div className="grid gap-3 sm:grid-cols-2">{SERVICES.map(x=><label key={x.id} className={`report-option ${has(x.id)?"selected":""}`}><input type="checkbox" checked={has(x.id)} onChange={e=>{const next=e.target.checked?[...services,x.id]:services.filter(y=>y!==x.id);if(next.length)setServices(next);}} className="mt-0.5 size-4 accent-indigo-600"/><span><span className="block text-sm font-semibold">{x.label}</span><span className="mt-1 block text-xs leading-relaxed text-slate-500">{x.detail}</span></span></label>)}</div><p className="mt-2 text-[11px] text-slate-400">At least one service stays selected.</p></Card>
      <Card title="Brand essentials"><div className="grid gap-4 sm:grid-cols-2">
        <Field label="Client / brand name" hint="As it should appear on reports."><input name="name" required defaultValue={c?.name} placeholder="Your client's brand" className="input"/></Field>
        <Field label="Belongs to client" hint="Choose the client when one client owns several businesses, so they sit together in the client list, the workspace menu and one shared report. Type a name to start a new client."><Select aria-label="Belongs to client" allowCustom searchable menuLabel="Client" name="clientGroup" defaultValue={c?.clientGroup??""}><option value="">This business is the client</option>{groups.map(g=><option key={g} value={g}>{g}</option>)}</Select></Field>
        <Field label="Website" hint="The full home page address, starting with https://."><input name="website" type="url" defaultValue={c?.website??""} placeholder="https://example.com" className="input"/></Field>
        <Field label="Website type" hint="What the site is built on. Used to tailor how SEO changes are applied (plugin fields, Shopify, or code)."><Select name="websiteType" defaultValue={c?.websiteType??""} className="input"><option value="">Not set</option>{WEBSITE_TYPES.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}</Select></Field>
        <Field label="Sitemap URLs" hint="Optional. One per line. Used as the reference list of the latest pages for internal links, audits and drafts. A sitemap index is followed automatically. Leave empty to auto-detect."><textarea name="sitemapUrl" rows={3} defaultValue={c?.sitemapUrl??""} placeholder="https://example.com/sitemap.xml" className="input"/></Field>
        <Field label="Industry" hint="What the business does, in a few words."><input name="industry" defaultValue={c?.industry??""} placeholder="Beauty, home, healthcare…" className="input"/></Field>
        <Field label="Reporting currency" hint="Three letters, such as INR or USD. Match the connected accounts."><input name="currency" required pattern="[A-Za-z]{3}" maxLength={3} defaultValue={c?.currency??"INR"} className="input"/></Field>
        <Field label="Brand voice" hint="How the writing should sound: a few words or a sentence or two."><textarea name="brandVoice" rows={3} defaultValue={c?.brandVoice??""} placeholder="How should your brand sound?" className="input"/></Field>
        <Field label="Marketing goals" hint="One goal per line, the most important first."><textarea name="goals" rows={3} defaultValue={c?.goals??""} placeholder={business==="ecommerce"?"Grow profitable purchases, improve AOV and repeat sales":"Describe your ideal customer and growth goals"} className="input"/></Field>
        <div id="brand-search" className="scroll-mt-24"><Field label="More brand words (optional)" hint="Searches with the brand name or website name already count as brand, however they are spaced. Add abbreviations, misspellings, sub-brands or the owner's name, one per line. Single words of the name do not count on their own."><textarea name="brandTerms" rows={3} defaultValue={(c?.brandSearch?.terms??[]).join("\n")} placeholder={"short name\ncommon misspelling"} className="input"/></Field></div>
        <Field label="Never count as brand (optional)" hint="Use when the website name is also what it sells, such as a site called Piano Lessons. One per line."><textarea name="notBrand" rows={3} defaultValue={(c?.brandSearch?.notBrand??[]).join("\n")} className="input"/></Field>
      </div></Card>
    </div>
    <div data-step="1" hidden={!edit&&step!==1} id={edit?"ai-profile":undefined} className="scroll-mt-24 space-y-6">
      {edit&&<SectionHead title="AI profile" desc="Facts the AI uses for every article, post, ad and rewrite."/>}
      <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-4 text-xs leading-relaxed text-indigo-800"><Sparkles size={15} className="mb-2"/>Everything the AI writes, plans and automates for this client starts here. Be specific and factual: it will only state facts you supply, and anything missing gets marked for verification. <strong>{progress.done} of {progress.total} essentials filled in.</strong></div>
      <Card title="Marketing profile"><div className="grid gap-4 sm:grid-cols-2">
        {PROFILE_FIELDS.map(f=><div key={f.key} className={f.rows>=3?"sm:col-span-2":""}><Field label={`${f.label}${"essential" in f&&f.essential?" *":""}`} hint={f.hint}><textarea name={`profile_${f.key}`} rows={f.rows} maxLength={1200} value={profile[f.key]??""} onChange={e=>setProfile({...profile,[f.key]:e.target.value})} placeholder={f.placeholder} className="input"/></Field></div>)}
      </div><p className="mt-3 text-xs text-slate-500">* Essential. You can save without them, but articles, posts, ads and rewrites will be more generic until they are filled in.</p></Card>
    </div>
    <div data-step="2" hidden={!edit&&step!==2} id={edit?"reporting":undefined} className="scroll-mt-24 space-y-6">
      {edit&&<SectionHead title="Reporting" desc="Dashboard modules, report schedule and recipients."/>}
      <p className="text-sm text-slate-500">Choose the modules for this client’s dashboard and reports. You can change these later.</p>
      <div className="grid gap-3 sm:grid-cols-2">{REPORT_SECTIONS.filter(section=>sectionAllowed(services,section.id)).map(section=><label key={section.id} className={`report-option ${sections.includes(section.id)?"selected":""}`}><input type="checkbox" checked={sections.includes(section.id)} onChange={event=>setReporting({...reporting,sections:event.target.checked?[...reporting.sections,section.id]:reporting.sections.filter(s=>s!==section.id)})} className="mt-0.5 size-4 accent-indigo-600"/><span><span className="block text-sm font-semibold">{section.label}</span><span className="mt-1 block text-xs leading-relaxed text-slate-500">{section.detail}</span></span></label>)}</div>
      {!sections.length&&<p role="alert" className="text-sm text-red-600">Choose at least one reporting module.</p>}
      <Card title="Delivery preferences"><div className="grid gap-4 sm:grid-cols-2">
        <Field label="Report schedule"><Select aria-label="Report schedule" name="reportCadence" value={reporting.cadence} onChange={e=>setReporting({...reporting,cadence:e.target.value as ReportingConfig["cadence"]})} className="input"><option value="both">Weekly + monthly</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="manual">Only when I generate a report</option></Select></Field>
        <Field label="Contact name" hint="The person you write to at the client. One name."><input name="contactName" defaultValue={c?.contactName??""} className="input"/></Field>
        <div className="sm:col-span-2"><Field label="Report recipients" hint="Email addresses, separated by commas. Reports stay drafts until approved."><input name="reportEmails" defaultValue={c?.reportEmails??""} placeholder="owner@brand.com" className="input"/></Field></div>
      </div></Card>
      <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-4 text-xs leading-relaxed text-indigo-800"><Sparkles size={15} className="mb-2"/>Ecommerce reporting uses GA4 purchase data for website performance. Meta and Google attribution are shown separately, since the same sale may be attributed by both platforms. Store profit and fulfilled orders require a store integration.</div>
    </div>
    <div data-step="3" hidden={!edit&&step!==3} id={edit?"channels":undefined} className="scroll-mt-24 space-y-6">
      {edit&&<SectionHead title="Analytics & ads" desc="Search Console, GA4, ad accounts and social profiles."/>}
      <Card title="Measurement & channels"><p className="mb-5 text-sm text-slate-500">Search your agency’s connected accounts, or type a property / account ID and choose “Use” to enter it manually. Leave a channel unconnected to set it up later.</p>
        {assets?.errors.length?<p className="mb-3 text-xs text-amber-700">Some account lists are unavailable. You can enter an ID manually or refresh accounts in Settings.</p>:null}
        {!edit&&match&&snap&&step===3&&<div className="mb-5"><WizardMatchPanel key={snap.n} form={form} values={snap.values} assets={match.assets} taken={match.taken} services={services}/></div>}
        <div className="grid gap-4 sm:grid-cols-2">
          <div hidden={!has("seo")}><Field label="Search Console property" hint="Pick from the list, or type it as Search Console shows it: sc-domain:example.com."><Select aria-label="Search Console property" allowCustom searchable name="gscSiteUrl" defaultValue={c?.gscSiteUrl??""}><option value="">Not connected</option>{assets?.sites.map(x=><option key={x.siteUrl} value={x.siteUrl}>{x.siteUrl} · {x.permissionLevel}</option>)}</Select></Field></div>
          <Field label="GA4 property ID" hint={`Pick from the list, or type the number: Admin → Property details in Google Analytics.${business==="ecommerce"?" Turn on purchase tracking there for sales numbers.":""}`}><Select aria-label="GA4 property ID" allowCustom searchable name="ga4PropertyId" defaultValue={c?.ga4PropertyId??""}><option value="">Not connected</option>{assets?.properties.map(x=><option key={x.id} value={x.id}>{x.name} · {x.id}</option>)}</Select></Field>
          <div hidden={!has("meta_ads")}><Field label="Meta ad account ID" hint="The number after act= in the Ads Manager address."><input name="metaAdAccountId" placeholder="123456789012345" defaultValue={c?.metaAdAccountId??""} className="input"/></Field></div>
          <div hidden={!has("google_ads")}><Field label="Google Ads customer ID" hint="Pick from the list, or type the 10 digits at the top right of Google Ads."><Select aria-label="Google Ads customer ID" allowCustom searchable name="googleAdsCustomerId" defaultValue={c?.googleAdsCustomerId??""}><option value="">Not connected</option>{assets?.ads.filter(x=>!x.manager).map(x=><option key={x.id} value={x.id}>{x.name} · {x.id}</option>)}</Select></Field></div>
          <div hidden={!has("social")&&!has("meta_ads")}><Field label="Facebook Page ID" hint="The page’s number, not its name or link. On the page: About → Page transparency."><input name="facebookPageId" placeholder="123456789012345" defaultValue={c?.facebookPageId??""} className="input"/></Field></div>
          <div hidden={!has("social")&&!has("meta_ads")}><Field label="Instagram professional account ID" hint="The account’s number (it starts with 17841), not its @name."><input name="instagramAccountId" placeholder="17841400000000000" defaultValue={c?.instagramAccountId??""} className="input"/></Field></div>
        </div>
      </Card>
    </div>
    <div data-step="4" hidden={!edit&&step!==4} id={edit?"automation":undefined} className="scroll-mt-24 space-y-6">
      {edit&&<SectionHead title="Automation & alerts" desc="What may run without approval, and when to warn you."/>}
      {!edit&&<IntakeQuickStart final/>}
      {!edit&&<Card title={review.name||"New client"}><div className="grid gap-5 sm:grid-cols-4"><div><p className="label">Business model</p><p className="text-sm font-semibold">{BUSINESS_TYPES.find(t=>t.id===business)?.label}</p></div><div><p className="label">Reporting</p><p className="text-sm font-semibold">{sections.length} modules · {reporting.cadence==="both"?"Weekly + monthly":reporting.cadence}</p></div><div><p className="label">Channels</p><p className="text-sm font-semibold">{connected.length} configured</p></div><div><p className="label">AI profile</p><p className="text-sm font-semibold">{progress.done} of {progress.total} essentials</p></div></div><div className="mt-5 flex flex-wrap gap-2">{REPORT_SECTIONS.filter(s=>sections.includes(s.id)).map(s=><span key={s.id} className="rounded-full bg-indigo-50 px-3 py-1 text-xs text-indigo-700">{s.label}</span>)}</div>{sections.includes("ecommerce")&&!review.ga4PropertyId&&<p className="mt-4 text-xs text-amber-700">Connect GA4 later to populate website purchase metrics.</p>}</Card>}
      <Card title="Approval & automation"><div className="space-y-4"><Toggle name="active" checked={c?.active??true} label="Keep this client active" hint="Include in scheduled syncs and monitoring."/><p className="text-sm text-slate-600">Reports are never emailed on their own. Each one waits in Reports → Review and send until a person approves it.</p><div hidden={!has("social")}><Toggle name="autoPublishSocial" checked={c?.autoPublishSocial??false} label="Automatically schedule AI posts" hint="Off by default. Approved drafts are the recommended starting point."/></div></div><div className="mt-5 flex items-center gap-2 text-xs text-slate-500"><ShieldCheck size={15}/> Your delivery preferences stay under your control.</div></Card>
      <details id="alert-thresholds" hidden={!ads} open={edit} className="scroll-mt-24 hub-card rounded-2xl border border-slate-200 bg-white p-5"><summary>Advanced alert thresholds</summary><div className="mt-4 grid gap-4 sm:grid-cols-2"><Field label={business==="ecommerce"?"Max purchase CPA":"Max cost per lead"} hint="In the client's currency. Alerts you when a day's cost goes above it. Empty: no alert."><input name="cplMax" type="number" min={0} step="any" defaultValue={th.cplMax??""} className="input"/></Field><Field label="Minimum Meta CTR %" hint="A percentage, such as 1.2. Alerts you when the click rate stays below it for two days. Empty: 0.8."><input name="ctrMin" type="number" min={0} step="any" defaultValue={th.ctrMin??""} className="input"/></Field><Field label={business==="ecommerce"?"Spend with no purchases":"Spend with no leads"} hint="In the client's currency. Alerts you when a day spends this much with no result. Empty: 500."><input name="zeroLeadSpend" type="number" min={0} step="any" defaultValue={th.zeroLeadSpend??""} className="input"/></Field><Field label="Daily spend cap" hint="In the client's currency, all ads together. Alerts you when a day goes above it. Empty: no alert."><input name="dailySpendMax" type="number" min={0} step="any" defaultValue={th.dailySpendMax??""} className="input"/></Field><Field label="Monthly ad budget" hint="In the client's currency, all ads together. Used for budget alerts and limits. Empty: no budget."><input name="monthlyBudget" type="number" min={0} step="any" defaultValue={th.monthlyBudget??""} className="input"/></Field></div></details>
    </div>
    {edit?<div className="client-save-bar sticky bottom-0 z-10 -mx-1 flex items-center justify-between gap-3 border-t border-slate-200 bg-white/95 px-1 py-3 backdrop-blur"><span className="text-xs text-slate-500">Saves business, AI profile, reporting, channels and automation. Autopilot and connections save on their own pages.</span><SubmitButton className="btn-primary" pendingText="Saving…">Save changes <Check size={15}/></SubmitButton></div>:<div className="flex items-center justify-between border-t border-slate-200 pt-5"><button type="button" disabled={step===0} onClick={()=>move(step-1)} className="btn"><ArrowLeft size={15}/> Back</button><span className="hidden text-xs text-slate-400 sm:block">{step===LAST?"Everything can be edited later":"Your choices carry through to the next step"}</span>{step<LAST?<button type="button" onClick={()=>move(step+1)} disabled={step===2&&!sections.length} className="btn-primary">Continue <ArrowRight size={15}/></button>:<SubmitButton className="btn-primary" pendingText="Saving workspace…">Create workspace<Check size={15}/></SubmitButton>}</div>}
  </form>;
}
function IntakeQuickStart({final}:{final?:boolean}) {return <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-100 bg-indigo-50/60 p-4"><div className="min-w-56 flex-1"><p className="text-sm font-semibold text-indigo-900">{final?"Let the client fill in the rest":"Client has the details?"}</p><p className="mt-0.5 text-xs leading-relaxed text-indigo-800">{final?"Create the workspace and get a private onboarding link to send them. You review their answers before anything is saved.":"Enter the brand name below, then create the workspace and get a private onboarding link. The client fills in their business details, marketing profile and account access; you review the answers before anything is saved."}</p></div><SubmitButton name="intake" value="1" permission="manage_clients" className={final?"btn":"btn-primary"} pendingText="Creating…">Create &amp; get onboarding link</SubmitButton></div>;}
function Toggle({name,checked,label,hint}:{name:string;checked:boolean;label:string;hint:string}) {return <label className="flex items-start gap-3"><input type="checkbox" name={name} defaultChecked={checked} className="mt-1 size-4 accent-indigo-600"/><span><span className="block text-sm font-medium">{label}</span><span className="mt-1 block text-xs text-slate-500">{hint}</span></span></label>;}
function SectionHead({title,desc}:{title:string;desc:string}) {return <div className="border-b border-slate-200 pb-3"><h2 className="text-lg font-semibold">{title}</h2><p className="mt-0.5 text-sm text-slate-500">{desc}</p></div>;}
