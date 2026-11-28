import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { zipStore } from "./zip";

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
  const u = updateUrl();
  const files = await Promise.all(names.map(async (n) => {
    let data = await readFile(path.join(DIR, n));
    if (n.endsWith(".php") && /^https:\/\//.test(u)) data = Buffer.from(data.toString("utf8").replace("define('DBS_SEO_UPDATE_URL', '');", `define('DBS_SEO_UPDATE_URL', '${u.replace(/'/g, "")}');`));
    return { name: `dbs-seo-connector/${n}`, data };
  }));
  return zipStore(files);
}

/** What WordPress reads to offer the update. */
export async function releaseInfo() {
  const version = await pluginVersion();
  const readme = await readFile(path.join(DIR, "readme.txt"), "utf8").catch(() => "");
  const changelog = (readme.split(/==\s*Changelog\s*==/i)[1] ?? "").trim().split(/\n(?==\s)/).slice(0, 3).join("\n");
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return {
    name: "DBS SEO Connector", slug: "dbs-seo-connector", version,
    download_url: `${appBase()}/api/wp-plugin/download`, homepage: appBase(),
    requires: /Requires at least:\s*([\d.]+)/.exec(readme)?.[1] ?? "5.9", requires_php: /Requires PHP:\s*([\d.]+)/.exec(readme)?.[1] ?? "7.4", tested: /Tested up to:\s*([\d.]+)/.exec(readme)?.[1] ?? "",
    sections: { description: "Applies approved on-page SEO fixes from DBS Marketing Hub.", changelog: `<pre>${esc(changelog)}</pre>` },
  };
}
