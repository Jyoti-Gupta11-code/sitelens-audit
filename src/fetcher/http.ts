import { AuditError, type FetchResult, type HeadCheckResult } from '../types.js';
import { assertSafeUrl, defaultDnsResolver, type DnsResolver } from './ssrf.js';

export const DEFAULT_USER_AGENT =
  'SiteLensAudit/1.0 (+https://github.com/Sanjay-Hiweb/sitelens-audit)';

export const DEFAULT_TIMEOUT_MS = 10_000;
export const DEFAULT_MAX_REDIRECTS = 5;
export const MAX_HTML_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_TEXT_RESOURCE_BYTES = 1 * 1024 * 1024; // 1 MB

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export interface SafeFetchOptions {
  timeoutMs?: number;
  maxRedirects?: number;
  maxBytes?: number;
  userAgent?: string;
  accept?: string;
  dnsResolver?: DnsResolver;
  fetchImpl?: typeof fetch;
}

function isAbortError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === 'AbortError' || err.name === 'TimeoutError')
  );
}

async function readBodyWithLimit(
  response: Response,
  maxBytes: number,
): Promise<{ text: string; byteLength: number; truncated: boolean }> {
  if (!response.body) {
    return { text: '', byteLength: 0, truncated: false };
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value) {
        continue;
      }

      if (total + value.byteLength > maxBytes) {
        const remaining = maxBytes - total;
        if (remaining > 0) {
          chunks.push(value.subarray(0, remaining));
          total += remaining;
        }
        truncated = true;
        await reader.cancel();
        break;
      }

      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const decoder = new TextDecoder('utf-8', { fatal: false });
  return {
    text: decoder.decode(merged),
    byteLength: total,
    truncated,
  };
}

export function isHtmlContentType(contentType: string): boolean {
  const mime = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  return mime === 'text/html' || mime === 'application/xhtml+xml';
}

