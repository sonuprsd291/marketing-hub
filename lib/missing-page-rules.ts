/**
 * Does the website say so when a page doesn't exist? One made-up address is opened: a healthy site answers 404 or 410.
 * When it answers "OK" or sends the visitor to the homepage, broken pages can't be told from working ones.
 * Pure (no server imports) so scripts/test-seo-checks.mjs can import it.
 */
export type ProbeResult = "ok" | "soft" | "home" | "redirect" | "unknown";
export type Probe = { at: string; url: string; status: number; finalUrl: string; result: ProbeResult };

const host = (u: string) => { try { return new URL(u).host.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };
const pathOf = (u: string) => { try { return new URL(u).pathname.replace(/\/+$/, "") || "/"; } catch { return ""; } };
const HOME = /^\/(index\.(html?|php|aspx?)|home)?$/i;
/** The site's front page, also when it is written as /index.html or /home. */
export const isHomepage = (u: string) => HOME.test(pathOf(u));
/** A page's address that ends on the homepage of the same site: the page is probably gone. */
export const sentHome = (url: string, finalUrl: string) => host(url) === host(finalUrl) && !isHomepage(url) && isHomepage(finalUrl);

export function probeResult(url: string, r: { status: number; finalUrl: string; hops: unknown[]; error?: string }): ProbeResult {
  if (r.status === 404 || r.status === 410) return "ok";
  if (r.error || r.status < 200 || r.status >= 300) return "unknown";
  if (!r.hops.length || pathOf(url) === pathOf(r.finalUrl)) return "soft";
  return sentHome(url, r.finalUrl) ? "home" : "redirect";
}
export const probeUnreliable = (p: Pick<Probe, "result"> | null | undefined) => !!p && (p.result === "soft" || p.result === "home" || p.result === "redirect");
/** What the test showed, in plain words. */
export function probeText(p: Probe | null | undefined): string {
  if (!p) return "Not tested yet whether this site answers 404 for a missing page.";
  const day = p.at.slice(0, 10);
  if (p.result === "ok") return `The site answers ${p.status} for a page that doesn't exist, as it should (tested ${day}).`;
  if (p.result === "unknown") return `The test with a made-up address got no clear answer${p.status ? ` (HTTP ${p.status})` : ""} (${day}), so broken pages may be missed.`;
  const how = p.result === "home" ? "sends visitors to the homepage" : p.result === "redirect" ? "sends visitors to another page" : `answers "OK" (HTTP ${p.status})`;
  return `Broken-page results are unreliable on this site: for an address that doesn't exist it ${how} instead of answering 404 (tested ${day}). Pages that are gone can look as if they work. Ask the developer to return a real 404.`;
}
/** One alert when missing pages are hidden. */
export const probeAlert = (p: Probe | null | undefined): { type: "missing_pages_hidden"; severity: "info"; message: string } | null => (probeUnreliable(p) ? { type: "missing_pages_hidden", severity: "info", message: probeText(p) } : null);
