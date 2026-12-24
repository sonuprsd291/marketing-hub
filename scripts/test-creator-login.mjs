import test from "node:test";
import assert from "node:assert/strict";
import { CREATOR_LOGIN_PERMISSIONS, judgeLogin, loginState } from "../lib/creator-login-rules.ts";

const now = Date.UTC(2027, 0, 1), day = 86400000, at = (d) => (now + d * day) / 1000, all = [...CREATOR_LOGIN_PERMISSIONS];

test("a long login with every permission is accepted, until the earlier end date", () => {
  const v = judgeLogin({ is_valid: true, scopes: all, expires_at: at(59), data_access_expires_at: at(40) }, now);
  assert.equal(v.problem, null); assert.deepEqual(v.missing, []); assert.equal(v.expires.getTime(), now + 40 * day);
  assert.equal(judgeLogin({ is_valid: true, scopes: all, expires_at: 0 }, now).expires, null);
});
test("short, revoked, unreadable and System User logins are refused", () => {
  assert.match(judgeLogin({ is_valid: true, scopes: all, expires_at: at(0.05) }, now).problem, /Extend Access Token/);
  assert.match(judgeLogin({ is_valid: false, scopes: [] }, now).problem, /no longer valid/);
  assert.match(judgeLogin(undefined, now).problem, /couldn't check/);
  assert.match(judgeLogin({ is_valid: true, scopes: ["ads_read"] }, now).problem, /not a System User/);
});
test("missing messaging is reported, not refused", () => {
  assert.deepEqual(judgeLogin({ is_valid: true, scopes: all.filter((p) => !/messaging/.test(p)), expires_at: at(60) }, now).missing, ["instagram_creator_marketplace_messaging"]);
});
test("the warning starts ten days before the end", () => {
  assert.equal(loginState(false, null, now), "none"); assert.equal(loginState(true, null, now), "ok");
  assert.equal(loginState(true, new Date(now + 11 * day), now), "ok"); assert.equal(loginState(true, new Date(now + 9 * day), now), "ending"); assert.equal(loginState(true, new Date(now - 1), now), "ended");
});
