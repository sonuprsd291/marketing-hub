import { differenceInCalendarDays, endOfMonth, format, isValid, parseISO, startOfMonth, subMonths } from "date-fns";
import { daysAgo, shift, today, type Range } from "./dates";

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
  else if (preset === "month") current = {start:format(startOfMonth(new Date()),"yyyy-MM-dd"),end:today()};
  else if (preset === "last_month") { const month=subMonths(new Date(),1); current={start:format(startOfMonth(month),"yyyy-MM-dd"),end:format(endOfMonth(month),"yyyy-MM-dd")}; }
  else { const days = [7,30,90].includes(Number(preset)) ? Number(preset) : defaultDays; key=String(days); current={start:daysAgo(days),end:daysAgo(1)}; if (!["7","30","90"].includes(preset)) warning="Choose valid dates (up to 366 days, ending today or earlier). Showing the default period."; }
  const days=differenceInCalendarDays(parseISO(current.end),parseISO(current.start))+1;
  return {current,previous:{start:shift(current.start,-days),end:shift(current.start,-1)},days,key,warning};
}
export function rangeQuery(sp: Params) { const params=new URLSearchParams(); for(const k of ["range","start","end"]) { const v=one(sp[k]); if(v) params.set(k,v); } return params; }
export function timestampBounds(range: Range) { return {start:parseISO(range.start),end:parseISO(shift(range.end,1))}; }
export function dateScopedHref(href: string, search: string) {
  if (!href.startsWith("/") || href.startsWith("//")) return href;
  const url=new URL(href,"https://hub.local");
  if (!/^\/(dashboard|seo|ads|social|content|reports|alerts|automation|clients|leads)(\/|$)/.test(url.pathname) || /^\/clients\/(new|[^/]+\/edit)$/.test(url.pathname) || /^\/reports\//.test(url.pathname)) return href;
  if (new URLSearchParams(search).get("range")==="upcoming" && url.pathname!=="/social") return href;
  if (!url.searchParams.has("range") && !url.searchParams.has("start") && !url.searchParams.has("end")) for (const [key,value] of rangeQuery(Object.fromEntries(new URLSearchParams(search)))) url.searchParams.set(key,value);
  return `${url.pathname}${url.searchParams.size?`?${url.searchParams}`:""}${url.hash}`;
}
