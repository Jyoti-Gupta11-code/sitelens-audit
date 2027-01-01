import type * as cheerio from 'cheerio';
import type { CheckResult, HeadCheckResult } from '../types.js';
import { CHECK_WEIGHTS, createCheckResult } from '../scoring/score.js';
import {
  MAX_TEXT_RESOURCE_BYTES,
  safeCheckUrlStatus,
  safeFetch,
  type SafeFetchOptions,
} from '../fetcher/http.js';
import { extractSampledLinks, resolveHttpUrl } from '../utils/url.js';

export const DEFAULT_MAX_LINKS = 20;
const LINK_CONCURRENCY = 5;

export interface RobotsCheckOutcome {
  result: CheckResult;
  sitemapUrls: string[];
}

export function extractSitemapUrlsFromRobots(robotsBody: string, origin: string): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  const lines = robotsBody.split(/\r?\n/);

  for (const line of lines) {
    const match = /^\s*sitemap\s*:\s*(\S+)/i.exec(line);
    if (!match?.[1]) continue;
    const resolved = resolveHttpUrl(match[1], origin);
    if (resolved && !seen.has(resolved.href)) {
      seen.add(resolved.href);
      urls.push(resolved.href);
    }
  }

  return urls;
}

function looksLikeHtml(body: string, contentType: string): boolean {
  const mime = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (mime === 'text/html' || mime === 'application/xhtml+xml') {
    return true;
  }
  const head = body.trimStart().slice(0, 200).toLowerCase();
  return head.startsWith('<!doctype html') || head.startsWith('<html');
}

function looksLikeSitemapXml(body: string, contentType: string): boolean {
  const mime = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  const sample = body.slice(0, 1024).toLowerCase();
  if (sample.includes('<urlset') || sample.includes('<sitemapindex')) {
    return true;
  }
  if ((mime.includes('xml')) && sample.includes('<?xml')) {
    return true;
  }
  return false;
}

export async function checkRobotsTxt(
  pageUrl: string,
  fetchOptions: SafeFetchOptions = {},
): Promise<RobotsCheckOutcome> {
  const origin = new URL(pageUrl).origin;
  const robotsUrl = `${origin}/robots.txt`;

  try {
    const res = await safeFetch(robotsUrl, {
      ...fetchOptions,
      maxBytes: MAX_TEXT_RESOURCE_BYTES,
      accept: 'text/plain,*/*;q=0.8',
    });

    if (res.statusCode >= 200 && res.statusCode < 300) {
      if (looksLikeHtml(res.body, res.contentType)) {
        return {
          sitemapUrls: [],
          result: createCheckResult({
            id: 'robots-txt',
            name: 'robots.txt',
            category: 'Technical & Links',
            status: 'warn',
            weight: CHECK_WEIGHTS.robotsTxt,
            value: 'HTML response',
            message: `${robotsUrl} returned HTML instead of plain text.`,
            recommendation: 'Serve a valid text/plain robots.txt file instead of a fallback HTML page.',
            details: { url: res.finalUrl, statusCode: res.statusCode, contentType: res.contentType },
          }),
        };
      }

      const trimmed = res.body.trim();
      if (!trimmed) {
        return {
          sitemapUrls: [],
          result: createCheckResult({
            id: 'robots-txt',
            name: 'robots.txt',
            category: 'Technical & Links',
            status: 'warn',
            weight: CHECK_WEIGHTS.robotsTxt,
            value: 'Empty',
            message: `${robotsUrl} exists but is empty.`,
            recommendation: 'Add User-agent directives and a Sitemap: URL to /robots.txt.',
            details: { url: res.finalUrl, statusCode: res.statusCode },
          }),
        };
      }

      const sitemapUrls = extractSitemapUrlsFromRobots(res.body, origin);
      return {
        sitemapUrls,
        result: createCheckResult({
          id: 'robots-txt',
          name: 'robots.txt',
          category: 'Technical & Links',
          status: 'pass',
          weight: CHECK_WEIGHTS.robotsTxt,
          value: 'Present',
          message: `Found robots.txt at ${res.finalUrl}${
            sitemapUrls.length > 0 ? ` (${sitemapUrls.length} Sitemap directive(s))` : ''
          }.`,
          recommendation:
            sitemapUrls.length > 0
              ? 'No action needed — verify crawl rules match your indexing goals.'
              : 'Consider adding a Sitemap: directive pointing to your XML sitemap.',
          details: { url: res.finalUrl, statusCode: res.statusCode, sitemapUrls },
        }),
      };
    }

    if (res.statusCode === 404 || res.statusCode === 410) {
      return {
        sitemapUrls: [],
        result: createCheckResult({
          id: 'robots-txt',
          name: 'robots.txt',
          category: 'Technical & Links',
          status: 'warn',
          weight: CHECK_WEIGHTS.robotsTxt,
          value: `Missing (${res.statusCode})`,
          message: `No robots.txt file found (HTTP ${res.statusCode}).`,
          recommendation: 'Add a /robots.txt file specifying crawl rules and your sitemap URL.',
          details: { url: res.finalUrl, statusCode: res.statusCode },
        }),
      };
    }

    return {
      sitemapUrls: [],
      result: createCheckResult({
        id: 'robots-txt',
        name: 'robots.txt',
        category: 'Technical & Links',
        status: 'warn',
        weight: CHECK_WEIGHTS.robotsTxt,
        value: `HTTP ${res.statusCode}`,
        message: `Could not verify robots.txt (HTTP ${res.statusCode}).`,
        recommendation: 'Ensure /robots.txt returns HTTP 200 with Content-Type: text/plain.',
        details: { url: res.finalUrl, statusCode: res.statusCode },
      }),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      sitemapUrls: [],
      result: createCheckResult({
        id: 'robots-txt',
        name: 'robots.txt',
        category: 'Technical & Links',
        status: 'warn',
        weight: CHECK_WEIGHTS.robotsTxt,
        value: 'Unavailable',
        message: `Failed to fetch robots.txt: ${msg}`,
        recommendation: 'Publish a reachable /robots.txt file at the site root.',
        details: { url: robotsUrl, error: msg },
      }),
    };
  }
}

