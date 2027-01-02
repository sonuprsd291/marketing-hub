/**
 * Local SEO tools of the Claude connector, against a real Postgres with stand-ins for Google and the AI. Nothing is ever sent to Google.
 * Needs DATABASE_URL and AUTH_SECRET (run `npm run db:migrate` first):  npm run test:mcp-local
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { eq } from "drizzle-orm";
import { PLACES, name, writes } from "./fixtures/gbp-mock.mjs";
import { db } from "../lib/db/index.ts";
import { clients, gbpReviews, gscFactDays, gscFacts, integrations, localCompetitorChecks, settings } from "../lib/db/schema.ts";
import { saveLink } from "../lib/client-integrations.ts";
import { daysAgo } from "../lib/dates.ts";
import { configOf } from "../lib/gbp-locations-rules.ts";
import * as L from "../lib/mcp-local.ts";
import { approvals, googleBusiness, workDone } from "../lib/mcp-tools.ts";
import { saveIntegration } from "../lib/settings.ts";

const NAME = "E2E connector local", w = { userId: "", email: "e2e@example.invalid", name: "E2E", role: "editor", scope: "hub:read hub:write" };
const setMode = (value) => db.insert(settings).values({ key: "claude_write_mode", value }).onConflictDoUpdate({ target: settings.key, set: { value } });
const place = (id) => { const p = PLACES.find((x) => x.id === id); return { location: name(id), title: p.title, address: p.address.join(", ") }; };
const TEXT = "Laptop screens replaced the same day in Delhi.";
let c, empty, ai, savedGoogle, savedMode, reply = () => "{}";
before(async () => {
  ai = http.createServer((req, res) => { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ choices: [{ message: { content: reply(b) }, finish_reason: "stop" }] })); }); });
  await new Promise((r) => ai.listen(0, "127.0.0.1", r));
  Object.assign(process.env, { AI_API_KEY: "test", AI_BASE_URL: `http://127.0.0.1:${ai.address().port}/v1`, AI_MODEL: "test", APP_URL: "https://hub.example.com" });
  savedGoogle = await db.query.integrations.findFirst({ where: eq(integrations.provider, "google") });
  savedMode = await db.query.settings.findFirst({ where: eq(settings.key, "claude_write_mode") });
  await db.delete(integrations).where(eq(integrations.provider, "google"));
  await saveIntegration("google", { accessToken: "t", refreshToken: "r", expiresAt: new Date(Date.now() + 3600000), accountLabel: "e2e@example.com" });
  for (const n of [NAME, "E2E no profile"]) await db.delete(clients).where(eq(clients.name, n));
  [c, empty] = await db.insert(clients).values([{ name: NAME, active: true, website: "https://laptopcare.example", gscSiteUrl: "sc-domain:laptopcare.example" }, { name: "E2E no profile", active: true }]).returning();
  await saveLink(c.id, "gbp", configOf(["101", "102"].map(place)));
  await db.insert(gbpReviews).values([[2, "Nobody called me back, my number is 98765 43210", "Asha Rao"], ...Array.from({ length: 5 }, () => [5, "Really same day repair, thanks. Ravi", "Ravi"])].map(([rating, comment, reviewer], i) => ({ name: `${name(i ? "101" : "102")}/reviews/${i}`, clientId: c.id, rating, comment, reviewer, reply: i > 1 ? "Thanks, Ravi" : null, repliedAt: i > 1 ? new Date() : null, createdAt: new Date(Date.now() - (i + 1) * 864e5) })));
  await db.insert(gscFacts).values(["", "https://laptopcare.example/"].map((page) => ({ clientId: c.id, date: daysAgo(5), query: "laptop repair near me", page, clicks: 4, impressions: 50, positionSum: 300 })));
  await db.insert(gscFactDays).values(Array.from({ length: 70 }, (_, i) => ({ clientId: c.id, date: daysAgo(i + 3) })));
  await setMode("drafts");
});
after(async () => {
  ai.close();
  for (const x of [c, empty]) await db.delete(clients).where(eq(clients.id, x.id));
  await db.delete(integrations).where(eq(integrations.provider, "google")); if (savedGoogle) await db.insert(integrations).values(savedGoogle);
  if (savedMode) await setMode(savedMode.value); else await db.delete(settings).where(eq(settings.key, "claude_write_mode"));
});

test("a viewer, a read-only connection and a switched-off agency can't draft", async () => {
  const a = { client: NAME, location: "101", text: TEXT };
  await assert.rejects(L.draftPosts({ ...w, role: "viewer" }, a), /role can/); await assert.rejects(L.draftPosts({ ...w, scope: "hub:read" }, a), /read only/);
  await setMode("off"); await assert.rejects(L.draftPosts(w, a), /switched off/); await setMode("drafts");
});
test("reading: profile, searches, pages, and a clear answer without a profile", async () => {
  const p = await L.profileDetails(c, { location: "Vadodara" });
  assert.equal(p.locationId, "102"); assert.match(p.complete, /^\d+ of \d+$/); assert.ok(p.stillToDo.length); assert.equal(p.otherLocations.length, 1);
  const s = await L.searches(c, {}); assert.deepEqual(s.places.map((x) => [x.place, x.clicks, x.clicksBefore, x.position]), [["Near me", 4, 0, 6]]); assert.match(s.note, /compared with equally many days before/);
  const long = await L.searches(c, { days: 60 }); assert.deepEqual(long.places.map((x) => [x.clicks, x.clicksBefore]), [[4, null]], "10 of the 60 days before are stored"); assert.match(long.note, /not known, which is not 0/);
  const g = await L.pagesAndListings(c); assert.equal(g.branches.length, 2); assert.equal(g.listings[0].sites[0].status, "No link saved"); assert.match(g.branches[0].status, /Unknown/);
  await assert.rejects(L.profileDetails(empty, {}), /No Google Business Profile/); await assert.rejects(L.competitors(empty), /no Google Business Profile/); await assert.rejects(L.searches(empty, {}), /Search Console/);
});
test("reviews come without names, phones or emails, in every answer", async () => {
  const r = await L.reviews(c); assert.equal(r.waitingForReply.length, 2); assert.equal(r.waitingForReply[0].rating, 2); assert.equal(r.whatCustomersSay, null);
  reply = () => JSON.stringify({ reply: "Sorry about this, Asha. Please call us." });
  const d = await L.draftReply(w, { client: NAME, review: r.waitingForReply[0].id });
  assert.equal(d.reply, "Sorry about this, [name]. Please call us.");
  assert.equal((await db.query.gbpReviews.findFirst({ where: eq(gbpReviews.name, r.waitingForReply[0].id) })).draft, "Sorry about this, Asha. Please call us.");
  const own = await L.draftReply(w, { client: NAME, review: r.waitingForReply[0].id, text: "Dear Aasha, please call us." });
  assert.equal(own.reply, "Dear [name], please call us.", "another spelling than the account's"); assert.equal((await db.query.gbpReviews.findFirst({ where: eq(gbpReviews.name, r.waitingForReply[0].id) })).draft, "Dear Aasha, please call us.", "the draft itself keeps it");
  await assert.rejects(L.draftReply(w, { client: NAME, review: r.waitingForReply[0].id, text: "Hi [name]" }), /without \[name\]/);
  await assert.rejects(L.draftReply(w, { client: "E2E no profile", review: r.waitingForReply[0].id, text: "Hi there" }), /isn't waiting/, "another client's review");
  // The AI quotes a review word for word, as it was given to it.
  reply = (asked) => JSON.stringify({ praise: [{ theme: "Same day repair", reviews: [2, 3], quote: asked.match(/Really same day[^\\"]*/)[0] }], complaints: [], phrases: [] });
  assert.deepEqual((await L.readReviewThemes(w, { client: NAME })).praise.map((t) => [t.theme, t.quote]), [["Same day repair", "Really same day repair, thanks. [name]"]]);
  const g = await googleBusiness(c, {}), done = await workDone(c, {});
  assert.equal(g.waitingForReply[0].comment, "Nobody called me back, my number is [phone]"); assert.deepEqual(done.groups.map((x) => [x.group, x.items.length, x.items[0].what, x.items[0].detail]), [["Google reviews answered", 4, "Replied to a 5-star review", "Thanks, [name]"]]);
  assert.doesNotMatch(JSON.stringify([await L.reviews(c), d, await L.drafts(c), g, done]), /Asha|Ravi|98765/);
});
test("drafts wait for a person, and Google gets nothing", async () => {
  await assert.rejects(L.draftPosts(w, { client: NAME, text: TEXT }), /Say which location/);
  await assert.rejects(L.draftPosts(w, { client: NAME, location: "101", text: "Call 98765 43210 for laptop repair today" }), /phone number/);
  await L.draftPosts(w, { client: NAME, location: "101", text: TEXT });
  const text = "We repair laptops in Delhi, with most screens replaced on the same day.";
  assert.deepEqual((await L.draftProfileEdit(w, { client: NAME, location: "101", part: "description", text })).after, [text]);
  await assert.rejects(L.draftProfileEdit(w, { client: NAME, location: "101", part: "description", text: "See www.x.com for more" }), /links/);
  await assert.rejects(L.draftProfileEdit(w, { client: NAME, location: "101", part: "categories", text: "Shop" }), /Google's list/);
  const before = (await L.profileDetails(c, { location: "101" })).onGoogleNow.services;
  const sv = await L.draftProfileEdit(w, { client: NAME, location: "101", part: "services", text: "Keyboard change | Same day for most models" });
  for (const s of before) assert.ok(sv.after.includes(s), `kept: ${s}`); assert.ok(sv.after.some((x) => x.startsWith("Keyboard change")));
  const d = await L.drafts(c); assert.equal(d.profileEdits.length, 2); assert.equal(d.postsAndPhotos.length, 1); assert.equal(d.reviewReplyDrafts, 1);
  for (const who of [c, null]) assert.equal((await approvals(who)).googleProfile.filter((x) => x.client === NAME).length, 3);
  assert.equal(writes.length, 0);
});
test("a competitor is added once, then updated for the month", async () => {
  const a = { client: NAME, location: "101", name: "City Laptops", rating: 4.6, reviews: 500 };
  assert.equal((await L.saveCompetitor(w, a)).result, "Added"); assert.match((await L.saveCompetitor(w, { ...a, name: "city laptops", reviews: 510 })).result, /figures/);
  await assert.rejects(L.saveCompetitor(w, { client: NAME, location: "101", name: "City Laptops" }), /already on the list/); await assert.rejects(L.saveCompetitor(w, { ...a, name: "New", reviews: undefined }), /number of reviews/);
  const r = await L.competitors(c); assert.deepEqual(r.locations[0].competitors.map((x) => [x.name, x.rating, x.reviews]), [["City Laptops", 4.6, 510]]);
  assert.ok((await db.select().from(localCompetitorChecks)).length >= 1);
});
test("a city page needs real facts", async () => {
  await assert.rejects(L.draftPage(w, { client: NAME, city: "Surat", notes: "we go there" }), /really do/); await assert.rejects(L.draftPage(w, { client: NAME }), /branch/);
});
