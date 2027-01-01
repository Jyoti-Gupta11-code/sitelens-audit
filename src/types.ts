export type CheckStatus = 'pass' | 'warn' | 'fail';

export type CheckCategory =
  | 'Security'
  | 'Performance'
  | 'SEO'
  | 'Mobile & UX'
  | 'Technical & Links';

export type Grade = 'A' | 'B' | 'C' | 'D' | 'F';

export interface CheckResult {
  id: string;
  name: string;
  category: CheckCategory;
  status: CheckStatus;
  weight: number;
  score: number;
  value: string;
  message: string;
  recommendation: string;
  details?: Record<string, unknown>;
}

export interface CategorySummary {
  category: CheckCategory;
  score: number;
  maxScore: number;
  percentage: number;
  passed: number;
  warned: number;
  failed: number;
}

export interface AuditSummary {
  totalChecks: number;
  passed: number;
  warned: number;
  failed: number;
}

export interface AuditReport {
  tool: string;
  version: string;
  auditedAt: string;
  inputUrl: string;
  finalUrl: string;
  statusCode: number;
  redirectChain: string[];
  responseTimeMs: number;
  pageSizeBytes: number;
  contentType: string;
  score: number;
  maxScore: number;
  grade: Grade;
  summary: AuditSummary;
  categories: CategorySummary[];
  checks: CheckResult[];
}

export interface AuditOptions {
  timeoutMs?: number;
  maxRedirects?: number;
  maxLinks?: number;
  userAgent?: string;
}

export interface FetchResult {
  requestedUrl: string;
  finalUrl: string;
  statusCode: number;
  statusText: string;
  headers: Headers;
  contentType: string;
  body: string;
  byteLength: number;
  responseTimeMs: number;
  redirectChain: string[];
  truncated: boolean;
}

export interface HeadCheckResult {
  url: string;
  finalUrl: string;
  ok: boolean;
  statusCode: number;
  contentType: string;
  methodUsed: 'HEAD' | 'GET';
  error?: string;
  blockedBySsrf?: boolean;
}

export class AuditError extends Error {
  public readonly code:
    | 'INVALID_URL'
    | 'SSRF_BLOCKED'
    | 'TIMEOUT'
    | 'TOO_MANY_REDIRECTS'
    | 'NON_HTML'
    | 'HTTP_ERROR'
    | 'NETWORK_ERROR'
    | 'RESPONSE_TOO_LARGE';

  constructor(
    code: AuditError['code'],
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'AuditError';
    this.code = code;
  }
}
