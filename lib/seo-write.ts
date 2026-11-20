import "server-only";
import type { Client } from "./db";
import { fetchSitemapUrls, rankLinkCandidates, tokens } from "./sitemap";
import { internalUrls, restrictLinks } from "./editorial-policy";

/** Real, relevant internal pages from the client's sitemap for the writer to link to, plus a filter that strips any other link. */
export async function internalLinkPlan(c: Client, topic: string[], selfUrl?: string, extra: string[] = []) {
  const site = c.website ?? "";
  const sitemap = site ? await fetchSitemapUrls(site, c.sitemapUrl).catch(() => [] as string[]) : [];
  const urls = internalUrls(rankLinkCandidates([...sitemap, ...extra], site, topic, 30, selfUrl), site);
  const choices = urls.map((url) => ({ url, about: tokens(decodeURIComponent(new URL(url).pathname)).join(" ") || "home" }));
  return { urls, choices, keep: (markdown: string) => restrictLinks(markdown, urls) };
}
