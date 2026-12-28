import { createConfigStore } from '@ocproxy/core';
import { controlOrFail } from '../control';
import { fail, show, showTable } from '../output';
import { expiryOrThrow } from '../token-control';
import type { CliContext } from '../types';
import { acceptUpstreamNames } from '../upstream-names';

function csv(value: string | boolean | undefined): string[] | undefined {
  if (typeof value !== 'string') return undefined;
  return value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

const TOOLS_MODES = ['merge', 'template', 'client'] as const;

/** `--tools-mode default` clears the override (follow the global tools_mode). */
function toolsModeFlag(ctx: CliContext): (typeof TOOLS_MODES)[number] | null | undefined {
  const value = ctx.flags['tools-mode'];
  if (value === undefined) return undefined;
  if (value === 'default') return null;
  if (typeof value !== 'string' || !(TOOLS_MODES as readonly string[]).includes(value))
    fail('--tools-mode must be merge, template, client, or default', ctx.opts);
  return value as (typeof TOOLS_MODES)[number];
}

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
    const cfg = store.read();
    const client = cfg.clients[name];
    if (!client) fail(`token '${name}' not found`, ctx.opts);
    const toolsMode = toolsModeFlag(ctx);
    const globalToolsMode = cfg.tools_mode ?? 'merge';
    const hasFlags = ['rpm', 'allow', 'deny', 'max-body', 'expires', 'upstreams', 'tools-mode'].some(
      (key) => ctx.flags[key] !== undefined,
    );
    if (!hasFlags) {
      show(
        'policy token',
        [
          ['token', name],
          ['upstreams', (client.upstreams ?? []).join(', ') || '-'],
          ['rpm', String(client.rate_limit?.requests_per_minute ?? '-')],
          ['allow', (client.allowed_models ?? []).join(', ') || '-'],
          ['deny', (client.denied_models ?? []).join(', ') || '-'],
          ['max body', String(client.max_body_bytes ?? '-')],
          ['tools mode', client.tools_mode ?? `default (${globalToolsMode})`],
          ['expires', client.expires_at ?? 'never'],
        ],
        ctx.opts,
        {
          client: name,
          upstreams: client.upstreams ?? [],
          rpm: client.rate_limit?.requests_per_minute ?? null,
          allowed_models: client.allowed_models ?? [],
          denied_models: client.denied_models ?? [],
          max_body_bytes: client.max_body_bytes ?? null,
          tools_mode: client.tools_mode ?? null,
          effective_tools_mode: client.tools_mode ?? globalToolsMode,
          expires_at: client.expires_at ?? 'never',
        },
      );
      return;
    }
    const upstreams = acceptUpstreamNames(ctx, csv(ctx.flags.upstreams));
    const expires =
      ctx.flags.expires === undefined
        ? undefined
        : await controlOrFail(ctx, () => expiryOrThrow(ctx.runtime.system.now(), String(ctx.flags.expires)));
    store.update((draft) => {
      const target = draft.clients[name];
      if (!target) return;
      if (ctx.flags.rpm !== undefined)
        target.rate_limit = { ...target.rate_limit, requests_per_minute: num(ctx.flags.rpm) };
      const allow = csv(ctx.flags.allow);
      if (allow) target.allowed_models = allow;
      const deny = csv(ctx.flags.deny);
      if (deny) target.denied_models = deny;
      if (ctx.flags['max-body'] !== undefined) target.max_body_bytes = num(ctx.flags['max-body']);
      if (expires !== undefined) target.expires_at = expires;
      if (toolsMode === null) target.tools_mode = undefined;
      else if (toolsMode) target.tools_mode = toolsMode;
      if (upstreams) draft.clients[name] = { ...target, upstreams, upstream: upstreams[0] };
    });
    const after = store.read().clients[name];
    show(
      'policy token',
      [
        ['token', name],
        ['before rpm', String(client.rate_limit?.requests_per_minute ?? '-')],
        ['after rpm', String(after?.rate_limit?.requests_per_minute ?? '-')],
        ['before upstreams', (client.upstreams ?? []).join(', ') || '-'],
        ['after upstreams', (after?.upstreams ?? []).join(', ') || '-'],
        ['tools mode', after?.tools_mode ?? `default (${globalToolsMode})`],
        ['expires', after?.expires_at ?? 'never'],
      ],
      ctx.opts,
      {
        client: name,
        before: {
          rpm: client.rate_limit?.requests_per_minute ?? null,
          upstreams: client.upstreams ?? [],
          allowed_models: client.allowed_models ?? [],
          denied_models: client.denied_models ?? [],
        },
        after: {
          rpm: after?.rate_limit?.requests_per_minute ?? null,
          upstreams: after?.upstreams ?? [],
          allowed_models: after?.allowed_models ?? [],
          denied_models: after?.denied_models ?? [],
          tools_mode: after?.tools_mode ?? null,
          expires_at: after?.expires_at ?? 'never',
        },
      },
    );
    return;
  }

  if (scope === 'upstream') {
    if (!name) fail('usage: ocproxy policy upstream [set] NAME [flags]', ctx.opts);
    const cfg = store.read();
    const upstream = cfg.upstreams[name];
    if (!upstream) fail(`upstream '${name}' not found`, ctx.opts);
    const hasFlags = ['rpm', 'concurrency', 'weight'].some((key) => ctx.flags[key] !== undefined);
    if (!hasFlags) {
      show(
        'policy upstream',
        [
          ['upstream', name],
          ['rpm', String(upstream.rate_limit?.requests_per_minute ?? '-')],
          ['concurrency', String(upstream.concurrency ?? '-')],
          ['weight', String(upstream.weight ?? '-')],
        ],
        ctx.opts,
        {
          upstream: name,
          rpm: upstream.rate_limit?.requests_per_minute ?? null,
          concurrency: upstream.concurrency ?? null,
          weight: upstream.weight ?? null,
        },
      );
      return;
    }
    store.update((draft) => {
      const target = draft.upstreams[name];
      if (!target) return;
      if (ctx.flags.rpm !== undefined)
        target.rate_limit = { ...target.rate_limit, requests_per_minute: num(ctx.flags.rpm) };
      if (ctx.flags.concurrency !== undefined) target.concurrency = num(ctx.flags.concurrency);
      if (ctx.flags.weight !== undefined) target.weight = num(ctx.flags.weight);
    });
    const after = store.read().upstreams[name];
    show(
      'policy upstream',
      [
        ['upstream', name],
        ['before rpm', String(upstream.rate_limit?.requests_per_minute ?? '-')],
        ['after rpm', String(after?.rate_limit?.requests_per_minute ?? '-')],
        ['before concurrency', String(upstream.concurrency ?? '-')],
        ['after concurrency', String(after?.concurrency ?? '-')],
        ['before weight', String(upstream.weight ?? '-')],
        ['after weight', String(after?.weight ?? '-')],
      ],
      ctx.opts,
      {
        upstream: name,
        before: {
          rpm: upstream.rate_limit?.requests_per_minute ?? null,
          concurrency: upstream.concurrency ?? null,
          weight: upstream.weight ?? null,
        },
        after: {
          rpm: after?.rate_limit?.requests_per_minute ?? null,
          concurrency: after?.concurrency ?? null,
          weight: after?.weight ?? null,
        },
      },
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
