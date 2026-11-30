import test from "node:test";
import assert from "node:assert/strict";
import { channelOf, campaignOf, byChannel, funnel } from "../lib/crm-attribution-math.ts";

const L = (o = {}) => ({ source: null, utm: { source: null, medium: null, campaign: null, content: null, term: null }, clicks: { google: false, meta: false, microsoft: false, whatsappAd: false }, referrerHost: null, ad: { group: null, name: null, headline: null }, ...o });

test("channel: UTM tags, click IDs, CRM source and referrer, in that order", () => {
  assert.equal(channelOf(L({ utm: { source: "google", medium: "cpc" } })), "google_ads");
  assert.equal(channelOf(L({ clicks: { google: true, meta: false, microsoft: false, whatsappAd: false } })), "google_ads");
  assert.equal(channelOf(L({ source: "meta", utm: { source: "facebook", medium: "instant-form" } })), "meta_ads");
  assert.equal(channelOf(L({ source: "meta", utm: { source: "instagram", medium: "organic-lead-form" } })), "social");
  assert.equal(channelOf(L({ source: "whatsapp", utm: { source: "meta", medium: "click-to-whatsapp" } })), "whatsapp_ads");
  assert.equal(channelOf(L({ source: "whatsapp" })), "whatsapp");
  assert.equal(channelOf(L({ utm: { source: "indiamart", medium: "marketplace" } })), "indiamart");
  assert.equal(channelOf(L({ source: "form", referrerHost: "www.google.co.in" })), "seo");
  assert.equal(channelOf(L({ source: "form", referrerHost: "l.facebook.com" })), "social");
  assert.equal(channelOf(L({ source: "form" })), "direct");
  assert.equal(channelOf(L({ source: "manual" })), "manual");
  // fbclid alone is added to organic Facebook links too, so it isn't treated as paid
  assert.equal(channelOf(L({ source: "form", clicks: { google: false, meta: true, microsoft: false, whatsappAd: false } })), "social");
  assert.equal(channelOf(L({ utm: { source: "newsletter", medium: "email" } })), "email");
});

test("campaign falls back to the WhatsApp ad headline", () => {
  assert.equal(campaignOf(L({ utm: { campaign: " Diwali " } })), "Diwali");
  assert.equal(campaignOf(L({ ad: { headline: "Carton water for weddings" } })), "Carton water for weddings");
});

test("funnel and per-channel cost", () => {
  const d = new Date();
  const rows = [
    { channel: "google_ads", campaign: "A", createdAt: d, stageType: "won", value: 50000, invoiced: 59000, paid: 30000 },
    { channel: "google_ads", campaign: "A", createdAt: d, stageType: "lost", value: 0, invoiced: 0, paid: 0 },
    { channel: "google_ads", campaign: "B", createdAt: d, stageType: "lost", value: 0, invoiced: 0, paid: 0 },
    { channel: "google_ads", campaign: "B", createdAt: d, stageType: "open", value: 0, invoiced: 0, paid: 0 },
    { channel: "meta_ads", campaign: null, createdAt: d, stageType: "won", value: 10000, invoiced: 0, paid: 0 },
    { channel: "whatsapp_ads", campaign: null, createdAt: d, stageType: "open", value: 0, invoiced: 0, paid: 0 },
  ];
  const f = funnel(rows);
  assert.equal(f.leads, 6); assert.equal(f.won, 2); assert.equal(f.wonValue, 69000);
  const ch = byChannel(rows, { google_ads: 20000, meta: 5000 });
  const g = ch.find((c) => c.channel === "google_ads");
  assert.equal(g.costPerLead, 5000); assert.equal(g.costPerSale, 20000); assert.equal(g.roas, 59000 / 20000);
  assert.equal(Math.round(g.winRate * 100), 33);
  // Meta spend can't be split between instant forms and WhatsApp chats when both have leads
  assert.equal(ch.find((c) => c.channel === "meta_ads").spend, null);
  assert.equal(byChannel(rows.filter((r) => r.channel !== "whatsapp_ads"), { meta: 5000 }).find((c) => c.channel === "meta_ads").spend, 5000);
});

test("IndiaMART times are IST in its own format", async () => {
  const { imTime, fromImTime } = await import("../lib/integrations/indiamart.ts");
  assert.equal(imTime(new Date("2026-11-30T18:31:05Z")), "01-12-202600:01:05");
  assert.equal(fromImTime("2026-12-01 00:01:05").toISOString(), "2026-11-30T18:31:05.000Z");
});

test("LinkedIn posts need a linked page and fit 3,000 characters; hashtags use LinkedIn's format", async () => {
  const { checkPost } = await import("../lib/social-check.ts");
  const codes = (p, ctx) => checkPost(p, ctx).map((i) => i.code);
  assert.ok(codes({ content: "Hi", platforms: ["linkedin"] }, {}).includes("no_linkedin"));
  assert.ok(!codes({ content: "Hi", platforms: ["linkedin"] }, { linkedinOrgId: "1" }).includes("no_linkedin"));
  assert.ok(codes({ content: "x".repeat(3001), platforms: ["linkedin"] }, { linkedinOrgId: "1" }).includes("too_long"));
  const { linkedinText } = await import("../lib/integrations/linkedin.ts");
  assert.equal(linkedinText("Eco (paper) bottles #Kerala_Ban"), "Eco \\(paper\\) bottles {hashtag|\\#|Kerala_Ban}");
});
