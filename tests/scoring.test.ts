import { describe, expect, it } from 'vitest';
import {
  CHECK_WEIGHTS,
  calculateScoreSummary,
  createCheckResult,
  gradeForScore,
  scoreForStatus,
} from '../src/scoring/score.js';

describe('scoring', () => {
  it('has check weights summing exactly to 100', () => {
    const total = Object.values(CHECK_WEIGHTS).reduce((acc, w) => acc + w, 0);
    expect(total).toBe(100);
  });

  it('awards full, half (rounded), and zero points for pass/warn/fail', () => {
    expect(scoreForStatus('pass', 10)).toBe(10);
    expect(scoreForStatus('warn', 10)).toBe(5);
    expect(scoreForStatus('warn', 5)).toBe(3);
    expect(scoreForStatus('fail', 10)).toBe(0);
  });

  it('maps scores to expected letter grades', () => {
    expect(gradeForScore(100)).toBe('A');
    expect(gradeForScore(90)).toBe('A');
    expect(gradeForScore(89)).toBe('B');
    expect(gradeForScore(80)).toBe('B');
    expect(gradeForScore(79)).toBe('C');
    expect(gradeForScore(70)).toBe('C');
    expect(gradeForScore(69)).toBe('D');
    expect(gradeForScore(60)).toBe('D');
    expect(gradeForScore(59)).toBe('F');
    expect(gradeForScore(0)).toBe('F');
  });

  it('aggregates overall and category summaries accurately', () => {
    const checks = [
      createCheckResult({
        id: 'https',
        name: 'HTTPS',
        category: 'Security',
        status: 'pass',
        weight: 50,
        value: 'HTTPS',
        message: 'ok',
        recommendation: 'none',
      }),
      createCheckResult({
        id: 'title',
        name: 'Title Tag',
        category: 'SEO',
        status: 'warn',
        weight: 30,
        value: 'Short',
        message: 'short',
        recommendation: 'lengthen',
      }),
      createCheckResult({
        id: 'h1',
        name: 'H1 Heading',
        category: 'Mobile & UX',
        status: 'fail',
        weight: 20,
        value: '0 H1s',
        message: 'missing',
        recommendation: 'add h1',
      }),
    ];

    const summary = calculateScoreSummary(checks);
    expect(summary.score).toBe(65);
    expect(summary.maxScore).toBe(100);
    expect(summary.grade).toBe('D');
    expect(summary.summary).toEqual({
      totalChecks: 3,
      passed: 1,
      warned: 1,
      failed: 1,
    });
    expect(summary.categories).toHaveLength(3);
  });
});
