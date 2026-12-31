import type { SiteConnection } from "@/lib/db";
import { publicView } from "@/lib/site-connections";
import { prettyDate } from "@/lib/dates";
import { saveSiteConnection, removeSiteConnection, checkShopifyScopes } from "@/app/(app)/actions";
import { Card, Badge, Field } from "./ui";
import { ALL_SERVICES, type ServiceId } from "@/lib/client-services";
import { SHOPIFY_SCOPES, neededScopes, hasScope } from "@/lib/shopify-scopes";
import { websiteTypeLabel } from "@/lib/website-type";
import { keyAge, keyAgeText, KEY_ROTATE_DAYS } from "@/lib/site-health-rules";
import { SubmitButton } from "./client-widgets";
import { PasswordInput } from "./password-input";

export function SiteConnections({ clientId, connections, websiteType, services = ALL_SERVICES }: { clientId: string; connections: SiteConnection[]; websiteType?: string | null; services?: ServiceId[] }) {
  const find = (p: string) => {
    const c = connections.find((x) => x.provider === p);
    return c ? publicView(c) : null;
  };
  const shopify = find("shopify");
  const wp = find("wordpress");
  // Only the connection that matches the website type (plus anything already connected, so it can be removed).
  const isWp = websiteType === "wordpress" || websiteType === "woocommerce" || websiteType === "hybrid";
  const showShopify = !websiteType || websiteType === "shopify" || Boolean(shopify);
  const showWp = !websiteType || isWp || Boolean(wp);

  return (
    <div id="site-connections" className="scroll-mt-24 space-y-6">
      <div className="border-b border-slate-200 pb-3"><h2 className="text-lg font-semibold">Website & store</h2>
      <p className="mt-0.5 text-sm text-gray-500">
        Sync store orders and revenue, and send content to the site as drafts. Credentials are tested before saving and stored encrypted.
      </p></div>

      {websiteType ? <p className="text-xs text-gray-500">Showing what fits a <strong>{websiteTypeLabel(websiteType)}</strong> website. Change “Website type” under <a href="#business" className="text-blue-700 hover:underline">Business</a> to see other options.</p> : <p className="text-xs text-gray-500">Set “Website type” under <a href="#business" className="text-blue-700 hover:underline">Business</a> to see only the connection this site needs.</p>}
      {!showShopify && !showWp && <Card><p className="text-sm text-gray-600">A custom-built website has no store or CMS connection. Approved SEO fixes reach it through a GitHub pull request; set that up under <a href="#onpage-routes" className="text-blue-700 hover:underline">SEO publishing</a>.</p></Card>}

      {showShopify && <Card title="Shopify" actions={<Status c={shopify} />}>
        <form action={saveSiteConnection} className="grid gap-4 md:grid-cols-2">
          <input type="hidden" name="clientId" value={clientId} />
          <input type="hidden" name="provider" value="shopify" />
          <Field label="Store address" hint="The myshopify.com domain, e.g. brand.myshopify.com">
            <input name="siteUrl" required defaultValue={shopify?.siteUrl ?? ""} className="input" placeholder="brand.myshopify.com" />
          </Field>
          <Field label="Client ID (Dev Dashboard app)" hint="Leave blank if you're pasting an existing shpat_ Admin API token">
            <input name="username" defaultValue={shopify?.username ?? ""} className="input" autoComplete="off" />
          </Field>
          <Field label="Client secret or shpat_ access token" hint={shopify ? "Leave blank to keep the saved one" : "Needs the Admin API scopes listed after connecting; the app checks them for you"}>
            <PasswordInput name="secret" autoComplete="new-password" className="input" />
          </Field>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" name="syncOrders" defaultChecked={shopify?.syncOrders ?? true} className="size-4 rounded border-gray-300" />
            Sync orders & revenue daily
          </label>
          <div className="flex gap-2 md:col-span-2">
            <SubmitButton className="btn-primary" pendingText="Testing…">{shopify ? "Save & re-test" : "Connect Shopify"}</SubmitButton>
            {shopify && <RemoveButton />}
          </div>
        </form>
        {shopify && (
          <p className="mt-3 text-xs text-gray-500">
            {shopify.data.name} · {shopify.data.currency} · {shopify.data.timezone} · blogs: {shopify.data.blogs?.map((b) => b.title).join(", ") || "none"} · last order sync {prettyDate(shopify.data.lastSync)}
          </p>
        )}
        {shopify?.lastError && <p className="mt-2 rounded bg-red-50 px-2 py-1 text-xs text-red-700">{shopify.lastError}</p>}
        {shopify && <KeyHealth c={shopify} provider="shopify" />}
        {shopify && <ShopifyScopes clientId={clientId} granted={shopify.data.scopes ?? null} checkedAt={shopify.data.scopesCheckedAt} services={services} syncOrders={shopify.syncOrders} />}
      </Card>}

      {showWp && <Card title="WordPress / WooCommerce" actions={<Status c={wp} />}>
        <form action={saveSiteConnection} className="grid gap-4 md:grid-cols-2">
          <input type="hidden" name="clientId" value={clientId} />
          <input type="hidden" name="provider" value="wordpress" />
          <Field label="Site URL" hint="The home page address, starting with https://.">
            <input name="siteUrl" required defaultValue={wp?.siteUrl ?? ""} className="input" placeholder="https://brand.com" />
          </Field>
          <Field label="WordPress username" hint="An Editor or Administrator (Shop Manager for WooCommerce orders)">
            <input name="username" required defaultValue={wp?.username ?? ""} className="input" autoComplete="off" />
          </Field>
          <Field label="Application password" hint={wp ? "Leave blank to keep the saved one" : "WP Admin → Users → Profile → Application Passwords"}>
            <PasswordInput name="secret" autoComplete="new-password" className="input" />
          </Field>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" name="syncOrders" defaultChecked={wp?.syncOrders ?? true} className="size-4 rounded border-gray-300" />
            Sync WooCommerce orders daily (if installed)
          </label>
          <div className="flex gap-2 md:col-span-2">
            <SubmitButton className="btn-primary" pendingText="Testing…">{wp ? "Save & re-test" : "Connect WordPress"}</SubmitButton>
            {wp && <RemoveButton />}
          </div>
        </form>
        {wp && (
          <p className="mt-3 text-xs text-gray-500">
            Signed in as {wp.data.name} · WooCommerce {wp.data.woocommerce ? "detected" : "not detected"} · last order sync {prettyDate(wp.data.lastSync)}
          </p>
        )}
        {wp?.lastError && <p className="mt-2 rounded bg-red-50 px-2 py-1 text-xs text-red-700">{wp.lastError}</p>}
        {wp && <KeyHealth c={wp} provider="wordpress" />}
      </Card>}
    </div>
  );
}

