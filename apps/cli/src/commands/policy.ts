import { type RuleConfig, createConfigStore } from '@ocproxy/core';
import { controlOrFail } from '../control';
import { fail, show, showTable } from '../output';
import { type RulePatch, addRule, listRules, moveRule, removeRule, updateRule } from '../rules-control';
import { type TokenView, getToken, updateToken } from '../token-control';
import type { CliContext } from '../types';
import { type UpstreamInfo, getUpstream, updateUpstream } from '../upstream-control';
import { tokenPatchFromFlags } from './token';
import { upstreamFlagsFrom } from './upstream';

function limitFlag(value: string | boolean | undefined): number | null | undefined {
  // A bare flag (--rpm with no value) is boolean true: never read it as 1.
  if (value === undefined) return undefined;
  if (value === 'none' || value === 'off') return null;
  return typeof value === 'boolean' ? Number.NaN : Number(value);
}

/** `policy rule add|set` flags. `--token '*'` (or none) matches every token. */
function rulePatchFromFlags(ctx: CliContext): RulePatch {
  const patch: RulePatch = {};
  const text = (value: string | boolean | undefined) => (typeof value === 'string' ? value : undefined);
  if (ctx.flags.id !== undefined) patch.id = text(ctx.flags.id) ?? '';
  if (ctx.flags.action !== undefined) patch.action = String(ctx.flags.action);
  const token = ctx.flags.token ?? ctx.flags.client;
  if (token !== undefined) patch.token = text(token) ?? null;
  if (ctx.flags.model !== undefined) patch.model = text(ctx.flags.model) ?? null;
  const rpm = limitFlag(ctx.flags.rpm);
  if (rpm !== undefined) patch.rpm = rpm;
  const maxOutput = limitFlag(ctx.flags['max-output']);
  if (maxOutput !== undefined) patch.max_output_tokens = maxOutput;
  return patch;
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
    const limits = (rule: RuleConfig) =>
      [
        rule.limit?.rpm ? `${rule.limit.rpm}rpm` : '',
        rule.limit?.max_output_tokens ? `${rule.limit.max_output_tokens}out` : '',
      ]
        .filter(Boolean)
        .join(',') || '-';
    const match = (rule: RuleConfig) => `token=${rule.match.client ?? '*'} model=${rule.match.model ?? '*'}`;
    if (action === 'list') {
      const rules = listRules(ctx);
      showTable(
        'policy rules',
        ['#', 'id', 'action', 'match', 'limits'],
        rules.map((rule, index) => [String(index), rule.id, rule.action, match(rule), limits(rule)]),
        ctx.opts,
        { rules },
        'no rules. first match wins; empty means unrestricted. add one with: ocproxy policy rule add',
      );
      return;
    }
    if (action === 'add') {
      const patch = rulePatchFromFlags(ctx);
      const { rule, position } = await controlOrFail(ctx, () => addRule(ctx, { action: 'deny', ...patch }, 'cli'));
      show(
        'policy rule add',
        [
          ['id', rule.id],
          ['action', rule.action],
          ['match', match(rule)],
          ['limits', limits(rule)],
          ['position', String(position)],
        ],
        ctx.opts,
        {
          id: rule.id,
          action: rule.action,
          match: { client: rule.match.client ?? null, model: rule.match.model ?? null },
          position,
        },
      );
      return;
    }
    if (action === 'set') {
      const id = rest[0];
      if (!id)
        fail('usage: ocproxy policy rule set ID [--action a] [--token g] [--model g] [--rpm n|none] …', ctx.opts);
      const patch = rulePatchFromFlags(ctx);
      const { before, after } = await controlOrFail(ctx, () => updateRule(ctx, id, patch, 'cli'));
      show(
        'policy rule set',
        [
          ['id', after.id],
          ['before', `${before.action} ${match(before)} ${limits(before)}`],
          ['after', `${after.action} ${match(after)} ${limits(after)}`],
        ],
        ctx.opts,
        { id: after.id, before, after },
      );
      return;
    }
    if (action === 'move') {
      const id = rest[0];
      const to = ctx.flags.to;
      if (!id || to === undefined || to === true) fail('usage: ocproxy policy rule move ID --to POSITION', ctx.opts);
      const moved = await controlOrFail(ctx, () => moveRule(ctx, id, Number(to), 'cli'));
      show(
        'policy rule move',
        [
          ['id', id],
          ['from', String(moved.from)],
          ['to', String(moved.to)],
        ],
        ctx.opts,
        { id, ...moved },
      );
      return;
    }
    if (action === 'rm' || action === 'remove') {
      const id = rest[0];
      if (!id) fail('usage: ocproxy policy rule rm ID', ctx.opts);
      const { remaining } = await controlOrFail(ctx, () => removeRule(ctx, id, 'cli'));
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
