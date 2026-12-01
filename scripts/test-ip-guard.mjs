import test from "node:test";
import assert from "node:assert/strict";
import { isPrivateAddress } from "../lib/ip-guard.ts";
import { clientIp } from "../lib/client-ip.ts";

test("private, loopback, metadata and reserved addresses are blocked", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "fe80::1", "fc00::1", "fd12::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:a9fe:a9fe", "::7f00:1", "::a9fe:a9fe", "2002:7f00:1::", "2002:a9fe:a9fe::1", "2002:c0a8:101::", "2001:0:4136:e378:8000:63bf:f5ff:fffe", "2001:0::80ff:fffe", "not-an-ip"]) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
});
test("normal public addresses are allowed", () => {
  for (const ip of ["8.8.8.8", "1.1.1.1", "172.15.0.1", "172.32.0.1", "93.184.216.34", "2606:4700:4700::1111", "2002:5db8:d822::", "2001:0:4136:e378:8000:63bf:a247:27dd", "2001:db9::1"]) {
    assert.equal(isPrivateAddress(ip), false, ip);
  }
});
test("client IP uses the entry added by our own proxy, not the spoofable first one", () => {
  const h = (v) => (n) => (n === "x-forwarded-for" ? v : null);
  assert.equal(clientIp(h("6.6.6.6, 203.0.113.9"), 1), "203.0.113.9");
  assert.equal(clientIp(h("203.0.113.9"), 1), "203.0.113.9");
  assert.equal(clientIp(h("6.6.6.6, 203.0.113.9, 10.0.0.2"), 2), "203.0.113.9");
  assert.equal(clientIp(() => null, 1), null);
});
