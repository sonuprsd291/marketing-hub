import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import ts from "typescript";

/**
 * Every box a person types in says what to type and how: one per line, a number, a full web address.
 * The note sits under the box: `hint` on Field, SettingRow and Inline, `help` on the client form's Q, or a `field-note`.
 * One `field-note` can explain a whole list of the same boxes, such as a row for each day.
 * A search, a filter, or a one-line box in a toolbar or table (no label above it) may say it inside the box instead.
 */
const EXPLAINED = {
  "components/map-parts.tsx textarea": "Inline: each place that uses it gives the hint, and is checked there",
  "components/map-parts.tsx input": "Inline: each place that uses it gives the hint, and is checked there",
  "components/password-input.tsx input": "PasswordInput: each place that uses it is checked there",
  "components/research-screen.tsx word": "the label says the exact word to type",
};
/** Boxes that take a list, and the word that says how to separate it. */
const LISTS = [
  ["components/ctr-rewriter.tsx", "keywords", /comma/], ["components/article-workspace.tsx", "keywords", /comma/], ["components/channel-workbench.tsx", "keywords", /comma/],
  ["components/seo-sop.tsx", "urls", /per line/], ["components/seo-sop.tsx", "competitors", /per line/], ["components/seo-sop.tsx", "questions", /per line/], ["components/seo-sop.tsx", "sources", /per line/], ["components/seo-sop.tsx", "sameAs", /per line/],
  ["components/technical-seo.tsx", "pages", /per line/], ["components/search-data.tsx", "keywords", /per line/], ["components/rank-tracker.tsx", "keywords", /per line/], ["components/keyword-research.tsx", "seeds", /per line/],
  ["components/research-parts.tsx", "Keywords, one per line", /per line/], ["components/map-ranking.tsx", "keywords", /per line/], ["components/gbp-profile.tsx", "services", /per line/], ["components/local-pages.tsx", "notes", /per line/],
  ["components/social-ideas.tsx", "competitors", /per line/], ["components/social-ideas.tsx", "keywords", /per line/], ["components/creators-page.tsx", "usernames", /per line/],
  ["components/client-onboarding.tsx", "sitemapUrl", /per line/], ["components/client-onboarding.tsx", "goals", /per line/], ["components/client-onboarding.tsx", "brandTerms", /per line/], ["components/client-onboarding.tsx", "notBrand", /per line/],
];

