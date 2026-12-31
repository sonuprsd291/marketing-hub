import { AgencyMark } from "@/components/brand-mark";
import { Select } from "@/components/select";
import { clientForToken, intakeSubmission } from "@/lib/client-intake";
import { agencyName, getSetting, SETTING_KEYS } from "@/lib/settings";
import { PROFILE_FIELDS, type ProfileKey } from "@/lib/business-profile";
import { WEBSITE_TYPES } from "@/lib/website-type";
import { servicesOf } from "@/lib/client-services";
import { submitIntake } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Client onboarding", robots: { index: false, follow: false } };

/** Client-facing wording for the marketing profile questions. */
const ASK: Record<ProfileKey, { q: string; help: string; required?: boolean }> = {
  offerings: { q: "What do you sell?", help: "One product or service per line, in your own words. Include sizes, packages or formats.", required: true },
  audience: { q: "Who are your ideal customers?", help: "One type of customer per line: who buys from you and who decides.", required: true },
  markets: { q: "Where do you sell or serve?", help: "One place per line: a city, state or country. Only place names, no sentences." },
  differentiators: { q: "Why do customers choose you?", help: "One reason per line: what makes you better or different from others." },
  painPoints: { q: "What problems do you solve for customers?", help: "One problem per line: what frustrates them before they find you." },
  keyFacts: { q: "Key facts and numbers", help: "One fact per line that we can quote: years in business, minimum order, delivery time, sizes." },
  compliance: { q: "Certifications or licences", help: "One per line: anything official we may mention, and any rules your industry must follow." },
  pricing: { q: "Pricing and positioning", help: "A sentence or two: budget, mid-range or premium, and whether we may show prices." },
  conversion: { q: "What should a customer do next?", help: "One sentence. For example: request a quote, WhatsApp you, call, book, or buy online." },
  keywords: { q: "What would customers search for to find you?", help: "One search per line, the way a customer would type it." },
  competitors: { q: "Who are your main competitors?", help: "One name or website per line." },
  languages: { q: "Which languages should we write in?", help: "Each language and where to use it. For example: English for the website, Hinglish for social media." },
  antiOffer: { q: "What do you never sell?", help: "One per line: products or services people might expect from you but you don't offer. We skip searches for these." },
  avoid: { q: "Anything we must never say or do?", help: "One claim, topic, word or comparison per line." },
};

const input = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100";
const Q = ({ label, help, children, req }: { label: string; help?: string; children: React.ReactNode; req?: boolean }) => <label className="block"><span className="text-sm font-medium text-slate-900">{label}{req && <span className="text-red-600"> *</span>}</span>{help && <span className="mt-0.5 block text-xs text-slate-500">{help}</span>}<span className="mt-2 block">{children}</span></label>;
const Section = ({ n, title, desc, children }: { n: number; title: string; desc: string; children: React.ReactNode }) => <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-8"><p className="text-xs font-semibold uppercase tracking-widest text-blue-600">Step {n}</p><h2 className="mt-1 text-lg font-semibold">{title}</h2><p className="mt-1 text-sm text-slate-500">{desc}</p><div className="mt-6 space-y-5">{children}</div></section>;
function Shell({ agency, children }: { agency: string; children: React.ReactNode }) { return <main className="min-h-screen bg-slate-50 px-4 py-10"><div className="mx-auto max-w-3xl"><div className="mb-6 flex items-center gap-3"><AgencyMark /><div><p className="text-sm font-semibold text-slate-900">{agency}</p><p className="text-xs text-slate-500">Client onboarding</p></div></div>{children}</div></main>; }

