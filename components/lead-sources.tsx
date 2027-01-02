import { OutArrow } from "./move-arrow";
import { getIntegration as getAgencyIntegration } from "@/lib/settings";
import { linksOf, publicLink, type PublicLink } from "@/lib/client-integrations";
import { suiteSecrets } from "@/lib/crm-sync";
import { gbpListLocations, type GbpLocation } from "@/lib/integrations/google-business";
import { merchantListAccounts, merchantRegisteredAccount, type MerchantAccount } from "@/lib/integrations/google-merchant";
import { isNotRegistered, registrationStatus } from "@/lib/merchant-registration-rules";
import { getGoogleConfig } from "@/lib/google-config";
import { prettyDate } from "@/lib/dates";
import type { ExtraProvider } from "@/lib/db";
import type { ServiceId } from "@/lib/client-services";
import { saveSuiteLink, saveIndiamartLink, pullIndiamartNow, saveGbpLink, setMainGbpLocation, saveMerchantLink, registerMerchantCenter, saveLinkedinLink, removeClientLink, syncClientLink } from "@/app/(app)/clients/link-actions/actions";
import { linkedinOrganizations, type LinkedinOrg } from "@/lib/integrations/linkedin";
import { getLinkedinConfig } from "@/lib/service-config";
import { takenElsewhere } from "@/lib/client-auto-link";
import { placesOf, type GbpPlace } from "@/lib/gbp-locations-rules";
import { missedDays, readTo } from "@/lib/indiamart-rules";
import { Card, Badge, Field } from "./ui";
import { Select } from "./select";
import { SubmitButton } from "./client-widgets";
import { PasswordInput } from "./password-input";
import { IndiamartKey } from "./indiamart-key";
import { SuiteAdsKey } from "./suite-ads-key";
import { suiteAdsKeyInfo } from "@/lib/suite-ads";

/**
 * Client settings → “Leads & listings”: Business Suite (CRM), IndiaMART, Google Business Profile and Merchant Center.
 * Google lists are loaded from Google only while a card is being set up, so the page stays fast.
 */