const files = (dir) => readdirSync(new URL(`../${dir}/`, import.meta.url), { recursive: true }).map((f) => `${dir}/${String(f).replaceAll("\\", "/")}`).filter((f) => f.endsWith(".tsx"));
const TYPED = new Set(["text", "email", "url", "number", "password", "tel", "search"]), HOLDS = new Set(["Field", "SettingRow", "Q", "Cost", "label"]);
const openOf = (n) => (ts.isJsxElement(n) ? n.openingElement : ts.isJsxSelfClosingElement(n) ? n : null);
const attrs = (tag) => new Map(tag.attributes.properties.filter((p) => ts.isJsxAttribute(p)).map((p) => [p.name.getText(), p.initializer ? p.initializer.getText().replace(/^\{?["'`]?|["'`]?\}?$/g, "") : "true"]));
const isNote = (n) => { const t = openOf(n); return !!t && (/\bfield-note\b/.test(attrs(t).get("className") ?? "") || /^[A-Z_]*NOTE$/.test(t.tagName.getText())); };
/** The notes among these nodes, looking inside {…} and fragments but not inside other elements. */
const notes = (nodes) => nodes.flatMap((n) => { const out = []; const look = (x) => { if (openOf(x)) { if (isNote(x)) out.push(x.getText()); return; } if (ts.isIdentifier(x) && /^[A-Z_]+_NOTE$/.test(x.getText())) out.push(x.getText()); ts.forEachChild(x, look); }; look(n); return out; });

/** The typed boxes of one file: where they are, their name, and how each one is explained (null = not at all). */
export function boxes(path, source) {
  const sf = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX), out = [];
  const visit = (node) => {
    const tag = openOf(node), kind = tag?.tagName.getText();
    if (kind === "input" || kind === "textarea" || kind === "PasswordInput" || kind === "Inline") {
      const a = attrs(tag), type = kind === "input" ? a.get("type") ?? "text" : "text";
      if ((kind !== "input" || TYPED.has(type) || /[?"]/.test(type)) && !a.has("readOnly") && a.get("disabled") !== "true") {
        let how = null, say = a.get("aria-label") ?? "", labelled = kind === "Inline", listed = false;
        if (kind === "Inline" && a.has("hint")) { how = "hint"; say += a.get("hint"); }
        for (let up = node.parent, below = node; up && !how; below = up, up = up.parent) {
          const t = ts.isJsxElement(up) ? up.openingElement : null, name = t?.tagName.getText();
          if (t && HOLDS.has(name)) {
            const own = attrs(t), text = own.get("hint") ?? own.get("help"); say += ` ${own.get("label") ?? ""}`;
            if (name !== "label" || up.children.some((c) => /\blabel\b/.test(openOf(c) ? attrs(openOf(c)).get("className") ?? "" : ""))) labelled = true;
            if (name === "label") say += ` ${up.children.filter((c) => /\blabel\b/.test(openOf(c) ? attrs(openOf(c)).get("className") ?? "" : "")).map((c) => c.getText()).join(" ")}`;
            if (text) { how = "hint"; say += ` ${text}`; break; }
          }
          if (ts.isCallExpression(up) && /\.map$/.test(up.expression.getText())) listed = true;
          if (ts.isJsxElement(up) || ts.isJsxFragment(up)) {
            // Right after the box, or after the row that holds it. Boxes in a list share a note anywhere beside the list.
            const at = up.children.indexOf(below), after = notes(up.children.slice(at + 1).filter((c) => !(ts.isJsxText(c) && !c.getText().trim())).slice(0, listed ? undefined : 5)), before = listed ? notes(up.children.slice(0, at)) : [];
            if (after.length || before.length) { how = "note"; say += ` ${[...after, ...before].join(" ")}`; break; }
          }
          if (/^(Dialog|Card|section)$/.test(name ?? "") && !listed) break;
          if (ts.isFunctionLike(up) && !(ts.isCallExpression(up.parent) && /\.map$/.test(up.parent.expression.getText()))) break;
        }
        if (!how && !labelled && a.has("placeholder")) how = "placeholder";
        out.push({ file: path, at: `${path}:${sf.getLineAndCharacterOfPosition(node.getStart()).line + 1}`, name: a.get("name") ?? a.get("aria-label") ?? a.get("value") ?? kind, kind, how, say, placeholder: a.get("placeholder") });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}
const all = [...files("app"), ...files("components")].flatMap((f) => boxes(f, readFileSync(new URL(`../${f}`, import.meta.url), "utf8")));
const keyOf = (b) => `${b.file} ${b.name === "edit" ? b.kind : b.name}`;

if (process.env.LIST) for (const b of all) if (!b.how || process.env.LIST === b.how) console.log(`@${b.at} [${b.name}] ${b.placeholder ?? ""}`);

test("every box says what to type", () => {
  assert.ok(all.length > 300, `only ${all.length} boxes were found`);
  assert.deepEqual(all.filter((b) => !b.how && !EXPLAINED[keyOf(b)]).map((b) => `${b.at} ${b.name}`), []);
});
test("a box that takes a list says how to separate it", () => {
  for (const [file, name, word] of LISTS) {
    const found = all.filter((b) => b.file === file && b.name === name);
    assert.ok(found.length, `${file} has no box called ${name}`);
    for (const b of found) assert.match(b.say, word, `${b.at} ${b.name}`);
  }
});
test("the checker itself: a missing note is found, and each way of giving one counts", () => {
  const how = (jsx) => boxes("x.tsx", `const x = () => <form>${jsx}</form>;`).map((b) => b.how);
  assert.deepEqual(how(`<Field label="Name"><input name="a" /></Field>`), [null]);
  assert.deepEqual(how(`<Field label="Name"><input name="a" placeholder="Pune" /></Field>`), [null]); // gone once something is typed
  assert.deepEqual(how(`<Field label="Name" hint="In full."><input name="a" /></Field>`), ["hint"]);
  assert.deepEqual(how(`<label><span className="label">Name</span><input name="a" /></label>`), [null]);
  assert.deepEqual(how(`<label><span className="label">Name</span><input name="a" /><small className="field-note">In full.</small></label>`), ["note"]);
  assert.deepEqual(how(`<input name="q" placeholder="Find a page" />`), ["placeholder"]);
  assert.deepEqual(how(`<div>{days.map((d) => <label key={d}><input name={d} /></label>)}</div><small className="field-note">Like 10:00-19:00.</small>`), ["note"]);
  assert.deepEqual(how(`<input type="checkbox" name="a" /><input type="hidden" name="b" /><input readOnly name="c" />`), []);
});
