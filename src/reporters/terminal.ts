import type { AuditReport, CheckStatus } from '../types.js';
import { createPalette, type ColorPalette } from '../utils/colors.js';
import { formatBytes } from '../utils/url.js';

export interface TerminalReportOptions {
  color?: boolean;
}

function statusBadge(status: CheckStatus, c: ColorPalette): string {
  switch (status) {
    case 'pass':
      return c.green('PASS');
    case 'warn':
      return c.yellow('WARN');
    case 'fail':
      return c.red('FAIL');
  }
}

function gradeBadge(grade: AuditReport['grade'], c: ColorPalette): string {
  const label = ` ${grade} `;
  if (grade === 'A' || grade === 'B') return c.bold(c.bgGreen(label));
  if (grade === 'C' || grade === 'D') return c.bold(c.bgYellow(label));
  return c.bold(c.bgRed(label));
}

function progressBar(percentage: number, width: number, c: ColorPalette): string {
  const filled = Math.round((percentage / 100) * width);
  const empty = Math.max(0, width - filled);
  const bar = `${'█'.repeat(filled)}${'░'.repeat(empty)}`;
  if (percentage >= 80) return c.green(bar);
  if (percentage >= 60) return c.yellow(bar);
  return c.red(bar);
}

export function formatTerminalReport(
  report: AuditReport,
  options: TerminalReportOptions = {},
): string {
  const c = createPalette(options.color ?? false);
  const lines: string[] = [];

  lines.push('');
  lines.push(c.bold(c.cyan('SiteLens Audit Report')));
  lines.push(c.gray('─'.repeat(72)));

  lines.push(`${c.bold('Target:')}    ${report.finalUrl}`);
  if (report.redirectChain.length > 0) {
    lines.push(
      `${c.bold('Input:')}     ${report.inputUrl} ${c.dim(`(${report.redirectChain.length} redirect${report.redirectChain.length === 1 ? '' : 's'})`)}`,
    );
  }
  lines.push(
    `${c.bold('Status:')}    HTTP ${report.statusCode}  •  ${report.responseTimeMs} ms  •  ${formatBytes(report.pageSizeBytes)} HTML`,
  );
  lines.push(
    `${c.bold('Score:')}     ${c.bold(`${report.score}/${report.maxScore}`)}  ${gradeBadge(report.grade, c)}   ` +
      `${c.green(`${report.summary.passed} passed`)}  ` +
      `${c.yellow(`${report.summary.warned} warned`)}  ` +
      `${c.red(`${report.summary.failed} failed`)}`,
  );

  lines.push('');
  lines.push(c.bold('Category Breakdown'));
  for (const cat of report.categories) {
    const name = cat.category.padEnd(20);
    const bar = progressBar(cat.percentage, 18, c);
    const scoreText = `${cat.score}/${cat.maxScore}`.padStart(6);
    const pctText = `${cat.percentage}%`.padStart(4);
    lines.push(`  ${name} ${bar}  ${pctText} ${c.dim(`(${scoreText.trim()})`)}`);
  }

  lines.push('');
  lines.push(c.bold('Checks'));
  lines.push(c.gray('─'.repeat(72)));

  for (const check of report.checks) {
    const badge = statusBadge(check.status, c);
    const name = check.name.padEnd(20);
    const value = check.value.padEnd(18);
    const pts = c.dim(`${check.score}/${check.weight} pts`);
    lines.push(`[${badge}] ${c.bold(name)} ${value} ${pts}`);
    lines.push(`       ${check.message}`);
    if (check.status !== 'pass') {
      lines.push(`       ${c.cyan('Fix:')} ${check.recommendation}`);
    } else {
      lines.push(`       ${c.dim(`Note: ${check.recommendation}`)}`);
    }
  }

  lines.push(c.gray('─'.repeat(72)));
  lines.push(
    c.dim(`Audited at ${report.auditedAt} by ${report.tool} v${report.version}`),
  );
  lines.push('');

  return lines.join('\n');
}
