import { describe, expect, it } from 'vitest';
import {
  assertSafeUrl,
  getBlockedIpReason,
  isBlockedHostname,
} from '../src/fetcher/ssrf.js';
import { AuditError } from '../src/types.js';

describe('SSRF guard', () => {
  it('blocks private, loopback, link-local, CGNAT, and reserved IPv4 ranges', () => {
    const blocked = [
      '0.0.0.0',
      '0.10.20.30',
      '10.0.0.1',
      '10.255.255.255',
      '100.64.0.1',
      '100.127.255.254',
      '127.0.0.1',
      '127.0.1.1',
      '169.254.169.254',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.0.1',
      '192.168.1.250',
      '198.18.0.1',
      '224.0.0.1',
      '240.0.0.1',
      '255.255.255.255',
    ];

    for (const ip of blocked) {
      expect(getBlockedIpReason(ip), `Expected ${ip} to be blocked`).not.toBeNull();
    }
  });

  it('allows public IPv4 and IPv6 addresses', () => {
    const allowed = [
      '93.184.216.34',
      '1.1.1.1',
      '8.8.8.8',
      '172.15.255.255',
      '172.32.0.1',
      '100.63.255.255',
      '2606:2800:220:1:248:1893:25c8:1946',
      '2001:4860:4860::8888',
    ];

    for (const ip of allowed) {
      expect(getBlockedIpReason(ip), `Expected ${ip} to be allowed`).toBeNull();
    }
  });

  it('blocks loopback, link-local, ULA, multicast, and embedded-private IPv6 addresses', () => {
    const blocked = [
      '::',
      '::1',
      'fc00::1',
      'fd12:3456:789a::1',
      'fe80::1',
      'ff02::1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '::ffff:169.254.169.254',
      '::ffff:10.0.0.5',
      '64:ff9b::127.0.0.1',
      '2002:7f00:0001::1',
    ];

    for (const ip of blocked) {
      expect(getBlockedIpReason(ip), `Expected ${ip} to be blocked`).not.toBeNull();
    }
  });

  it('blocks localhost, internal hostnames, and numeric IP literals', () => {
    const blockedHosts = [
      'localhost',
      'LOCALHOST',
      'sub.localhost',
      'metadata.google.internal',
      'service.internal',
      'printer.local',
      '2130706433',
      '0x7f000001',
    ];

    for (const host of blockedHosts) {
      expect(isBlockedHostname(host), `Expected ${host} to be blocked`).not.toBeNull();
    }
  });

  it('rejects URLs resolving via DNS to private or loopback IPs', async () => {
    const url = new URL('https://rebind.example.org');
    await expect(
      assertSafeUrl(url, async () => ['93.184.216.34', '127.0.0.1']),
    ).rejects.toMatchObject({
      name: 'AuditError',
      code: 'SSRF_BLOCKED',
    });
  });

  it('allows URLs resolving strictly to public IPs', async () => {
    const url = new URL('https://example.com');
    await expect(
      assertSafeUrl(url, async () => ['93.184.216.34']),
    ).resolves.toBeUndefined();
  });

  it('rejects unsupported protocols', async () => {
    const url = new URL('file:///etc/passwd');
    try {
      await assertSafeUrl(url, async () => ['93.184.216.34']);
      expect.fail('Expected assertSafeUrl to throw');
    } catch (err) {
      expect(err).toBeInstanceOf(AuditError);
      expect((err as AuditError).code).toBe('INVALID_URL');
    }
  });

  it('wraps DNS resolution errors cleanly', async () => {
    const url = new URL('https://nonexistent.invalid');
    await expect(
      assertSafeUrl(url, async () => {
        throw new Error('ENOTFOUND');
      }),
    ).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
    });
  });
});
