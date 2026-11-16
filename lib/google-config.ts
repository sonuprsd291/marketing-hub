import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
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

function encryptionKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("AUTH_SECRET must contain at least 32 characters to save Google credentials.");
  return createHash("sha256").update(`marketing-hub:google-config:${secret}`).digest();
}

export async function getGoogleConfig(): Promise<GoogleConfig> {
  const value = await getSetting(KEY);
  let saved: Partial<GoogleConfig> = {};
  if (value) {
    const [version, iv, tag, body] = value.split(":");
    if (version !== "v1" || !iv || !tag || !body) throw new Error("Saved Google configuration is invalid.");
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64"));
    decipher.setAuthTag(Buffer.from(tag, "base64"));
    saved = JSON.parse(Buffer.concat([decipher.update(Buffer.from(body, "base64")), decipher.final()]).toString("utf8"));
  }
  return {
    clientId: saved.clientId ?? process.env.GOOGLE_CLIENT_ID ?? "",
    clientSecret: saved.clientSecret ?? process.env.GOOGLE_CLIENT_SECRET ?? "",
    developerToken: saved.developerToken ?? process.env.GOOGLE_ADS_DEVELOPER_TOKEN ?? "",
    loginCustomerId: saved.loginCustomerId ?? process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID?.replace(/-/g, "") ?? "",
    accountEmail: saved.accountEmail ?? process.env.GOOGLE_ACCOUNT_EMAIL ?? "",
  };
}

export async function saveGoogleConfig(config: GoogleConfig) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(config), "utf8"), cipher.final()]);
  await setSetting(KEY, ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), body.toString("base64")].join(":"));
}
