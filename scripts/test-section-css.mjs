import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const css = fs.readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

test("setup pages: only the multi-section client form is hidden with its sections, other forms stay visible", () => {
  const rules = [...css.matchAll(/([^{}]*\.section-stack[^{}]*\bform\b[^{}]*)\{([^}]*display:\s*none[^}]*)\}/g)].map((m) => m[1].trim());
  assert.ok(rules.length > 0, "the rule that hides the client form still exists");
  for (const sel of rules) for (const part of sel.split(",")) {
    if (!/\bform\b/.test(part)) continue;
    assert.match(part, /form:has\(\[data-step\]\)/, `"${part.trim()}" must only match forms that hold [data-step] sections, or it hides the Shopify, WordPress and Delete client forms`);
  }
});
