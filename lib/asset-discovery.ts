import "server-only";
import { createHash } from "node:crypto";
import { getIntegration } from "./settings";
import { getGoogleConfig } from "./google-config";
import { discoverGoogleAssets } from "./integrations/google";
import { metaListAdAccounts, metaListPages } from "./integrations/meta";
import { memoAssets } from "./asset-memo";

// Cache account metadata only. Changed credentials immediately select a new cache key.
const fingerprint = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export async function googleAssets(force = false) {
  const [integration, config] = await Promise.all([getIntegration("google"), getGoogleConfig()]);
  if (!integration?.refreshToken) return null;
  return memoAssets(`google:${fingerprint([integration.refreshToken, config])}`, discoverGoogleAssets, force);
}
export async function metaAssets(force = false) {
  const integration = await getIntegration("meta");
  const token = integration?.accessToken || process.env.META_ACCESS_TOKEN;
  if (!token) return { adAccounts: {}, pages: {} };
  return memoAssets(`meta:${fingerprint(token)}`, async () => {
    const [a, p] = await Promise.allSettled([metaListAdAccounts(), metaListPages()]);
    const result = <T,>(r: PromiseSettledResult<T>): { data?: T; error?: string } => r.status === "fulfilled" ? { data: r.value } : { error: r.reason instanceof Error ? r.reason.message : String(r.reason) };
    return { adAccounts: result(a), pages: result(p) };
  }, force);
}
