import test from "node:test";
import assert from "node:assert/strict";
import { splitFigure, figureAt, countable, easeOut } from "../lib/count-up.ts";

test("ends exactly on the original figure", () => {
  for (const s of ["₹50,434", "₹12,34,567", "1,234,567", "1.85x", "12.6%", "205", "₹0.00", "pos 12.6 · 2430 impr.", "—"]) {
    assert.equal(figureAt(splitFigure(s), 1), s);
  }
});

test("keeps decimals and digit grouping while counting", () => {
  assert.equal(figureAt(splitFigure("₹12,34,567"), 0.5), "₹6,17,284");
  assert.equal(figureAt(splitFigure("1,234,567"), 0.5), "617,284");
  assert.equal(figureAt(splitFigure("1.85x"), 0.5), "0.93x");
  assert.equal(figureAt(splitFigure("₹50,434"), 0), "₹0");
});

test("only short figures with numbers count up; dates and times do not", () => {
  assert.ok(countable("₹50,434"));
  assert.ok(!countable("—"));
  assert.ok(!countable("12/11"));
  assert.ok(!countable("09:00"));
  assert.ok(!countable("A long sentence with 3 numbers 4 and 5 in it"));
  assert.equal(easeOut(0), 0);
  assert.equal(easeOut(1), 1);
});
