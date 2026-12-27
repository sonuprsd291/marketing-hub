import { differenceInCalendarDays, endOfMonth, format, isValid, parseISO, startOfMonth, subMonths, subYears } from "date-fns";
import { daysAgo, shift, today, todayDate, type Range } from "./dates";

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => Array.isArray(v) ? v[0] : v;
export const DATE_PRESETS = [{value:"7",label:"Last 7 days"},{value:"30",label:"Last 30 days"},{value:"90",label:"Last 90 days"},{value:"month",label:"This month"},{value:"last_month",label:"Last month"},{value:"custom",label:"Custom dates"}];
export function validDay(value: string | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = parseISO(value);
  return isValid(d) && format(d,"yyyy-MM-dd") === value;
}
/** Inclusive calendar dates; comparison always has the same number of days. */
/** Every page opens on the same period (last 30 days); a chosen period then follows you between pages via links. */
export const DEFAULT_DAYS = 30;
export function selectedRange(sp: Params = {}, defaultDays = DEFAULT_DAYS, allowFuture=false) {
  const preset = one(sp.range) ?? String(defaultDays);
  let current: Range;
  let warning: string | null = null;
  let key = preset;
  const start = one(sp.start), end = one(sp.end);
  if (preset === "custom" && validDay(start) && validDay(end) && start <= end && differenceInCalendarDays(parseISO(end),parseISO(start)) < 366 && (allowFuture || end <= today())) current = {start,end};
  else if (preset === "upcoming" && allowFuture) current={start:today(),end:shift(today(),6)};
  else if (preset === "month") current = {start:format(startOfMonth(todayDate()),"yyyy-MM-dd"),end:today()};
  else if (preset === "last_month") { const month=subMonths(todayDate(),1); current={start:format(startOfMonth(month),"yyyy-MM-dd"),end:format(endOfMonth(month),"yyyy-MM-dd")}; }
  else { const days = [7,30,90].includes(Number(preset)) ? Number(preset) : defaultDays; key=String(days); current={start:daysAgo(days),end:daysAgo(1)}; if (!["7","30","90"].includes(preset)) warning="Choose valid dates (up to 366 days, ending today or earlier). Showing the default period."; }
  const days=differenceInCalendarDays(parseISO(current.end),parseISO(current.start))+1;
  const {previous,compareKey,compareWarning}=comparePeriod(sp,current,days);
  return {current,previous,days,key,warning:warning??compareWarning,compareKey,compareLabel:COMPARE_PRESETS.find(c=>c.value===compareKey)!.label};
}
/** What the selected period is compared with. Default: the same number of days just before it. */
export const COMPARE_PRESETS = [{value:"previous",label:"Previous period"},{value:"year",label:"Same period last year"},{value:"custom",label:"Custom compare dates"}] as const;
export type CompareKey = (typeof COMPARE_PRESETS)[number]["value"];
/** The comparison period from ?compare= (previous | year | custom with cstart/cend). Custom dates may differ in length, end today or earlier, up to 366 days. */
export function comparePeriod(sp: Params, current: Range, days: number): {previous:Range;compareKey:CompareKey;compareWarning:string|null} {
  const mode = one(sp.compare), cstart = one(sp.cstart), cend = one(sp.cend);
  const before = {start:shift(current.start,-days),end:shift(current.start,-1)};
  if (mode === "year") return {previous:{start:format(subYears(parseISO(current.start),1),"yyyy-MM-dd"),end:format(subYears(parseISO(current.end),1),"yyyy-MM-dd")},compareKey:"year",compareWarning:null};
  if (mode === "custom") {
    if (validDay(cstart) && validDay(cend) && cstart <= cend && cend <= today() && differenceInCalendarDays(parseISO(cend),parseISO(cstart)) < 366) return {previous:{start:cstart,end:cend},compareKey:"custom",compareWarning:null};
    return {previous:before,compareKey:"previous",compareWarning:"Choose valid compare dates (up to 366 days, ending today or earlier). Comparing with the previous period."};
  }
  return {previous:before,compareKey:"previous",compareWarning:null};
}
export function rangeQuery(sp: Params) { const params=new URLSearchParams(); for(const k of ["range","start","end","compare","cstart","cend"]) { const v=one(sp[k]); if(v) params.set(k,v); } return params; }
export function timestampBounds(range: Range) { return {start:parseISO(range.start),end:parseISO(shift(range.end,1))}; }
export function dateScopedHref(href: string, search: string) {
  if (!href.startsWith("/") || href.startsWith("//")) return href;
  const url=new URL(href,"https://hub.local");
  if (!/^\/(dashboard|seo|ads|social|content|local|reports|alerts|automation|clients|results|profit)(\/|$)/.test(url.pathname) || /^\/clients\/(new|[^/]+\/edit)$/.test(url.pathname) || /^\/reports\//.test(url.pathname)) return href;
  if (new URLSearchParams(search).get("range")==="upcoming" && url.pathname!=="/social") return href;
  if (!url.searchParams.has("range") && !url.searchParams.has("start") && !url.searchParams.has("end")) for (const [key,value] of rangeQuery(Object.fromEntries(new URLSearchParams(search)))) url.searchParams.set(key,value);
  return `${url.pathname}${url.searchParams.size?`?${url.searchParams}`:""}${url.hash}`;
}

/** Chart points for the selected period with the comparison period laid over them day by day (day 1 with day 1). Extra comparison days are dropped; missing ones are null. */
export function alignComparison(cur: Record<string, number | string | null>[], prev: Record<string, number | string | null>[], keys: string[], prefix = "prev_") {
  return cur.map((p, i) => ({ ...p, ...Object.fromEntries(keys.map((k) => [`${prefix}${k}`, prev[i]?.[k] ?? null])), ...(prev[i] ? { [`${prefix}date`]: prev[i].date } : {}) }));
}
