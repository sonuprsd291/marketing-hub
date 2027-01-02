import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../components/client-widgets.tsx", import.meta.url), "utf8");
const button = src.slice(src.indexOf("export function SubmitButton"), src.indexOf("export function ClientSwitcher"));

test("SubmitButton asks on the page, not in a browser popup", () => {
  assert.doesNotMatch(button, /window\.confirm/);
  assert.match(button, /e\.preventDefault\(\);\s*setAsking\(true\)/);
  assert.match(button, /<Dialog /);
});

test("only the yes button submits, once, with the same button's name, value and action", () => {
  assert.equal(button.match(/requestSubmit\(/g)?.length, 1);
  assert.match(button, /setAsking\(false\); button\.current\?\.form\?\.requestSubmit\(button\.current\)/);
  assert.match(button, /data-first className="btn" onClick=\{\(\) => setAsking\(false\)\}>Cancel/);
});

test("sending a creator message still asks first", () => {
  const page = readFileSync(new URL("../components/creators-page.tsx", import.meta.url), "utf8");
  assert.match(page, /confirm=\{`Send this message to @\$\{x\.username\} now\?/);
});
