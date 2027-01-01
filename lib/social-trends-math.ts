/** Pure helpers for social trend signals (testable without network). */

export type Day = { date: string; name: string };

/** Reads all-day events from an iCalendar file (Google's public holiday calendars). */
export function parseIcs(ics: string): Day[] {
  const out: Day[] = [];
  for (const block of ics.replace(/\r\n[ \t]/g, "").split("BEGIN:VEVENT").slice(1)) {
    const d = block.match(/DTSTART(?:;VALUE=DATE)?:(\d{4})(\d{2})(\d{2})/), s = block.match(/SUMMARY[^:]*:(.+)/);
    if (d && s) out.push({ date: `${d[1]}-${d[2]}-${d[3]}`, name: s[1].trim().replace(/\\,/g, ",").replace(/\;/g, ";") });
  }
  return out;
}

const FIXED: [string, string][] = [["01-01", "New Year’s Day"], ["01-26", "Republic Day"], ["02-14", "Valentine’s Day"], ["03-08", "International Women’s Day"], ["03-22", "World Water Day"], ["04-07", "World Health Day"], ["04-22", "Earth Day"], ["05-01", "Labour Day"], ["06-05", "World Environment Day"], ["06-21", "International Yoga Day"], ["07-01", "National Doctors’ Day"], ["08-15", "Independence Day"], ["09-05", "Teachers’ Day"], ["10-02", "Gandhi Jayanti"], ["10-16", "World Food Day"], ["11-14", "Children’s Day"], ["12-25", "Christmas"], ["12-31", "New Year’s Eve"]];
/** nth weekday (0 = Sunday) of a month, as YYYY-MM-DD. */
const nthWeekday = (y: number, m: number, wd: number, n: number) => { const d = new Date(Date.UTC(y, m - 1, 1)); d.setUTCDate(1 + ((wd - d.getUTCDay() + 7) % 7) + 7 * (n - 1)); return d.toISOString().slice(0, 10); };

/** Calendar days and fixed awareness days from today to `days` ahead, sorted, without duplicates. */
export function upcomingDays(calendar: Day[], now: Date, days: number): Day[] {
  const start = now.toISOString().slice(0, 10), end = new Date(now.getTime() + days * 86400000).toISOString().slice(0, 10);
  const y = now.getUTCFullYear(), all = [...calendar];
  for (const yr of [y, y + 1]) {
    for (const [md, name] of FIXED) all.push({ date: `${yr}-${md}`, name });
    all.push({ date: nthWeekday(yr, 5, 0, 2), name: "Mother’s Day" }, { date: nthWeekday(yr, 6, 0, 3), name: "Father’s Day" }, { date: nthWeekday(yr, 8, 0, 1), name: "Friendship Day" });
  }
  const seen = new Set<string>();
  return all.filter((d) => d.date >= start && d.date <= end).sort((a, b) => a.date.localeCompare(b.date)).filter((d) => { const k = `${d.date}|${d.name.toLowerCase().replace(/[^a-z]/g, "")}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

type Q = { query: string; clicks: number; prevClicks: number; prevPosition?: number | null; impressions: number };
/** Searches that grew (≥ 5 clicks and at least 1.5× before) and question searches (how/what/why…). Nothing is rising when Google has nothing for the period before. */
export function risingQueries(rows: Q[]) {
  const before = rows.some((r) => r.prevClicks > 0 || r.prevPosition);
  const rising = !before ? [] : rows.filter((r) => r.clicks >= 5 && r.clicks >= 1.5 * Math.max(1, r.prevClicks)).sort((a, b) => (b.clicks - b.prevClicks) - (a.clicks - a.prevClicks)).slice(0, 8);
  const questions = rows.filter((r) => /^(how|what|why|which|when|where|is|are|can|does|do|should|best)\b/i.test(r.query)).sort((a, b) => b.impressions - a.impressions).slice(0, 8);
  return { rising, questions };
}

/** Titles and sources from an RSS feed (Google News). */
export function parseRss(xml: string) {
  const strip = (s: string) => s.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => {
    const title = strip(m[1].match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? ""), source = strip(m[1].match(/<source[^>]*>([\s\S]*?)<\/source>/)?.[1] ?? "");
    return { title: source && title.endsWith(` - ${source}`) ? title.slice(0, -source.length - 3) : title, source };
  }).filter((x) => x.title);
}
