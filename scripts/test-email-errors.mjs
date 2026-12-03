import test from "node:test";
import assert from "node:assert/strict";
import { friendlyEmailError } from "../lib/email-errors.ts";

test("explains SMTP login failures", () => {
  assert.match(friendlyEmailError("Invalid login: 535 5.7.8 Authentication failed."), /App Password/);
  assert.match(friendlyEmailError("connect ECONNREFUSED 1.2.3.4:587"), /SMTP host and port/);
  assert.equal(friendlyEmailError("Something else"), "Something else");
});
