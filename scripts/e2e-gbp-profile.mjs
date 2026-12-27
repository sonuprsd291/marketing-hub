/**
 * Editing a Google Business Profile and drafting branch pages, against a real Postgres with stand-ins for Google and the AI.
 * Needs DATABASE_URL and AUTH_SECRET (run `npm run db:migrate` first):  npm run test:gbp-profile
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import dns from "node:dns/promises";
import http from "node:http";
import { syncBuiltinESMExports } from "node:module";
import { and, eq } from "drizzle-orm";
import { PLACES, edited, google, name, writes } from "./fixtures/gbp-mock.mjs";
import { db } from "../lib/db/index.ts";
import { clients, contentIdeas, gbpChanges, gscFacts, indexStatus, integrations, seoServices, siteConnections } from "../lib/db/schema.ts";
import { saveLink } from "../lib/client-integrations.ts";
import { syncGbp } from "../lib/gbp.ts";
import { configOf } from "../lib/gbp-locations-rules.ts";
import { approveProfileChange, discardProfileChange, draftHolidaysEverywhere, draftProfileChange, draftTracking, profileChanges, tidyProfileChanges, undoProfileChange, writeWithAi } from "../lib/gbp-profile.ts";
import { periodsOf, specialsOf } from "../lib/gbp-profile-rules.ts";
import { inboxCounts } from "../lib/inbox.ts";
import { assertPageReady, draftLocalPage, localPageText, localPagesReport } from "../lib/local-pages.ts";
import { pendingApprovals } from "../lib/seo-autopilot.ts";
import { seal } from "../lib/secret-box.ts";
import { sendPageDraft } from "../lib/site-connections.ts";
import { saveIntegration } from "../lib/settings.ts";
import { today } from "../lib/dates.ts";

const NAME = "E2E profile edits";
const place = (id) => { const p = PLACES.find((x) => x.id === id); return { location: name(id), title: p.title, address: p.address.join(", ") }; };
const sent = () => writes.filter((w) => !w.check), year = Number(today().slice(0, 4)) + 1;
let c, savedGoogle, ai, reply = () => "";

before(async () => {
  ai = http.createServer((req, res) => { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ choices: [{ message: { content: reply(JSON.parse(b)) }, finish_reason: "stop" }] })); }); });
  await new Promise((r) => ai.listen(0, "127.0.0.1", r));
  Object.assign(process.env, { AI_API_KEY: "test", AI_BASE_URL: `http://127.0.0.1:${ai.address().port}/v1`, AI_MODEL: "test" });
  savedGoogle = await db.query.integrations.findFirst({ where: eq(integrations.provider, "google") });
  await saveIntegration("google", { accessToken: "t", refreshToken: "r", expiresAt: new Date(Date.now() + 3600000), accountLabel: "e2e@example.com" });
  await db.delete(clients).where(eq(clients.name, NAME));
  [c] = await db.insert(clients).values({ name: NAME, active: true, businessProfile: { markets: "Pune and Nashik" } }).returning();
  await saveLink(c.id, "gbp", configOf(["101", "102"].map(place)));
  await syncGbp(c);
});
after(async () => {
  ai.close();
  await db.delete(clients).where(eq(clients.name, NAME));
  await db.delete(integrations).where(eq(integrations.provider, "google"));
  if (savedGoogle) await db.insert(integrations).values(savedGoogle);
});

test("a draft sends nothing, waits in Approvals, and a newer one replaces it", async () => {
  await draftProfileChange(c, "101", "description", () => "First try.");
  await draftProfileChange(c, "101", "description", () => "Laptop repair in Delhi.");
  assert.equal(writes.length, 0);
  const { waiting } = await profileChanges(c.id);
  assert.deepEqual(waiting.map((w) => [w.edit, w.before, w.after]), [["description", "", "Laptop repair in Delhi."]]);
  assert.equal((await inboxCounts([c.id])).counts.profile, 1);
  await assert.rejects(draftProfileChange(c, "900", "description", () => "x"), /isn't linked/);
});
test("approving asks Google first, then sends only that part; undo puts the old value back", async () => {
  const [w] = (await profileChanges(c.id)).waiting;
  await approveProfileChange(w.id, "owner@example.com");
  assert.deepEqual(writes.map((x) => [x.check, x.mask]), [[true, "profile"], [false, "profile"]]);
  assert.equal(edited["101"].profile.description, "Laptop repair in Delhi.");
  await assert.rejects(approveProfileChange(w.id, "x"), /no longer waiting/);
  await assert.rejects(draftProfileChange(c, "101", "description", () => "Laptop repair in Delhi."), /already has this/);
  await undoProfileChange(w.id);
  assert.equal(edited["101"].profile.description, "");
  await assert.rejects(undoProfileChange(w.id), /can't be undone/);
});
test("a refusal from Google changes nothing and keeps the draft with the reason", async () => {
  await draftProfileChange(c, "101", "hours", () => periodsOf({ MONDAY: "09:00-18:00" }));
  const n = sent().length; google.refuse = "Hours are not allowed.";
  const [w] = (await profileChanges(c.id)).waiting;
  await assert.rejects(approveProfileChange(w.id, "x"), /Google refused it: .*Hours are not allowed/);
  google.refuse = null;
  assert.equal(sent().length, n);
  assert.match((await profileChanges(c.id)).waiting[0].error, /not allowed/);
});
test("an edit made on Google in between is never overwritten unseen", async () => {
  const [w] = (await profileChanges(c.id)).waiting, n = sent().length;
  edited["101"] = { ...edited["101"], regularHours: { periods: periodsOf({ TUESDAY: "10:00-12:00" }) } };
  await assert.rejects(approveProfileChange(w.id, "x"), /changed on Google since/);
  assert.equal(sent().length, n);
  assert.equal((await profileChanges(c.id)).waiting[0].before[0].openDay, "TUESDAY");
  await approveProfileChange(w.id, "x");
  edited["101"].regularHours = { periods: periodsOf({ FRIDAY: "10:00-12:00" }) };
  await assert.rejects(undoProfileChange(w.id), /remove the newer edit/);
});
test("holidays for every branch keep each one's other dates; tracking names the branch", async () => {
  edited["102"] = { specialHours: { specialHourPeriods: specialsOf([{ date: `${year}-03-01`, hours: "" }], today()) } };
  assert.deepEqual(await draftHolidaysEverywhere(c, specialsOf([{ date: `${year}-01-26`, hours: "" }], today())), { drafted: 2, failed: [] });
  const rows = (await profileChanges(c.id)).waiting;
  assert.equal(rows.find((r) => r.location === "102").after.length, 2); assert.equal(rows.find((r) => r.location === "101").after.length, 1);
  for (const r of rows) await discardProfileChange(r.id);
  await draftTracking(c, "102");
  const [t] = (await profileChanges(c.id)).waiting;
  assert.match(t.after, /utm_campaign=business-profile&utm_content=vadodara$/);
  await discardProfileChange(t.id);
});
test("AI drafts: a description with a phone number is refused and retried; services keep to known names", async () => {
  let n = 0; reply = () => (n++ ? "Laptop repair for homes and offices in Delhi." : "Call 98765 43210 now.");
  await writeWithAi(c, "101", "description", "");
  let [w] = (await profileChanges(c.id)).waiting;
  assert.equal(w.after, "Laptop repair for homes and offices in Delhi."); assert.equal(w.source, "ai"); assert.equal(n, 2);
  await discardProfileChange(w.id);
  await db.insert(seoServices).values([{ clientId: c.id, name: "Screen repair" }]);
  reply = () => "1. Screen repair | New screens fitted.\nMade up service | No.";
  await writeWithAi(c, "101", "services", "");
  [w] = (await profileChanges(c.id)).waiting;
  assert.deepEqual(w.after, [{ freeFormServiceItem: { category: "categories/gcid:laptop_repair", label: { displayName: "Screen repair", description: "New screens fitted." } } }]);
});
test("old values go after 30 days, and stale drafts with them", async () => {
  const old = new Date(Date.now() - 31 * 86400000);
  await db.update(gbpChanges).set({ createdAt: old, appliedAt: old }).where(eq(gbpChanges.clientId, c.id));
  await tidyProfileChanges();
  const rows = await db.select().from(gbpChanges).where(eq(gbpChanges.clientId, c.id));
  assert.ok(rows.length && rows.every((r) => r.status !== "draft" && r.before === null));
});

const words = (s) => Array.from({ length: 160 }, (_, i) => `${s}${i % 40}${"abc"[i % 3]}`).join(" ");
const page = (title, s) => JSON.stringify({ title, seoTitle: title, metaDescription: "A page about this branch and its work.", article: `## About\n\n${words(s)}`, photos: ["Shop front"] });
test("branch pages: missing ones are found, drafted with Google's facts, and wait for approval", async () => {
  await db.insert(indexStatus).values({ clientId: c.id, url: "https://laptopcare.example/laptop-repair-pune", inSitemap: true });
  await db.insert(gscFacts).values([{ clientId: c.id, date: today(), query: "laptop repair nashik", impressions: 80 }, { clientId: c.id, date: today(), query: "laptop repair pune", impressions: 50 }]);
  let r = await localPagesReport(c);
  assert.deepEqual(r.branches.map((b) => b.state), ["missing", "missing"]);
  assert.deepEqual(r.cities.map((x) => [x.city, x.searches, !!x.page]), [["Nashik", 80, false], ["Pune", 50, true]]);
  reply = () => page("Laptop repair in Delhi", "delta");
  await draftLocalPage(c, { location: "101" }, "Next to the metro station.");
  const d = (await localPagesReport(c)).branches[0].draft, text = localPageText(d);
  assert.match(text, /12 Main Road, Delhi/); assert.match(text, /\+91 98765 43210/); assert.match(text, /- Friday: 10:00-12:00/); assert.match(text, /\[See it on Google Maps\]\(https:/);
  const [a] = await pendingApprovals(c.id);
  assert.equal(a.kind, "page"); assert.equal(a.automated, false);
  await assertPageReady(c, d);
});
test("a near-copy is refused, and a city needs real local facts", async () => {
  reply = () => page("Laptop repair in Vadodara", "delta");
  await assert.rejects(draftLocalPage(c, { location: "102" }, ""), /too close to the .*Delhi draft/);
  await assert.rejects(draftLocalPage(c, { city: "Nashik" }, "We serve it"), /what you really do/);
  reply = () => page("Laptop repair in Nashik", "nash");
  await draftLocalPage(c, { city: "Nashik" }, "We collect laptops from offices in Satpur every Tuesday.");
  assert.equal((await db.select().from(contentIdeas).where(and(eq(contentIdeas.clientId, c.id), eq(contentIdeas.type, "local_page")))).length, 2);
});
test("a page reaches WordPress as an unpublished page, not a post", async () => {
  await assert.rejects(sendPageDraft(c.id, { title: "T", html: "<p>x</p>", seoTitle: "S", metaDescription: "M" }), /Connect this client's/);
  // The name lookup and the request are answered here, so nothing leaves the machine.
  const lookup = dns.lookup; dns.lookup = async () => [{ address: "93.184.216.34", family: 4 }]; syncBuiltinESMExports();
  await db.insert(siteConnections).values({ clientId: c.id, provider: "wordpress", siteUrl: "https://wp.example.com", username: "u", secret: seal("site-connection", "p") });
  const real = globalThis.fetch, calls = [];
  globalThis.fetch = async (u, init) => { if (!String(u).startsWith("https://wp.example.com")) return real(u, init); calls.push([String(u), JSON.parse(init.body)]); return Response.json({ id: 7, link: "x", status: "draft" }); };
  try {
    const r = await sendPageDraft(c.id, { title: "T", html: "<p>x</p>", slug: "t", seoTitle: "S", metaDescription: "M" });
    assert.equal(calls.length, 1); assert.match(calls[0][0], /\/wp\/v2\/pages$/); assert.equal(calls[0][1].status, "draft"); assert.match(r.url, /post=7&action=edit$/); assert.match(r.seo, /SEO box/);
  } finally { globalThis.fetch = real; dns.lookup = lookup; syncBuiltinESMExports(); }
});
