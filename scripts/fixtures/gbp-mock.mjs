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
/** Photos, posts and features per location. */
export const media = {}, posts = {}, attributes = {};
const CATEGORIES = ["Laptop repair service", "Computer repair service", "Data recovery service", "Laptop store", "Electronics repair shop"].map((displayName) => ({ name: `categories/gcid:${displayName.toLowerCase().replace(/ /g, "_")}`, displayName }));
export const name = (id) => `${A}/locations/${id}`;

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const real = globalThis.fetch;

function answer(url, init) {
  const u = new URL(url), at = (id) => PLACES.find((p) => p.id === id);
  if (u.hostname === "mybusinessaccountmanagement.googleapis.com") return json({ accounts: [{ name: A }] });
  if (u.hostname === "mybusinessbusinessinformation.googleapis.com") {
    if (u.pathname === "/v1/categories") { const w = u.searchParams.get("filter").split("=")[1].toLowerCase(); return json({ categories: CATEGORIES.filter((c) => c.displayName.toLowerCase().includes(w)) }); }
    if (u.pathname === "/v1/attributes") return json({ attributeMetadata: [
      { parent: "attributes/url_instagram", valueType: "URL", displayName: "Instagram", groupDisplayName: "Social media" }, { parent: "attributes/has_wheelchair_accessible_entrance", valueType: "BOOL", displayName: "Wheelchair accessible entrance", groupDisplayName: "Accessibility" },
      { parent: "attributes/pay_card", valueType: "REPEATED_ENUM", displayName: "Cards accepted", groupDisplayName: "Payments", valueMetadata: [{ value: "visa", displayName: "Visa" }, { value: "rupay", displayName: "RuPay" }] }, { parent: "attributes/old", valueType: "BOOL", displayName: "Old", deprecated: true }] });
    if (u.pathname.endsWith("/attributes")) {
      const id = u.pathname.split("/").at(-2), now = (attributes[id] ??= {});
      if (init?.method === "PATCH") {
        const body = JSON.parse(init.body), mask = u.searchParams.get("attributeMask").split(",");
        writes.push({ id, check: false, mask: mask.join(","), body });
        for (const n of mask) { const a = body.attributes.find((x) => x.name === n); if (a) now[n] = a; else delete now[n]; }
      }
      return json({ name: `locations/${id}/attributes`, attributes: Object.values(now) });
    }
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
  const v4 = u.hostname === "mybusiness.googleapis.com" && u.pathname.match(/^\/v4\/(accounts\/\d+\/locations\/\d+)\/(media|localPosts)(?:\/([\w-]+))?$/);
  if (v4) {
    const [, place, kind, item] = v4, list = ((kind === "media" ? media : posts)[id] ??= []);
    if (init?.method === "DELETE") { const i = list.findIndex((x) => x.name.endsWith(`/${item}`)); if (i < 0) return json({ error: { code: 404, message: "Not found." } }, 404); list.splice(i, 1); return json({}); }
    if (init?.method === "POST") {
      if (google.refuse) return json({ error: { code: 400, status: "INVALID_ARGUMENT", message: google.refuse } }, 400);
      const made = { name: `${place}/${kind}/${kind}${list.length + 1}-${Date.now()}`, createTime: new Date().toISOString(), ...JSON.parse(init.body), ...(kind === "localPosts" ? { state: "LIVE", searchUrl: "https://search.example/post" } : {}) };
      list.unshift(made); return json(made);
    }
    return json(kind === "media" ? { mediaItems: list, totalMediaItemCount: list.length } : { localPosts: list });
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
