import type { CheckResult, FetchResult } from '../types.js';
import { CHECK_WEIGHTS, createCheckResult } from '../scoring/score.js';
import { formatBytes } from '../utils/url.js';

export const RESPONSE_TIME_PASS_MS = 800;
export const RESPONSE_TIME_WARN_MS = 2_000;

export const PAGE_SIZE_PASS_BYTES = 150 * 1024; // 150 KB
export const PAGE_SIZE_WARN_BYTES = 500 * 1024; // 500 KB

export function checkHttps(page: Pick<FetchResult, 'requestedUrl' | 'finalUrl' | 'redirectChain'>): CheckResult {
  const finalProtocol = new URL(page.finalUrl).protocol;
  const requestedProtocol = new URL(page.requestedUrl).protocol;

  if (finalProtocol === 'https:') {
    const redirectedFromHttp = requestedProtocol === 'http:';
    return createCheckResult({
      id: 'https',
      name: 'HTTPS',
      category: 'Security',
      status: 'pass',
      weight: CHECK_WEIGHTS.https,
      value: 'HTTPS',
      message: redirectedFromHttp
        ? 'HTTP request redirected cleanly to HTTPS.'
        : 'Page is served securely over HTTPS.',
      recommendation: redirectedFromHttp
        ? 'Update internal links to point directly to https:// to avoid an extra redirect.'
        : 'Keep TLS certificates renewed and consider enabling HSTS.',
      details: {
        finalProtocol,
        redirectedFromHttp,
        redirectCount: page.redirectChain.length,
      },
    });
  }

  return createCheckResult({
    id: 'https',
    name: 'HTTPS',
    category: 'Security',
    status: 'fail',
    weight: CHECK_WEIGHTS.https,
    value: 'HTTP',
    message: 'Page is served over unencrypted HTTP.',
    recommendation: 'Enable TLS/SSL and redirect all HTTP traffic to HTTPS.',
    details: {
      finalProtocol,
      redirectCount: page.redirectChain.length,
    },
  });
}

export function checkResponseTime(page: Pick<FetchResult, 'responseTimeMs'>): CheckResult {
  const ms = page.responseTimeMs;

  if (ms <= RESPONSE_TIME_PASS_MS) {
    return createCheckResult({
      id: 'response-time',
      name: 'Response Time',
      category: 'Performance',
      status: 'pass',
      weight: CHECK_WEIGHTS.responseTime,
      value: `${ms} ms`,
      message: `Page responded quickly in ${ms} ms (target ≤ ${RESPONSE_TIME_PASS_MS} ms).`,
      recommendation: 'No action needed — maintain caching and fast origin response times.',
      details: { responseTimeMs: ms },
    });
  }

  if (ms <= RESPONSE_TIME_WARN_MS) {
    return createCheckResult({
      id: 'response-time',
      name: 'Response Time',
      category: 'Performance',
      status: 'warn',
      weight: CHECK_WEIGHTS.responseTime,
      value: `${ms} ms`,
      message: `Moderate response time of ${ms} ms (target ≤ ${RESPONSE_TIME_PASS_MS} ms).`,
      recommendation: 'Reduce server response time with HTTP caching, compression, or a CDN.',
      details: { responseTimeMs: ms },
    });
  }

  return createCheckResult({
    id: 'response-time',
    name: 'Response Time',
    category: 'Performance',
    status: 'fail',
    weight: CHECK_WEIGHTS.responseTime,
    value: `${ms} ms`,
    message: `Slow response time of ${ms} ms (threshold > ${RESPONSE_TIME_WARN_MS} ms).`,
    recommendation: 'Profile backend bottlenecks and serve cached HTML through a CDN.',
    details: { responseTimeMs: ms },
  });
}

export function checkPageSize(
  page: Pick<FetchResult, 'byteLength' | 'truncated'>,
): CheckResult {
  const bytes = page.byteLength;
  const formatted = page.truncated ? `>${formatBytes(bytes)}` : formatBytes(bytes);

  if (!page.truncated && bytes <= PAGE_SIZE_PASS_BYTES) {
    return createCheckResult({
      id: 'page-size',
      name: 'Page Size (HTML)',
      category: 'Performance',
      status: 'pass',
      weight: CHECK_WEIGHTS.pageSize,
      value: formatted,
      message: `HTML document is lightweight at ${formatted} (target ≤ 150 KB).`,
      recommendation: 'No action needed — keep HTML lean and avoid large inline payloads.',
      details: { byteLength: bytes, truncated: page.truncated },
    });
  }

  if (!page.truncated && bytes <= PAGE_SIZE_WARN_BYTES) {
    return createCheckResult({
      id: 'page-size',
      name: 'Page Size (HTML)',
      category: 'Performance',
      status: 'warn',
      weight: CHECK_WEIGHTS.pageSize,
      value: formatted,
      message: `HTML document is moderately large at ${formatted} (target ≤ 150 KB).`,
      recommendation: 'Trim inline scripts/CSS, remove unused markup, and ensure gzip or Brotli is enabled.',
      details: { byteLength: bytes, truncated: page.truncated },
    });
  }

  return createCheckResult({
    id: 'page-size',
    name: 'Page Size (HTML)',
    category: 'Performance',
    status: 'fail',
    weight: CHECK_WEIGHTS.pageSize,
    value: formatted,
    message: page.truncated
      ? `HTML document exceeded the ${formatBytes(bytes)} inspection cap.`
      : `HTML document is very large at ${formatted} (threshold > 500 KB).`,
    recommendation: 'Move large inline data/assets to external cacheable files and minify HTML.',
    details: { byteLength: bytes, truncated: page.truncated },
  });
}

export function runTransportChecks(page: FetchResult): CheckResult[] {
  return [checkHttps(page), checkResponseTime(page), checkPageSize(page)];
}