function Status({ c }: { c: ReturnType<typeof publicView> | null }) {
  if (!c) return <Badge>Not connected</Badge>;
  return c.status === "ok" ? <Badge tone="green">Connected</Badge> : <Badge tone="red">Error</Badge>;
}

/** Key age, last daily check and how the key is stored. Never shows the key. */
function KeyHealth({ c, provider }: { c: ReturnType<typeof publicView>; provider: "wordpress" | "shopify" }) {
  const age = keyAge(c.data);
  const how = provider === "wordpress" ? "create a new Application Password, save it here (it is tested first), then revoke the old one in WordPress" : "create a new token, save it here (it is tested first), then revoke the old one in Shopify";
  return (
    <div className={`mt-3 rounded-lg border p-3 text-xs ${age.due ? "border-amber-300 bg-amber-50/60" : "border-gray-200"}`}>
      <p><span className="font-semibold">Key age:</span> {keyAgeText(age, (iso) => prettyDate(iso.slice(0, 10)))}</p>
      <p className="mt-1 text-gray-600"><span className="font-semibold text-gray-800">Daily check:</span> {c.data.healthCheckedAt ? `${prettyDate(c.data.healthCheckedAt)} · ${c.status === "ok" ? "signed in fine" : "sign-in failed (error above)"}` : "not run yet (runs with the daily sync)"}{c.encryption === "legacy" ? " · stored with the older shared key until the re-seal runs" : ""}</p>
      <p className="mt-1 text-gray-600">{age.due ? <strong className="text-amber-800">Over {KEY_ROTATE_DAYS} days old. </strong> : null}Replace it every {KEY_ROTATE_DAYS} days, when someone with access leaves, or after a hack: {how}.</p>
    </div>
  );
}

function RemoveButton() {
  return (
    <SubmitButton className="btn" formAction={removeSiteConnection} confirm="Remove this connection? Synced order history is kept.">
      Disconnect
    </SubmitButton>
  );
}

/** Shopify card: which Admin API permissions the token has, for what this client needs. */
function ShopifyScopes({ clientId, granted, checkedAt, services, syncOrders }: { clientId: string; granted: string[] | null; checkedAt?: string; services: ServiceId[]; syncOrders: boolean }) {
  const needed = neededScopes(services, syncOrders), missing = granted ? needed.filter((s) => !hasScope(granted, s.scope)) : [];
  return (
    <div className={`mt-4 rounded-lg border p-3 ${!granted ? "border-gray-200" : missing.length ? "border-amber-300 bg-amber-50/50" : "border-emerald-200 bg-emerald-50/40"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">Permissions (Admin API scopes)</p>
        <form action={checkShopifyScopes}><input type="hidden" name="clientId" value={clientId} /><SubmitButton permission="manage_clients" className="btn btn-sm" pendingText="Checking…">Check permissions</SubmitButton></form>
      </div>
      {!granted ? <p className="mt-2 text-xs text-gray-600">Not checked yet. Click Check permissions.</p> : <>
        <ul className="mt-2 space-y-1 text-xs">
          {SHOPIFY_SCOPES.map((s) => {
            const need = needed.some((n) => n.scope === s.scope), ok = hasScope(granted, s.scope);
            return <li key={s.scope} className="flex items-start gap-2"><span className={ok ? "text-emerald-600" : need ? "text-red-600" : "text-gray-400"}>{ok ? "✓" : need ? "✗" : "–"}</span><span><code className="text-[11px]">{s.scope}</code> <span className="text-gray-500">· {s.use}{!need && !ok ? " (not needed for this client)" : ""}</span></span></li>;
          })}
        </ul>
        {missing.length > 0 ? <p className="mt-2 text-xs text-amber-900"><strong>Missing {missing.map((m) => m.scope).join(", ")}.</strong> In Shopify: Settings → Apps and sales channels → Develop apps → your app → Configuration → Admin API scopes. Tick them, save, reinstall the app (Dev Dashboard apps: release a new version), then click Check permissions. Until then, these changes become manual tasks.</p> : <p className="mt-2 text-xs text-emerald-800">Everything this client needs is allowed.</p>}
        {checkedAt && <p className="mt-1 text-[10px] text-gray-400">Re-checked daily, or click Check permissions. Last checked {new Date(checkedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}</p>}
      </>}
    </div>
  );
}
