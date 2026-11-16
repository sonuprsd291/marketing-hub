import { cache } from "react";
import { eq } from "drizzle-orm";
import { db, settings, integrations } from "./db";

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

export async function getIntegration(provider: "google" | "meta") {
  return db.query.integrations.findFirst({ where: eq(integrations.provider, provider) });
}

export async function saveIntegration(
  provider: "google" | "meta",
  values: Partial<typeof integrations.$inferInsert>,
) {
  await db
    .insert(integrations)
    .values({ provider, ...values, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: integrations.provider,
      set: { ...values, updatedAt: new Date() },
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
