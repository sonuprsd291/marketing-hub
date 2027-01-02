/**
 * Posts, photos, products, keywords and the "write what's missing" button, against a real Postgres with stand-ins for Google and the AI.
 * Needs DATABASE_URL and AUTH_SECRET (run `npm run db:migrate` first):  npm run test:gbp-items
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { eq } from "drizzle-orm";
import { PLACES, attributes, edited, google, media, name, posts, writes } from "./fixtures/gbp-mock.mjs";
import { db } from "../lib/db/index.ts";
import { clients, gbpItems, integrations, mediaUploads, seoKeywords } from "../lib/db/schema.ts";
import { saveLink } from "../lib/client-integrations.ts";
import { syncGbp } from "../lib/gbp.ts";
import { acceptOutsideEdits, outsideEdits } from "../lib/gbp-check.ts";
import { configOf } from "../lib/gbp-locations-rules.ts";
import { approveItem, discardItem, draftItem, itemsOf, markProduct, productToGoogle, productsOf, publishDueItems, removeFromGoogle, savePhoto, setPostImage, writePosts } from "../lib/gbp-items.ts";
import { cleanPost } from "../lib/gbp-items-rules.ts";
import { optimiseProfile, profileReport } from "../lib/gbp-optimise.ts";
import { approveProfileChange, draftAttributes, profileChanges, profilePlaces, undoProfileChange } from "../lib/gbp-profile.ts";
import { inboxCounts } from "../lib/inbox.ts";
import { cleanupMedia } from "../lib/media.ts";
import { saveIntegration } from "../lib/settings.ts";
import { today } from "../lib/dates.ts";

const NAME = "E2E profile items", TEXT = "Laptop screens replaced the same day in Delhi.";
const place = (id) => { const p = PLACES.find((x) => x.id === id); return { location: name(id), title: p.title, address: p.address.join(", ") }; };
const post = (o = {}) => cleanPost({ text: TEXT, button: "LEARN_MORE", url: "https://laptopcare.example/", ...o }, today());
const png = (n) => { const b = Buffer.alloc(20000, n); b.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]); b.writeUInt32BE(1200, 16); b.writeUInt32BE(900, 20); return new File([b], `p${n}.png`, { type: "image/png" }); };
let c, savedGoogle, ai, asked = [], reply = () => "{}";

before(async () => {
  ai = http.createServer((req, res) => { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => { const q = JSON.parse(b), t = q.messages.map((m) => m.content).join("\n"); asked.push(t); res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ choices: [{ message: { content: reply(t) }, finish_reason: "stop" }] })); }); });
  await new Promise((r) => ai.listen(0, "127.0.0.1", r));
  Object.assign(process.env, { AI_API_KEY: "test", AI_BASE_URL: `http://127.0.0.1:${ai.address().port}/v1`, AI_MODEL: "test", APP_URL: "https://hub.example.com" });
  savedGoogle = await db.query.integrations.findFirst({ where: eq(integrations.provider, "google") });
  await db.delete(integrations).where(eq(integrations.provider, "google"));
  await saveIntegration("google", { accessToken: "t", refreshToken: "r", expiresAt: new Date(Date.now() + 3600000), accountLabel: "e2e@example.com" });
  await db.delete(clients).where(eq(clients.name, NAME));
  [c] = await db.insert(clients).values({ name: NAME, active: true, website: "https://laptopcare.example" }).returning();
  await saveLink(c.id, "gbp", configOf(["101", "102"].map(place)));
  await db.insert(seoKeywords).values([
    { clientId: c.id, keyword: "laptop screen replacement", searches: 900, verdict: "keep", priority: "high", gscPage: "https://laptopcare.example/screens" },
    { clientId: c.id, keyword: "free laptops", searches: 9000, verdict: "exclude" }]);
  await syncGbp(c);
});
after(async () => {
  ai.close();
  await db.delete(mediaUploads).where(eq(mediaUploads.clientId, c.id));
  await db.delete(clients).where(eq(clients.name, NAME));
  await db.delete(integrations).where(eq(integrations.provider, "google"));
  if (savedGoogle) await db.insert(integrations).values(savedGoogle);
});

test("a post sends nothing until it is approved, and only once", async () => {
  await draftItem(c, ["101", "102"], "post", post());
  assert.equal(posts["101"]?.length ?? 0, 0); assert.equal((await publishDueItems()).sent, 0);
  const { waiting } = await itemsOf(c.id); assert.equal(waiting.length, 2);
  assert.equal((await inboxCounts([c.id])).counts.profile, 2);
  const w = waiting.find((x) => x.location === "101");
  const r = await Promise.allSettled([approveItem(c.id, w.id, "o@example.com"), approveItem(c.id, w.id, "o@example.com")]);
  assert.equal(r.filter((x) => x.status === "fulfilled").length, 1); assert.equal(posts["101"].length, 1);
  assert.match(posts["101"][0].callToAction.url, /utm_campaign=business-profile-post/);
  await discardItem(c.id, waiting.find((x) => x.location === "102").id);
  await assert.rejects(draftItem(c, ["900"], "post", post()), /isn't linked/);
});
test("an approved post waits for its time; a refusal returns it to the list with the reason", async () => {
  await draftItem(c, ["101"], "post", post(), { at: new Date(Date.now() + 86400000) });
  const [w] = (await itemsOf(c.id)).waiting; assert.ok((await approveItem(c.id, w.id, "o")).later);
  assert.equal((await publishDueItems()).sent, 0); google.refuse = "Post not allowed.";
  assert.match((await publishDueItems(new Date(Date.now() + 2 * 86400000))).errors[0], /Post not allowed/); google.refuse = null;
  const [again] = (await itemsOf(c.id)).waiting; assert.match(again.error, /Post not allowed/);
  await approveItem(c.id, again.id, "o");
  assert.equal((await publishDueItems(new Date(Date.now() + 2 * 86400000))).sent, 1); assert.equal(posts["101"].length, 2);
});
test("a post's image: added, changed and removed; an approved post has to be approved again", async () => {
  const one = await savePhoto(c.id, png(7)), two = await savePhoto(c.id, png(8)), at = new Date(Date.now() + 5 * 86400000);
  await draftItem(c, ["101"], "post", post({ text: "A post that gets an image." }), { at });
  const find = async () => { const all = await itemsOf(c.id, "post"); return [...all.waiting, ...all.planned].find((x) => x.data.text === "A post that gets an image."); };
  const { id } = await find();
  await setPostImage(c.id, id, one); assert.equal((await find()).mediaId, one);
  await approveItem(c.id, id, "o@example.com"); assert.equal((await find()).status, "approved");
  await setPostImage(c.id, id, two);
  const back = await find(); assert.equal(back.status, "draft"); assert.equal(back.approvedBy, null); assert.equal(back.mediaId, two); assert.equal(back.scheduledAt.getTime(), at.getTime());
  await setPostImage(c.id, id, null); assert.equal((await find()).mediaId, null);
  await assert.rejects(setPostImage("00000000-0000-4000-8000-000000000000", id, one), /no longer waiting/);
  await discardItem(c.id, id);
});

test("a send that was cut off is never repeated by itself", async () => {
  await db.insert(gbpItems).values({ clientId: c.id, location: "101", kind: "post", data: post(), status: "sending", sentAt: new Date(Date.now() - 3600000) });
  const n = posts["101"].length; await publishDueItems();
  const [w] = (await itemsOf(c.id)).waiting; assert.match(w.error, /Check Google/); assert.equal(posts["101"].length, n); await discardItem(c.id, w.id);
});
test("photos: sent by link after approval, kept until Google has them, and removable", async () => {
  const id = await savePhoto(c.id, png(1)); await draftItem(c, ["101"], "photo", { category: "EXTERIOR" }, { mediaId: id });
  await db.update(mediaUploads).set({ createdAt: new Date(Date.now() - 5 * 86400000) }).where(eq(mediaUploads.id, id));
  await cleanupMedia(); assert.ok(await db.query.mediaUploads.findFirst({ where: eq(mediaUploads.id, id) }));
  await approveItem(c.id, (await itemsOf(c.id, "photo")).waiting[0].id, "o");
  assert.equal(media["101"][0].sourceUrl, `https://hub.example.com/api/media/${id}`); assert.deepEqual(media["101"][0].locationAssociation, { category: "EXTERIOR" });
  await assert.rejects(removeFromGoogle(c.id, `${name("900")}/media/x`), /isn't on a location/); await assert.rejects(removeFromGoogle(c.id, `${name("101")}/media/../reviews/r1`), /isn't on a location/);
  await removeFromGoogle(c.id, media["101"][0].name); assert.equal(media["101"].length, 0);
});
test("features: approved, sent, and undone", async () => {
  await draftAttributes(c, "101", (n) => ({ "attributes/url_instagram": ["https://instagram.com/care"], "attributes/pay_card": ["visa", "rupay"] })[n] ?? null);
  const [w] = (await profileChanges(c.id)).waiting; await approveProfileChange(w.id, "o");
  assert.deepEqual(Object.keys(attributes["101"]).sort(), ["attributes/pay_card", "attributes/url_instagram"]);
  await undoProfileChange(w.id); assert.deepEqual(attributes["101"], {});
});
test("writes what's missing from kept keywords only, as drafts, and nothing twice", async () => {
  posts["101"].length = 0; await db.delete(gbpItems).where(eq(gbpItems.clientId, c.id)); // no post yet
  const n = writes.length, [p] = await profilePlaces(c.id); asked = [];
  reply = (t) => /search terms/.test(t) ? '{"words":["repair"]}' : /numbered list/.test(t) ? '{"primary":null,"additional":[1]}' : /description of one Google/.test(t) ? `Test Laptop Care repairs laptops in Delhi. ${"The team checks the device and tells you the price first. ".repeat(9)}`
    : /Google Business Profile posts/.test(t) ? JSON.stringify({ posts: [{ text: `Laptop screen replacement in Delhi. ${TEXT}`, button: "LEARN_MORE", keyword: "laptop screen replacement" }, { text: "Call 98765 43210 now for repairs today", button: "CALL" }] })
      : /Prepare products/.test(t) ? '{"products":[{"name":"Laptop screen replacement","category":"Repairs","description":"New screens fitted.","keyword":"laptop screen replacement"}]}' : "nothing usable";
  const before = await profileReport(c, p); assert.deepEqual(before.keywords.map((k) => [k.keyword, k.usedIn]), [["laptop screen replacement", []]]);
  const r = await optimiseProfile(c, p, "");
  assert.deepEqual(r.done, ["categories", "description", "4 posts", "products"]); assert.match(r.failed[0], /^services:/);
  assert.ok(asked.some((t) => t.includes("laptop screen replacement"))); assert.ok(!asked.some((t) => t.includes("free laptops")));
  assert.equal(writes.length, n, "nothing sent");
  const { waiting } = await profileChanges(c.id); assert.deepEqual(waiting.map((w) => w.edit).sort(), ["categories", "description"]);
  const items = (await itemsOf(c.id, "post")).waiting; assert.equal(items.length, 1); assert.equal(items[0].data.url, "https://laptopcare.example/screens"); assert.ok(items[0].scheduledAt > new Date());
  await approveProfileChange(waiting.find((w) => w.edit === "categories").id, "o"); assert.equal(edited["101"].categories.additionalCategories.length, 1);
  const again = await optimiseProfile(c, p, "").catch((e) => ({ done: [], failed: [e.message] })); assert.deepEqual(again.done, []);
});
test("products: ticked off by hand, and a changed profile shows until someone checks it", async () => {
  const [p] = await productsOf(c.id); await markProduct(c.id, p.id, true); assert.ok((await productsOf(c.id))[0].doneAt);
  await productToGoogle(c, p.id, "101", "post"); await assert.rejects(productToGoogle(c, p.id, "101", "photo"), /Add a photo/);
  assert.deepEqual(await outsideEdits(c.id), []);
  edited["101"] = { ...edited["101"], phoneNumbers: { primaryPhone: "+91 90000 00000" } }; await syncGbp(c);
  assert.deepEqual((await outsideEdits(c.id)).map((o) => [o.id, o.changes.map((x) => x.what)]), [["101", ["Phone number"]]]);
  await acceptOutsideEdits(c.id, "101"); await syncGbp(c); assert.deepEqual(await outsideEdits(c.id), []);
});
test("the weekly post carries on after the ones already planned", async () => {
  const last = Math.max(...(await itemsOf(c.id, "post")).waiting.map((w) => w.scheduledAt?.getTime() ?? 0));
  assert.equal(await writePosts(c, "101", 1, ""), 1); assert.ok(Math.max(...(await itemsOf(c.id, "post")).waiting.map((w) => w.scheduledAt?.getTime() ?? 0)) - last >= 6.9 * 86400000);
});
