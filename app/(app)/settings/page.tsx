import { getAiConfig, getEmailConfig, aiReady, emailReady } from "@/lib/service-config";
import { PasswordInput } from "@/components/password-input";
import { getGoogleConfig } from "@/lib/google-config";
import { getIntegration, getSettings, SETTING_KEYS } from "@/lib/settings";
import { googleRedirectUri } from "@/lib/integrations/google";
import { googleAssets, metaAssets } from "@/lib/asset-discovery";
import { requireUser } from "@/lib/auth";
import type { SP } from "@/lib/queries";
import { PageHeader, Card, Badge, Flash, Field, Table } from "@/components/ui";
import { SubmitButton } from "@/components/client-widgets";
import { saveAiSettings, saveEmailSettings, testAiConnection, testEmailConnection, saveGoogleCredentials, saveMetaToken, disconnect, saveAgencySettings, sendTestEmail } from "../actions";

export default async function SettingsPage({ searchParams }: { searchParams: SP }) {
  const user = await requireUser();
  const [google, meta, s] = await Promise.all([getIntegration("google"), getIntegration("meta"), getSettings()]);
  const googleOn = Boolean(google?.refreshToken);
  const metaOn = Boolean(meta?.accessToken || process.env.META_ACCESS_TOKEN);
  const [config, ai, email] = await Promise.all([getGoogleConfig(), getAiConfig(), getEmailConfig()]);
  const sp = await searchParams;
  const force = Boolean(sp.refresh);
  const [assets, metaDiscovery] = await Promise.all([googleAssets(force), metaAssets(force)]);
  const { adAccounts, pages } = metaDiscovery;


  return (
    <div className="max-w-5xl">
      <PageHeader title="Settings" description="Connect your agency accounts once — every client uses them." />
      <p className="mb-5 text-xs text-slate-500">Account lists refresh every 5 minutes. Use Refresh accounts to check new access immediately.</p>
      <Flash sp={sp} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Google (Search Console, GA4, Google Ads)" actions={googleOn ? <Badge tone="green">Connected</Badge> : <Badge tone="amber">Not connected</Badge>}>
          <div className="space-y-4 text-sm">
            <p className="text-gray-600">Connect one agency Google account, then choose its properties and ad accounts for each client.</p>
            <form action={saveGoogleCredentials} className="space-y-3">
              <Field label="Agency Google email">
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
            <div className="rounded-lg bg-gray-50 p-3 text-xs text-gray-600">
              <p className="font-medium text-gray-800">One-time Google Cloud setup</p>
              <ol className="mt-2 list-decimal space-y-2 pl-4">
                <li>Enable Search Console API, Google Analytics Data API, Google Analytics Admin API and Google Ads API in your Google Cloud project.</li>
                <li>Create a Web application OAuth client. Add this exact authorised redirect URI: <code className="mt-1 block break-all">{googleRedirectUri()}</code></li>
                <li>If the OAuth app is in Testing, add {config.accountEmail} as a test user. Google testing authorisations may expire after seven days; use production publishing for ongoing syncs.</li>
                <li>For Google Ads, open Google Ads API Overview in this same Cloud project. Real accounts need Explorer, Basic or Standard access. If it shows Test, expand Upgrade access level and apply for Explorer. A developer token is no longer needed.</li>
                <li>Save the credentials above, connect Google below and grant the requested permissions.</li>
              </ol>
              <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer" className="link mt-3 inline-block">Open Google Cloud credentials</a>
            </div>
            {googleOn && <p>Signed in as <strong>{google?.accountLabel ?? "Google account"}</strong>.</p>}
            {config.clientId && config.clientSecret ? (
              <div className="flex flex-wrap gap-2">
                <a href="/api/google/connect" className="btn-primary">{googleOn ? "Reconnect Google" : `Connect ${config.accountEmail || "Google"}`}</a>
                {googleOn && <a href="/settings?refresh=1" className="btn">Refresh accounts</a>}
                {googleOn && <form action={disconnect}>
                  <input type="hidden" name="provider" value="google" />
                  <SubmitButton className="btn">Disconnect</SubmitButton>
                </form>}
              </div>
            ) : <p className="text-amber-700">Save your OAuth client ID and secret to enable Google sign-in.</p>}
          </div>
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

        <Card title="AI" actions={aiReady(ai) ? <Badge tone="green">Configured</Badge> : <Badge tone="amber">Off</Badge>}>
          <p className="mb-4 text-sm text-gray-600">Use an OpenAI-compatible provider for report summaries, posts, SEO briefs and ad copy.</p>
          <form action={saveAiSettings} className="space-y-3">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="aiEnabled" defaultChecked={ai.enabled} /> Enable AI</label>
            <div><label htmlFor="ai-api-key" className="label">API key</label>
              <PasswordInput id="ai-api-key" name="aiApiKey" autoComplete="new-password" placeholder={ai.apiKey ? "API key saved — leave blank to keep" : "Paste your API key"} />
            </div>
            <Field label="API base URL" hint="OpenRouter: https://openrouter.ai/api/v1 · OpenAI: https://api.openai.com/v1">
              <input name="aiBaseUrl" type="url" required defaultValue={ai.baseUrl} className="input" />
            </Field>
            <Field label="Model" hint="Enter the exact model name from your provider.">
              <input name="aiModel" required defaultValue={ai.model} className="input" />
            </Field>
            <SubmitButton className="btn-primary" pendingText="Saving…">Save AI settings</SubmitButton>
          </form>
          {aiReady(ai) && <form action={testAiConnection} className="mt-3">
            <SubmitButton className="btn" pendingText="Testing…">Test AI connection</SubmitButton>
            <p className="mt-1 text-xs text-gray-500">Uses the saved settings and makes a small request to your provider.</p>
          </form>}
          <p className="mt-3 text-xs text-gray-500">Your API key is encrypted. Leave it blank to keep the saved key. Turn off Enable AI to pause AI generation.</p>
        </Card>

        <Card title="Email delivery" actions={emailReady(email) ? <Badge tone="green">Configured</Badge> : <Badge tone="amber">Off</Badge>}>
          <p className="mb-4 text-sm text-gray-600">Set the email account used for client reports and your alert digest.</p>
          <form action={saveEmailSettings} className="space-y-3">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="emailEnabled" defaultChecked={email.enabled} /> Enable email delivery</label>
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2"><Field label="SMTP host"><input name="smtpHost" defaultValue={email.host} placeholder="smtp.gmail.com" className="input" /></Field></div>
              <Field label="Port"><input name="smtpPort" type="number" min={1} max={65535} required defaultValue={email.port} className="input" /></Field>
            </div>
            <Field label="SMTP username"><input name="smtpUser" defaultValue={email.user} placeholder="you@youragency.com" autoComplete="off" className="input" /></Field>
            <div><label htmlFor="smtp-password" className="label">SMTP password / app password</label>
              <PasswordInput id="smtp-password" name="smtpPassword" autoComplete="new-password" placeholder={email.password ? "Password saved — leave blank to keep" : "Paste SMTP password or app password"} />
            </div>
            <Field label="From name and email" hint="Example: Your Agency <reports@youragency.com>">
              <input name="smtpFrom" defaultValue={email.from} className="input" />
            </Field>
            <p className="text-xs text-gray-500">Use port 465 for SSL or 587 for STARTTLS. For Gmail, use smtp.gmail.com, port 587 and an app password.</p>
            <SubmitButton className="btn-primary" pendingText="Saving…">Save email settings</SubmitButton>
          </form>
          {emailReady(email) && <div className="mt-3 space-y-3">
            <form action={testEmailConnection}><SubmitButton className="btn" pendingText="Testing…">Test SMTP connection</SubmitButton></form>
            <form action={sendTestEmail} className="flex flex-wrap items-end gap-2">
              <Field label="Test email recipient"><input name="to" type="email" required defaultValue={user.email} className="input" /></Field>
              <SubmitButton className="btn" pendingText="Sending…">Send test email</SubmitButton>
            </form>
          </div>}
          <p className="mt-3 text-xs text-gray-500">Your password is encrypted. Leave it blank to keep it. Tests use saved settings.</p>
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
      )}
    </div>
  );
}
