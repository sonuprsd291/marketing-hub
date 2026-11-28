import type { SiteConnection } from "@/lib/db";
import { publicView } from "@/lib/site-connections";
import { prettyDate } from "@/lib/dates";
import { saveSiteConnection, removeSiteConnection } from "@/app/(app)/actions";
import { Card, Badge, Field } from "./ui";
import { websiteTypeLabel } from "@/lib/website-type";
import { SubmitButton } from "./client-widgets";
import { PasswordInput } from "./password-input";

export function SiteConnections({ clientId, connections, websiteType }: { clientId: string; connections: SiteConnection[]; websiteType?: string | null }) {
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
          <Field label="Client secret or shpat_ access token" hint={shopify ? "Leave blank to keep the saved one" : "Scopes needed: read_orders, read_content, write_content; for SEO fixes also write_products and write_online_store_navigation"}>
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
      </Card>}

      {showWp && <Card title="WordPress / WooCommerce" actions={<Status c={wp} />}>
        <form action={saveSiteConnection} className="grid gap-4 md:grid-cols-2">
          <input type="hidden" name="clientId" value={clientId} />
          <input type="hidden" name="provider" value="wordpress" />
          <Field label="Site URL">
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
      </Card>}
    </div>
  );
}

function Status({ c }: { c: ReturnType<typeof publicView> | null }) {
  if (!c) return <Badge>Not connected</Badge>;
  return c.status === "ok" ? <Badge tone="green">Connected</Badge> : <Badge tone="red">Error</Badge>;
}

function RemoveButton() {
  return (
    <SubmitButton className="btn" formAction={removeSiteConnection} confirm="Remove this connection? Synced order history is kept.">
      Disconnect
    </SubmitButton>
  );
}
