import { AuditError } from '../types.js';

export function normalizeTargetUrl(rawInput: string): URL {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new AuditError('INVALID_URL', 'Please provide a URL to audit.');
  }

  const hasScheme = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(trimmed);
  const candidate = hasScheme ? trimmed : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new AuditError('INVALID_URL', `Invalid URL: "${rawInput}"`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AuditError(
      'INVALID_URL',
      `Unsupported protocol "${parsed.protocol}". Only http:// and https:// URLs are allowed.`,
    );
  }

  if (!parsed.hostname) {
    throw new AuditError('INVALID_URL', `URL is missing a hostname: "${rawInput}"`);
  }

  if (parsed.username || parsed.password) {
    throw new AuditError(
      'INVALID_URL',
      'URLs containing embedded credentials are not supported.',
    );
  }

  // Strip URL fragment; servers do not receive it.
  parsed.hash = '';
  return parsed;
}

export function resolveHttpUrl(rawHref: string, baseUrl: string): URL | null {
  const trimmed = rawHref.trim();
  if (!trimmed) {
    return null;
  }

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('#') ||
    lower.startsWith('mailto:') ||
    lower.startsWith('tel:') ||
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('blob:') ||
    lower.startsWith('ftp:')
  ) {
    return null;
  }

  try {
    const resolved = new URL(trimmed, baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
      return null;
    }
    resolved.hash = '';
    return resolved;
  } catch {
    return null;
  }
}

export function extractSampledLinks(
  rawHrefs: string[],
  pageUrl: string,
  maxLinks: number,
): string[] {
  const limit = Math.max(0, Math.min(20, Math.floor(maxLinks)));
  if (limit === 0) {
    return [];
  }

  const pageOrigin = new URL(pageUrl).origin;
  const pageNormalized = new URL(pageUrl);
  pageNormalized.hash = '';
  const pageHrefWithoutHash = pageNormalized.href;

  const sameOrigin: string[] = [];
  const external: string[] = [];
  const seen = new Set<string>();

  for (const href of rawHrefs) {
    const resolved = resolveHttpUrl(href, pageUrl);
    if (!resolved) {
      continue;
    }

    const normalizedHref = resolved.href;
    if (normalizedHref === pageHrefWithoutHash || seen.has(normalizedHref)) {
      continue;
    }
    seen.add(normalizedHref);

    if (resolved.origin === pageOrigin) {
      sameOrigin.push(normalizedHref);
    } else {
      external.push(normalizedHref);
    }
  }

  return [...sameOrigin, ...external].slice(0, limit);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toFixed(1)} KB`;
  }
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) {
    return text;
  }
  return `${text.slice(0, Math.max(0, maxLength - 3))}...`;
}
