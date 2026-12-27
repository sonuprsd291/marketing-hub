/** A stand-in for Google Business Profile: five made-up locations. Anything else that isn't local is refused, so nothing leaves the machine. */
const A = "accounts/1";
export const PLACES = [
  { id: "101", title: "Test Laptop Care - Head Office", address: ["12 Main Road", "Delhi", "Delhi"], views: 30, calls: 3, rating: 4.9, count: 275 },
  { id: "102", title: "Test Laptop Care", address: ["4 Station Road", "Vadodara", "Gujarat"], views: 12, calls: 2, rating: 4.6, count: 80 },
  { id: "103", title: "Test Laptop Care", address: ["7 Ram Road", "Thane West", "Mumbai", "Maharashtra"], views: 9, calls: 1, rating: 4.4, count: 45 },
  { id: "104", title: "Test Laptop Care", address: ["22 Market Lane", "Dadar", "Mumbai", "Maharashtra"], views: 0, calls: 0, rating: 0, count: 0 },
  { id: "900", title: "Some Other Shop", address: ["1 Hill Road", "Pune", "Maharashtra"], views: 1, calls: 0, rating: 5, count: 1 },
];
/** Location ids whose calls fail, as a suspended profile's would. */
export const broken = new Set((process.env.GBP_MOCK_BROKEN ?? "").split(",").filter(Boolean));
/** What was sent to Google per location, and every write call (validateOnly ones included). Set `refuse` to make Google reject edits. */
export const edited = {}, writes = [], google = { refuse: null };
export const name = (id) => `${A}/locations/${id}`;

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const real = globalThis.fetch;

function answer(url, init) {
  const u = new URL(url), at = (id) => PLACES.find((p) => p.id === id);
  if (u.hostname === "mybusinessaccountmanagement.googleapis.com") return json({ accounts: [{ name: A }] });
  if (u.hostname === "mybusinessbusinessinformation.googleapis.com") {
    if (u.pathname.endsWith("/locations")) return json({ locations: PLACES.map((p) => ({ name: `locations/${p.id}`, title: p.title, storefrontAddress: { addressLines: p.address.slice(0, -2), locality: p.address.at(-2), administrativeArea: p.address.at(-1) }, metadata: { placeId: `P${p.id}`, mapsUri: `https://maps.example/${p.id}` } })) });
    const id = u.pathname.split("/").at(-1);
    if (init?.method === "PATCH") {
      const check = u.searchParams.get("validateOnly") === "true", body = JSON.parse(init.body);
      writes.push({ id, check, mask: u.searchParams.get("updateMask"), body });
      if (google.refuse) return json({ error: { code: 400, status: "INVALID_ARGUMENT", message: google.refuse } }, 400);
      if (!check) edited[id] = { ...edited[id], ...body };
      return json(check ? {} : body);
    }
    if (u.searchParams.get("readMask")?.includes("categories")) {
      if (broken.has(id)) return json({ error: { code: 403, status: "PERMISSION_DENIED", message: "This profile is suspended." } }, 403);
      const p = at(id);
      return json({ title: p.title, storefrontAddress: { addressLines: p.address.slice(0, -2), locality: p.address.at(-2) }, openInfo: { status: "OPEN" }, metadata: { hasVoiceOfMerchant: true, canModifyServiceList: true }, websiteUri: "https://laptopcare.example/",
        ...(id === "101" ? { phoneNumbers: { primaryPhone: "+91 98765 43210" }, categories: { primaryCategory: { name: "categories/gcid:laptop_repair", displayName: "Laptop repair service" } }, regularHours: { periods: [{ openDay: "MONDAY", openTime: { hours: 10 }, closeDay: "MONDAY", closeTime: { hours: 19 } }] } } : {}), ...edited[id] });
    }
    return json({ metadata: { placeId: `P${id}`, mapsUri: `https://maps.example/${id}`, newReviewUri: `https://search.google.com/local/writereview?placeid=P${id}` } });
  }
  const id = u.pathname.match(/locations\/(\d+)/)?.[1], p = at(id);
  if (broken.has(id)) return json({ error: { code: 403, status: "PERMISSION_DENIED", message: "This profile is suspended." } }, 403);
  if (u.hostname === "businessprofileperformance.googleapis.com") {
    if (u.pathname.endsWith("/searchkeywords/impressions/monthly")) {
      // Last month isn't published yet, so the month before it is the newest; its list comes in two pages.
      const now = new Date(), back = (now.getUTCFullYear() - Number(u.searchParams.get("monthlyRange.start_month.year"))) * 12 + now.getUTCMonth() + 1 - Number(u.searchParams.get("monthlyRange.start_month.month"));
      if (back === 1) return json({});
      if (u.searchParams.get("pageToken")) return json({ searchKeywordsCounts: [{ searchKeyword: "motherboard repair", insightsValue: { threshold: "15" } }] });
      return json({ searchKeywordsCounts: [{ searchKeyword: "laptop repair near me", insightsValue: { value: String(100 * back) } }], ...(back === 2 ? { nextPageToken: "2" } : {}) });
    }
    const datedValues = (n) => Array.from({ length: 90 }, (_, i) => { const d = new Date(Date.now() - (i + 2) * 86400000); return { date: { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() }, value: String(n) }; });
    return json({ multiDailyMetricTimeSeries: [{ dailyMetricTimeSeries: [["BUSINESS_IMPRESSIONS_MOBILE_SEARCH", p.views], ["CALL_CLICKS", p.calls], ["WEBSITE_CLICKS", p.calls * 2], ["BUSINESS_DIRECTION_REQUESTS", p.calls * 3]].map(([dailyMetric, n]) => ({ dailyMetric, timeSeries: { datedValues: datedValues(n) } })) }] });
  }
  if (u.hostname === "mybusiness.googleapis.com" && u.pathname.endsWith("/reviews")) {
    const reviews = p.count ? [0, 1].map((i) => ({ name: `${name(id)}/reviews/r${i}`, reviewId: `r${i}`, reviewer: { displayName: `Reviewer ${id}-${i}` }, starRating: i ? "FIVE" : "FOUR", comment: "Quick repair, thank you.", createTime: new Date(Date.now() - (5 + i) * 86400000).toISOString(), ...(i ? { reviewReply: { comment: "Thank you!", updateTime: new Date().toISOString() } } : {}) })) : [];
    return json({ reviews, ...(p.count ? { averageRating: p.rating, totalReviewCount: p.count } : {}) });
  }
  return null;
}

globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const host = new URL(url).hostname;
  if (["localhost", "127.0.0.1", "[::1]"].includes(host)) return real(input, init);
  const r = answer(url, init);
  if (r) return r;
  throw new Error(`Blocked in tests: ${host}`);
};
