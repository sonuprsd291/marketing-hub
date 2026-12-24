import { readFile } from "node:fs/promises";
import path from "node:path";
import { zipStore } from "./zip";

/** The DBS Site Shield WordPress plugin shipped with this app. Unlike the SEO Connector it does not update itself. */
export const SITE_SHIELD = "dbs-site-shield";
const source = () => readFile(path.join(process.cwd(), "wordpress-plugin", "dbs-site-shield", "dbs-site-shield.php"));

export async function siteShieldVersion() {
  return /\*\s*Version:\s*([\d.]+)/.exec((await source()).toString("utf8"))?.[1] ?? "0";
}
export async function siteShieldZip() {
  return zipStore([{ name: "dbs-site-shield/dbs-site-shield.php", data: await source() }]);
}
