import * as cheerio from 'cheerio';
import { describe, expect, it } from 'vitest';
import {
  checkBrokenLinks,
  checkFavicon,
  checkRobotsTxt,
  checkSitemapXml,
  extractSitemapUrlsFromRobots,
} from '../src/checks/resources.js';

const publicDns = async () => ['93.184.216.34'];

function makeMockFetch(
  handler: (url: string, init?: RequestInit) => Response | Promise<Response>,
): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return handler(url, init);
  }) as typeof fetch;
}

describe('resource checks', () => {
  it('extracts Sitemap directives from robots.txt', () => {
    const urls = extractSitemapUrlsFromRobots(
      'User-agent: *\nAllow: /\nSitemap: https://example.com/sitemap-index.xml\nsitemap: /news.xml\n',
      'https://example.com',
    );
    expect(urls).toEqual([
      'https://example.com/sitemap-index.xml',
      'https://example.com/news.xml',
    ]);
  });

  it('checks robots.txt for valid, HTML fallback, empty, and 404 responses', async () => {
    const ok = await checkRobotsTxt('https://example.com/', {
      dnsResolver: publicDns,
      fetchImpl: makeMockFetch(() =>
        new Response('User-agent: *\nSitemap: https://example.com/map.xml\n', {
          status: 200,
          headers: { 'content-type': 'text/plain' },
        }),
      ),
    });
    expect(ok.result.status).toBe('pass');
    expect(ok.sitemapUrls).toEqual(['https://example.com/map.xml']);

    const htmlFallback = await checkRobotsTxt('https://example.com/', {
      dnsResolver: publicDns,
      fetchImpl: makeMockFetch(() =>
        new Response('<!doctype html><html><body>Not found</body></html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
      ),
    });
    expect(htmlFallback.result.status).toBe('warn');

    const missing = await checkRobotsTxt('https://example.com/', {
      dnsResolver: publicDns,
      fetchImpl: makeMockFetch(() => new Response('Not found', { status: 404 })),
    });
    expect(missing.result.status).toBe('warn');
  });

  it('checks sitemap.xml using robots directive first then default location', async () => {
    const fromDirective = await checkSitemapXml(
      'https://example.com/',
      ['https://example.com/custom-sitemap.xml'],
      {
        dnsResolver: publicDns,
        fetchImpl: makeMockFetch((url) => {
          if (url.endsWith('/custom-sitemap.xml')) {
            return new Response('<?xml version="1.0"?><urlset></urlset>', {
              status: 200,
              headers: { 'content-type': 'application/xml' },
            });
          }
          return new Response('', { status: 404 });
        }),
      },
    );
    expect(fromDirective.status).toBe('pass');

    const nonXml = await checkSitemapXml('https://example.com/', [], {
      dnsResolver: publicDns,
      fetchImpl: makeMockFetch(() =>
        new Response('<html>oops</html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
      ),
    });
    expect(nonXml.status).toBe('warn');
  });

  it('caps broken-link sampling at 20, skips SSRF targets, and reports broken links', async () => {
    const links = Array.from({ length: 25 }, (_, i) => `<a href="/page-${i}">P${i}</a>`).join('');
    const html = `<html><body>${links}<a href="http://127.0.0.1/secret">Local</a></body></html>`;
    const $ = cheerio.load(html);

    const seenUrls: string[] = [];
    const result = await checkBrokenLinks($, 'https://example.com/', 20, {
      dnsResolver: publicDns,
      fetchImpl: makeMockFetch((url, init) => {
        seenUrls.push(`${init?.method ?? 'GET'} ${url}`);
        if (url.endsWith('/page-3') || url.endsWith('/page-7')) {
          return new Response('', { status: 404 });
        }
        if (url.endsWith('/page-5')) {
          return new Response('', { status: init?.method === 'HEAD' ? 405 : 200 });
        }
        return new Response('', { status: 200 });
      }),
    });

    expect(result.details?.sampledCount).toBe(20);
    expect(result.details?.brokenCount).toBe(2);
    expect(result.status).toBe('warn');
    expect(seenUrls.some((u) => u.includes('127.0.0.1'))).toBe(false);
    expect(seenUrls).toContain('GET https://example.com/page-5');
  });

  it('fails broken links when 3 or more sampled links fail', async () => {
    const html = `<html><body>
      <a href="/bad1">1</a>
      <a href="/bad2">2</a>
      <a href="/bad3">3</a>
      <a href="/ok">OK</a>
    </body></html>`;
    const $ = cheerio.load(html);
    const result = await checkBrokenLinks($, 'https://example.com/', 20, {
      dnsResolver: publicDns,
      fetchImpl: makeMockFetch((url) =>
        new Response('', { status: url.includes('/bad') ? 404 : 200 }),
      ),
    });
    expect(result.status).toBe('fail');
    expect(result.value).toBe('3/4 broken');
  });

  it('checks favicon via data URI, declared link, and /favicon.ico fallback', async () => {
    const dataUri = await checkFavicon(
      cheerio.load('<head><link rel="icon" href="data:image/svg+xml,<svg></svg>"></head>'),
      'https://example.com/',
    );
    expect(dataUri.status).toBe('pass');

    const fallback = await checkFavicon(cheerio.load('<head></head>'), 'https://example.com/', {
      dnsResolver: publicDns,
      fetchImpl: makeMockFetch((url) =>
        new Response('', { status: url.endsWith('/favicon.ico') ? 200 : 404 }),
      ),
    });
    expect(fallback.status).toBe('pass');

    const missing = await checkFavicon(cheerio.load('<head></head>'), 'https://example.com/', {
      dnsResolver: publicDns,
      fetchImpl: makeMockFetch(() => new Response('', { status: 404 })),
    });
    expect(missing.status).toBe('fail');
  });
});