export async function checkSitemapXml(
  pageUrl: string,
  robotsSitemapUrls: string[] = [],
  fetchOptions: SafeFetchOptions = {},
): Promise<CheckResult> {
  const origin = new URL(pageUrl).origin;
  const candidates: string[] = [];
  const seen = new Set<string>();

  for (const url of [...robotsSitemapUrls, `${origin}/sitemap.xml`]) {
    if (!seen.has(url)) {
      seen.add(url);
      candidates.push(url);
    }
  }

  let lastStatus: string | number = 'none';
  let lastError: string | undefined;

  for (const candidateUrl of candidates) {
    try {
      const res = await safeFetch(candidateUrl, {
        ...fetchOptions,
        maxBytes: MAX_TEXT_RESOURCE_BYTES,
        accept: 'application/xml,text/xml,*/*;q=0.8',
      });

      lastStatus = res.statusCode;

      if (res.statusCode >= 200 && res.statusCode < 300) {
        if (looksLikeSitemapXml(res.body, res.contentType)) {
          return createCheckResult({
            id: 'sitemap-xml',
            name: 'sitemap.xml',
            category: 'Technical & Links',
            status: 'pass',
            weight: CHECK_WEIGHTS.sitemapXml,
            value: 'Present',
            message: `Valid XML sitemap found at ${res.finalUrl}.`,
            recommendation: 'No action needed — keep your sitemap updated with canonical URLs.',
            details: { url: res.finalUrl, statusCode: res.statusCode, contentType: res.contentType },
          });
        }

        return createCheckResult({
          id: 'sitemap-xml',
          name: 'sitemap.xml',
          category: 'Technical & Links',
          status: 'warn',
          weight: CHECK_WEIGHTS.sitemapXml,
          value: 'Non-XML',
          message: `${res.finalUrl} responded 200 OK but does not appear to be valid XML sitemap content.`,
          recommendation: 'Serve a valid XML sitemap (<urlset> or <sitemapindex>) with application/xml.',
          details: { url: res.finalUrl, statusCode: res.statusCode, contentType: res.contentType },
        });
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  return createCheckResult({
    id: 'sitemap-xml',
    name: 'sitemap.xml',
    category: 'Technical & Links',
    status: 'warn',
    weight: CHECK_WEIGHTS.sitemapXml,
    value: typeof lastStatus === 'number' ? `Missing (${lastStatus})` : 'Missing',
    message: lastError
      ? `No accessible sitemap found (last error: ${lastError}).`
      : `No sitemap.xml found (checked ${candidates.join(', ')}).`,
    recommendation: 'Generate and publish /sitemap.xml and reference it from /robots.txt.',
    details: { checkedUrls: candidates, lastStatus, lastError },
  });
}

async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  const runner = async (): Promise<void> => {
    while (nextIndex < items.length) {
      const idx = nextIndex++;
      const item = items[idx];
      if (item !== undefined) {
        results[idx] = await worker(item);
      }
    }
  };

  const workers: Promise<void>[] = [];
  const count = Math.min(concurrency, items.length);
  for (let i = 0; i < count; i++) {
    workers.push(runner());
  }
  await Promise.all(workers);
  return results;
}

export async function checkBrokenLinks(
  $: cheerio.CheerioAPI,
  pageUrl: string,
  maxLinks = DEFAULT_MAX_LINKS,
  fetchOptions: SafeFetchOptions = {},
): Promise<CheckResult> {
  const rawHrefs: string[] = [];
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href');
    if (href) {
      rawHrefs.push(href);
    }
  });

  const sampled = extractSampledLinks(rawHrefs, pageUrl, maxLinks);
  if (sampled.length === 0) {
    return createCheckResult({
      id: 'broken-links',
      name: 'Broken Links',
      category: 'Technical & Links',
      status: 'pass',
      weight: CHECK_WEIGHTS.brokenLinks,
      value: '0 links',
      message: 'No external or internal HTTP(S) links found to sample.',
      recommendation: 'No action needed — add internal links to help users and crawlers navigate.',
      details: { sampledCount: 0, brokenCount: 0, restrictedCount: 0, skippedSsrfCount: 0 },
    });
  }

  const checkResults: HeadCheckResult[] = await runWithConcurrency(
    sampled,
    LINK_CONCURRENCY,
    (url) =>
      safeCheckUrlStatus(url, {
        ...fetchOptions,
        timeoutMs: Math.min(fetchOptions.timeoutMs ?? 6_000, 6_000),
      }),
  );

  const broken: Array<{ url: string; statusCode: number; error?: string }> = [];
  const restricted: Array<{ url: string; statusCode: number }> = [];
  const skippedSsrf: string[] = [];

  for (const r of checkResults) {
    if (r.blockedBySsrf) {
      skippedSsrf.push(r.url);
      continue;
    }
    if (r.ok) {
      continue;
    }
    // Many legitimate sites block automated clients with 403/429/999; surface separately.
    if (r.statusCode === 403 || r.statusCode === 429 || r.statusCode === 999) {
      restricted.push({ url: r.url, statusCode: r.statusCode });
      continue;
    }
    broken.push({
      url: r.url,
      statusCode: r.statusCode,
      ...(r.error ? { error: r.error } : {}),
    });
  }

  const restrictedNote =
    restricted.length > 0 ? `; ${restricted.length} blocked bot/rate check (403/429)` : '';
  const ssrfNote =
    skippedSsrf.length > 0 ? `; ${skippedSsrf.length} skipped (SSRF guard)` : '';

  if (broken.length === 0) {
    return createCheckResult({
      id: 'broken-links',
      name: 'Broken Links',
      category: 'Technical & Links',
      status: restricted.length > 0 ? 'warn' : 'pass',
      weight: CHECK_WEIGHTS.brokenLinks,
      value: `0/${sampled.length} broken`,
      message: `Sampled ${sampled.length} link(s): 0 broken${restrictedNote}${ssrfNote}.`,
      recommendation:
        restricted.length > 0
          ? 'Manually verify links that returned HTTP 403/429 to confirm they work in a browser.'
          : 'No action needed — all sampled links returned valid responses.',
      details: {
        sampledCount: sampled.length,
        brokenCount: 0,
        restrictedCount: restricted.length,
        skippedSsrfCount: skippedSsrf.length,
        broken,
        restricted,
        skippedSsrf,
      },
    });
  }

  const status = broken.length <= 2 ? 'warn' : 'fail';
  const samplePreview = broken
    .slice(0, 3)
    .map((b) => `${b.url} (${b.statusCode || b.error || 'error'})`)
    .join(', ');

  return createCheckResult({
    id: 'broken-links',
    name: 'Broken Links',
    category: 'Technical & Links',
    status,
    weight: CHECK_WEIGHTS.brokenLinks,
    value: `${broken.length}/${sampled.length} broken`,
    message: `Found ${broken.length} broken link(s) out of ${sampled.length} sampled: ${samplePreview}${restrictedNote}${ssrfNote}.`,
    recommendation: 'Fix or remove broken href targets and update moved URLs to their final destinations.',
    details: {
      sampledCount: sampled.length,
      brokenCount: broken.length,
      restrictedCount: restricted.length,
      skippedSsrfCount: skippedSsrf.length,
      broken,
      restricted,
      skippedSsrf,
    },
  });
}

