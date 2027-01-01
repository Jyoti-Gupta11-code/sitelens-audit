import { describe, expect, it } from 'vitest';
import {
  checkHttps,
  checkPageSize,
  checkResponseTime,
  PAGE_SIZE_PASS_BYTES,
  PAGE_SIZE_WARN_BYTES,
  RESPONSE_TIME_PASS_MS,
  RESPONSE_TIME_WARN_MS,
} from '../src/checks/transport.js';

describe('transport checks', () => {
  it('checks HTTPS including HTTP->HTTPS redirects', () => {
    expect(
      checkHttps({
        requestedUrl: 'https://example.com/',
        finalUrl: 'https://example.com/',
        redirectChain: [],
      }).status,
    ).toBe('pass');

    const redirected = checkHttps({
      requestedUrl: 'http://example.com/',
      finalUrl: 'https://example.com/',
      redirectChain: ['http://example.com/'],
    });
    expect(redirected.status).toBe('pass');
    expect(redirected.message).toContain('redirected');

    expect(
      checkHttps({
        requestedUrl: 'http://example.com/',
        finalUrl: 'http://example.com/',
        redirectChain: [],
      }).status,
    ).toBe('fail');
  });

  it('scores response time thresholds correctly', () => {
    expect(checkResponseTime({ responseTimeMs: RESPONSE_TIME_PASS_MS }).status).toBe('pass');
    expect(checkResponseTime({ responseTimeMs: RESPONSE_TIME_PASS_MS + 1 }).status).toBe('warn');
    expect(checkResponseTime({ responseTimeMs: RESPONSE_TIME_WARN_MS }).status).toBe('warn');
    expect(checkResponseTime({ responseTimeMs: RESPONSE_TIME_WARN_MS + 1 }).status).toBe('fail');
  });

  it('scores page size thresholds and truncation correctly', () => {
    expect(checkPageSize({ byteLength: PAGE_SIZE_PASS_BYTES, truncated: false }).status).toBe('pass');
    expect(checkPageSize({ byteLength: PAGE_SIZE_PASS_BYTES + 1, truncated: false }).status).toBe('warn');
    expect(checkPageSize({ byteLength: PAGE_SIZE_WARN_BYTES, truncated: false }).status).toBe('warn');
    expect(checkPageSize({ byteLength: PAGE_SIZE_WARN_BYTES + 1, truncated: false }).status).toBe('fail');
    expect(checkPageSize({ byteLength: 5 * 1024 * 1024, truncated: true }).status).toBe('fail');
  });
});
