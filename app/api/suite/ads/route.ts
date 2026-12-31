import { suiteAds, requireSuiteAdsAccess } from "@/lib/suite-ads";

export const dynamic = "force-dynamic";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** GET ?start&end: one client's ad spend, lead counts and waiting ad changes, for the Ads app in that client's Business Suite. */
export async function GET(req: Request) {
  const a = await requireSuiteAdsAccess(req);
  if (!a) return Response.json({ error: "The ads key is not valid. Make a new one in the Hub: Client settings → Leads & listings." }, { status: 401 });
  const q = new URL(req.url).searchParams, start = q.get("start") ?? "", end = q.get("end") ?? "";
  const days = DAY.test(start) && DAY.test(end) ? (Date.parse(end) - Date.parse(start)) / 86400000 : NaN;
  if (!(days >= 0 && days <= 366)) return Response.json({ error: "start and end must be YYYY-MM-DD, up to a year apart" }, { status: 400 });
  return Response.json(await suiteAds(a.client, { start, end }, a.approve), { headers: { "Cache-Control": "no-store" } });
}
