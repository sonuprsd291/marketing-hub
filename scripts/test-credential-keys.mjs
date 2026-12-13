import test from "node:test";
import assert from "node:assert/strict";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { seal, open, needsReseal, sealedWith, credentialKeyInfo } from "../lib/secret-box.ts";

const AUTH = "auth-secret-for-tests-0123456789abcdef";
const K1 = "credentials-key-one-0123456789abcdefghij";
const K2 = "credentials-key-two-0123456789abcdefghij";
const env = (vars) => { for (const k of ["AUTH_SECRET", "CREDENTIALS_KEY", "CREDENTIALS_KEY_PREVIOUS"]) delete process.env[k]; Object.assign(process.env, vars); };

/** The v1 scheme exactly as it was written before v2 existed (secret-box, google-config and service-config). */
function oldSeal(purpose, plain) {
  const key = createHash("sha256").update(`marketing-hub:${purpose}:${AUTH}`).digest(), iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv), body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), body.toString("base64")].join(":");
}

test("values saved before v2 still open, including Google and service settings", () => {
  env({ AUTH_SECRET: AUTH, CREDENTIALS_KEY: K1 });
  for (const purpose of ["site-connection", "google-config", "ai-config", "wp-plugin-signing"]) assert.equal(open(purpose, oldSeal(purpose, "app-pass 1234")), "app-pass 1234");
});

test("without CREDENTIALS_KEY nothing changes: v1 is written and read", () => {
  env({ AUTH_SECRET: AUTH });
  const s = seal("site-connection", "abc");
  assert.equal(sealedWith(s), "v1");
  assert.equal(open("site-connection", s), "abc");
  assert.equal(needsReseal(s), false, "nothing to re-seal into yet");
  assert.deepEqual(credentialKeyInfo(), { configured: false, keyId: null, previous: 0 });
});

test("with CREDENTIALS_KEY new values are v2, tied to their purpose, and don't need AUTH_SECRET", () => {
  env({ AUTH_SECRET: AUTH, CREDENTIALS_KEY: K1 });
  const s = seal("site-connection", "secret value");
  assert.match(s, /^v2:[0-9a-f]{12}:[^:]+:[^:]+:[^:]+$/);
  assert.ok(!s.includes("secret value"));
  assert.notEqual(seal("site-connection", "secret value"), s, "fresh IV each time");
  assert.equal(open("site-connection", s), "secret value");
  assert.throws(() => open("repo-connection", s), "a value can't be opened as another purpose");
  delete process.env.AUTH_SECRET;
  assert.equal(open("site-connection", s), "secret value", "AUTH_SECRET can change without locking saved logins");
});

test("tampering is detected", () => {
  env({ AUTH_SECRET: AUTH, CREDENTIALS_KEY: K1 });
  const [v, id, iv, tag, body] = seal("site-connection", "x").split(":");
  const flipped = Buffer.from(body, "base64"); flipped[0] ^= 1;
  assert.throws(() => open("site-connection", [v, id, iv, tag, flipped.toString("base64")].join(":")));
  assert.throws(() => open("site-connection", "v2:abc"), /invalid/);
  assert.throws(() => open("site-connection", "garbage"), /invalid/);
});

test("rotation: the previous key still opens old values, which are flagged for re-seal", () => {
  env({ AUTH_SECRET: AUTH, CREDENTIALS_KEY: K1 });
  const old = seal("site-connection", "rotate me"), oldId = credentialKeyInfo().keyId;
  env({ AUTH_SECRET: AUTH, CREDENTIALS_KEY: K2 });
  assert.throws(() => open("site-connection", old), (e) => e.message.includes(oldId) && !e.message.includes("rotate me"));
  env({ AUTH_SECRET: AUTH, CREDENTIALS_KEY: K2, CREDENTIALS_KEY_PREVIOUS: K1 });
  assert.equal(open("site-connection", old), "rotate me");
  assert.equal(needsReseal(old), true);
  assert.equal(needsReseal(oldSeal("site-connection", "v1 value")), true);
  assert.equal(needsReseal(seal("site-connection", "new")), false);
  assert.equal(credentialKeyInfo().previous, 1);
  assert.notEqual(credentialKeyInfo().keyId, oldId);
});

test("weak or reused keys are refused, and the key never appears in errors or info", () => {
  env({ AUTH_SECRET: AUTH, CREDENTIALS_KEY: "short" });
  assert.throws(() => seal("site-connection", "x"), /at least 32/);
  env({ AUTH_SECRET: AUTH, CREDENTIALS_KEY: AUTH });
  assert.throws(() => seal("site-connection", "x"), (e) => /different from AUTH_SECRET/.test(e.message) && !e.message.includes(AUTH));
  env({ AUTH_SECRET: AUTH, CREDENTIALS_KEY: K1 });
  assert.ok(!JSON.stringify(credentialKeyInfo()).includes(K1));
});

test("openStored: plain text passes through until re-sealed; sealed values are opened", async () => {
  const { openStored } = await import("../lib/secret-box.ts");
  env({ AUTH_SECRET: AUTH, CREDENTIALS_KEY: K1 });
  assert.equal(openStored("oauth-token:google", "ya29.plain"), "ya29.plain");
  assert.equal(openStored("oauth-token:google", seal("oauth-token:google", "ya29.sealed")), "ya29.sealed");
  assert.equal(openStored("oauth-token:google", oldSeal("oauth-token:google", "ya29.v1")), "ya29.v1");
  assert.equal(openStored("oauth-token:google", null), null);
  assert.equal(openStored("oauth-token:google", ""), "");
  assert.throws(() => openStored("oauth-token:meta", seal("oauth-token:google", "x")));
});
