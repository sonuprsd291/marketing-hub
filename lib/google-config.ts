import "server-only";
import { seal, open } from "./secret-box";
import { getSetting, setSetting } from "./settings";

const KEY = "google_connection_config";
export type GoogleConfig = {
  clientId: string;
  clientSecret: string;
  /** Retained only to read older saved configuration; never sent to Google. */
  developerToken: string;
  loginCustomerId: string;
  accountEmail: string;
};

/** Sealed with lib/secret-box (purpose "google-config"); older values were sealed with the same v1 scheme. */
const PURPOSE = "google-config";

export async function getGoogleConfig(): Promise<GoogleConfig> {
  const value = await getSetting(KEY);
  let saved: Partial<GoogleConfig> = {};
  if (value) saved = JSON.parse(open(PURPOSE, value));
  return {
    clientId: saved.clientId ?? process.env.GOOGLE_CLIENT_ID ?? "",
    clientSecret: saved.clientSecret ?? process.env.GOOGLE_CLIENT_SECRET ?? "",
    developerToken: saved.developerToken ?? process.env.GOOGLE_ADS_DEVELOPER_TOKEN ?? "",
    loginCustomerId: saved.loginCustomerId ?? process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID?.replace(/-/g, "") ?? "",
    accountEmail: saved.accountEmail ?? process.env.GOOGLE_ACCOUNT_EMAIL ?? "",
  };
}

export async function saveGoogleConfig(config: GoogleConfig) {
  await setSetting(KEY, seal(PURPOSE, JSON.stringify(config)));
}
