import { style, symbols } from './style';
import type { OutputOpts } from './types';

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
  else process.stdout.write(`${style.green(symbols.ok)} ${msg}\n`);
}

export function fail(msg: string, opts: OutputOpts = {}): never {
  if (opts.json) process.stderr.write(`${JSON.stringify({ ok: false, error: msg })}\n`);
  else process.stderr.write(`${style.red(symbols.fail)} ${msg}\n`);
  process.exit(1);
}

export function usageError(msg: string): never {
  process.stderr.write(`${style.red(symbols.fail)} ${msg}\n`);
  process.exit(2);
}