export async function safeFetch(
  inputUrl: string | URL,
  options: SafeFetchOptions = {},
): Promise<FetchResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const maxBytes = options.maxBytes ?? MAX_HTML_BYTES;
  const userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
  const accept =
    options.accept ??
    'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';
  const resolver = options.dnsResolver ?? defaultDnsResolver;
  const fetchImpl = options.fetchImpl ?? fetch;

  const requestedUrl = typeof inputUrl === 'string' ? inputUrl : inputUrl.href;
  let currentUrl = new URL(requestedUrl);
  const redirectChain: string[] = [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = performance.now();

  try {
    for (let hop = 0; hop <= maxRedirects; hop++) {
      await assertSafeUrl(currentUrl, resolver);

      let response: Response;
      try {
        response = await fetchImpl(currentUrl.href, {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent': userAgent,
            Accept: accept,
            'Accept-Language': 'en-US,en;q=0.9',
          },
        });
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted) {
          throw new AuditError(
            'TIMEOUT',
            `Request to "${currentUrl.href}" timed out after ${timeoutMs} ms.`,
            { cause: err },
          );
        }
        const message = err instanceof Error ? err.message : String(err);
        throw new AuditError(
          'NETWORK_ERROR',
          `Failed to fetch "${currentUrl.href}": ${message}`,
          { cause: err },
        );
      }

      if (REDIRECT_STATUSES.has(response.status)) {
        const location = response.headers.get('location');
        await response.body?.cancel().catch(() => undefined);

        if (!location) {
          throw new AuditError(
            'NETWORK_ERROR',
            `Received HTTP ${response.status} redirect without a Location header from "${currentUrl.href}".`,
          );
        }

        if (hop === maxRedirects) {
          throw new AuditError(
            'TOO_MANY_REDIRECTS',
            `Exceeded maximum of ${maxRedirects} redirects while fetching "${requestedUrl}".`,
          );
        }

        let nextUrl: URL;
        try {
          nextUrl = new URL(location, currentUrl.href);
        } catch {
          throw new AuditError(
            'INVALID_URL',
            `Invalid redirect Location "${location}" from "${currentUrl.href}".`,
          );
        }

        redirectChain.push(currentUrl.href);
        currentUrl = nextUrl;
        continue;
      }

      let bodyData: { text: string; byteLength: number; truncated: boolean };
      try {
        bodyData = await readBodyWithLimit(response, maxBytes);
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted) {
          throw new AuditError(
            'TIMEOUT',
            `Reading response from "${currentUrl.href}" timed out after ${timeoutMs} ms.`,
            { cause: err },
          );
        }
        const message = err instanceof Error ? err.message : String(err);
        throw new AuditError(
          'NETWORK_ERROR',
          `Failed to read response body from "${currentUrl.href}": ${message}`,
          { cause: err },
        );
      }

      const responseTimeMs = Math.round(performance.now() - startedAt);
      const contentType = response.headers.get('content-type') ?? '';

      return {
        requestedUrl,
        finalUrl: currentUrl.href,
        statusCode: response.status,
        statusText: response.statusText,
        headers: response.headers,
        contentType,
        body: bodyData.text,
        byteLength: bodyData.byteLength,
        responseTimeMs,
        redirectChain,
        truncated: bodyData.truncated,
      };
    }

    throw new AuditError(
      'TOO_MANY_REDIRECTS',
      `Exceeded maximum of ${maxRedirects} redirects while fetching "${requestedUrl}".`,
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function safeFetchHtmlPage(
  inputUrl: string | URL,
  options: SafeFetchOptions = {},
): Promise<FetchResult> {
  const result = await safeFetch(inputUrl, {
    ...options,
    maxBytes: options.maxBytes ?? MAX_HTML_BYTES,
  });

  if (result.statusCode >= 400) {
    throw new AuditError(
      'HTTP_ERROR',
      `Server responded with HTTP ${result.statusCode}${result.statusText ? ` ${result.statusText}` : ''} for "${result.finalUrl}".`,
    );
  }

  if (!isHtmlContentType(result.contentType)) {
    const label = result.contentType || 'unknown';
    throw new AuditError(
      'NON_HTML',
      `Expected an HTML page (text/html), but received Content-Type "${label}" from "${result.finalUrl}".`,
    );
  }

  return result;
}

/**
 * Checks whether a URL responds successfully using HEAD first, falling back to
 * GET (cancelling the body immediately) when HEAD is disallowed or fails.
 */
export async function safeCheckUrlStatus(
  targetUrl: string,
  options: SafeFetchOptions = {},
): Promise<HeadCheckResult> {
  const timeoutMs = options.timeoutMs ?? 6_000;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
  const resolver = options.dnsResolver ?? defaultDnsResolver;
  const fetchImpl = options.fetchImpl ?? fetch;

  const attempt = async (method: 'HEAD' | 'GET'): Promise<HeadCheckResult> => {
    let currentUrl = new URL(targetUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      for (let hop = 0; hop <= maxRedirects; hop++) {
        await assertSafeUrl(currentUrl, resolver);

        const response = await fetchImpl(currentUrl.href, {
          method,
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent': userAgent,
            Accept: '*/*',
          },
        });

        if (REDIRECT_STATUSES.has(response.status)) {
          const location = response.headers.get('location');
          await response.body?.cancel().catch(() => undefined);

          if (!location) {
            return {
              url: targetUrl,
              finalUrl: currentUrl.href,
              ok: false,
              statusCode: response.status,
              contentType: '',
              methodUsed: method,
              error: 'Redirect without Location header',
            };
          }

          if (hop === maxRedirects) {
            return {
              url: targetUrl,
              finalUrl: currentUrl.href,
              ok: false,
              statusCode: response.status,
              contentType: '',
              methodUsed: method,
              error: `Too many redirects (>${maxRedirects})`,
            };
          }

          currentUrl = new URL(location, currentUrl.href);
          continue;
        }

        const contentType = response.headers.get('content-type') ?? '';
        await response.body?.cancel().catch(() => undefined);

        return {
          url: targetUrl,
          finalUrl: currentUrl.href,
          ok: response.status >= 200 && response.status < 400,
          statusCode: response.status,
          contentType,
          methodUsed: method,
        };
      }

      return {
        url: targetUrl,
        finalUrl: currentUrl.href,
        ok: false,
        statusCode: 0,
        contentType: '',
        methodUsed: method,
        error: `Too many redirects (>${maxRedirects})`,
      };
    } catch (err) {
      if (err instanceof AuditError && err.code === 'SSRF_BLOCKED') {
        return {
          url: targetUrl,
          finalUrl: currentUrl.href,
          ok: false,
          statusCode: 0,
          contentType: '',
          methodUsed: method,
          blockedBySsrf: true,
          error: err.message,
        };
      }
      if (isAbortError(err) || controller.signal.aborted) {
        return {
          url: targetUrl,
          finalUrl: currentUrl.href,
          ok: false,
          statusCode: 0,
          contentType: '',
          methodUsed: method,
          error: `Timed out after ${timeoutMs} ms`,
        };
      }
      return {
        url: targetUrl,
        finalUrl: currentUrl.href,
        ok: false,
        statusCode: 0,
        contentType: '',
        methodUsed: method,
        error: err instanceof Error ? err.message : String(err),
      };
    } finally {
      clearTimeout(timer);
    }
  };

  const headResult = await attempt('HEAD');
  if (headResult.blockedBySsrf) {
    return headResult;
  }

  // Some servers reject or mis-report HEAD requests; retry once with GET.
  if (
    headResult.statusCode === 405 ||
    headResult.statusCode === 403 ||
    headResult.statusCode === 400 ||
    headResult.statusCode === 501 ||
    (headResult.statusCode === 0 && !headResult.blockedBySsrf)
  ) {
    const getResult = await attempt('GET');
    return getResult;
  }

  return headResult;
}
