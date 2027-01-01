import dns from 'node:dns/promises';
import net from 'node:net';
import { AuditError } from '../types.js';

export type DnsResolver = (hostname: string) => Promise<string[]>;

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata.goog',
]);

const BLOCKED_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.home.arpa',
];

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) {
    return null;
  }
  let result = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) {
      return null;
    }
    const octet = Number(part);
    if (octet < 0 || octet > 255) {
      return null;
    }
    result = ((result << 8) | octet) >>> 0;
  }
  return result;
}

function intToIpv4(value: number): string {
  return [
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ].join('.');
}

function isInIpv4Cidr(ipInt: number, baseIp: string, prefixLen: number): boolean {
  const baseInt = ipv4ToInt(baseIp);
  if (baseInt === null) {
    return false;
  }
  const mask = prefixLen === 0 ? 0 : (0xffffffff << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

const BLOCKED_IPV4_CIDRS: ReadonlyArray<readonly [string, number, string]> = [
  ['0.0.0.0', 8, 'current network (0.0.0.0/8)'],
  ['10.0.0.0', 8, 'private network (10.0.0.0/8)'],
  ['100.64.0.0', 10, 'carrier-grade NAT (100.64.0.0/10)'],
  ['127.0.0.0', 8, 'loopback (127.0.0.0/8)'],
  ['169.254.0.0', 16, 'link-local (169.254.0.0/16)'],
  ['172.16.0.0', 12, 'private network (172.16.0.0/12)'],
  ['192.0.0.0', 24, 'IETF protocol assignment (192.0.0.0/24)'],
  ['192.168.0.0', 16, 'private network (192.168.0.0/16)'],
  ['198.18.0.0', 15, 'benchmarking network (198.18.0.0/15)'],
  ['224.0.0.0', 4, 'multicast (224.0.0.0/4)'],
  ['240.0.0.0', 4, 'reserved (240.0.0.0/4)'],
];

/**
 * Expands an IPv6 address string (with optional zone id or embedded IPv4)
 * into eight 16-bit numeric hextets.
 */
function parseIpv6Hextets(rawIp: string): number[] | null {
  const withoutZone = rawIp.split('%')[0]?.toLowerCase() ?? '';
  if (!withoutZone) {
    return null;
  }

  let normalized = withoutZone;
  const lastColon = normalized.lastIndexOf(':');
  if (lastColon !== -1 && normalized.slice(lastColon + 1).includes('.')) {
    const v4Part = normalized.slice(lastColon + 1);
    const v4Int = ipv4ToInt(v4Part);
    if (v4Int === null) {
      return null;
    }
    const high = ((v4Int >>> 16) & 0xffff).toString(16);
    const low = (v4Int & 0xffff).toString(16);
    normalized = `${normalized.slice(0, lastColon + 1)}${high}:${low}`;
  }

  const doubleColonParts = normalized.split('::');
  if (doubleColonParts.length > 2) {
    return null;
  }

  const left = doubleColonParts[0] ? doubleColonParts[0].split(':') : [];
  const right =
    doubleColonParts.length === 2 && doubleColonParts[1]
      ? doubleColonParts[1].split(':')
      : [];

  if (doubleColonParts.length === 1 && left.length !== 8) {
    return null;
  }

  const missing = 8 - (left.length + right.length);
  if (missing < 0) {
    return null;
  }

  const expanded = [
    ...left,
    ...new Array<string>(doubleColonParts.length === 2 ? missing : 0).fill('0'),
    ...right,
  ];

  if (expanded.length !== 8) {
    return null;
  }

  const hextets: number[] = [];
  for (const h of expanded) {
    if (!/^[0-9a-f]{1,4}$/.test(h)) {
      return null;
    }
    hextets.push(Number.parseInt(h, 16));
  }
  return hextets;
}

export function getBlockedIpReason(ip: string): string | null {
  const cleaned = ip.replace(/^\[|\]$/g, '').split('%')[0] ?? '';
  const version = net.isIP(cleaned);

  if (version === 4) {
    const ipInt = ipv4ToInt(cleaned);
    if (ipInt === null) {
      return 'invalid IPv4 address';
    }
    for (const [base, prefix, label] of BLOCKED_IPV4_CIDRS) {
      if (isInIpv4Cidr(ipInt, base, prefix)) {
        return label;
      }
    }
    return null;
  }

  if (version === 6) {
    const h = parseIpv6Hextets(cleaned);
    if (!h) {
      return 'invalid IPv6 address';
    }

    const h0 = h[0] ?? 0;
    const h1 = h[1] ?? 0;
    const h2 = h[2] ?? 0;
    const h3 = h[3] ?? 0;
    const h4 = h[4] ?? 0;
    const h5 = h[5] ?? 0;
    const h6 = h[6] ?? 0;
    const h7 = h[7] ?? 0;

    // Unspecified (::) or Loopback (::1)
    if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0 && h6 === 0) {
      if (h7 === 0) {
        return 'IPv6 unspecified address (::)';
      }
      if (h7 === 1) {
        return 'IPv6 loopback address (::1)';
      }
    }

    // IPv4-mapped IPv6 (::ffff:0:0/96)
    if (
      h0 === 0 &&
      h1 === 0 &&
      h2 === 0 &&
      h3 === 0 &&
      h4 === 0 &&
      h5 === 0xffff
    ) {
      const embedded = intToIpv4(((h6 << 16) | h7) >>> 0);
      const innerReason = getBlockedIpReason(embedded);
      return innerReason ? `IPv4-mapped ${innerReason}` : null;
    }

    // IPv4-compatible IPv6 (::/96, deprecated)
    if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0) {
      const embedded = intToIpv4(((h6 << 16) | h7) >>> 0);
      const innerReason = getBlockedIpReason(embedded);
      return innerReason ? `IPv4-compatible ${innerReason}` : 'deprecated IPv4-compatible IPv6 address';
    }

    // NAT64 well-known prefix (64:ff9b::/96)
    if (
      h0 === 0x0064 &&
      h1 === 0xff9b &&
      h2 === 0 &&
      h3 === 0 &&
      h4 === 0 &&
      h5 === 0
    ) {
      const embedded = intToIpv4(((h6 << 16) | h7) >>> 0);
      const innerReason = getBlockedIpReason(embedded);
      return innerReason ? `NAT64 ${innerReason}` : null;
    }

    // 6to4 (2002::/16)
    if (h0 === 0x2002) {
      const embedded = intToIpv4(((h1 << 16) | h2) >>> 0);
      const innerReason = getBlockedIpReason(embedded);
      return innerReason ? `6to4 ${innerReason}` : null;
    }

    // Unique local addresses (fc00::/7)
    if ((h0 & 0xfe00) === 0xfc00) {
      return 'IPv6 unique local address (fc00::/7)';
    }

    // Link-local (fe80::/10)
    if ((h0 & 0xffc0) === 0xfe80) {
      return 'IPv6 link-local address (fe80::/10)';
    }

    // Multicast (ff00::/8)
    if ((h0 & 0xff00) === 0xff00) {
      return 'IPv6 multicast address (ff00::/8)';
    }

    return null;
  }

  return null;
}

