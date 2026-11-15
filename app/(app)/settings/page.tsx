import { getIntegration, getSettings, isConfigured, SETTING_KEYS } from "@/lib/settings";
import { gscListSites, googleRedirectUri } from "@/lib/integrations/google";
import { metaListAdAccounts, metaListPages } from "@/lib/integrations/meta";
import { requireUser } from "@/lib/auth";
import type { SP } from "@/lib/queries";
import { PageHeader, Card, Badge, Flash, Field, Table } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { saveMetaToken, disconnect, saveAgencySettings, sendTestEmail } from "../actions";

async function safe<T>(fn: () => Promise<T>): Promise<{ data?: T; error?: string }> {
  try {
    return { data: await fn() };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

export default async function SettingsPage({ searchParams }: { searchParams: SP }) {
  const user = await requireUser();
  const [google, meta, s] = await Promise.all([getIntegration("google"), getIntegration("meta"), getSettings()]);
  const googleOn = Boolean(google?.refreshToken);
  const metaOn = Boolean(meta?.accessToken || process.env.META_ACCESS_TOKEN);
  const [sites, adAccounts, pages] = await Promise.all([
    googleOn ? safe(gscListSites) : Promise.resolve({}),
    metaOn ? safe(metaListAdAccounts) : Promise.resolve({}),
    metaOn ? safe(metaListPages) : Promise.resolve({}),
  ]) as [{ data?: Awaited<ReturnType<typeof gscListSites>>; error?: string }, { data?: Awaited<ReturnType<typeof metaListAdAccounts>>; error?: string }, { data?: Awaited<ReturnType<typeof metaListPages>>; error?: string }];

  return (
    <div className="max-w-5xl">
      <PageHeader title="Settings" description="Connect your agency accounts once — every client uses them." />
      <Flash sp={await searchParams} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Google (Search Console, GA4, Google Ads)" actions={googleOn ? <Badge tone="green">Connected</Badge> : <Badge tone="amber">Not connected</Badge>}>
          {!isConfigured.googleApp() ? (
            <p className="text-sm text-amber-700">Set <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code> first. Authorised redirect URI: <code className="break-all">{googleRedirectUri()}</code></p>
          ) : (
            <div className="space-y-3 text-sm">
              {googleOn && <p>Signed in as <strong>{google?.accountLabel ?? "Google account"}</strong>.</p>}
              <p className="text-gray-600">Use the Google account that has access to your clients’ Search Console, GA4 properties and Google Ads (MCC) accounts.</p>
              {!isConfigured.googleAds() && <p className="text-xs text-amber-700">Google Ads also needs <code>GOOGLE_ADS_DEVELOPER_TOKEN</code> (and <code>GOOGLE_ADS_LOGIN_CUSTOMER_ID</code> if you use an MCC).</p>}
              <div className="flex gap-2">
                <a href="/api/google/connect" className="btn-primary">{googleOn ? "Reconnect" : "Connect Google"}</a>
                {googleOn && (
                  <form action={disconnect}>
                    <input type="hidden" name="provider" value="google" />
                    <SubmitButton className="btn">Disconnect</SubmitButton>
                  </form>
                )}
              </div>
            </div>
          )}
        </Card>

        <Card title="Meta (Ads, Facebook Pages, Instagram)" actions={metaOn ? <Badge tone="green">Connected</Badge> : <Badge tone="amber">Not connected</Badge>}>
          <div className="space-y-3 text-sm">
            {meta?.accountLabel && <p>Connected as <strong>{meta.accountLabel}</strong>.</p>}
            <p className="text-gray-600">
              Create a <strong>System User</strong> in Meta Business Settings, assign it your clients’ ad accounts, Pages and Instagram accounts, then generate a token with{" "}
              <code className="text-xs">ads_read, pages_show_list, pages_read_engagement, pages_manage_posts, instagram_basic, instagram_content_publish, business_management</code>.
            </p>
            <form action={saveMetaToken} className="space-y-2">
              <input name="token" type="password" placeholder="Paste system user access token" className="input" />
              <div className="flex gap-2">
                <SubmitButton className="btn-primary" pendingText="Testing…">Save & test</SubmitButton>
              </div>
            </form>
            {meta?.accessToken && (
              <form action={disconnect}>
                <input type="hidden" name="provider" value="meta" />
                <SubmitButton className="btn btn-sm">Disconnect</SubmitButton>
              </form>
            )}
          </div>
        </Card>

        <Card title="AI" actions={isConfigured.ai() ? <Badge tone="green">Configured</Badge> : <Badge tone="amber">Off</Badge>}>
          <p className="text-sm text-gray-600">
            Writes report summaries, social posts, SEO briefs and ad copy. Any OpenAI-compatible API works (OpenRouter, OpenAI, Groq, Gemini).
          </p>
          <p className="mt-2 text-xs text-gray-500">
            Model: <code>{process.env.AI_MODEL || "google/gemini-2.5-flash"}</code> via <code>{process.env.AI_BASE_URL || "https://openrouter.ai/api/v1"}</code>. Without AI, reports use a plain KPI summary.
          </p>
        </Card>

        <Card title="Email delivery" actions={isConfigured.smtp() ? <Badge tone="green">Configured</Badge> : <Badge tone="amber">Off</Badge>}>
          <p className="text-sm text-gray-600">Used for client reports and your alert digest. Set <code>SMTP_HOST</code>, <code>SMTP_PORT</code>, <code>SMTP_USER</code>, <code>SMTP_PASS</code>, <code>SMTP_FROM</code>.</p>
          {isConfigured.smtp() && (
            <form action={sendTestEmail} className="mt-3 flex gap-2">
              <input name="to" type="email" defaultValue={user.email} className="input" />
              <SubmitButton className="btn whitespace-nowrap" pendingText="Sending…">Send test</SubmitButton>
            </form>
          )}
        </Card>
      </div>

      <Card title="Agency" className="mt-6">
        <form action={saveAgencySettings} className="grid gap-4 md:grid-cols-3">
          <Field label="Agency name" hint="Shown on reports and in the app">
            <input name="agencyName" defaultValue={s[SETTING_KEYS.agencyName] ?? ""} className="input" />
          </Field>
          <Field label="Alert digest email" hint="Where daily alerts are sent">
            <input name="alertEmail" type="email" defaultValue={s[SETTING_KEYS.alertEmail] ?? ""} className="input" />
          </Field>
          <Field label="Report footer">
            <input name="reportFooter" defaultValue={s[SETTING_KEYS.reportFooter] ?? ""} className="input" placeholder="Questions? WhatsApp us at +91…" />
          </Field>
          <div className="md:col-span-3">
            <SubmitButton className="btn-primary">Save</SubmitButton>
          </div>
        </form>
      </Card>

      {(sites.data || sites.error) && (
        <Card title="Search Console properties you can access" className="mt-6" padded={false}>
          {sites.error ? <p className="p-5 text-sm text-red-600">{sites.error}</p> : (
            <Table head={["Property (copy into client)", "Permission"]}>
              {sites.data!.map((x) => <tr key={x.siteUrl}><td className="font-mono text-xs">{x.siteUrl}</td><td className="text-xs">{x.permissionLevel}</td></tr>)}
            </Table>
          )}
        </Card>
      )}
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
      )}
    </div>
  );
}
