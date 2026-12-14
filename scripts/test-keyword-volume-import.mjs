import test from "node:test";
import assert from "node:assert/strict";
import { decodeFile, splitRow, parseAmount, parseSearches, parseVolumeFile, shareSeen } from "../lib/keyword-volume-import.ts";
import { explorerParams } from "../lib/gsc-store-math.ts";

const utf16 = (s) => { const b = Buffer.from(s, "utf16le"); return new Uint8Array([0xff, 0xfe, ...b]); };

// Keyword Planner "Download keyword ideas": UTF-16, tab separated, two title lines before the header.
const PLANNER = [
  "Keyword Stats 2026-12-10 at 10_15_31",
  "1 November 2025 - 31 October 2026",
  ["Keyword", "Currency", "Segmentation", "Avg. monthly searches", "Three month change", "YoY change", "Competition", "Competition (indexed value)", "Top of page bid (low range)", "Top of page bid (high range)", "Searches: Nov 2025", "Searches: Dec 2025", "Searches: Jan 2026"].join("\t"),
  ["gable top carton", "INR", "", "1000", "0%", "0%", "Low", "12", "4.50", "18.20", "880", "1000", "1300"].join("\t"),
  ["Gable  Top Carton", "INR", "", "999", "", "", "Low", "12", "", "", "", "", ""].join("\t"),
  ["milk carton packaging", "INR", "", "1K – 10K", "", "", "High", "80", "", "", "", "", ""].join("\t"),
  ["water in carton", "INR", "", "10 – 100", "", "", "", "", "", "", "", "", ""].join("\t"),
  ["", "INR", "", "50", "", "", "", "", "", "", "", "", ""].join("\t"),
  ["no number here", "INR", "", "", "", "", "", "", "", "", "", "", ""].join("\t"),
].join("\r\n");

test("reads a Keyword Planner download (UTF-16, tabs, ranges, monthly trend)", () => {
  const text = decodeFile(utf16(PLANNER));
  assert.ok(text.startsWith("Keyword Stats"));
  const r = parseVolumeFile(text);
  assert.equal(r.error, undefined);
  assert.equal(r.format, "Google Keyword Planner");
  assert.deepEqual(r.rows.map((x) => x.keyword), ["gable top carton", "milk carton packaging", "water in carton"]);
  const g = r.rows[0];
  assert.equal(g.searches, 1000); assert.equal(g.competition, "low"); assert.equal(g.competitionIndex, 12);
  assert.equal(g.lowBid, 4.5); assert.equal(g.highBid, 18.2);
  assert.deepEqual(g.trend, [880, 1000, 1300]);
  assert.equal(r.rows[1].searches, 3200, "1K–10K → middle on a log scale");
  assert.equal(r.rows[1].competition, "high");
  assert.equal(r.rows[2].searches, 32);
  assert.deepEqual(r.rows[2].trend, []);
  assert.equal(r.ranged, 2);
  assert.equal(r.skipped, 2, "blank keyword and missing number are skipped; the duplicate is not counted");
});

test("reads Semrush and Ahrefs style CSV (commas, quotes, CPC, density)", () => {
  const semrush = 'Keyword,Intent,Volume,Keyword Difficulty,CPC (USD),Competitive Density\n"paper cup, printed",Commercial,"1,900",34,0.45,0.82\nkraft box,Commercial,720,20,0.30,0.20\n';
  const r = parseVolumeFile(decodeFile(new TextEncoder().encode("﻿" + semrush)));
  assert.equal(r.format, "Semrush / Ahrefs");
  assert.deepEqual(r.rows[0], { keyword: "paper cup, printed", searches: 1900, competition: "high", competitionIndex: 82, lowBid: 0.45, highBid: 0.45, trend: [] });
  assert.equal(r.rows[1].competition, "low");
  const ahrefs = "Keyword\tVolume\tKD\tCPC\nbox printing\t2.4K\t5\t1.2\n";
  const a = parseVolumeFile(ahrefs);
  assert.equal(a.rows[0].searches, 2400);
});

test("explains a file without the needed columns", () => {
  const r = parseVolumeFile("Name,Phone\nA,1\n");
  assert.equal(r.rows.length, 0);
  assert.match(r.error, /Keyword/);
});

test("numbers, ranges and quoted cells", () => {
  assert.deepEqual(splitRow('a,"b, c","say ""hi""",', ","), ["a", "b, c", 'say "hi"', ""]);
  assert.equal(parseAmount("1,200"), 1200); assert.equal(parseAmount("₹45.50"), 45.5); assert.equal(parseAmount("1.5M"), 1500000); assert.equal(parseAmount("abc"), null);
  assert.deepEqual(parseSearches("0 – 10"), { searches: 5, ranged: true });
  assert.deepEqual(parseSearches("100K – 1M"), { searches: 320000, ranged: true });
  assert.deepEqual(parseSearches("< 10"), { searches: 5, ranged: true });
  assert.deepEqual(parseSearches("—"), { searches: null, ranged: false });
  assert.deepEqual(parseSearches("320"), { searches: 320, ranged: false });
});

test("share of searches seen, capped and safe", () => {
  assert.equal(shareSeen(500, 28, 1000), 54);
  assert.equal(shareSeen(5000, 28, 1000), 100);
  assert.equal(shareSeen(10, 28, 0), null);
  assert.equal(shareSeen(10, 28, null), null);
});

test("Search data screen reads the volumes view, unseen filter and volume sort", () => {
  const p = explorerParams({ view: "volumes", unseen: "1", sort: "volume" });
  assert.equal(p.view, "volumes"); assert.equal(p.unseen, true); assert.equal(p.sort, "volume");
  assert.equal(explorerParams({ sort: "bogus" }).sort, "clicks");
});
