// Server-side requests to client websites must never reach private networks or cloud metadata.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { gzipSync } from "node:zlib";
import { assertPublicUrl, pinnedFetch } from "../lib/safe-fetch.ts";
import { normalizeSite } from "../lib/integrations/wordpress.ts";

const blocked = async (url) => assert.rejects(assertPublicUrl(url), undefined, `${url} should be refused`);

test("IP literals in every spelling are refused without a DNS lookup", async () => {
  for (const u of ["http://127.0.0.1/", "http://2130706433/", "http://0177.0.0.1/", "http://0x7f.1/", "http://127.1/", "http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://[0:0:0:0:0:ffff:7f00:1]/", "http://[::7f00:1]/", "http://[2002:7f00:1::]/", "http://[2002:a9fe:a9fe::]/", "http://[64:ff9b::a9fe:a9fe]/", "http://169.254.169.254/latest/meta-data/", "http://10.0.0.1/", "http://192.168.1.1/", "http://100.64.0.1/", "http://0.0.0.0/"]) await blocked(u);
});

test("only plain http(s) on the standard ports, without credentials", async () => {
  for (const u of ["ftp://93.184.216.34/", "file:///etc/passwd", "http://93.184.216.34:8080/", "https://93.184.216.34:8443/", "http://user:pw@93.184.216.34/", "gopher://93.184.216.34/"]) await blocked(u);
  assert.equal((await assertPublicUrl("https://93.184.216.34/page")).href, "https://93.184.216.34/page");
});

test("WordPress site addresses: https only, public hostnames, no local names or raw IPs", () => {
  for (const s of ["http://wp.example.com", "https://127.0.0.1", "https://[::1]", "https://[::ffff:127.0.0.1]", "https://localhost", "https://intranet.local", "https://db.internal", "https://wp.example.com:8443", "https://u:p@wp.example.com", "https://wp.example.com/?x=1"]) assert.throws(() => normalizeSite(s), s);
  assert.equal(normalizeSite("wp.example.com/"), "https://wp.example.com");
});

test("every WordPress request re-checks what the hostname resolves to (DNS names can point at private addresses)", () => {
  // normalizeSite only looks at the spelling of the host; a name like 10.0.0.5.sslip.io passes it, so the fetch itself must be guarded.
  assert.equal(normalizeSite("https://10.0.0.5.sslip.io"), "https://10.0.0.5.sslip.io");
  const src = fs.readFileSync(new URL("../lib/integrations/wordpress.ts", import.meta.url), "utf8");
  const fetches = [...src.matchAll(/\b(?:jsonFetch<T>|fetch)\(/g)].length;
  const guards = [...src.matchAll(/await assertPublicUrl\(/g)].length;
  assert.ok(fetches >= 2, "expected the WordPress client to make requests");
  assert.equal(guards, fetches, "each request in lib/integrations/wordpress.ts needs an assertPublicUrl before it");
});

test("pinnedFetch connects to the checked address but keeps the site's hostname, body and status", async () => {
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push({ host: req.headers.host, path: req.url, ua: req.headers["user-agent"] });
    if (req.url === "/zip") { res.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" }); return res.end(gzipSync("<h1>zipped</h1>")); }
    if (req.url === "/go") { res.writeHead(302, { location: "/elsewhere" }); return res.end(); }
    res.writeHead(200, { "content-type": "text/plain" }); res.end("plain body");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  try {
    // The URL says wp.example.com; the connection goes to the address the guard resolved (here the local server).
    const url = new URL(`http://wp.example.com:${port}/page?x=1`);
    const res = await pinnedFetch(url, "127.0.0.1", { headers: { "user-agent": "Test/1.0" } });
    assert.equal(res.status, 200); assert.equal(await res.text(), "plain body"); assert.equal(res.url, url.toString());
    assert.deepEqual(seen[0], { host: `wp.example.com:${port}`, path: "/page?x=1", ua: "Test/1.0" });
    const zipped = await pinnedFetch(new URL(`http://wp.example.com:${port}/zip`), "127.0.0.1");
    assert.equal(await zipped.text(), "<h1>zipped</h1>"); assert.equal(zipped.headers.get("content-encoding"), null);
    // Redirects come back as-is so safeFetch can re-check the next hop.
    const redirect = await pinnedFetch(new URL(`http://wp.example.com:${port}/go`), "127.0.0.1");
    assert.equal(redirect.status, 302); assert.equal(redirect.headers.get("location"), "/elsewhere");
    await assert.rejects(pinnedFetch(new URL(`http://wp.example.com:${port}/slow`), "127.0.0.1", { signal: AbortSignal.abort() }));
  } finally { server.close(); }
});
