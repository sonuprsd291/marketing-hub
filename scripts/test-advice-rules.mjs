import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { adviceFor, changeHits, ideaSuggestion, newHits, ruleText, snippetHits } from "../lib/advice-rules.ts";

// Made-up clients: one shop, one local service, one B2B maker. None of these words are in the code.
const base = { website: "https://shop.test", services: [], rules: [], keywords: [] };
const kw = (keyword, verdict, page = null, reason = null) => ({ keyword, verdict, page, reason });
const kinds = (h) => h.map((x) => x.kind);

const shop = adviceFor({ ...base, name: "Fern Shop", profile: { offerings: "Clay pots, plant stands", antiOffer: "Never offer plastic planters", avoid: "Never say organic or handmade", competitors: "PotKing" }, keywords: [kw("clay pots", "keep", "https://shop.test/clay-pots/"), kw("repair clay pots", "exclude", null, "not_sold")] });
const repair = adviceFor({ ...base, name: "Mend Co", website: "https://mend.test", profile: { offerings: "Repair of pots", avoid: "Do not claim to be an authorised Zenbo repair centre", languages: "English" }, keywords: [kw("repair clay pots", "keep", "https://mend.test/repair/"), kw("clay pots", "exclude", null, "not_sold")] });
const blank = adviceFor({ ...base, name: "New Co", profile: null });

