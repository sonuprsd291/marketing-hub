// The client login vault is for people only. These checks fail the build if any Claude/MCP tool, API route,
// job or AI feature can reach vault code or vault tables, or if vault code is imported from outside the vault.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = new URL("../", import.meta.url).pathname;
const walk = (dir) => fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === "node_modules" || e.name.startsWith(".") ? [] : walk(path.join(dir, e.name))) : [path.join(dir, e.name)])) : [];
const rel = (f) => path.relative(root, f).split(path.sep).join("/");
const code = (f) => /\.(ts|tsx|mjs|js)$/.test(f);
const source = [...walk(path.join(root, "app")), ...walk(path.join(root, "lib")), ...walk(path.join(root, "components")), path.join(root, "proxy.ts")].filter((f) => code(f) && fs.existsSync(f));

/** Vault files: only these may touch vault code or tables. */
const isVault = (r) => r.startsWith("lib/vault/") || r === "lib/db/vault-schema.ts" || r.startsWith("app/(app)/vault/") || r.startsWith("components/vault/");

function imports(file) {
  const src = fs.readFileSync(file, "utf8");
  return [...src.matchAll(/(?:import|export)\s[^"']*?from\s*["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)|require\(\s*["']([^"']+)["']\s*\)|import\s*["']([^"']+)["']/g)].map((m) => m[1] ?? m[2] ?? m[3] ?? m[4]);
}
function resolve(from, spec) {
  let base;
  if (spec.startsWith("@/")) base = path.join(root, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
  else return null; // a package
  for (const c of [base, ...[".ts", ".tsx", ".mjs", ".js"].map((x) => base + x), ...["index.ts", "index.tsx"].map((x) => path.join(base, x))]) if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  return null;
}
function reachable(starts) {
  const seen = new Set(); const stack = [...starts];
  while (stack.length) {
    const f = stack.pop(); if (seen.has(f)) continue; seen.add(f);
    for (const s of imports(f)) { const r = resolve(f, s); if (r && code(r)) stack.push(r); }
  }
  return [...seen].map(rel);
}

test("no Claude/MCP tool, API route, job or AI feature can import vault code", () => {
  const starts = source.filter((f) => { const r = rel(f); return r.startsWith("app/api/") || r.startsWith("lib/jobs/") || /^lib\/(mcp|ai|oauth)[^/]*\.ts$/.test(r) || r.startsWith("app/.well-known/"); });
  assert.ok(starts.some((f) => rel(f) === "lib/mcp-write.ts") && starts.some((f) => rel(f) === "app/api/mcp/route.ts"), "the MCP entry points are checked");
  const reached = reachable(starts);
  assert.ok(reached.length > 50, "the import graph was followed");
  const leaks = reached.filter(isVault);
  assert.deepEqual(leaks, [], `vault code reachable from Claude/MCP, API, jobs or AI: ${leaks.join(", ")}`);
});

test("vault code is imported only from inside the vault", () => {
  const offenders = [];
  for (const f of source) {
    if (isVault(rel(f))) continue;
    for (const s of imports(f)) { const r = resolve(f, s); if (r && isVault(rel(r))) offenders.push(`${rel(f)} -> ${rel(r)}`); }
  }
  assert.deepEqual(offenders, []);
});

test("vault tables aren't named anywhere outside the vault (no raw SQL side door)", () => {
  const offenders = source.filter((f) => !isVault(rel(f)) && /\bvault_(members|folders|folder_keys|entries|events)\b|\bvault(Members|Folders|FolderKeys|Entries|Events)\b/.test(fs.readFileSync(f, "utf8"))).map(rel);
  assert.deepEqual(offenders, []);
});

test("vault tables stay out of the main schema and the db.query schema", () => {
  const schema = fs.readFileSync(path.join(root, "lib/db/schema.ts"), "utf8");
  assert.doesNotMatch(schema, /vault/i);
  assert.doesNotMatch(fs.readFileSync(path.join(root, "lib/db/index.ts"), "utf8"), /vault/i);
});

test("the vault's crypto module has no server imports (it runs in the browser)", () => {
  const src = fs.readFileSync(path.join(root, "lib/vault/vault-crypto.ts"), "utf8");
  assert.deepEqual(imports(path.join(root, "lib/vault/vault-crypto.ts")), ["hash-wasm"]);
  assert.doesNotMatch(src, /server-only|process\.env|AUTH_SECRET|CREDENTIALS_KEY/);
});

test("vault server code never decrypts and never uses the server's own keys", () => {
  for (const r of ["lib/vault/vault-store.ts", "app/(app)/vault/actions.ts", "app/(app)/vault/page.tsx"]) {
    const src = fs.readFileSync(path.join(root, r), "utf8");
    assert.doesNotMatch(src, /secret-box|AUTH_SECRET|CREDENTIALS_KEY|\bunlock\(|openEntry|openFolderKey|console\./, r);
  }
});
