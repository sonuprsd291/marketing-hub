import test from "node:test";
import assert from "node:assert/strict";
import { spendStoppedYesterday } from "../lib/opportunity-rules.ts";

test("spend stopping fires on the day it stops", () => assert.equal(spendStoppedYesterday(500, 0, 450), true));
test("no repeat while campaigns stay paused", () => assert.equal(spendStoppedYesterday(200, 0, 0), false));
test("no alert while spending", () => assert.equal(spendStoppedYesterday(500, 300, 450), false));
test("no alert for an account that never spent", () => assert.equal(spendStoppedYesterday(0, 0, 0), false));
