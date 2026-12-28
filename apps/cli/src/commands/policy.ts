import { createConfigStore } from '@ocproxy/core';
import { controlOrFail } from '../control';
import { fail, show, showTable } from '../output';
import { type TokenView, getToken, updateToken } from '../token-control';
import type { CliContext } from '../types';
import { type UpstreamInfo, getUpstream, updateUpstream } from '../upstream-control';
import { tokenPatchFromFlags } from './token';
import { upstreamFlagsFrom } from './upstream';

function num(value: string | boolean | undefined): number | undefined {
  // A bare flag (--rpm with no value) is boolean true: never read it as 1.
  if (value === undefined) return undefined;
  if (typeof value === 'boolean') return Number.NaN;
  return Number(value);
}

export async function policyCommand(ctx: CliContext, args: string[]): Promise<void> {
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  let [scope, name, ...rest] = args;

  // `client` is the older name for `token`.
  if (scope === 'client') scope = 'token';
  // `set` is the explicit edit verb next to add/rm (same as `nodes set`).
  // `policy token set NAME …` and legacy `policy token NAME …` both update in place.
  if ((scope === 'token' || scope === 'upstream') && name === 'set') {
    name = rest[0] ?? '';
    rest = rest.slice(1);
  }

  if (scope === 'token') {
    if (!name) fail('usage: ocproxy policy token [set] NAME [flags]', ctx.opts);
    const globalToolsMode = store.read().tools_mode ?? 'merge';
    const patch = tokenPatchFromFlags(ctx);
    if (Object.keys(patch).length === 0) {
      const view = await controlOrFail(ctx, () => getToken(ctx, name));
      show(
        'policy token',
        [
          ['token', name],
          ['upstreams', view.upstreams.join(', ') || '-'],
          ['rpm', String(view.rpm ?? '-')],
          ['allow', view.allowed_models.join(', ') || '-'],
          ['deny', view.denied_models.join(', ') || '-'],
          ['max body', String(view.max_body_bytes ?? '-')],
          ['tools mode', view.tools_mode ?? `default (${globalToolsMode})`],
          ['expires', view.expires_at],
        ],
        ctx.opts,
        {
          client: name,
          upstreams: view.upstreams,
          rpm: view.rpm,
          allowed_models: view.allowed_models,
          denied_models: view.denied_models,
          max_body_bytes: view.max_body_bytes,
          tools_mode: view.tools_mode,
          effective_tools_mode: view.tools_mode ?? globalToolsMode,
          expires_at: view.expires_at,
        },
      );
      return;
    }
    const { before, after } = await controlOrFail(ctx, () => updateToken(ctx, name, patch, 'cli'));
    const policy = (view: TokenView) => ({
      rpm: view.rpm,
      upstreams: view.upstreams,
      allowed_models: view.allowed_models,
      denied_models: view.denied_models,
    });
    show(
      'policy token',
      [
        ['token', name],
        ['before rpm', String(before.rpm ?? '-')],
        ['after rpm', String(after.rpm ?? '-')],
        ['before upstreams', before.upstreams.join(', ') || '-'],
        ['after upstreams', after.upstreams.join(', ') || '-'],
        ['tools mode', after.tools_mode ?? `default (${globalToolsMode})`],
        ['expires', after.expires_at],
      ],
      ctx.opts,
      {
        client: name,
        before: policy(before),
        after: { ...policy(after), tools_mode: after.tools_mode, expires_at: after.expires_at },
      },
    );
    return;
  }

  if (scope === 'upstream') {
    if (!name) fail('usage: ocproxy policy upstream [set] NAME [flags]', ctx.opts);
    const shape = (info: UpstreamInfo) => ({ rpm: info.rpm, concurrency: info.concurrency, weight: info.weight });
    const label = (value: number | null) => (value === null ? '-' : String(value));
    const hasFlags = ['rpm', 'concurrency', 'weight'].some((key) => ctx.flags[key] !== undefined);
    if (!hasFlags) {
      const info = await controlOrFail(ctx, () => getUpstream(ctx, name));
      show(
        'policy upstream',
        [
          ['upstream', name],
          ['rpm', label(info.rpm)],
          ['concurrency', label(info.concurrency)],
          ['weight', label(info.weight)],
        ],
        ctx.opts,
        { upstream: name, ...shape(info) },
      );
      return;
    }
    const all = upstreamFlagsFrom(ctx);
    const flags = { requestsPerMinute: all.requestsPerMinute, concurrency: all.concurrency, weight: all.weight };
    const { before, after } = await controlOrFail(ctx, () => updateUpstream(ctx, name, flags, 'cli'));
    show(
      'policy upstream',
      [
        ['upstream', name],
        ['before rpm', label(before.rpm)],
        ['after rpm', label(after.rpm)],
        ['before concurrency', label(before.concurrency)],
        ['after concurrency', label(after.concurrency)],
        ['before weight', label(before.weight)],
        ['after weight', label(after.weight)],
      ],
      ctx.opts,
      { upstream: name, before: shape(before), after: shape(after) },
    );
    return;
  }

  if (scope === 'rule') {
    const action = name ?? 'list';
    if (action === 'list') {
      const rules = store.read().rules;
      showTable(
        'policy rules',
        ['#', 'id', 'action', 'match', 'limits'],
        rules.map((rule, index) => [
          String(index),
          rule.id,
          rule.action,
          `token=${rule.match.client ?? '*'} model=${rule.match.model ?? '*'}`,
          rule.limit
            ? [
                rule.limit.rpm ? `${rule.limit.rpm}rpm` : '',
                rule.limit.max_output_tokens ? `${rule.limit.max_output_tokens}out` : '',
              ]
                .filter(Boolean)
                .join(',')
            : '-',
        ]),
        ctx.opts,
        { rules },
        'no rules. first match wins; empty means unrestricted. add one with: ocproxy policy rule add',
      );
      return;
    }
    if (action === 'add') {
      const id = String(ctx.flags.id ?? `rule_${Date.now().toString(36)}`);
      const matchModel = typeof ctx.flags.model === 'string' ? ctx.flags.model : undefined;
      const tokenFlag = ctx.flags.token ?? ctx.flags.client;
      const matchClient = typeof tokenFlag === 'string' ? tokenFlag : undefined;
      const ruleAction = String(ctx.flags.action ?? 'deny');
      if (!['allow', 'deny', 'limit'].includes(ruleAction)) fail('--action must be allow, deny, or limit', ctx.opts);
      const rpm = num(ctx.flags.rpm);
      const maxOutput = num(ctx.flags['max-output']);
      for (const [flag, value] of [
        ['--rpm', rpm],
        ['--max-output', maxOutput],
      ] as const) {
        if (value !== undefined && (!Number.isFinite(value) || value <= 0))
          fail(`${flag} must be a positive number`, ctx.opts);
      }
      if (ruleAction === 'limit' && rpm === undefined && maxOutput === undefined) {
        fail('a limit rule needs --rpm and/or --max-output', ctx.opts);
      }
      if (store.read().rules.some((rule) => rule.id === id)) fail(`rule '${id}' already exists`, ctx.opts);
      store.update((draft) => {
        draft.rules.push({
          id,
          match: { ...(matchModel ? { model: matchModel } : {}), ...(matchClient ? { client: matchClient } : {}) },
          action: ruleAction as 'allow' | 'deny' | 'limit',
          ...(ruleAction === 'limit'
            ? {
                limit: {
                  ...(rpm !== undefined ? { rpm } : {}),
                  ...(maxOutput !== undefined ? { max_output_tokens: maxOutput } : {}),
                },
              }
            : {}),
        });
      });
      const position = store.read().rules.findIndex((rule) => rule.id === id);
      show(
        'policy rule add',
        [
          ['id', id],
          ['action', ruleAction],
          ['match', `token=${matchClient ?? '*'} model=${matchModel ?? '*'}`],
          ['position', String(position)],
        ],
        ctx.opts,
        { id, action: ruleAction, match: { client: matchClient ?? null, model: matchModel ?? null }, position },
      );
      return;
    }
    if (action === 'rm') {
      const id = rest[0];
      if (!id) fail('usage: ocproxy policy rule rm ID', ctx.opts);
      if (!store.read().rules.some((rule) => rule.id === id)) fail(`rule '${id}' not found`, ctx.opts);
      store.update((draft) => {
        draft.rules = draft.rules.filter((rule) => rule.id !== id);
      });
      const remaining = store.read().rules.length;
      show(
        'policy rule rm',
        [
          ['id', id],
          ['remaining', String(remaining)],
        ],
        ctx.opts,
        { id, remaining },
      );
      return;
    }
    fail(`policy rule ${action}: unknown action`, ctx.opts);
  }

  fail('usage: ocproxy policy token|upstream|rule …  (token/upstream support set)', ctx.opts);
}
