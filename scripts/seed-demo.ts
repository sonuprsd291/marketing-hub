/**
 * Adds a demo client with 60 days of realistic fake data so you can explore
 * every screen before connecting real accounts.   npm run seed:demo
 * Remove it any time by deleting the "Demo — Lorecraft Skincare" client.
 */
import "dotenv/config";
import { db, clients, metricsDaily, keywordStats, pageStats, campaignStats, socialPosts, alerts } from "../lib/db";
import { daysAgo } from "../lib/dates";
import { evaluateAlerts } from "../lib/jobs/alerts";

const rand = (min: number, max: number) => min + Math.random() * (max - min);

async function main() {
  const [c] = await db
    .insert(clients)
    .values({
      name: "Demo — Lorecraft Skincare",
      website: "https://lorecraftskincare.com",
      industry: "D2C skincare",
      reportEmails: "owner@example.com",
      currency: "INR",
      brandVoice: "Warm, rooted in Indian heritage, honest about ingredients. No hype.",
      goals: "120 leads/month under ₹250 CPL; rank for mahua moisturiser terms.",
      gscSiteUrl: "sc-domain:lorecraftskincare.com",
      ga4PropertyId: "000000000",
      metaAdAccountId: "000000000000",
      googleAdsCustomerId: "0000000000",
      thresholds: { cplMax: 400, ctrMin: 0.8, zeroLeadSpend: 600 },
    })
    .returning();

  const rows: (typeof metricsDaily.$inferInsert)[] = [];
  for (let i = 60; i >= 1; i--) {
    const date = daysAgo(i);
    const trend = 1 + (60 - i) / 120;
    const impressions = Math.round(rand(900, 1400) * trend);
    const position = rand(11, 15) / trend;
    rows.push({ clientId: c.id, source: "gsc", date, impressions, clicks: Math.round(impressions * rand(0.025, 0.04)), positionSum: position * impressions });
    const sessions = Math.round(rand(140, 220) * trend);
    rows.push({ clientId: c.id, source: "ga4", date, sessions, users: Math.round(sessions * 0.8), conversions: Math.round(sessions * rand(0.02, 0.04)), revenue: Math.round(rand(2000, 9000)) });
    const spend = i === 1 ? 900 : rand(1500, 2500);
    const mImp = Math.round(spend * rand(35, 50));
    rows.push({ clientId: c.id, source: "meta", date, spend, impressions: mImp, clicks: Math.round(mImp * rand(0.009, 0.016)), leads: i === 1 ? 0 : Math.round(spend / rand(180, 320)), revenue: Math.round(spend * rand(1.2, 2.6)) });
    const gSpend = rand(800, 1300);
    rows.push({ clientId: c.id, source: "google_ads", date, spend: gSpend, impressions: Math.round(gSpend * 8), clicks: Math.round(gSpend / rand(14, 22)), leads: Math.round(gSpend / rand(220, 380)), conversions: 0 });
  }
  await db.insert(metricsDaily).values(rows);

  const kws = ["mahua moisturiser", "mahua oil benefits for skin", "ayurvedic face cream", "natural moisturiser for dry skin", "lorecraft", "mahua butter", "heritage skincare india", "best moisturiser for winter india", "chemical free face cream", "mahua flower uses"];
  await db.insert(keywordStats).values(
    kws.map((q, i) => {
      const position = [6.2, 9.4, 14.8, 11.3, 1.2, 4.8, 17.5, 12.6, 8.9, 5.5][i];
      const impressions = Math.round(rand(200, 2500));
      const ctr = position < 2 ? 32 : rand(0.5, 6);
      return { clientId: c.id, query: q, impressions, position, ctr, clicks: Math.round((impressions * ctr) / 100), prevClicks: Math.round(rand(5, 60)), prevPosition: position + rand(-2, 3) };
    }),
  );
  await db.insert(pageStats).values([
    { clientId: c.id, page: "https://lorecraftskincare.com/", clicks: 320, impressions: 5400, ctr: 5.9, position: 4.1, prevClicks: 290 },
    { clientId: c.id, page: "https://lorecraftskincare.com/products/mahua-moisturiser", clicks: 40, impressions: 4200, ctr: 0.95, position: 5.2, prevClicks: 52 },
    { clientId: c.id, page: "https://lorecraftskincare.com/blog/mahua-oil-benefits", clicks: 18, impressions: 3100, ctr: 0.58, position: 8.7, prevClicks: 64 },
    { clientId: c.id, page: "https://lorecraftskincare.com/blog/winter-skincare-routine", clicks: 22, impressions: 900, ctr: 2.4, position: 12.1, prevClicks: 25 },
  ]);
  await db.insert(campaignStats).values([
    { clientId: c.id, platform: "meta", campaignId: "1", name: "Lead Gen — Free Skin Consultation", status: "ACTIVE", spend: 9800, impressions: 410000, clicks: 5200, leads: 41, revenue: 0 },
    { clientId: c.id, platform: "meta", campaignId: "2", name: "Retargeting — Website Visitors 30d", status: "ACTIVE", spend: 3200, impressions: 98000, clicks: 1800, leads: 9, revenue: 21000 },
    { clientId: c.id, platform: "meta", campaignId: "3", name: "Awareness — Mahua Story Reels", status: "ACTIVE", spend: 1400, impressions: 120000, clicks: 600, leads: 0, revenue: 0 },
    { clientId: c.id, platform: "google_ads", campaignId: "4", name: "Search — Brand", status: "ENABLED", spend: 2100, impressions: 6000, clicks: 640, leads: 12, revenue: 0 },
    { clientId: c.id, platform: "google_ads", campaignId: "5", name: "Search — Natural Moisturiser", status: "ENABLED", spend: 4800, impressions: 21000, clicks: 300, leads: 9, revenue: 0 },
  ]);
  await db.insert(socialPosts).values([
    { clientId: c.id, platforms: ["facebook", "instagram"], content: "Your grandmother knew something about mahua. 🌼\n\nCold winters, dry skin — and a jar of mahua butter on the shelf.\n\nWe bottled that wisdom. Tap the link to try it.\n\n#mahua #ayurveda #skincare", imageUrl: "https://images.unsplash.com/photo-1556228578-8c89e6adf883?w=800", status: "draft", source: "ai" },
    { clientId: c.id, platforms: ["facebook"], content: "3 winter skincare mistakes we see every year (and the fix) 👇", status: "scheduled", scheduledAt: new Date(Date.now() + 2 * 864e5), source: "manual" },
  ]);

  const found = await evaluateAlerts(c);
  if (found.length) await db.insert(alerts).values(found.map((a) => ({ ...a, clientId: c.id, day: daysAgo(1) }))).onConflictDoNothing();

  console.log(`✔ Demo client created (${c.id}) with ${rows.length} metric rows and ${found.length} alerts`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
