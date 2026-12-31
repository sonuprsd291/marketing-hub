/**
 * How the client report is laid out, as far as that can be told without a browser: it fits a 360px phone with a gap between all columns,
 * by width alone because email apps drop the style sheet, and its PDF never cuts a line or leaves a heading behind.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { renderReportHtml } from "../lib/report-html.ts";
import { emptyTotals } from "../lib/metrics.ts";

// ─── Reports with every part filled in ──────────────────
const t = (o = {}) => ({ ...emptyTotals(), ...o }), MONTH = { start: "2026-11-01", end: "2026-11-30" }, BEFORE = { start: "2026-10-01", end: "2026-10-31" };
const SHORT = { name: "First service, all areas", page: "/services/first", words: "New page about the first service" }, WORD = "one_name_without_a_space".repeat(4), LONG = { name: WORD, page: `/${WORD}`, words: WORD };
/** `k`: how big the numbers are. `x`: names, addresses and texts. */
const both = (k) => { const all = (k) => t({ spend: 68450 * k, clicks: 5120 * k, impressions: 402000 * k, positionSum: 5700000 * k, leads: 211 * k, purchases: 184 * k, purchaseRevenue: 212400 * k, sessions: 41200 * k, users: 33800 * k, conversions: 214 * k, revenue: 312400 * k }); return { cur: all(k), prev: all(k * 0.9) }; };
const page = (x, k, o) => ({ page: x.page, clicks: 612 * k, leads: 24 * k, prevLeads: 19 * k, search: 15 * k, won: 3 * k, worked: true, ...o });
const pageLeads = (x, k, { clicks = 612 * k, won = 3 * k, source = "crm" } = {}) => ({ source, rows: [page(x, k, { page: "/", clicks, won, worked: false }), page(x, k, { clicks, won })], more: 3, total: 96 * k, prevTotal: 81 * k, search: 52 * k, noPage: 14, quiet: [{ page: x.page, clicks: 118 }] });
const seo = (x, k) => ({
  ...both(k), topKeywords: [{ query: x.words, clicks: 412 * k, impressions: 9800 * k, position: 12.4 }],
  targets: [[4.2, 6.1, 1.9, 900], [null, 38.2, null, 0], [null, null, null, 4]].map(([position, prevPosition, change, impressions]) => ({ keyword: x.words, main: true, position, prevPosition, change, impressions, prevImpressions: 4 })),
  keywords: { bands: [{ label: "51 and lower", keywords: 1204 * k, prevKeywords: 1310 * k }], enteredTop10: 12, leftTop10: 9, improved: [{ query: x.words, prevPosition: 31.5, position: 12.4 }], declined: [{ query: x.words, prevPosition: 8.1, position: null }] },
});
const profile = (k) => ({ calls: 312 * k, directions: 518 * k, websiteClicks: 204 * k, views: 8420 * k, days: 27 });
const local = (x, k) => ({ period: MONTH, days: 27, wanted: 30, cur: profile(k), prev: profile(k), newReviews: 14, prevReviews: 9, newAverage: 4.6, rating: { avg: 4.7, n: 1286 }, branches: [1, 2].map(() => ({ label: x.name, cur: profile(k), prev: profile(k), newReviews: 6, rating: 4.7 })), searches: { month: "2026-11", lists: ["", x.name].map((label) => ({ label, rows: [{ keyword: x.words, people: "under 15" }] })) } });
const seoWork = (x, k) => ({
  verified: 9, inProgress: 4, items: [{ page: x.page, what: "Search title", before: x.words, after: x.words }], results: { pages: 26, compared: 26, clicks: 184 * k, improved: 14, worse: 11, unclear: 1 }, health: { now: 86, before: 74, fixed: 21, open: 13, scanned: true, scannedBefore: true }, bing: both(k),
  sop: { done: [{ page: x.page, keyword: x.words, action: "Rewrite the page" }], next: [{ page: "New page", keyword: x.words, action: "Create a new page" }], ai: { checks: 20, present: 7, share: 35, topSources: [{ site: "example.org", n: 5 }] } },
});
const link = (x) => [{ url: `https://example.com${x.page}`, label: null }, { url: "https://example.com/2", label: "Open" }];
const work = (x) => ({ total: 12, brief: [["12 tasks completed", x.words], ["12 days of ongoing work", x.words]].map(([label, text]) => ({ key: label, label, examples: [text, "Second example"] })), groups: [{ key: "tasks", label: "Tasks completed", items: [{ day: "2026-11-28", what: x.words, detail: x.words, links: link(x) }] }] });
const workDone = (x) => ({ done: 9, inProgress: 2, byService: [{ label: "SEO", n: 9 }], items: [{ day: "2026-11-28", service: "SEO", title: x.words, links: link(x) }], ongoing: [{ service: "SEO", title: x.words, repeats: "every day", days: 12, links: link(x) }] });
const report = (o) => ({ type: "monthly", client: { name: "Business A", currency: "INR", website: null, businessType: "lead_gen" }, period: MONTH, previous: BEFORE, seoPeriod: MONTH, social: { published: 6, included: true }, alerts: [], ...o });
const ads = (x, k, n = 1) => ({ ...both(k), campaigns: Array.from({ length: n }, () => ({ name: x.name, spend: 18250 * k, clicks: 1840 * k, impressions: 90000 * k, leads: 61 * k, revenue: 0, purchases: 61 * k, purchaseRevenue: 70000 * k })) });
const business = (x, k, o) => report({ meta: ads(x, k, 3), googleAds: ads(x, k), seo: seo(x, k), local: local(x, k), pageLeads: pageLeads(x, k), seoWork: seoWork(x, k), analytics: both(k), work: work(x), ...o });
const shop = (x, k) => business(x, k, { client: { name: "Shop A", currency: "INR", website: null, businessType: "ecommerce" }, ecommerce: { ...both(k), spend: 136900 * k, previousSpend: 123000 * k }, local: undefined, pageLeads: pageLeads(x, k, { clicks: null, won: 0, source: "ga4" }) });
const group = (x, k) => report({ businesses: [["Business A", business(x, k)], [x.name, shop(x, k)]].map(([name, data], i) => ({ id: String(i), name, website: `https://www.example.com${x.page}`, data })) });
const old = (x, k) => business(x, k, { work: undefined, workDone: workDone(x), pageLeads: pageLeads(x, k, { won: 0 }) });
const html = (data, x = SHORT) => renderReportHtml({ agency: x.name, footer: x.words, data, summary: `### Summary\n${x.words}\n\n### Wins\n- ${x.words}`, clientName: x.name });
const KINDS = { "one business": business, "several businesses": group, "a shop": shop, "a report from before the work log": old };
/** Every kind of report: as usual, with very long names and addresses, and with numbers 180 times as big. */
const REPORTS = Object.entries(KINDS).flatMap(([kind, make]) => [[kind, SHORT, 1], [`${kind}, long names`, LONG, 1], [`${kind}, big numbers`, SHORT, 180]].map(([name, x, k]) => [name, html(make(x, k), x)]));