export function isBlockedHostname(rawHostname: string): string | null {
  const hostname = rawHostname.toLowerCase().replace(/\.+$/, '');
  const unbracketed = hostname.replace(/^\[|\]$/g, '');

  if (BLOCKED_HOSTNAMES.has(unbracketed)) {
    return `blocked hostname "${hostname}"`;
  }

  for (const suffix of BLOCKED_SUFFIXES) {
    if (unbracketed.endsWith(suffix)) {
      return `blocked local/internal domain "${hostname}"`;
    }
  }

  const ipReason = getBlockedIpReason(unbracketed);
  if (ipReason) {
    return `blocked IP address (${ipReason})`;
  }

  // Catch decimal / octal / hex integer IPv4 notations that some parsers accept.
  if (/^(?:0x[0-9a-f]+|\d+)$/i.test(unbracketed)) {
    return `blocked numeric IP host "${hostname}"`;
  }

  return null;
}

export async function defaultDnsResolver(hostname: string): Promise<string[]> {
  const records = await dns.lookup(hostname, { all: true, verbatim: true });
  return records.map((record) => record.address);
}

/**
 * Validates that a URL uses http/https and does not target localhost,
 * internal hostnames, or private/reserved IP ranges (including after DNS resolution).
 */
export async function assertSafeUrl(
  url: URL,
  resolver: DnsResolver = defaultDnsResolver,
): Promise<void> {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new AuditError(
      'INVALID_URL',
      `Unsupported protocol "${url.protocol}". Only http:// and https:// are allowed.`,
    );
  }

  const hostReason = isBlockedHostname(url.hostname);
  if (hostReason) {
    throw new AuditError(
      'SSRF_BLOCKED',
      `Blocked URL "${url.href}": ${hostReason} (SSRF protection).`,
    );
  }

  const unbracketed = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(unbracketed) !== 0) {
    return;
  }

  let addresses: string[];
  try {
    addresses = await resolver(unbracketed);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new AuditError(
      'NETWORK_ERROR',
      `Could not resolve host "${url.hostname}": ${message}`,
      { cause: err },
    );
  }

  if (addresses.length === 0) {
    throw new AuditError(
      'NETWORK_ERROR',
      `Host "${url.hostname}" did not resolve to any IP address.`,
    );
  }

  for (const addr of addresses) {
    const reason = getBlockedIpReason(addr);
    if (reason) {
      throw new AuditError(
        'SSRF_BLOCKED',
        `Blocked URL "${url.href}": host "${url.hostname}" resolved to ${addr} (${reason}) — SSRF protection.`,
      );
    }
  }
}
