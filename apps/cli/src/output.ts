import { failureEnvelope, isEnvelope, successEnvelope } from '@ocproxy/core';
import { report, style, table } from './style';
import type { OutputOpts } from './types';

function tag(level: string, color: (value: string) => string): string {
  return `${style.dim('[')}${style.bold(style.cyan('ocproxy'))}${style.dim(']')} ${style.dim('[')}${color(level)}${style.dim(']')}`;
}

function commandOf(opts: OutputOpts): string {
  return opts.command ?? '';
}

export function print(obj: unknown, opts: OutputOpts = {}): void {
  if (opts.silent) return;
  if (opts.json) {
    const payload = isEnvelope(obj) ? obj : successEnvelope(commandOf(opts), obj ?? null);
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    return;
  }
  if (typeof obj === 'string') {
    process.stdout.write(`${obj}\n`);
    return;
  }
  console.log(obj);
}

export function showTable(
  title: string,
  headers: string[],
  rows: string[][],
  opts: OutputOpts = {},
  data?: unknown,
  empty?: string,
): void {
  if (opts.silent) return;
  if (opts.json) {
    print(data ?? rows, opts);
    return;
  }
  if (opts.quiet) return;
  if (rows.length === 0 && empty) {
    process.stdout.write(`${empty}\n`);
    return;
  }
  process.stdout.write(`${title ? `${title}\n` : ''}${table(headers, rows)}\n`);
}

export function show(title: string, rows: Array<[string, string]>, opts: OutputOpts = {}, data?: unknown): void {
  if (opts.silent) return;
  if (opts.json) {
    print(data ?? Object.fromEntries(rows), opts);
    return;
  }
  if (opts.quiet) return;
  process.stdout.write(`${report(title, rows)}\n`);
}

export function ok(msg: string, opts: OutputOpts = {}): void {
  if (opts.silent || opts.quiet) return;
  if (opts.json) print({ message: msg }, opts);
  else process.stdout.write(`${tag('ok', style.green)} ${msg}\n`);
}

export function warn(msg: string, opts: OutputOpts = {}): void {
  if (opts.quiet) return;
  if (opts.json) {
    const payload = successEnvelope(commandOf(opts), { message: msg }, [
      { severity: 'warning', code: 'warning', message: msg },
    ]);
    process.stderr.write(`${JSON.stringify(payload, null, 2)}\n`);
    return;
  }
  process.stderr.write(`${tag('warn', style.yellow)} ${msg}\n`);
}

export function fail(msg: string, opts: OutputOpts = {}): never {
  if (opts.json || opts.jsonErrors) {
    process.stderr.write(`${JSON.stringify(failureEnvelope(commandOf(opts), 'error', msg), null, 2)}\n`);
  } else process.stderr.write(`${tag('error', style.red)} ${msg}\n`);
  process.exit(1);
}

export function usageError(msg: string, json = false, command = ''): never {
  if (json) process.stderr.write(`${JSON.stringify(failureEnvelope(command, 'usage', msg), null, 2)}\n`);
  else process.stderr.write(`${tag('error', style.red)} ${msg}\n`);
  process.exit(2);
}