export default async function OnboardPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { token } = await params, sp = await searchParams;
  const c = await clientForToken(token);
  const agency = await agencyName();
  const shell = (body: React.ReactNode) => <Shell agency={agency}>{body}</Shell>;
  if (!c) return shell(<section className="rounded-2xl bg-white p-8 shadow-sm ring-1 ring-slate-200"><h1 className="text-2xl font-semibold">This link is no longer active</h1><p className="mt-3 text-sm leading-7 text-slate-600">Please ask {agency} for a new onboarding link.</p></section>);
  if (sp.done) return shell(<section className="rounded-2xl bg-white p-8 shadow-sm ring-1 ring-slate-200"><h1 className="text-2xl font-semibold">Thank you!</h1><p className="mt-3 text-sm leading-7 text-slate-600">We’ve received your details. {agency} will review them and be in touch. You can open this link again to update your answers.</p></section>);
  const prev = (await intakeSubmission(c.id))?.values;
  const sv = servicesOf(c), seo = sv.includes("seo"), gads = sv.includes("google_ads"), meta = sv.includes("meta_ads"), social = sv.includes("social");
  const team = (await getSetting(SETTING_KEYS.alertEmail)) || "";
  const val = (k: string, fallback?: string | null) => (prev as Record<string, unknown> | undefined)?.[k] as string | undefined ?? fallback ?? "";
  const prof = (k: ProfileKey) => prev?.profile?.[k] ?? c.businessProfile?.[k] ?? "";
  const acc = (k: keyof NonNullable<typeof prev>["access"], cur: string | null) => prev?.access?.[k] ?? cur ?? "";
  const given = new Set(prev?.accessGiven ?? []);
  const fields = PROFILE_FIELDS.filter((f) => f.key !== "keywords" || seo);
  const access: [string, string, string, boolean][] = [
    ["search_console", "Google Search Console", `Settings → Users and permissions → Add user${team ? ` ${team}` : ""} with Full permission.`, seo],
    ["analytics", "Google Analytics (GA4)", `Admin → Property access management → add${team ? ` ${team}` : " our email"} as Analyst.`, true],
    ["website_admin", "Website login", "An Administrator (WordPress) or Staff (Shopify) account for our team, so we can apply approved SEO fixes.", seo],
    ["google_ads", "Google Ads", "Send us your 10-digit customer ID, and accept our manager account’s link request.", gads],
    ["meta_business", "Meta Business (Facebook & Instagram)", "Business Settings → Partners → add our Business ID with access to your Page, Instagram and ad account.", meta || social],
  ];
  return shell(
    <form action={submitIntake} className="space-y-6">
      <input type="hidden" name="token" value={token} />
      <div className="rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 p-8 text-white shadow-sm"><h1 className="text-2xl font-semibold">Welcome{c.name ? `, ${c.name}` : ""}!</h1><p className="mt-2 text-sm leading-6 text-blue-50">This form helps {agency} understand your business, so everything we write and run for you is accurate. It takes about 10 minutes. Only fields marked * are required; answer the rest as best you can.</p></div>
      {sp.error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{sp.error}</p>}
      <Section n={1} title="About your business" desc="The basics and the best person to contact.">
        <div className="grid gap-5 sm:grid-cols-2">
          <Q label="Business / brand name" help="The name customers know you by." req><input name="name" required defaultValue={val("name", c.name)} className={input} /></Q>
          <Q label="Website" help="Your home page. Leave it empty if you have none yet."><input name="website" defaultValue={val("website", c.website)} placeholder="https://yourbrand.com" className={input} /></Q>
          <Q label="What is your website built on?" help="Pick “Not sure” if you don’t know."><Select name="websiteType" defaultValue={val("websiteType", c.websiteType)} className={input}><option value="">Not sure</option>{WEBSITE_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label === "Custom" ? "Custom-built / other" : t.label}</option>)}</Select></Q>
          <Q label="Industry" help="What your business does, in a few words."><input name="industry" defaultValue={val("industry", c.industry)} placeholder="e.g. Education, retail, healthcare" className={input} /></Q>
          <Q label="Your name" help="The person we should contact." req><input name="contactName" required defaultValue={val("contactName", c.contactName)} className={input} /></Q>
          <Q label="Email for reports" help="Where we send your reports. Separate several with commas."><input name="contactEmail" defaultValue={val("contactEmail", c.reportEmails)} className={input} /></Q>
        </div>
      </Section>
      <Section n={2} title="Your offer and customers" desc="We only write about what you tell us here, so the more specific, the better.">
        {fields.map((f) => <Q key={f.key} label={ASK[f.key].q} help={ASK[f.key].help} req={ASK[f.key].required}><textarea name={`profile_${f.key}`} required={ASK[f.key].required} rows={f.rows >= 3 ? 4 : 2} maxLength={1200} defaultValue={prof(f.key)} placeholder={f.placeholder} className={input} /></Q>)}
        <Q label="How should your brand sound?" help="A few words or a sentence. For example: friendly and simple, expert and formal, playful."><textarea name="brandVoice" rows={2} maxLength={1200} defaultValue={val("brandVoice", c.brandVoice)} className={input} /></Q>
        <Q label="What do you want marketing to achieve?" help="One goal per line, the most important first. For example: more enquiries, online sales, a new market."><textarea name="goals" rows={3} maxLength={1200} defaultValue={val("goals", c.goals)} className={input} /></Q>
      </Section>
      <Section n={3} title="Account access" desc="So we can measure results and make approved changes. Tick what you’ve done; we’ll help with the rest.">
        <div className="space-y-3">{access.filter((a) => a[3]).map(([id, label, how]) => <label key={id} className="flex gap-3 rounded-xl border border-slate-200 p-4 has-[:checked]:border-emerald-300 has-[:checked]:bg-emerald-50/50"><input type="checkbox" name="accessGiven" value={id} defaultChecked={given.has(id)} className="mt-1 size-4 accent-emerald-600" /><span><span className="block text-sm font-medium">{label}</span><span className="mt-0.5 block text-xs text-slate-500">{how}</span></span></label>)}</div>
        <details className="rounded-xl bg-slate-50 p-4" open={Boolean(prev && Object.keys(prev.access ?? {}).length)}><summary>I know my account IDs (optional)</summary><div className="mt-4 grid gap-4 sm:grid-cols-2">
          {seo && <Q label="Search Console property" help="Exactly as Search Console shows it."><input name="gscSiteUrl" defaultValue={acc("gscSiteUrl", c.gscSiteUrl)} placeholder="sc-domain:yourbrand.com" className={input} /></Q>}
          <Q label="GA4 property ID" help="Numbers only. In Google Analytics: Admin → Property details."><input name="ga4PropertyId" defaultValue={acc("ga4PropertyId", c.ga4PropertyId)} placeholder="123456789" className={input} /></Q>
          {gads && <Q label="Google Ads customer ID" help="10 digits, at the top right of Google Ads."><input name="googleAdsCustomerId" defaultValue={acc("googleAdsCustomerId", c.googleAdsCustomerId)} placeholder="123-456-7890" className={input} /></Q>}
          {meta && <Q label="Meta ad account ID" help="The number after act= in the Ads Manager address."><input name="metaAdAccountId" defaultValue={acc("metaAdAccountId", c.metaAdAccountId)} placeholder="act_…" className={input} /></Q>}
          {(meta || social) && <Q label="Facebook Page ID or link" help="The page’s web address, or its number."><input name="facebookPageId" placeholder="facebook.com/yourbrand" defaultValue={acc("facebookPageId", c.facebookPageId)} className={input} /></Q>}
          {(meta || social) && <Q label="Instagram handle or ID" help="Your @name, or the account number."><input name="instagramAccountId" placeholder="@yourbrand" defaultValue={acc("instagramAccountId", c.instagramAccountId)} className={input} /></Q>}
        </div></details>
        <p className="text-xs text-slate-500">Please never send passwords in this form. We’ll arrange logins with you directly.</p>
      </Section>
      <Section n={4} title="Anything else?" desc="Upcoming launches, seasonal peaks, things that worked or didn't.">
        <div><textarea name="notes" rows={4} maxLength={2000} aria-label="Anything else?" defaultValue={prev?.notes ?? ""} className={input} /><small className="field-note">One point per line, in your own words. Leave it empty if there is nothing.</small></div>
      </Section>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200"><p className="text-xs text-slate-500">You can reopen this link later to update your answers.</p><button type="submit" className="btn-primary">Send to {agency}</button></div>
    </form>,
  );
}
