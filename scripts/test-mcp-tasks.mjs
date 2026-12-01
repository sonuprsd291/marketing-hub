import test from "node:test";
import assert from "node:assert/strict";
import { matchMember } from "../lib/task-rules.ts";

const team = [
  { id: "1", name: "Sonu Prasad", email: "sonu@dbs.in", active: true },
  { id: "2", name: "Riya Sharma", email: "riya@dbs.in", active: true },
  { id: "3", name: "Riya Kapoor", email: "rk@dbs.in", active: true },
  { id: "4", name: "Old Member", email: "old@dbs.in", active: false },
];
const id = (r) => ("member" in r ? r.member.id : r.error);

test("'me' is the person using Claude", () => assert.equal(id(matchMember(team, "me", "2")), "2"));
test("email or full name matches exactly", () => { assert.equal(id(matchMember(team, "RK@dbs.in", "1")), "3"); assert.equal(id(matchMember(team, "riya sharma", "1")), "2"); });
test("a unique part of a name works", () => assert.equal(id(matchMember(team, "sonu", "2")), "1"));
test("an ambiguous name asks for the email", () => assert.match(id(matchMember(team, "riya", "1")), /more than one/));
test("inactive members are never matched", () => { assert.match(id(matchMember(team, "old", "1")), /No active teammate/); assert.match(id(matchMember(team, "me", "4")), /not active/); });
test("empty input is rejected", () => assert.match(id(matchMember(team, "  ", "1")), /Say who/));