export async function LeadSources({ clientId, change, services, ecommerce }: { clientId: string; change?: string; services: ServiceId[]; ecommerce: boolean }) {
  const links = new Map((await linksOf(clientId)).map((l) => [l.provider, l]));
  const pub = (p: ExtraProvider) => { const l = links.get(p); return l ? publicLink(l) : null; };
  const suite = pub("dbs_suite"), im = pub("indiamart"), gbp = pub("gbp"), merchant = pub("merchant"), linkedin = pub("linkedin");
  const liOn = Boolean((await getLinkedinConfig()).accessToken);
  const pickLinkedin = liOn && (!linkedin || change === "linkedin");
  const suiteInbound = links.get("dbs_suite") ? !!suiteSecrets(links.get("dbs_suite")!).inboundKey : false;
  const google = !!(await getAgencyIntegration("google"))?.refreshToken;

  const pickGbp = google && (!gbp || change === "gbp"), pickMerchant = google && (!merchant || change === "merchant");
  const [locations, orgs, accounts] = await Promise.all([
    pickGbp ? gbpListLocations().then((v) => ({ v, e: null as string | null })).catch((e) => ({ v: [] as GbpLocation[], e: e instanceof Error ? e.message : String(e) })) : null,
    pickLinkedin ? linkedinOrganizations().then((v) => ({ v, e: null as string | null })).catch((e) => ({ v: [] as LinkedinOrg[], e: e instanceof Error ? e.message : String(e) })) : null,
    pickMerchant ? merchantListAccounts().then((v) => ({ v, e: null as string | null })).catch((e) => ({ v: [] as MerchantAccount[], e: e instanceof Error ? e.message : String(e) })) : null,
  ]);
  const places = placesOf(gbp?.config), gone = locations && !locations.e ? places.filter((p) => !locations.v.some((l) => l.name === p.location)) : [];
  const taken = pickGbp ? (await takenElsewhere(clientId)).gbp ?? new Set<string>() : new Set<string>();
  const id = <input type="hidden" name="clientId" value={clientId} />;
  const changeHref = (p: string) => `/clients/${clientId}/edit?change=${p}#lead-sources`;
  const local = services.includes("seo"), adsKey = await suiteAdsKeyInfo(clientId);
  const upTo = im && readTo(im.config), missed = im && missedDays(im.config, new Date());

  return (
    <div id="lead-sources" className="scroll-mt-24 space-y-6">
      <div className="border-b border-slate-200 pb-3">
        <h2 className="text-lg font-semibold">Leads & listings</h2>
        <p className="mt-0.5 text-sm text-gray-500">Where enquiries come from and whether they turn into sales. Keys are tested before saving and stored encrypted. No names, phone numbers or emails are kept in the Hub.</p>
      </div>

      <Card title="DBS Business Suite (CRM)" actions={<Status l={suite} />}>
        <p className="mb-4 text-sm text-gray-600">This client&apos;s own Business Suite (each client runs its own copy). Shows which campaign, ad, keyword or WhatsApp ad brought each lead, and which became paying customers. If the key option is missing there, update that Suite first (Settings → Updates).</p>
        <form action={saveSuiteLink} className="grid gap-4 md:grid-cols-2">
          {id}
          <Field label="This client's Business Suite address" hint="The address the client opens to sign in, starting with https://."><input name="url" required defaultValue={suite?.config.url ?? ""} className="input" placeholder="https://crm.clientname.com" /></Field>
          <Field label="Marketing Hub key" hint={suite ? "Leave blank to keep the saved one" : <>In that Suite, an admin opens CRM → Settings → Website &amp; tracking → Marketing Hub → Create key. Read-only, starts with dbs_mh_</>}>
            <PasswordInput name="token" autoComplete="new-password" className="input" placeholder="dbs_mh_…" />
          </Field>
          <Field label="Inbound key (optional)" hint={suiteInbound ? "Saved. Leave blank to keep it" : "Only to send IndiaMART enquiries into the CRM. Same page in that Suite: Website & tracking → API key"}>
            <PasswordInput name="inboundKey" autoComplete="new-password" className="input" placeholder="crm_…" />
          </Field>
          <div className="flex flex-wrap items-end gap-2">
            <SubmitButton permission="manage_clients" className="btn-primary" pendingText="Testing…">{suite ? "Save & re-test" : "Connect Business Suite"}</SubmitButton>
            {suite && <Actions provider="dbs_suite" clientId={clientId} />}
          </div>
        </form>
        <Meta l={suite} />
      </Card>

      <Card title="Ads in the Business Suite" actions={<Badge tone={adsKey ? "green" : "gray"}>{adsKey ? "Key active" : "No key"}</Badge>}>
        <SuiteAdsKey clientId={clientId} saved={adsKey ? { approve: adsKey.approve, made: prettyDate(adsKey.createdAt) } : null} />
      </Card>

      <Card title="IndiaMART" actions={<Status l={im} />}>
        <p className="mb-4 text-sm text-gray-600">New enquiries every 15 minutes. With the Business Suite inbound key saved above, each enquiry is created as a lead there (name, phone, product and message).</p>
        <form action={saveIndiamartLink} className="grid gap-4 md:grid-cols-2">
          {id}
          {/* A saved key clears the field: keyAt is another one then. */}
          <IndiamartKey key={im?.config.keyAt ?? "none"} linked={!!im}>
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <input type="checkbox" name="forward" defaultChecked={im ? im.config.forward !== "0" : true} className="size-4 rounded border-gray-300" />
              Send each enquiry to the Business Suite{!suiteInbound && " (works once its inbound key is saved above)"}
            </label>
          </IndiamartKey>
          <div className="flex flex-wrap gap-2 md:col-span-2">
            <SubmitButton permission="manage_clients" className="btn-primary" pendingText="Testing…">{im ? "Save" : "Connect IndiaMART"}</SubmitButton>
            {im && <SubmitButton formAction={pullIndiamartNow} permission="sync_data" className="btn" pendingText="Asking IndiaMART…">Get new enquiries now</SubmitButton>}
            {im && <SubmitButton permission="manage_clients" formAction={removeClientLink} name="provider" value="indiamart" className="btn" confirm="Disconnect IndiaMART? Enquiries already counted stay.">Disconnect</SubmitButton>}
          </div>
        </form>
        {upTo && <p className="mt-3 text-xs text-gray-500">Enquiries up to {prettyDate(upTo)}</p>}
        {missed && <p className="mt-3 text-xs text-gray-500">Not read yet: {prettyDate(missed.from)} to {prettyDate(missed.to)}. The Hub reads these from {prettyDate(missed.readable)} on, a week at a time. IndiaMART holds them back for 24 hours after a new key.</p>}
        {im?.lastError && <p className="mt-2 rounded bg-red-50 px-2 py-1 text-xs text-red-700">{im.lastError}</p>}
      </Card>

      {(local || gbp) && <Card title="Google Business Profile" actions={<Status l={gbp} />}>
        {!google ? <NeedGoogle /> : gbp && change !== "gbp" ? <>
          <GbpPlaces places={places} clientId={clientId} />
          <p className="mt-1 text-xs text-gray-500">Views, calls, website clicks, directions and reviews sync daily. Reply to reviews on SEO → Google Business Profile.</p>
          <div className="mt-3 flex flex-wrap gap-2"><a href={changeHref("gbp")} className="btn btn-sm">Add or change locations</a><form action={syncClientLink}>{id}<input type="hidden" name="provider" value="gbp" /><SubmitButton permission="sync_data" className="btn btn-sm" pendingText="Syncing…">Sync now</SubmitButton></form><form action={removeClientLink}>{id}<input type="hidden" name="provider" value="gbp" /><SubmitButton permission="manage_clients" className="btn btn-sm" confirm={places.length > 1 ? `Unlink all ${places.length} locations?` : "Unlink this Google Business Profile?"}>Unlink</SubmitButton></form></div>
          <Meta l={gbp} />
        </> : locations?.e ? <GoogleError message={locations.e} what="Google Business Profile" /> : !locations?.v.length ? <p className="text-sm text-gray-600">The Google account connected in Settings doesn&apos;t manage any Business Profile. Ask the client to add it as a Manager in Google Business Profile → Business profile settings → Managers, then reload.</p> :
          <form action={saveGbpLink} className="space-y-3">{id}
            <fieldset>
              <legend className="text-sm font-medium text-slate-700">Locations</legend>
              <p className="mt-0.5 text-xs text-gray-500">Tick every branch that belongs to this client. The Hub adds their numbers together and also shows each one.</p>
              <div className="mt-2 max-h-96 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
                {locations.v.map((l) => <label key={l.name} className="flex cursor-pointer items-start gap-3 p-3 text-sm hover:bg-slate-50 has-[:checked]:bg-blue-50">
                  <input type="checkbox" name="location" value={l.name} defaultChecked={places.some((p) => p.location === l.name)} className="mt-0.5 size-4 shrink-0 rounded border-gray-300" />
                  <span className="min-w-0"><span className="font-medium">{l.title}</span>{taken.has(l.name) && <span className="ml-2 text-xs text-amber-700">Linked to another client</span>}{l.address && <span className="block text-xs text-gray-500">{l.address}</span>}</span>
                </label>)}
              </div>
            </fieldset>
            {gone.length > 0 && <p className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-900">Your Google account no longer manages {gone.map((p) => p.title + (p.address ? ` (${p.address})` : "")).join("; ")}. Saving removes {gone.length === 1 ? "it" : "them"} from this client.</p>}
            <div className="flex flex-wrap gap-2"><SubmitButton permission="manage_clients" className="btn-primary" pendingText="Linking and syncing…">{gbp ? "Save locations" : "Link locations"}</SubmitButton>{gbp && <a href={`/clients/${clientId}/edit#lead-sources`} className="btn">Cancel</a>}</div>
          </form>}
      </Card>}

      {(ecommerce || merchant) && <Card title="Google Merchant Center" actions={<Status l={merchant} />}>
        {!google ? <NeedGoogle /> : merchant && change !== "merchant" ? <>
          <p className="text-sm"><strong>{merchant.config.name}</strong> <span className="text-gray-500">· ID {merchant.config.accountId}</span></p>
          <p className="mt-1 text-xs text-gray-500">Shopping clicks (ads and free listings) and products with problems sync daily.</p>
          <div className="mt-3 flex flex-wrap gap-2"><a href={changeHref("merchant")} className="btn btn-sm">Change account</a><form action={syncClientLink}>{id}<input type="hidden" name="provider" value="merchant" /><SubmitButton permission="sync_data" className="btn btn-sm" pendingText="Syncing…">Sync now</SubmitButton></form><form action={removeClientLink}>{id}<input type="hidden" name="provider" value="merchant" /><SubmitButton permission="manage_clients" className="btn btn-sm" confirm="Unlink this Merchant Center account?">Unlink</SubmitButton></form></div>
          <Meta l={merchant} />
        </> : accounts?.e && isNotRegistered(accounts.e) ? <MerchantRegister clientId={clientId} message={accounts.e} /> : accounts?.e ? <GoogleError message={accounts.e} what="Merchant Center" /> : !accounts?.v.length ? <p className="text-sm text-gray-600">The Google account connected in Settings has no Merchant Center access. Ask the client to add it as an Admin user in Merchant Center → Settings → People and access, then reload.</p> :
          <form action={saveMerchantLink} className="space-y-3">{id}
            <Field label="Merchant Center account"><Select name="accountId" required searchable className="input" defaultValue={merchant?.config.accountId ?? ""}><option value="">Choose…</option>{accounts.v.map((a) => <option key={a.id} value={a.id}>{a.name} · {a.id}</option>)}</Select></Field>
            <SubmitButton permission="manage_clients" className="btn-primary" pendingText="Linking…">Link account</SubmitButton>
            <p className="text-xs text-gray-500">The first link registers this Hub&apos;s Google Cloud project with Merchant Center (Google requires it once; it needs Admin access and a verified website).</p>
          </form>}
      </Card>}

      <Card title="LinkedIn company page" actions={<Status l={linkedin} />}>
        {!liOn ? <p className="text-sm text-gray-600">Connect LinkedIn first in <a href="/settings?tab=connections#linkedin" className="link">Settings → Connections</a> (needs a LinkedIn app with the Community Management API).</p>
          : linkedin && change !== "linkedin" ? <>
          <p className="text-sm"><strong>{linkedin.config.name}</strong>{linkedin.config.followers && <span className="text-gray-500"> · {Number(linkedin.config.followers).toLocaleString("en-IN")} followers</span>}</p>
          <p className="mt-1 text-xs text-gray-500">Post impressions, clicks and reactions sync daily. Tick LinkedIn when creating a post in Social to publish here.</p>
          <div className="mt-3 flex flex-wrap gap-2"><a href={changeHref("linkedin")} className="btn btn-sm">Change page</a>{linkedin.config.vanity && <a href={`https://www.linkedin.com/company/${linkedin.config.vanity}/`} target="_blank" rel="noreferrer" className="btn btn-sm">Open page <OutArrow /></a>}<form action={syncClientLink}>{id}<input type="hidden" name="provider" value="linkedin" /><SubmitButton permission="sync_data" className="btn btn-sm" pendingText="Syncing…">Sync now</SubmitButton></form><form action={removeClientLink}>{id}<input type="hidden" name="provider" value="linkedin" /><SubmitButton permission="manage_clients" className="btn btn-sm" confirm="Unlink this LinkedIn page?">Unlink</SubmitButton></form></div>
          <Meta l={linkedin} />
        </> : orgs?.e ? <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"><strong>Couldn&apos;t list LinkedIn pages.</strong> {orgs.e.slice(0, 300)}</div>
          : !orgs?.v.length ? <p className="text-sm text-gray-600">The LinkedIn account connected in Settings isn&apos;t an admin of any company page. Ask the client to add it as a Super admin or Content admin (Page → Admin tools → Manage admins), then reload.</p> :
          <form action={saveLinkedinLink} className="space-y-3">{id}
            <Field label="Company page"><Select name="orgId" required searchable className="input" defaultValue={linkedin?.config.orgId ?? ""}><option value="">Choose…</option>{orgs.v.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></Field>
            <SubmitButton permission="manage_clients" className="btn-primary" pendingText="Linking…">Link page</SubmitButton>
          </form>}
      </Card>
    </div>
  );
}

/** The linked branches, main first. */
function GbpPlaces({ places, clientId }: { places: GbpPlace[]; clientId: string }) {
  const many = places.length > 1;
  return <ul className={many ? "divide-y divide-slate-100 rounded-lg border border-slate-200" : ""}>
    {places.map((p, i) => <li key={p.location} className={many ? "flex flex-wrap items-start justify-between gap-3 p-3 text-sm" : "text-sm"}>
      <div className="min-w-0 flex-1">
        <p><strong>{p.title}</strong>{many && i === 0 && <span className="ml-2"><Badge tone="blue">Main</Badge></span>}</p>
        {p.address && <p className="text-xs text-gray-500">{p.address}</p>}
        {many && p.error && <p className="mt-1 break-words rounded bg-red-50 px-2 py-1 text-xs text-red-700">Not fully loaded: {p.error}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {p.mapsUri && <a href={p.mapsUri} target="_blank" rel="noreferrer" className="link text-xs">Maps <OutArrow /></a>}
        {many && i > 0 && <form action={setMainGbpLocation}><input type="hidden" name="clientId" value={clientId} /><input type="hidden" name="location" value={p.location} /><SubmitButton permission="manage_clients" className="btn btn-sm" pendingText="Saving…">Make main</SubmitButton></form>}
      </div>
    </li>)}
  </ul>;
}

function Status({ l }: { l: PublicLink | null }) {
  if (!l) return <Badge>Not connected</Badge>;
  return l.lastError ? <Badge tone="red">Error</Badge> : <Badge tone="green">Connected</Badge>;
}
function Meta({ l }: { l: PublicLink | null }) {
  if (!l) return null;
  return <>
    <p className="mt-3 text-xs text-gray-500">Last sync {l.lastSyncAt ? prettyDate(l.lastSyncAt.toISOString()) : "not yet"}</p>
    {l.lastError && <p className="mt-2 rounded bg-red-50 px-2 py-1 text-xs text-red-700">{l.lastError}</p>}
  </>;
}
function Actions({ provider, clientId }: { provider: ExtraProvider; clientId: string }) {
  void clientId;
  return <>
    <SubmitButton formAction={syncClientLink} name="provider" value={provider} permission="sync_data" className="btn" pendingText="Syncing…">Sync now</SubmitButton>
    <SubmitButton permission="manage_clients" formAction={removeClientLink} name="provider" value={provider} className="btn" confirm="Disconnect? Leads already pulled stay in reports.">Disconnect</SubmitButton>
  </>;
}
function NeedGoogle() {
  return <p className="text-sm text-gray-600">Connect Google first in <a href="/settings?tab=connections" className="link">Settings → Connections</a>. The same sign-in is used for Search Console, Analytics, Ads, Business Profile and Merchant Center.</p>;
}
/** Plain-language help for the usual first-time Google errors. */
/** Google's one-time Merchant API sign-up for the Hub's Cloud project, shown when Merchant Center answers "not registered". */
async function MerchantRegister({ clientId, message }: { clientId: string; message: string }) {
  const [registeredWith, { accountEmail }] = await Promise.all([merchantRegisteredAccount(), getGoogleConfig()]);
  return <div className="space-y-3">
    <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
      <p><strong>Merchant Center needs a one-time sign-up.</strong> Google only answers the Hub after its Google Cloud project is registered with a Merchant Center account. {registrationStatus(registeredWith)}</p>
      <details className="mt-1 text-xs"><summary>Google&apos;s message</summary><p className="mt-1 break-words">{message.slice(0, 400)}</p></details>
    </div>
    <form action={registerMerchantCenter} className="grid gap-4 md:grid-cols-2">
      <input type="hidden" name="clientId" value={clientId} />
      <Field label="Merchant Center account ID" hint="The number after a= in the Merchant Center address. The agency's Google login must be an Admin there, and the account needs a verified website."><input name="accountId" required inputMode="numeric" autoComplete="off" className="input" placeholder="e.g. 123456789" /></Field>
      <Field label="Developer email" hint="An Admin on that account. Google adds it as the API developer contact and emails it about API changes."><input name="developerEmail" type="email" required defaultValue={accountEmail} autoComplete="off" className="input" /></Field>
      <div className="md:col-span-2"><SubmitButton permission="manage_clients" className="btn-primary" pendingText="Registering…" confirm="Register the Hub with this Merchant Center account? Google adds the developer email to the account as an API developer contact.">Register the Hub with Merchant Center</SubmitButton></div>
    </form>
  </div>;
}

function GoogleError({ message, what }: { message: string; what: string }) {
  const scope = /insufficient|scope|permission_denied|403/i.test(message), notEnabled = /has not been used|disabled|not enabled|SERVICE_DISABLED/i.test(message), quota = /quota|429|RESOURCE_EXHAUSTED/i.test(message);
  return <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
    <p><strong>Couldn&apos;t read {what}.</strong> {quota && what === "Google Business Profile" ? "Google hasn't approved Business Profile API access for your Google Cloud project yet (quota is 0 until approved)." : notEnabled ? "The API is not switched on in your Google Cloud project." : scope ? "The Google sign-in doesn't include this permission yet." : ""}</p>
    <ul className="list-disc pl-5 text-xs">
      {what === "Google Business Profile" ? <>
        <li>Request access once: Google’s “GBP API contact form” (Application for Basic API Access) with your Cloud project number. Approval usually takes a few days.</li>
        <li>Then enable in Google Cloud → APIs: My Business Account Management, My Business Business Information, Business Profile Performance, and Google My Business API.</li>
      </> : <li>Enable “Merchant API” in Google Cloud → APIs & Services.</li>}
      <li>Reconnect Google in <a href="/settings?tab=connections" className="link">Settings → Connections</a> and tick every permission (Business Profile and Merchant Center were added).</li>
    </ul>
    <details className="text-xs"><summary>Google’s message</summary><p className="mt-1 break-words">{message.slice(0, 400)}</p></details>
  </div>;
}
