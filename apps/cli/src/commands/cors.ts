import { createConfigStore, loadConfig, normalizeCorsOrigin } from '@ocproxy/core';
import { fail, show, showTable } from '../output';
import type { CliContext } from '../types';

function originsOf(ctx: CliContext): string[] {
  return [...(loadConfig(ctx.configFile, ctx.runtime).cors_origins ?? [])];
}

function save(ctx: CliContext, origins: string[]): void {
  createConfigStore(ctx.configFile, ctx.runtime).update((draft) => {
    draft.cors_origins = origins;
  });
}

function parseOrigin(ctx: CliContext, value: string): string {
  try {
    return normalizeCorsOrigin(value);
  } catch (error) {
    fail(String((error as Error).message), ctx.opts);
  }
}

export async function corsCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'list';
  const rest = args.slice(1);

  if (sub === 'list' || sub === 'get') {
    const origins = originsOf(ctx);
    showTable(
      sub === 'get' ? 'cors get' : 'cors list',
      ['origin'],
      origins.map((origin) => [origin]),
      ctx.opts,
      { origins, policy: origins.length === 0 ? 'any' : 'allow-list' },
      'any origin (empty cors_origins). add one with: ocproxy cors add https://app.example',
    );
    return;
  }

  if (sub === 'set') {
    if (rest.length === 0) fail('usage: ocproxy cors set ORIGIN [ORIGIN...]', ctx.opts);
    const origins = [...new Set(rest.map((value) => parseOrigin(ctx, value)))];
    save(ctx, origins);
    show('cors set', [['origins', origins.join(', ')]], ctx.opts, { origins });
    return;
  }

  if (sub === 'add') {
    if (rest.length === 0) fail('usage: ocproxy cors add ORIGIN [ORIGIN...]', ctx.opts);
    const origins = originsOf(ctx);
    for (const value of rest) {
      const origin = parseOrigin(ctx, value);
      if (!origins.includes(origin)) origins.push(origin);
    }
    save(ctx, origins);
    show('cors add', [['origins', origins.join(', ') || 'any']], ctx.opts, { origins });
    return;
  }

  if (sub === 'remove') {
    if (rest.length === 0) fail('usage: ocproxy cors remove ORIGIN [ORIGIN...]', ctx.opts);
    const drop = new Set(rest.map((value) => parseOrigin(ctx, value)));
    const origins = originsOf(ctx).filter((origin) => !drop.has(origin));
    save(ctx, origins);
    show('cors remove', [['origins', origins.join(', ') || 'any']], ctx.opts, { origins });
    return;
  }

  if (sub === 'reset') {
    save(ctx, []);
    show('cors reset', [['policy', 'any origin']], ctx.opts, { origins: [], policy: 'any' });
    return;
  }

  fail(`cors ${sub}: unknown subcommand`, ctx.opts);
}
