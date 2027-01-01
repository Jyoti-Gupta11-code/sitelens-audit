import { describe, expect, it } from 'vitest';
import type { AuditReport } from '../src/types.js';
import {
  formatJsonReport,
  formatMarkdownReport,
  formatTerminalReport,
} from '../src/reporters/index.js';

const sampleReport: AuditReport = {
  tool: 'sitelens-audit',
  version: '1.0.0',
  auditedAt: '2027-01-01T00:00:00.000Z',
  inputUrl: 'http://example.com/',
  finalUrl: 'https://example.com/',
  statusCode: 200,
  redirectChain: ['http://example.com/'],
  responseTimeMs: 142,
  pageSizeBytes: 1256,
  contentType: 'text/html; charset=UTF-8',
  score: 85,
  maxScore: 100,
  grade: 'B',
  summary: { totalChecks: 2, passed: 1, warned: 1, failed: 0 },
  categories: [
    {
      category: 'Security',
      score: 12,
      maxScore: 12,
      percentage: 100,
      passed: 1,
      warned: 0,
      failed: 0,
    },
    {
      category: 'SEO',
      score: 6,
      maxScore: 12,
      percentage: 50,
      passed: 0,
      warned: 1,
      failed: 0,
    },
  ],
  checks: [
    {
      id: 'https',
      name: 'HTTPS',
      category: 'Security',
      status: 'pass',
      weight: 12,
      score: 12,
      value: 'HTTPS',
      message: 'Served over HTTPS.',
      recommendation: 'Keep TLS renewed.',
    },
    {
      id: 'title',
      name: 'Title Tag',
      category: 'SEO',
      status: 'warn',
      weight: 12,
      score: 6,
      value: '14 chars',
      message: 'Title is short: "A | B".',
      recommendation: 'Expand title to 30-60 characters | avoid pipes.',
    },
  ],
};

describe('reporters', () => {
  it('formats plain terminal report cleanly without ANSI codes', () => {
    const out = formatTerminalReport(sampleReport, { color: false });
    expect(out).toContain('SiteLens Audit Report');
    expect(out).toContain('85/100');
    expect(out).toContain('PASS');
    expect(out).toContain('WARN');
    expect(out).toContain('Fix:');
    expect(out).not.toContain('\u001b[');
  });

  it('includes ANSI codes when color is enabled', () => {
    const out = formatTerminalReport(sampleReport, { color: true });
    expect(out).toContain('\u001b[');
  });

  it('formats valid JSON matching report fields', () => {
    const raw = formatJsonReport(sampleReport);
    const parsed = JSON.parse(raw) as AuditReport;
    expect(parsed.score).toBe(85);
    expect(parsed.grade).toBe('B');
    expect(parsed.checks).toHaveLength(2);
  });

  it('formats Markdown report with escaped pipe characters', () => {
    const md = formatMarkdownReport(sampleReport);
    expect(md).toContain('# SiteLens Audit Report');
    expect(md).toContain('**85/100 (Grade B)**');
    expect(md).toContain('| WARN | Title Tag |');
    expect(md).toContain('\\| avoid pipes.');
  });
});
