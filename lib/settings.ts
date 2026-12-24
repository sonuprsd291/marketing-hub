import { cache } from "react";
import { eq } from "drizzle-orm";
import { db, settings, integrations } from "./db";
import { seal, openStored } from "./secret-box";

export const SETTING_KEYS = {
  agencyName: "agency_name",
  alertEmail: "alert_email",
  reportFooter: "report_footer",
} as const;

export const getSetting = cache(async (key: string): Promise<string | null> => {
  const row = await db.query.settings.findFirst({ where: eq(settings.key, key) });
  return row?.value ?? null;
});

export async function getSettings(): Promise<Record<string, string>> {
  const rows = await db.select().from(settings);
  return Object.fromEntries(rows.map((r) => [r.key, r.value ?? ""]));
}

export async function setSetting(key: string, value: string) {
  await db
    .insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } });
}

export async function agencyName() {
  return (await getSetting(SETTING_KEYS.agencyName)) || process.env.AGENCY_NAME || "Marketing Hub";
}

/** meta_creators = the separate Facebook login for creator search and messages (lib/creator-login.ts). */
export type AgencyProvider = "google" | "meta" | "meta_creators";

/** Agency OAuth tokens are sealed with lib/secret-box, one purpose per provider; tokens saved before that stay readable. */
export const tokenPurpose = (provider: AgencyProvider) => `oauth-token:${provider}`;

export async function getIntegration(provider: AgencyProvider) {
  const row = await db.query.integrations.findFirst({ where: eq(integrations.provider, provider) });
  if (!row) return row;
  const purpose = tokenPurpose(provider);
  return { ...row, accessToken: openStored(purpose, row.accessToken), refreshToken: openStored(purpose, row.refreshToken) };
}

export async function saveIntegration(
  provider: AgencyProvider,
  values: Partial<typeof integrations.$inferInsert>,
) {
  const purpose = tokenPurpose(provider);
  const sealed = { ...values };
  // Only the token columns are secret. null clears a token (disconnect); undefined leaves it unchanged.
  if (typeof values.accessToken === "string" && values.accessToken) sealed.accessToken = seal(purpose, values.accessToken);
  if (typeof values.refreshToken === "string" && values.refreshToken) sealed.refreshToken = seal(purpose, values.refreshToken);
  await db
    .insert(integrations)
    .values({ provider, ...sealed, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: integrations.provider,
      set: { ...sealed, updatedAt: new Date() },
    });
}

export const isConfigured = {
  ai: async () => {
    const { getAiConfig, aiReady } = await import("./service-config");
    return aiReady(await getAiConfig());
  },
  smtp: async () => {
    const { getEmailConfig, emailReady } = await import("./service-config");
    return emailReady(await getEmailConfig());
  },
};
