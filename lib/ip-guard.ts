import { isIP } from "node:net";

/** True when an IP address is not a normal public internet address (loopback, private, link-local, metadata, etc.). */
export function isPrivateAddress(address: string): boolean {
  const v = isIP(address);
  if (v === 4) return isPrivateV4(address);
  if (v === 6) return isPrivateV6(address);
  return true; // not an IP literal: treat as unsafe
}

function isPrivateV4(ip: string): boolean {
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 0 || // "this" network
    a === 10 ||
    a === 127 || // loopback
    (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
    (a === 169 && b === 254) || // link-local, cloud metadata (169.254.169.254)
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0) || // IETF protocol assignments / TEST-NET-1
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    (a === 198 && b === 51) || // TEST-NET-2
    (a === 203 && b === 0) || // TEST-NET-3
    a >= 224 // multicast, reserved, broadcast
  );
}

function isPrivateV6(raw: string): boolean {
  const ip = raw.toLowerCase().split("%")[0];
  if (ip === "::" || ip === "::1") return true;
  // IPv4-mapped (::ffff:a.b.c.d or ::ffff:hhhh:hhhh)
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
  if (mapped) return isPrivateV4(mapped[1]);
  const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(ip);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16), lo = parseInt(mappedHex[2], 16);
    return isPrivateV4(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  const full = expandV6(ip);
  if (full) {
    // Deprecated IPv4-compatible ::a.b.c.d (::/96, i.e. everything but :: and ::1 above): never a public address.
    if (full.slice(0, 6).every((g) => g === 0)) return true;
    // 6to4 2002:AABB:CCDD::/48 embeds the IPv4 address AA.BB.CC.DD.
    if (full[0] === 0x2002) return isPrivateV4(v4FromGroups(full[1], full[2]));
    // Teredo 2001:0::/32 ends with the client's IPv4 address, bitwise inverted.
    if (full[0] === 0x2001 && full[1] === 0) return isPrivateV4(v4FromGroups(full[6] ^ 0xffff, full[7] ^ 0xffff));
  }
  const first = parseInt(ip.split(":")[0] || "0", 16);
  return (
    (first & 0xfe00) === 0xfc00 || // unique local fc00::/7
    (first & 0xffc0) === 0xfe80 || // link-local fe80::/10
    (first & 0xff00) === 0xff00 || // multicast
    ip.startsWith("64:ff9b:") || // NAT64
    ip.startsWith("2001:db8:") // documentation
  );
}

const v4FromGroups = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

/** The eight 16-bit groups of an IPv6 address, or null when it cannot be parsed. */
function expandV6(ip: string): number[] | null {
  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const parse = (part: string) => (part ? part.split(":") : []).map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  const head = parse(halves[0]), tail = halves.length === 2 ? parse(halves[1]) : [];
  if ([...head, ...tail].some(Number.isNaN)) return null;
  const missing = 8 - head.length - tail.length;
  if (missing < 0 || (halves.length === 1 && missing !== 0)) return null;
  return [...head, ...Array(missing).fill(0), ...tail];
}
