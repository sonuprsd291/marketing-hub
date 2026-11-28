import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { eq } from "drizzle-orm";
import { zipStore } from "./zip";
import { db, settings } from "./db";
import { seal, open } from "./secret-box";

/**
 * Update signing. Every plugin update is signed with an Ed25519 key that only this server holds (stored encrypted
 * with AUTH_SECRET). The matching public key is built into each downloaded plugin, and the plugin refuses any update
 * whose zip doesn't match a signature from that key, even if the update address or the download were tampered with.
 */
const KEY_SETTING = "wp_plugin_signing_key";
let cachedKey: KeyObject | null = null;
async function signingKey(): Promise<KeyObject> {
  if (cachedKey) return cachedKey;
  let row = await db.query.settings.findFirst({ where: eq(settings.key, KEY_SETTING) });
  if (!row?.value) {
    const { privateKey } = generateKeyPairSync("ed25519");
    const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    await db.insert(settings).values({ key: KEY_SETTING, value: seal("wp-plugin-signing", pem) }).onConflictDoNothing(); // first writer wins
    row = await db.query.settings.findFirst({ where: eq(settings.key, KEY_SETTING) });
  }
  cachedKey = createPrivateKey(open("wp-plugin-signing", String(row!.value)));
  return cachedKey;
}
/** Raw 32-byte Ed25519 public key, base64 (what the PHP plugin pins). */
async function publicKeyB64() {
  const spki = createPublicKey(await signingKey()).export({ type: "spki", format: "der" });
  return Buffer.from(spki.subarray(spki.length - 32)).toString("base64");
}
const FIXED_TIME = new Date(2020, 0, 1, 0, 0, 0); // same bytes on every download, so the signed hash matches

const DIR = path.join(process.cwd(), "wordpress-plugin", "dbs-seo-connector");
const appBase = () => (process.env.APP_URL || "").replace(/\/+$/, "");
export const updateUrl = () => (appBase() ? `${appBase()}/api/wp-plugin/update` : "");

/** Version of the DBS SEO Connector shipped with this app. */
export async function pluginVersion() {
  const src = await readFile(path.join(DIR, "dbs-seo-connector.php"), "utf8");
  return /\*\s*Version:\s*([\d.]+)/.exec(src)?.[1] ?? "0";
}

/** The plugin zip, with this app's update address built in so the site keeps itself up to date. */
export async function pluginZip() {
  const names = ["dbs-seo-connector.php", "readme.txt"];
  const u = updateUrl(), key = /^https:\/\//.test(u) ? await publicKeyB64() : "";
  const files = await Promise.all(names.map(async (n) => {
    let data = await readFile(path.join(DIR, n));
    // Only an https update address together with the signing key turns on self-updates.
    if (n.endsWith(".php") && key) data = Buffer.from(data.toString("utf8")
      .replace("define('DBS_SEO_UPDATE_URL', '');", `define('DBS_SEO_UPDATE_URL', '${u.replace(/[^A-Za-z0-9:/._-]/g, "")}');`)
      .replace("define('DBS_SEO_UPDATE_KEY', '');", `define('DBS_SEO_UPDATE_KEY', '${key}');`));
    return { name: `dbs-seo-connector/${n}`, data };
  }));
  return zipStore(files, FIXED_TIME);
}

/** What WordPress reads to offer the update. */
export async function releaseInfo() {
  const version = await pluginVersion();
  const readme = await readFile(path.join(DIR, "readme.txt"), "utf8").catch(() => "");
  const changelog = (readme.split(/==\s*Changelog\s*==/i)[1] ?? "").trim().split(/\n(?==\s)/).slice(0, 3).join("\n");
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const zip = await pluginZip(), sha256 = createHash("sha256").update(zip).digest("hex");
  const signature = sign(null, Buffer.from(`dbs-seo-connector\n${version}\n${sha256}`), await signingKey()).toString("base64");
  return {
    name: "DBS SEO Connector", slug: "dbs-seo-connector", version, sha256, signature,
    download_url: `${appBase()}/api/wp-plugin/download`, homepage: appBase(),
    requires: /Requires at least:\s*([\d.]+)/.exec(readme)?.[1] ?? "5.9", requires_php: /Requires PHP:\s*([\d.]+)/.exec(readme)?.[1] ?? "7.4", tested: /Tested up to:\s*([\d.]+)/.exec(readme)?.[1] ?? "",
    sections: { description: "Applies approved on-page SEO fixes from DBS Marketing Hub.", changelog: `<pre>${esc(changelog)}</pre>` },
  };
}
