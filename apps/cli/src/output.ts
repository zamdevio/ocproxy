import { style } from './style';
import type { OutputOpts } from './types';

function tag(level: string, color: (value: string) => string): string {
  return `${style.dim('[')}${style.bold(style.cyan('ocproxy'))}${style.dim(']')} ${style.dim('[')}${color(level)}${style.dim(']')}`;
}

export function print(obj: unknown, opts: OutputOpts = {}): void {
  if (opts.json) {
    process.stdout.write(`${JSON.stringify(obj, null, 2)}\n`);
    return;
  }
  if (typeof obj === 'string') {
    process.stdout.write(`${obj}\n`);
    return;
  }
  console.log(obj);
}

export function ok(msg: string, opts: OutputOpts = {}): void {
  if (opts.quiet) return;
  if (opts.json) print({ ok: true, message: msg }, opts);
  else process.stdout.write(`${tag('ok', style.green)} ${msg}\n`);
}

export function warn(msg: string, opts: OutputOpts = {}): void {
  if (opts.quiet) return;
  if (opts.json) print({ ok: true, warning: msg }, opts);
  else process.stderr.write(`${tag('warn', style.yellow)} ${msg}\n`);
}

export function fail(msg: string, opts: OutputOpts = {}): never {
  if (opts.json) process.stderr.write(`${JSON.stringify({ ok: false, error: msg })}\n`);
  else process.stderr.write(`${tag('error', style.red)} ${msg}\n`);
  process.exit(1);
}

export function usageError(msg: string): never {
  process.stderr.write(`${tag('error', style.red)} ${msg}\n`);
  process.exit(2);
}