export async function checkFavicon(
  $: cheerio.CheerioAPI,
  pageUrl: string,
  fetchOptions: SafeFetchOptions = {},
): Promise<CheckResult> {
  const iconLinks = $('link').filter((_, el) => {
    const rel = ($(el).attr('rel') ?? '').toLowerCase();
    return rel.split(/\s+/).some((token) => token === 'icon' || token === 'apple-touch-icon' || token === 'mask-icon') ||
      rel.includes('shortcut icon');
  });

  if (iconLinks.length > 0) {
    const rawHref = (iconLinks.first().attr('href') ?? '').trim();

    if (/^data:image\//i.test(rawHref)) {
      return createCheckResult({
        id: 'favicon',
        name: 'Favicon',
        category: 'Mobile & UX',
        status: 'pass',
        weight: CHECK_WEIGHTS.favicon,
        value: 'Inline data URI',
        message: 'Inline data-URI favicon declared in <head>.',
        recommendation: 'No action needed — consider also adding a PNG/apple-touch-icon for older clients.',
        details: { source: 'link-data-uri' },
      });
    }

    const resolved = resolveHttpUrl(rawHref, pageUrl);
    if (!resolved) {
      return createCheckResult({
        id: 'favicon',
        name: 'Favicon',
        category: 'Mobile & UX',
        status: 'warn',
        weight: CHECK_WEIGHTS.favicon,
        value: 'Invalid href',
        message: `Favicon <link> has an invalid href ("${rawHref}").`,
        recommendation: 'Point <link rel="icon" href="/favicon.ico"> to a valid icon URL.',
        details: { source: 'link', rawHref },
      });
    }

    const status = await safeCheckUrlStatus(resolved.href, {
      ...fetchOptions,
      timeoutMs: Math.min(fetchOptions.timeoutMs ?? 6_000, 6_000),
    });

    if (status.ok) {
      return createCheckResult({
        id: 'favicon',
        name: 'Favicon',
        category: 'Mobile & UX',
        status: 'pass',
        weight: CHECK_WEIGHTS.favicon,
        value: 'Present',
        message: `Declared favicon loaded successfully (${resolved.href}).`,
        recommendation: 'No action needed — favicon is properly declared and reachable.',
        details: { source: 'link', url: resolved.href, statusCode: status.statusCode },
      });
    }

    return createCheckResult({
      id: 'favicon',
      name: 'Favicon',
      category: 'Mobile & UX',
      status: 'warn',
      weight: CHECK_WEIGHTS.favicon,
      value: status.statusCode ? `HTTP ${status.statusCode}` : 'Unreachable',
      message: `Declared favicon failed to load (${resolved.href}): ${
        status.statusCode ? `HTTP ${status.statusCode}` : status.error ?? 'error'
      }.`,
      recommendation: 'Ensure the favicon URL declared in <link rel="icon"> returns HTTP 200.',
      details: { source: 'link', url: resolved.href, statusCode: status.statusCode, error: status.error },
    });
  }

  // Fallback: check /favicon.ico at site origin.
  const fallbackUrl = `${new URL(pageUrl).origin}/favicon.ico`;
  const status = await safeCheckUrlStatus(fallbackUrl, {
    ...fetchOptions,
    timeoutMs: Math.min(fetchOptions.timeoutMs ?? 6_000, 6_000),
  });

  if (status.ok) {
    return createCheckResult({
      id: 'favicon',
      name: 'Favicon',
      category: 'Mobile & UX',
      status: 'pass',
      weight: CHECK_WEIGHTS.favicon,
      value: 'Found (/favicon.ico)',
      message: `Found favicon at default location ${fallbackUrl}.`,
      recommendation: 'Add an explicit <link rel="icon"> tag in <head> for cross-browser clarity.',
      details: { source: 'fallback', url: fallbackUrl, statusCode: status.statusCode },
    });
  }

  return createCheckResult({
    id: 'favicon',
    name: 'Favicon',
    category: 'Mobile & UX',
    status: 'fail',
    weight: CHECK_WEIGHTS.favicon,
    value: 'Missing',
    message: 'No favicon link declared and /favicon.ico was not found.',
    recommendation: 'Add a favicon file and declare <link rel="icon" href="/favicon.svg"> in <head>.',
    details: { source: 'none', fallbackUrl, statusCode: status.statusCode },
  });
}
