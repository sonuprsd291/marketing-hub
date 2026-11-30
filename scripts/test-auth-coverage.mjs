// Guards against a server action or API route being added without any authentication.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = new URL("../", import.meta.url).pathname;
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const rel = (f) => path.relative(root, f).split(path.sep).join("/");
const AUTH = /\b(authenticate|requireUser|requirePermission|getSession|requireClientAccess|assertClient\w*|require\w*Access|can\w+Client\w*)\s*\(/;
// Public on purpose: pre-login flows and token/secret-protected endpoints (checked separately below).
const PUBLIC_ACTIONS = new Set(["app/login/actions.ts", "app/join/[token]/actions.ts", "app/forgot-password/actions.ts", "app/reset-password/[token]/actions.ts", "app/onboard/[token]/actions.ts"]); // onboard: protected by the private link token
const PUBLIC_ROUTES = new Set(["app/api/media/[id]/route.ts", "app/api/wp-plugin/update/route.ts", "app/api/wp-plugin/download/route.ts", "app/api/oauth/register/route.ts", "app/api/oauth/token/route.ts"]); // plugin updates: public code, no client data. OAuth: public by protocol (PKCE, one-time codes, hashed tokens; see lib/oauth.ts)

test("every server action file requires a signed-in user or is a known public flow", () => {
  const files = walk(path.join(root, "app")).filter((f) => /actions?\.ts$/.test(f) && fs.readFileSync(f, "utf8").includes('"use server"'));
  assert.ok(files.length > 5);
  for (const f of files) {
    if (PUBLIC_ACTIONS.has(rel(f))) continue;
    const src = fs.readFileSync(f, "utf8");
    const exported = [...src.matchAll(/export\s+async\s+function\s+(\w+)/g)].length;
    assert.ok(AUTH.test(src) || exported === 0, `${rel(f)} exports server actions but never checks the user`);
  }
});

test("every API route checks a session or a secret", () => {
  for (const f of walk(path.join(root, "app/api")).filter((f) => f.endsWith("route.ts"))) {
    if (PUBLIC_ROUTES.has(rel(f))) continue;
    const src = fs.readFileSync(f, "utf8");
    assert.ok(AUTH.test(src) || /CRON_SECRET/.test(src), `${rel(f)} has no authentication`);
  }
});

test("public flows stay limited to the reviewed list", () => {
  for (const f of PUBLIC_ACTIONS) assert.ok(fs.existsSync(path.join(root, f)), `${f} listed as public but missing`);
});
