import { loadConfig, mintToken, verifyToken } from '@ocproxy/core';
import { applyContext, freeSessionId } from '@ocproxy/proxy';
import { print } from '../output';
import { table } from '../style';
import type { CliContext } from '../types';

export async function selftestCommand(ctx: CliContext): Promise<void> {
  const checks: Array<{ name: string; ok: boolean; detail: string }> = [];

  try {
    loadConfig(ctx.configFile, ctx.runtime);
    checks.push({ name: 'config', ok: true, detail: ctx.configFile });
  } catch (e) {
    checks.push({ name: 'config', ok: false, detail: String((e as Error).message) });
  }

  const minted = mintToken(ctx.runtime.crypto);
  checks.push({
    name: 'token hash',
    ok:
      verifyToken(ctx.runtime.crypto, minted.token, minted) && !verifyToken(ctx.runtime.crypto, 'wrong-token', minted),
    detail: 'sha256 + constant-time compare',
  });

  const session = freeSessionId(ctx.runtime.system.now());
  checks.push({
    name: 'session id',
    ok: /^ses_[0-9a-f]{12}[0-9A-Za-z]{14}$/.test(session),
    detail: session.slice(0, 16),
  });

  const messages = [{ role: 'user', content: 'hello '.repeat(200) }];
  const result = applyContext(messages, { strategy: 'trim-oldest', budgetTokens: 30, keepTail: 1 });
  checks.push({
    name: 'context trim',
    ok: result.after <= result.before,
    detail: `${result.before} -> ${result.after}`,
  });

  for (const [name, dir] of Object.entries(ctx.paths)) {
    const exists = ctx.runtime.fs.statKind(dir) === 'directory';
    checks.push({ name: `path:${name}`, ok: exists, detail: exists ? dir : `${dir} (missing)` });
  }

  if (ctx.opts.json) print({ checks, ok: checks.every((check) => check.ok) }, ctx.opts);
  else
    print(
      table(
        ['', 'check', 'detail'],
        checks.map((check) => [check.ok ? '✓' : '✗', check.name, check.detail]),
      ),
      ctx.opts,
    );

  if (checks.some((check) => !check.ok)) ctx.runtime.system.exit(1);
}
