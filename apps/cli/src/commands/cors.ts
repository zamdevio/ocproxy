import { normalizeCorsOrigin } from '@ocproxy/core';
import { controlOrFail } from '../control';
import { getCors, updateCors } from '../control/settings';
import { fail, show, showTable } from '../output';
import type { CliContext } from '../types';

function originsOf(ctx: CliContext): string[] {
  return [...getCors(ctx).origins];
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
    const view = getCors(ctx);
    showTable(
      sub === 'get' ? 'cors get' : 'cors list',
      ['origin'],
      view.origins.map((origin) => [origin]),
      ctx.opts,
      view,
      'any origin (empty cors_origins). add one with: ocproxy cors add https://app.example',
    );
    return;
  }

  if (sub === 'set') {
    if (rest.length === 0) fail('usage: ocproxy cors set ORIGIN [ORIGIN...]', ctx.opts);
    const origins = [...new Set(rest.map((value) => parseOrigin(ctx, value)))];
    const view = await controlOrFail(ctx, () => updateCors(ctx, { action: 'set', origins }));
    show('cors set', [['origins', view.origins.join(', ') || 'any']], ctx.opts, view);
    return;
  }

  if (sub === 'add') {
    if (rest.length === 0) fail('usage: ocproxy cors add ORIGIN [ORIGIN...]', ctx.opts);
    let view = getCors(ctx);
    for (const value of rest) {
      const origin = parseOrigin(ctx, value);
      view = await controlOrFail(ctx, () => updateCors(ctx, { origin }));
    }
    show('cors add', [['origins', view.origins.join(', ') || 'any']], ctx.opts, view);
    return;
  }

  if (sub === 'remove') {
    if (rest.length === 0) fail('usage: ocproxy cors remove ORIGIN [ORIGIN...]', ctx.opts);
    let view = getCors(ctx);
    for (const value of rest) {
      const origin = parseOrigin(ctx, value);
      view = await controlOrFail(ctx, () => updateCors(ctx, { action: 'remove', origin }));
    }
    show('cors remove', [['origins', view.origins.join(', ') || 'any']], ctx.opts, view);
    return;
  }

  if (sub === 'reset') {
    const view = await controlOrFail(ctx, () => updateCors(ctx, { action: 'reset' }));
    show('cors reset', [['policy', view.policy]], ctx.opts, view);
    return;
  }

  fail(`cors ${sub}: unknown subcommand`, ctx.opts);
}
