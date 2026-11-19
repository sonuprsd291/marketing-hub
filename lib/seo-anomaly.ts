export type DailyPoint = { date: string; impressions: number; clicks: number };
export type ImpressionAnomaly = { spike: boolean; ratio: number; since: string | null; note: string | null };

const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); const m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0; };
const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);

/**
 * Detects an impressions jump that clicks did not follow (typically a Search Console reporting change,
 * not real demand). Compares the last `recent` days with the median of the earlier days.
 * CTR-based opportunities are unreliable while this is true.
 */
export function detectImpressionSpike(points: DailyPoint[], recent = 7, minBaseline = 14): ImpressionAnomaly {
  const none = { spike: false, ratio: 1, since: null, note: null };
  const p = [...points].sort((a, b) => a.date.localeCompare(b.date));
  if (p.length < recent + minBaseline) return none;
  const tail = p.slice(-recent), base = p.slice(0, -recent);
  const baseImp = median(base.map((x) => x.impressions)), tailImp = mean(tail.map((x) => x.impressions));
  if (baseImp < 50) return none;
  const ratio = tailImp / baseImp;
  const baseClicks = mean(base.map((x) => x.clicks)), tailClicks = mean(tail.map((x) => x.clicks));
  const clicksRatio = baseClicks > 0 ? tailClicks / baseClicks : 1;
  if (ratio >= 2.5 && clicksRatio < 1.6) {
    const threshold = baseImp * 2;
    const since = p.find((x, i) => i >= p.length - recent - 3 && x.impressions >= threshold)?.date ?? tail[0].date;
    return { spike: true, ratio, since, note: `Impressions are ${ratio.toFixed(1)}x the earlier baseline since ${since} while clicks are about flat (${clicksRatio.toFixed(1)}x). This usually points to a Search Console reporting change, so CTR-based findings are unreliable.` };
  }
  return { ...none, ratio };
}
