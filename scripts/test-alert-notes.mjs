import test from "node:test";
import assert from "node:assert/strict";
import { cleanAlertNote, alertForReport, ALERT_NOTE_MAX } from "../lib/alert-notes.ts";

test("cleanAlertNote trims, collapses and caps", () => {
  assert.equal(cleanAlertNote("  paused   on\npurpose "), "paused on purpose");
  assert.equal(cleanAlertNote("   "), null);
  assert.equal(cleanAlertNote(undefined), null);
  assert.equal(cleanAlertNote("x".repeat(500)).length, ALERT_NOTE_MAX);
});

test("alertForReport adds the team's reason", () => {
  const message = "Meta Ads stopped spending yesterday (7-day avg ₹874/day).";
  assert.equal(alertForReport({ message, severity: "critical" }), message);
  assert.equal(alertForReport({ message, severity: "critical", note: null }), message);
  assert.equal(alertForReport({ message, severity: "critical", note: "We paused the ads on purpose" }), `${message} — EXPLAINED BY OUR TEAM: We paused the ads on purpose`);
});