// ─── Reading and measuring one ──────────────────────────
/** The report as a tree, each tag with its own style. The style sheet is left out, as email apps do. */
function read(html) {
  const root = { tag: "", attr: {}, style: {}, kids: [] };
  let at = root;
  for (const [, end, tag, attrs, words] of html.slice(html.indexOf("<body")).matchAll(/<(\/?)(\w+)([^>]*)>|([^<]+)/g)) {
    if (words) at.kids.push(words.replace(/&\w+;/g, "&"));
    else if (end) { if (tag === at.tag) at = at.up; else if (at.tag) assert.fail(`<${at.tag}> is closed by </${tag}>`); }
    else {
      const attr = Object.fromEntries([...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
      at.kids.push(at = { tag, attr, style: Object.fromEntries((attr.style ?? "").split(";").filter(Boolean).map((s) => s.split(":"))), kids: [], up: at });
    }
  }
  return root;
}
const tags = (node) => node.kids.filter((k) => typeof k !== "string"), all = (node, tag) => tags(node).flatMap((k) => [...(k.tag === tag ? [k] : []), ...all(k, tag)]);
const said = (node) => (typeof node === "string" ? node : node.kids.map(said).join(" ")).replace(/\s+/g, " ").trim();
const deep = (node) => { let n = 0; for (let up = node.up; up; up = up.up) n += up.tag === "table"; return n; };
const isLine = (tr) => tr.style["border-top"] === "1px solid #f3f4f6", flows = (td) => td.style.display === "inline-block";
/** Room a tag keeps free inside and outside, left and right. A cell without a padding of its own has its table's. */
function free({ tag, style, attr, up }) {
  const sides = (v) => { const p = String(v ?? 0).split(" ").map(parseFloat); return [p[3] ?? p[1] ?? p[0], p[1] ?? p[0]]; }, border = (style.border ? 1 : 0), list = tag === "ul" && !style.padding ? 40 : 0;
  const [left, right] = sides(style.padding ?? (tag === "td" ? up.up.attr.cellpadding : attr.none)), [before, after] = sides(style.margin);
  return { left: parseFloat(style["padding-left"] ?? left + list), right: parseFloat(style["padding-right"] ?? right), more: before + after + 2 * border + parseFloat(style["border-left"] ?? 0) };
}
/** A letter's width in Arial, or a little more: 1 is the font size. */
const letter = (c) => (/[MW%@—★]/.test(c) ? 0.95 : /[A-Z&+−<>=]/.test(c) ? 0.72 : /[mw]/.test(c) ? 0.83 : /[\sijltfI.,:;'’|!·()/-]/.test(c) ? 0.33 : 0.56);
/**
 * The least width a part of the report needs when it gets `room`. `tight` collects the tables that need more than they get: on a phone those
 * make the whole report scroll sideways. Cells that flow (inline-block) go below each other, all others stay side by side.
 */
function least(node, room, tight, font = { size: 14 }) {
  if (typeof node === "string") {
    const pieces = font.whole ? [node] : font.breaks ? [...node] : node.split(/[ \n\u2002]/), text = font.upper ? (s) => s.toUpperCase() : (s) => s;
    return Math.max(...pieces.map((w) => [...text(w)].reduce((n, c) => n + letter(c) + font.apart, 0) * font.size * (font.bold ? 1.07 : 1)));
  }
  const { tag, style, attr } = node, { left, right, more } = free(node), inside = room - left - right - more;
  const f = { size: parseFloat(style["font-size"] ?? font.size), apart: parseFloat(style["letter-spacing"] ?? font.apart ?? 0), upper: style["text-transform"] ? style["text-transform"] === "uppercase" : font.upper, bold: tag === "strong" || (style["font-weight"] ? +style["font-weight"] > 500 : font.bold), whole: style["white-space"] ? style["white-space"] === "nowrap" : font.whole, breaks: style["word-break"] ? style["word-break"] !== "normal" : font.breaks };
  let need = Math.max(0, ...node.kids.map((k) => (tag === "tr" ? 0 : least(k, inside, tight, f))));
  if (tag === "table") {
    const rows = tags(node).map((tr) => tags(tr).map((td) => ({ flows: flows(td), need: least(td, inside, tight, { ...f, ...(tr.style["font-size"] && { size: parseFloat(tr.style["font-size"]) }), upper: f.upper || tr.style["text-transform"] === "uppercase", apart: parseFloat(tr.style["letter-spacing"] ?? f.apart) }) })));
    const columns = []; for (const row of rows) row.forEach((c, i) => { if (!c.flows) columns[i] = Math.max(columns[i] ?? 0, c.need); });
    // A table of 101% may be that much wider than its room: only the padding at its end stands out.
    const all = columns.reduce((a, b) => a + b, 0);
    need = Math.max(attr.width === "101%" ? all / 1.01 : all, ...rows.flat().filter((c) => c.flows).map((c) => c.need));
    if (need > room + 0.01) tight.push(`${Math.ceil(need - room)}px too wide: ${said(node).slice(0, 70)}`);
  }
  if (flows(node)) need = Math.max(need, Math.min(parseFloat(style.width ?? 0), style["max-width"] === "100%" ? inside + left + right : Infinity), (parseFloat(style["min-width"] ?? 0) / 100) * room);
  return need + left + right + more;
}
const tooWide = (html, screen) => { const tight = []; const need = least(read(html), screen, tight); return need > screen + 0.01 && !tight.length ? [`the report needs ${Math.ceil(need)}px`] : tight; };
/** The room of every row when the report has `screen` to itself. */
const rowsIn = (html, screen) => { const out = []; const walk = (node, room) => { const { left, right, more } = free(node), inside = Math.min(room, node.style["max-width"] === "640px" ? 640 : room) - left - right - more; for (const k of tags(node)) { if (k.tag === "tr") out.push([k, inside]); walk(k, inside); } }; walk(read(html), screen); return out; };

// ─── Phones ─────────────────────────────────────────────
test("the whole report fits a 360px phone without the style sheet: every kind of client, long names and big numbers", () => {
  for (const [name, h] of REPORTS) assert.deepEqual(tooWide(h, 360), [], name);
});

test("two columns beside each other always keep a gap, so headings and figures never run together", () => {
  for (const [name, h] of REPORTS) {
    const beside = all(read(h), "tr").flatMap((tr) => { const cells = tags(tr); return cells.slice(1).filter((td, i) => !flows(td) || !flows(cells[i])).map((td) => [cells[cells.indexOf(td) - 1], td]); });
    assert.ok(beside.length > 40, name);
    for (const [a, b] of beside) assert.ok(free(a).right + free(b).left >= 6, `${name}: "${said(a)}" and "${said(b)}"`);
  }
});

test("a long line is a text and its numbers: beside each other on a computer, below each other on a phone, in the same columns on every line", () => {
  for (const [name, h] of REPORTS) {
    let tables = 0;
    for (const [tr, room] of rowsIn(h, 1000)) {
      const cells = tags(tr); if (!cells.length || tr.style.display !== "block") continue;
      const width = cells.reduce((n, td) => { const { left, right } = free(td); return n + parseFloat(td.style.width) + left + right; }, 0);
      assert.ok(cells.every((td) => flows(td) && td.style["max-width"] === "100%"), `${name}: ${said(tr)}`); assert.ok(width <= room && width > room - 20, `${name}: ${width} of ${room}px, ${said(tr)}`);
      const [numbers] = all(tr, "table"); if (!numbers) continue;
      const shape = (row) => tags(all(row, "tr")[0]).map((td) => td.attr.width ?? ""), first = tags(tr.up)[0];
      assert.deepEqual([shape(tr), cells.map((td) => td.style.width)], [shape(first), tags(first).map((td) => td.style.width)], `${name}: ${said(tr)}`); tables += tr === first;
    }
    assert.ok(tables >= 7, name);
  }
});

test("the boxes at the top stand two on a line on a phone, the longer ones of the SEO work one on a line, and all beside each other on a computer", () => {
  const h = html(business(SHORT, 1)), [cards, boxes] = ["kpi-cards", "work-cards"].map((kind) => all(read(h), "table").find((x) => x.attr.class?.includes(kind)));
  const need = (table) => all(table, "td").map((td) => { assert.ok(flows(td)); return least(td, 280, []); });
  assert.equal(all(cards, "td").length, 4); assert.ok(need(cards).every((n) => 2 * n <= 280), `${need(cards)}`);
  assert.equal(all(boxes, "td").length, 3); assert.ok(need(boxes).every((n) => n > 140 && n <= 280), `${need(boxes)}`);
  assert.match(h, /@media\(min-width:521px\)\{table\.cards\{[^}]*\}(?:[^{}]*\{[^}]*\})*?table\.cards td\{display:table-cell!important/);
});

test("a very long word or address may break; short words stay whole", () => {
  const work = (x) => { const h = html(business(x, 1), x); return h.slice(h.indexOf(">SEO work this period<"), h.indexOf(">Bing search<")); };
  assert.match(work(LONG), /word-break:break-word">one_name_without_a_space/); assert.doesNotMatch(work(SHORT), /word-break:break-word/, "or a phone shows \"New pa-ge\"");
});

test("\"Enquiries by page\" keeps every column it has numbers for", () => {
  for (const [o, columns] of [[{}, ["Google clicks", "Enquiries", "Before", "From search", "Won"]], [{ won: 0 }, ["Google clicks", "Enquiries", "Before", "From search"]], [{ clicks: null }, ["Enquiries", "Before", "From search", "Won"]], [{ clicks: null, won: 0 }, ["Enquiries", "Before", "From search"]]]) {
    const h = html(report({ pageLeads: pageLeads(LONG, 1, o) })), [head, home, page] = tags(all(read(h), "table").find((x) => x.attr.class === "numbers")), cells = (tr) => { const [text, numbers] = tags(tr); return [said(text), ...all(numbers, "td").map(said)]; };
    assert.deepEqual(cells(head), ["Page", ...columns]); assert.equal(cells(home)[0], "Home page"); assert.equal(cells(home)[1 + columns.indexOf("Enquiries")], "24"); assert.match(cells(page)[0], /^\/one_name.* we worked on this$/);
    assert.deepEqual(tooWide(h, 360), [], columns.join(", "));
  }
});

// ─── The PDF ────────────────────────────────────────────
/** What the style sheet says for print, as [selector, style]. */
const print = (h) => [...h.match(/@media print\{((?:[^{}]*\{[^{}]*\})*)\}/)[1].matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, list, style]) => list.split(",").map((selector) => [selector.trim(), style]));

test("PDF: only the lines of the data tables are kept whole. The rows around them hold the report, so page 1 is never left empty", () => {
  for (const [name, h] of REPORTS) {
    const kept = print(h).filter(([, style]) => /(page-)?break-inside:\s*avoid/.test(style)).map(([selector]) => selector);
    assert.deepEqual(kept, ["table table table tr"], name); assert.doesNotMatch(h.slice(h.indexOf("<body")), /break-inside/, name);
    const rows = all(read(h), "tr"), whole = rows.filter((tr) => deep(tr) >= 3);
    assert.ok(rows.filter(isLine).length > 20 && rows.filter(isLine).every((tr) => whole.includes(tr)), `${name}: every line of a data table is kept whole`);
    for (const tr of whole) assert.ok(!all(tr, "h2").length && !all(tr, "h3").length && all(tr, "tr").length < 2, `${name}: a row with a whole section must be able to break`);
  }
});

test("PDF: a heading, the text under it and the column headings stay with the first line of their table", () => {
  const stays = (node) => /^h[23]$/.test(node.tag) || node.style["page-break-after"] === "avoid";
  for (const [name, h] of REPORTS) {
    for (const tag of ["h2", "h3"]) assert.ok(print(h).some(([selector, style]) => selector === tag && /page-break-after:avoid/.test(style)), `${name}: ${tag}`);
    const tables = all(read(h), "table").filter((x) => tags(x).some(isLine));
    assert.ok(tables.length > 12, name);
    for (const x of tables) {
      const [first] = tags(x), beside = tags(x.up), before = beside[beside.indexOf(x) - 1];
      if (!isLine(first)) assert.ok(stays(first), `${name}: column headings "${said(first)}"`);
      // The lists of searches follow each other under one heading.
      assert.ok(before && (stays(before) || before.tag === "table"), `${name}: what stands above "${said(x).slice(0, 60)}"`);
      const above = beside[beside.indexOf(before) - 1]; if (before.tag === "p" && before.kids.length > 1) assert.ok(above && stays(above), `${name}: the heading above "${said(before)}"`);
    }
  }
});
