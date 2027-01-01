import { describe, expect, it } from 'vitest';
import { safeFetchHtmlPage } from '../src/fetcher/http.js';

const publicDns = async () => ['93.184.216.34'];

function makeMockFetch(
  handler: (url: string, init?: RequestInit) => Response | Promise<Response>,
): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return handler(url, init);
  }) as typeof fetch;
}

describe('safeFetchHtmlPage', () => {
  it('follows safe redirects and records redirect chain', async () => {
    const result = await safeFetchHtmlPage('http://example.com/', {
      dnsResolver: publicDns,
      fetchImpl: makeMockFetch((url) => {
        if (url === 'http://example.com/') {
          return new Response(null, {
            status: 301,
            headers: { location: 'https://example.com/' },
          });
        }
        return new Response('<html><head><title>Hi</title></head></html>', {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        });
      }),
    });

    expect(result.finalUrl).toBe('https://example.com/');
    expect(result.redirectChain).toEqual(['http://example.com/']);
    expect(result.statusCode).toBe(200);
  });

  it('blocks redirects targeting private/loopback hosts', async () => {
    await expect(
      safeFetchHtmlPage('https://example.com/', {
        dnsResolver: publicDns,
        fetchImpl: makeMockFetch(() =>
          new Response(null, {
            status: 302,
            headers: { location: 'http://169.254.169.254/latest/meta-data/' },
          }),
        ),
      }),
    ).rejects.toMatchObject({
      code: 'SSRF_BLOCKED',
    });
  });

  it('rejects non-HTML responses with a clear error', async () => {
    await expect(
      safeFetchHtmlPage('https://example.com/data.json', {
        dnsResolver: publicDns,
        fetchImpl: makeMockFetch(() =>
          new Response('{"ok":true}', {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
        ),
      }),
    ).rejects.toMatchObject({
      code: 'NON_HTML',
    });
  });

  it('rejects HTTP error status codes cleanly', async () => {
    await expect(
      safeFetchHtmlPage('https://example.com/missing', {
        dnsResolver: publicDns,
        fetchImpl: makeMockFetch(() =>
          new Response('<html>Not Found</html>', {
            status: 404,
            statusText: 'Not Found',
            headers: { 'content-type': 'text/html' },
          }),
        ),
      }),
    ).rejects.toMatchObject({
      code: 'HTTP_ERROR',
    });
  });

  it('rejects redirect loops exceeding maxRedirects', async () => {
    await expect(
      safeFetchHtmlPage('https://example.com/loop', {
        maxRedirects: 2,
        dnsResolver: publicDns,
        fetchImpl: makeMockFetch(() =>
          new Response(null, {
            status: 302,
            headers: { location: 'https://example.com/loop' },
          }),
        ),
      }),
    ).rejects.toMatchObject({
      code: 'TOO_MANY_REDIRECTS',
    });
  });

  it('enforces fetch timeout', async () => {
    await expect(
      safeFetchHtmlPage('https://example.com/slow', {
        timeoutMs: 30,
        dnsResolver: publicDns,
        fetchImpl: makeMockFetch(
          (_url, init) =>
            new Promise((_resolve, reject) => {
              init?.signal?.addEventListener('abort', () => {
                const err = new Error('Aborted');
                err.name = 'AbortError';
                reject(err);
              });
            }),
        ),
      }),
    ).rejects.toMatchObject({
      code: 'TIMEOUT',
    });
  });
});
