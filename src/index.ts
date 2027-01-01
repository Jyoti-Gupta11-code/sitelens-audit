import type { AuditOptions, AuditReport } from './types.js';
import { normalizeTargetUrl } from './utils/url.js';
import {
  DEFAULT_MAX_REDIRECTS,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_USER_AGENT,
  safeFetchHtmlPage,
  type SafeFetchOptions,
} from './fetcher/http.js';
import { runAllChecks } from './checks/index.js';
import { DEFAULT_MAX_LINKS } from './checks/resources.js';
import { calculateScoreSummary } from './scoring/score.js';

export const TOOL_NAME = 'sitelens-audit';
export const TOOL_VERSION = '1.0.0';

export interface InternalAuditOptions extends AuditOptions {
  fetchOptions?: SafeFetchOptions;
}

export async function runAudit(
  rawUrl: string,
  options: InternalAuditOptions = {},
): Promise<AuditReport> {
  const normalizedUrl = normalizeTargetUrl(rawUrl);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const maxLinks = Math.max(0, Math.min(20, options.maxLinks ?? DEFAULT_MAX_LINKS));
  const userAgent = options.userAgent ?? DEFAULT_USER_AGENT;

  const fetchOptions: SafeFetchOptions = {
    ...options.fetchOptions,
    timeoutMs,
    maxRedirects,
    userAgent,
  };

  const page = await safeFetchHtmlPage(normalizedUrl, fetchOptions);
  const checks = await runAllChecks(page, {
    maxLinks,
    fetchOptions,
  });

  const scored = calculateScoreSummary(checks);

  return {
    tool: TOOL_NAME,
    version: TOOL_VERSION,
    auditedAt: new Date().toISOString(),
    inputUrl: normalizedUrl.href,
    finalUrl: page.finalUrl,
    statusCode: page.statusCode,
    redirectChain: page.redirectChain,
    responseTimeMs: page.responseTimeMs,
    pageSizeBytes: page.byteLength,
    contentType: page.contentType,
    score: scored.score,
    maxScore: scored.maxScore,
    grade: scored.grade,
    summary: scored.summary,
    categories: scored.categories,
    checks,
  };
}

export * from './types.js';
export { assertSafeUrl, getBlockedIpReason, isBlockedHostname } from './fetcher/ssrf.js';
export { safeFetch, safeFetchHtmlPage, safeCheckUrlStatus } from './fetcher/http.js';
export { runAllChecks } from './checks/index.js';
export { calculateScoreSummary, gradeForScore, CHECK_WEIGHTS } from './scoring/score.js';
export {
  formatTerminalReport,
  formatJsonReport,
  formatMarkdownReport,
} from './reporters/index.js';
