/** Pure scoring for SEO Home (no server imports). */
type Issue = { kind: string; source: string; severity: string };
const WEIGHT: Record<string, number> = { high: 12, medium: 6, low: 2 };

/**
 * 100 = nothing open. Each open issue type costs its weight (high 12, medium 6, low 2),
 * scaled from half to full weight as it spreads from 1 to 10+ pages. Never below 0.
 */
export function healthScore(issues: Issue[]) {
  const groups = new Map<string, { sev: string; n: number }>();
  for (const i of issues) { const k = `${i.source}:${i.kind}`; const g = groups.get(k); groups.set(k, { sev: g && (WEIGHT[g.sev] ?? 0) > (WEIGHT[i.severity] ?? 0) ? g.sev : i.severity, n: (g?.n ?? 0) + 1 }); }
  let cost = 0;
  for (const g of groups.values()) cost += (WEIGHT[g.sev] ?? 2) * (0.5 + 0.5 * Math.min(1, (g.n - 1) / 9));
  return { score: Math.max(0, Math.round(100 - cost)), groups: groups.size, high: [...groups.values()].filter((g) => g.sev === "high").length };
}

type Measured = { url: string; field: string; after: string; applied: Record<string, unknown> };
/** Clicks gained per 28 days across fixed pages (each page counted once, using its latest measured change). */
export function changeResults(changes: Measured[]) {
  const byPage = new Map<string, { before: number; after: number; verdict: string }>();
  for (const c of changes) {
    const o = c.applied.outcome28 as { before: { clicks: number }; after: { clicks: number }; verdict: string } | undefined;
    if (!o) continue;
    byPage.set((c.field === "redirect" ? c.after : c.url).replace(/[?#].*$/, "").replace(/\/+$/, ""), { before: o.before.clicks, after: o.after.clicks, verdict: o.verdict });
  }
  let clicks = 0, improved = 0, worse = 0;
  for (const p of byPage.values()) { clicks += p.after - p.before; if (p.verdict === "improved") improved++; if (p.verdict === "worse") worse++; }
  return { pages: byPage.size, clicks: Math.round(clicks), improved, worse };
}