test("the same search is right for one client and wrong for another", () => {
  assert.equal(shop.keyword("clay pots"), null);
  assert.equal(repair.keyword("clay pots").kind, "excluded");
  assert.equal(shop.keyword("repair clay pots").kind, "excluded");
  assert.equal(repair.keyword("repair clay pots"), null);
});
test("a keyword decision is matched whatever its capitals and spaces", () => assert.equal(shop.keyword("  Repair  Clay Pots ").kind, "excluded"));
test("profile rules apply to searches nobody has decided on", () => {
  assert.equal(shop.keyword("plastic planters online").kind, "not_sold");
  assert.equal(shop.keyword("potking pots").kind, "competitor");
  assert.equal(repair.keyword("plastic planters online"), null, "another client's rule never applies");
});
test("a title or brief that says what the client must not say is caught", () => {
  assert.deepEqual(kinds(shop.check({ title: "Organic pots for your balcony" })), ["never_say"]);
  assert.deepEqual(kinds(shop.check({ text: "Tell readers that every pot is handmade in our studio." })), ["never_say"]);
  assert.deepEqual(shop.check({ text: "Our pots are not handmade: they are machine pressed." }), [], "denying it obeys the rule");
});
test("proof the profile does not have is never suggested", () => {
  assert.deepEqual(kinds(shop.check({ text: "Add customer testimonials near the button." })), ["proof"]);
  assert.deepEqual(kinds(shop.check({ text: "Include a case study and award-winning claims." })), ["proof", "proof"]);
  assert.deepEqual(kinds(shop.check({ text: "Say that 95% of customers come back." })), ["proof"]);
  const proven = adviceFor({ ...base, name: "Proud Co", profile: { keyFacts: "Won the 2025 Craft Award. Rated 4.8 from 210 reviews. Case study: school project." } });
  assert.deepEqual(proven.check({ text: "Show the testimonials, the award and the case study." }), []);
});
test("ordinary numbers are not statistics", () => assert.deepEqual(shop.check({ title: "Clay pots 20% off, 30 cm" }), []));
test("only the client's content languages, and only when they are set", () => {
  assert.deepEqual(kinds(repair.check({ title: "मिट्टी के बर्तन" })), ["language"]);
  assert.deepEqual(shop.check({ title: "मिट्टी के बर्तन" }), [], "no languages in the profile: not guessed");
});
test("work goes to the page approved for the keyword", () => {
  assert.deepEqual(kinds(shop.check({ title: "All about clay pots", keywords: ["clay pots"], newPage: true })), ["other_page"]);
  assert.deepEqual(kinds(shop.check({ title: "Clay pots", keywords: ["clay pots"], page: "https://shop.test/blog/pots" })), ["other_page"]);
  assert.deepEqual(shop.check({ title: "Clay pots", keywords: ["clay pots"], page: "https://www.shop.test/clay-pots" }), [], "www and the last slash don't matter");
});
test("the client's own rule is shown beside a search it concerns", () => {
  assert.deepEqual(repair.remind("zenbo repair centre"), ["Avoid: claiming to be an authorised Zenbo repair centre"]);
  assert.deepEqual(repair.remind("plant stands"), []);
});
test("a client with no rules says so and nothing is guessed", () => {
  assert.deepEqual(blank.known, { profile: false, keywords: false });
  assert.deepEqual(blank.check({ title: "Clay pots", keywords: ["clay pots"], newPage: true }), []);
});
test("a saved draft is judged by today's rules", () => {
  const ch = { field: "title", before: "Clay pots", after: "Glazed clay pots" };
  assert.deepEqual(changeHits(shop, ch), []);
  const later = adviceFor({ ...base, name: "Fern Shop", profile: { avoid: "Never say glazed" } });
  assert.deepEqual(kinds(changeHits(later, ch)), ["never_say"]);
});
test("a change is not blamed for what the page already says", () => {
  assert.deepEqual(newHits(shop, { text: "Organic clay. New sizes." }, { text: "Organic clay." }), []);
  const plan = (before, after) => JSON.stringify({ edits: [{ before, after }] });
  assert.deepEqual(kinds(changeHits(shop, { field: "content", before: "", after: plan("Old text.", "Now handmade.") })), ["never_say"]);
});
test("codes and addresses are not read as wording", () => assert.deepEqual(changeHits(shop, { field: "redirect", before: "", after: "https://shop.test/handmade" }), []));
test("a title rewrite is judged on the new options, not the title it replaces", () => {
  const idea = { type: "ctr_rewrite", title: "Handmade clay pots", keywords: ["clay pots"], data: { page: "https://shop.test/clay-pots/", targetKeyword: "clay pots", variants: [{ title: "Clay pots in 6 sizes", description: "See the range." }] } };
  assert.deepEqual(shop.check(ideaSuggestion(idea)), []);
  idea.data.variants.push({ title: "Organic clay pots", description: "x" });
  assert.deepEqual(kinds(shop.check(ideaSuggestion(idea))), ["never_say"]);
});
test("automatic approval and scheduled sending go through the check", () => {
  const ch = readFileSync("lib/onpage/changes.ts", "utf8");
  assert.equal(ch.match(/await stillAllowed\(/g).length, 3, "approve, hold and release");
  assert.match(readFileSync("lib/editorial.ts", "utf8"), /articleProblems\(\[entry\]\)[\s\S]*status:'delivering'/);
});
test("a ban on a kind of claim is read from the profile, and only applies to that client", () => {
  const care = adviceFor({ ...base, name: "Balm Co", profile: { compliance: "No health or cure claims" } }), say = (t) => kinds(care.check({ title: t }));
  assert.deepEqual(say("Balm that visibly reduces the appearance of scars"), ["never_say"]);
  assert.deepEqual(say("Health benefits of balm"), ["never_say"]);
  assert.deepEqual(say("Balm in three sizes"), []);
  assert.deepEqual(blank.check({ title: "Balm that reduces scars" }), []);
  const careful = adviceFor({ ...base, name: "Pot Lab", profile: { compliance: "Health claims need a source" } });
  assert.deepEqual(careful.check({ title: "Health benefits of plants" }), [], "a note that bans nothing is not a ban");
});
test("British and American spelling are the same word", () => {
  assert.ok(repair.check({ title: "Your authorized Zenbo repair center" }).length);
  assert.deepEqual(repair.remind("zenbo repair center"), repair.remind("zenbo repair centre"));
  assert.ok(repair.remind("zenbo repair center").length);
});
test("a word that waits for a yes, and a figure that must not be given", () => {
  const c = adviceFor({ ...base, name: "Glaze Co", profile: { avoid: "Use 'lead-free' only once the lab confirms\nNo hardness figure for the range" } });
  assert.deepEqual(kinds(c.check({ title: "Lead-free pots" })), ["never_say"]);
  assert.deepEqual(kinds(c.check({ title: "Pots with hardness of 7" })), ["never_say"]);
  assert.deepEqual(c.check({ title: "Hardness explained" }), []);
});
test("a rule always starts with Avoid or Always", () => {
  assert.equal(ruleText("Never say glazed", true), "Avoid: saying glazed");
  assert.equal(ruleText("Calling the pots unbreakable", true), "Avoid: calling the pots unbreakable");
  assert.equal(ruleText("Avoid: the word cheap.", true), "Avoid: the word cheap");
  assert.equal(ruleText("Don't put prices in titles", false), "Avoid: putting prices in titles");
  assert.equal(ruleText("Mention the 2-year warranty", false), "Always: mention the 2-year warranty");
  assert.equal(ruleText("Use 'lead-free' only once the lab confirms", true), "Always: use 'lead-free' only once the lab confirms");
});
test("a rule is not shown on unrelated work just because it names what the client sells", () => {
  const c = adviceFor({ ...base, name: "Pot Lab", profile: { offerings: "Clay pots, plant stands", avoid: "Calling the clay pots unbreakable\nNever say 'fully waterproof'" } });
  assert.deepEqual(c.remind("clay pots price"), []);
  assert.deepEqual(c.remind("unbreakable clay pots"), ["Avoid: calling the clay pots unbreakable"]);
  assert.deepEqual(c.remind("waterproof pots"), [], "only the whole phrase");
  assert.equal(c.remind("fully waterproof pots").length, 1);
});
test("an unproven leading claim is caught, an ordinary search is not", () => {
  const c = (profile) => adviceFor({ ...base, name: "Pot Lab", profile: { offerings: "Clay pots", ...profile } }), t = (x, p = {}) => kinds(c(p).check({ title: x }));
  assert.deepEqual(t("India's leading clay pot brand"), ["proof"]);
  assert.deepEqual(t("The No. 1 pot supplier"), ["proof"]);
  assert.deepEqual(t("Largest clay pot manufacturer"), ["proof"]);
  assert.deepEqual(t("India's leading clay pot brand", { keyFacts: "Named market leader by a trade body in 2025" }), []);
  for (const ok of ["Best clay pots for balconies", "Large clay pots", "Clay pot size no. 12", "Steps leading to the garden"]) assert.deepEqual(t(ok), [], ok);
});
test("each title option is judged on its own", () => {
  assert.deepEqual(snippetHits(shop, { title: "Clay pots in 6 sizes", description: "See the range.", keyword: "clay pots" }), []);
  assert.match(snippetHits(shop, { title: "Clay pots", description: "All handmade.", keyword: "clay pots" })[0].text, /handmade/i);
  assert.match(readFileSync("app/(app)/seo/ctr-actions/actions.ts", "utf8"), /snippetHits\([\s\S]*Not saved: this version breaks/);
  assert.match(readFileSync("app/(app)/onpage/actions.ts", "utf8"), /snippetHits\([\s\S]*Not sent: this version breaks/);
});
