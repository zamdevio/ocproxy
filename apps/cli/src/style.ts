const enabled = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR && process.env.TERM !== 'dumb';

function wrap(code: number, value: string): string {
  return enabled ? `\x1b[${code}m${value}\x1b[0m` : value;
}

export const style = {
  bold: (value: string) => wrap(1, value),
  dim: (value: string) => wrap(2, value),
  red: (value: string) => wrap(31, value),
  green: (value: string) => wrap(32, value),
  yellow: (value: string) => wrap(33, value),
  cyan: (value: string) => wrap(36, value),
  magenta: (value: string) => wrap(35, value),
};

export const symbols = {
  ok: '✓',
  fail: '✗',
  warn: '!',
  dot: '•',
  arrow: '→',
} as const;

function visibleLength(value: string): number {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: stripping ANSI escapes
  return value.replace(/\x1b\[[0-9;]*m/g, '').length;
}

export function header(title: string, subtitle?: string): string {
  const inner = ` ${style.bold(title)}${subtitle ? ` ${style.dim('—')} ${style.dim(subtitle)}` : ''} `;
  const width = Math.max(48, visibleLength(inner) + 2);
  const bar = '─'.repeat(width);
  const pad = ' '.repeat(Math.max(0, width - visibleLength(inner) - 1));
  return [
    `${style.dim('╭')}${style.dim(bar)}${style.dim('╮')}`,
    `${style.dim('│')}${inner}${pad}${style.dim('│')}`,
    `${style.dim('╰')}${style.dim(bar)}${style.dim('╯')}`,
  ].join('\n');
}

export function stateLabel(value: string): string {
  if (value === 'running' || value === 'active' || value === 'on' || value === 'ok') return style.green(value);
  if (value === 'stopped' || value === 'off' || value === 'none') return style.dim(value);
  if (value === 'unreachable' || value === 'error') return style.red(value);
  return value;
}

export function kv(rows: Array<[string, string]>): string {
  if (rows.length === 0) return '';
  const width = Math.max(...rows.map(([key]) => key.length));
  return rows.map(([key, value]) => `  ${style.dim(key.padEnd(width))}  ${value}`).join('\n');
}

export function report(title: string, rows: Array<[string, string]>): string {
  return `${style.bold(title)}\n${kv(rows)}`;
}

export function table(headers: string[], rows: string[][]): string {
  const all = [headers, ...rows];
  const widths = headers.map((_, i) => Math.max(...all.map((row) => visibleLength(row[i] ?? ''))));
  const line = (row: string[]) =>
    row.map((cell, i) => `${cell}${' '.repeat(Math.max(0, (widths[i] ?? 0) - visibleLength(cell)))}`).join('  ');
  const rule = widths.map((width) => '─'.repeat(width)).join('  ');
  return [style.dim(line(headers)), style.dim(rule), ...rows.map((row) => line(row))].join('\n');
}

export function formatUptime(startedAt: number, now = Date.now()): string {
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${hours}h ${minutes}m`;
}
