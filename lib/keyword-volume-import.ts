import { normKeyword } from "./rank-math";
import type { Volume } from "./keyword-data-math";

/** Limits for one uploaded volume file. */
export const VOLUME_IMPORT = { maxBytes: 8 * 1024 * 1024, maxRows: 20000 };

export type VolumeImport = { rows: Volume[]; format: string; ranged: number; skipped: number; error?: string };

/** Keyword Planner saves UTF-16 with tabs; Semrush, Ahrefs and spreadsheets save UTF-8 with commas. */
export function decodeFile(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  // UTF-16 without a byte-order mark: every other byte is zero in plain text.
  let zeros = 0;
  const n = Math.min(bytes.length, 400);
  for (let i = 1; i < n; i += 2) if (bytes[i] === 0) zeros++;
  if (n > 20 && zeros > n / 4) return new TextDecoder("utf-16le").decode(bytes);
  return new TextDecoder("utf-8").decode(bytes).replace(/^﻿/, "");
}

/** One line of a CSV or TSV file, with "quoted, values" and "" escapes. */
export function splitRow(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = "", quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"' && !cur.trim()) { quoted = true; cur = ""; }
    else if (ch === sep) { out.push(cur.trim()); cur = ""; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

const SCALE: Record<string, number> = { k: 1e3, m: 1e6, b: 1e9, l: 1e5, cr: 1e7 };
/** "1,200", "1.2K", "₹45.50" → number. Null when empty or not a number. */
export function parseAmount(raw: string): number | null {
  const s = raw.toLowerCase().replace(/[,\s]/g, "").replace(/^[^\d.-]+/, "");
  const m = s.match(/^(-?\d+(?:\.\d+)?)(k|m|b|l|cr)?$/);
  if (!m) return null;
  const v = Number(m[1]) * (m[2] ? SCALE[m[2]] : 1);
  return Number.isFinite(v) ? v : null;
}
const twoFigures = (v: number) => { if (v < 100) return Math.round(v); const p = 10 ** (Math.floor(Math.log10(v)) - 1); return Math.round(v / p) * p; };
/**
 * Monthly searches. Keyword Planner shows ranges ("1K – 10K") when the Ads account has little spend:
 * the middle of the range on a log scale is used (1K – 10K → 3,200), and `ranged` says so.
 */
export function parseSearches(raw: string): { searches: number | null; ranged: boolean } {
  const s = raw.trim();
  if (!s || /^[-–—]$/.test(s)) return { searches: null, ranged: false };
  const range = s.split(/\s*[–—-]\s*|\s+to\s+/i).filter(Boolean);
  if (range.length === 2) {
    const lo = parseAmount(range[0]), hi = parseAmount(range[1]);
    if (lo !== null && hi !== null && hi >= lo) return { searches: lo <= 0 ? Math.round(hi / 2) : twoFigures(Math.sqrt(lo * hi)), ranged: true };
  }
  const lt = s.match(/^<\s*(.+)$/);
  if (lt) { const v = parseAmount(lt[1]); return { searches: v === null ? null : Math.round(v / 2), ranged: true }; }
  const v = parseAmount(s);
  return { searches: v === null || v < 0 ? null : Math.round(v), ranged: false };
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const KEYWORD = /^(keyword|keywords|search term|search terms|query|queries|search query|top queries)$/;
const VOLUME = /^(avg\.? monthly searches|average monthly searches|monthly searches|search volume|volume|monthly volume|avg\.? search volume|global volume|searches)$/;

/** Keyword Planner, Semrush, Ahrefs or any CSV with a keyword column and a volume column → one row per keyword. */
export function parseVolumeFile(text: string): VolumeImport {
  const lines = text.split(/\r?\n/);
  const firstLines = lines.slice(0, 30);
  const sep = firstLines.join("\n").split("\t").length > firstLines.join("\n").split(",").length / 2 ? "\t" : ",";
  let headerAt = -1, head: string[] = [];
  for (let i = 0; i < firstLines.length; i++) {
    const cells = splitRow(firstLines[i], sep).map((x) => x.toLowerCase().replace(/\s+/g, " ").trim());
    if (cells.some((c) => KEYWORD.test(c)) && cells.some((c) => VOLUME.test(c))) { headerAt = i; head = cells; break; }
  }
  if (headerAt < 0) return { rows: [], format: "unknown", ranged: 0, skipped: 0, error: "No “Keyword” and “Avg. monthly searches” (or “Volume”) columns found. Export from Keyword Planner → Download keyword ideas, or a Semrush/Ahrefs keyword list." };
  const col = (re: RegExp) => head.findIndex((c) => re.test(c));
  const kw = col(KEYWORD), vol = col(VOLUME);
  const comp = col(/^(competition|competitive density|com\.?)$/), compIdx = col(/^competition \(indexed value\)$/);
  const low = col(/^top of page bid \(low range\)/), high = col(/^top of page bid \(high range\)/), cpc = col(/^cpc( \(\w+\))?$/);
  const months = head.flatMap((c, i) => { const m = c.match(/^searches: ([a-z]{3})\w* (\d{4})$/); return m && MONTHS.includes(m[1]) ? [{ i, k: Number(m[2]) * 12 + MONTHS.indexOf(m[1]) }] : []; }).sort((a, b) => a.k - b.k).slice(-12);
  const format = head.includes("avg. monthly searches") ? "Google Keyword Planner" : head.some((c) => c === "competitive density" || c === "keyword difficulty" || c === "kd") ? "Semrush / Ahrefs" : "CSV";
  const by = new Map<string, Volume>();
  let ranged = 0, skipped = 0;
  for (const line of lines.slice(headerAt + 1)) {
    if (!line.trim()) continue;
    const cells = splitRow(line, sep);
    const keyword = normKeyword(cells[kw] ?? "");
    const s = parseSearches(cells[vol] ?? "");
    if (!keyword || keyword.length > 120 || s.searches === null) { skipped++; continue; }
    if (by.has(keyword)) continue;
    if (by.size >= VOLUME_IMPORT.maxRows) { skipped++; continue; }
    if (s.ranged) ranged++;
    const rawComp = comp >= 0 ? (cells[comp] ?? "").trim().toLowerCase() : "";
    let competition: Volume["competition"] = rawComp === "low" || rawComp === "medium" || rawComp === "high" ? rawComp : null;
    let competitionIndex = compIdx >= 0 ? parseAmount(cells[compIdx] ?? "") : null;
    // Semrush "Competitive Density" is 0–1.
    const density = !competition && rawComp ? parseAmount(rawComp) : null;
    if (density !== null && density >= 0 && density <= 1) competitionIndex = Math.round(density * 100);
    if (competitionIndex !== null) competitionIndex = Math.max(0, Math.min(100, Math.round(competitionIndex)));
    if (!competition && competitionIndex !== null) competition = competitionIndex < 34 ? "low" : competitionIndex < 67 ? "medium" : "high";
    const one = cpc >= 0 ? parseAmount(cells[cpc] ?? "") : null;
    const lowBid = low >= 0 ? parseAmount(cells[low] ?? "") : one, highBid = high >= 0 ? parseAmount(cells[high] ?? "") : one;
    const trend = months.map((m) => parseSearches(cells[m.i] ?? "").searches ?? 0);
    by.set(keyword, { keyword, searches: s.searches, competition, competitionIndex, lowBid, highBid, trend: trend.some((x) => x > 0) ? trend : [] });
  }
  return { rows: [...by.values()], format, ranged, skipped };
}

/**
 * How often the site showed for a search: impressions per month ÷ monthly searches, capped at 100%.
 * Rough (Google's volumes are rounded averages), but low share on a big search = room to grow.
 */
export function shareSeen(impressions: number, days: number, searches: number | null | undefined): number | null {
  if (!searches || searches <= 0 || days <= 0) return null;
  return Math.min(100, Math.round(((impressions * 30.4) / days / searches) * 100));
}

export const VOLUME_SOURCES: Record<string, string> = { google_ads: "Google Ads", dataforseo: "DataForSEO", upload: "Uploaded file", keyword_research: "Keyword research" };
