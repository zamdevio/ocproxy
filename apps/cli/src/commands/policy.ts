import { createConfigStore } from '@ocproxy/core';
import { fail, ok, print } from '../output';
import type { CliContext } from '../types';
import { acceptUpstreamNames } from '../upstream-names';

function csv(value: string | boolean | undefined): string[] | undefined {
  if (typeof value !== 'string') return undefined;
  return value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

function num(value: string | boolean | undefined): number | undefined {
  // A bare flag (--rpm with no value) is boolean true: never read it as 1.
  if (value === undefined) return undefined;
  if (typeof value === 'boolean') return Number.NaN;
  return Number(value);
}

export async function policyCommand(ctx: CliContext, args: string[]): Promise<void> {
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  const [scope, name, ...rest] = args;

  if (scope === 'client') {
    if (!name) fail('usage: ocproxy policy client NAME [flags]', ctx.opts);
    const cfg = store.read();
    const client = cfg.clients[name];
    if (!client) fail(`client '${name}' not found`, ctx.opts);
    const hasFlags = ['rpm', 'allow', 'deny', 'max-body', 'expires', 'upstreams'].some(
      (key) => ctx.flags[key] !== undefined,
    );
    if (!hasFlags) {
      print({ ...client, token: '***' }, ctx.opts);
      return;
    }
    const upstreams = acceptUpstreamNames(ctx, csv(ctx.flags.upstreams));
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
      if (ctx.flags.expires !== undefined) target.expires_at = String(ctx.flags.expires);
      if (upstreams) draft.clients[name] = { ...target, upstreams, upstream: upstreams[0] };
    });
    ok(`updated client ${name}`, ctx.opts);
    return;
  }

  if (scope === 'upstream') {
    if (!name) fail('usage: ocproxy policy upstream NAME [flags]', ctx.opts);
    const cfg = store.read();
    if (!cfg.upstreams[name]) fail(`upstream '${name}' not found`, ctx.opts);
    const hasFlags = ['rpm', 'concurrency', 'weight'].some((key) => ctx.flags[key] !== undefined);
    if (!hasFlags) {
      print({ ...cfg.upstreams[name], api_key: '***', session: '***' }, ctx.opts);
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
    ok(`updated upstream ${name}`, ctx.opts);
    return;
  }

  if (scope === 'rule') {
    const action = name ?? 'list';
    if (action === 'list') {
      const rules = store.read().rules;
      if (ctx.opts.json) print(rules, ctx.opts);
      else if (rules.length === 0) print('no rules (first match wins; empty means unrestricted)', ctx.opts);
      else
        print(
          rules
            .map(
              (rule, index) =>
                `${index}  ${rule.id}  ${rule.action}  client=${rule.match.client ?? '*'}  model=${rule.match.model ?? '*'}${
                  rule.limit
                    ? `  limit=${[
                        rule.limit.rpm ? `${rule.limit.rpm}rpm` : '',
                        rule.limit.max_output_tokens ? `${rule.limit.max_output_tokens}out` : '',
                      ]
                        .filter(Boolean)
                        .join(',')}`
                    : ''
                }`,
            )
            .join('\n'),
          ctx.opts,
        );
      return;
    }
    if (action === 'add') {
      const id = String(ctx.flags.id ?? `rule_${Date.now().toString(36)}`);
      const matchModel = typeof ctx.flags.model === 'string' ? ctx.flags.model : undefined;
      const matchClient = typeof ctx.flags.client === 'string' ? ctx.flags.client : undefined;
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
      ok(`added rule ${id}`, ctx.opts);
      return;
    }
    if (action === 'rm') {
      const id = rest[0];
      if (!id) fail('usage: ocproxy policy rule rm ID', ctx.opts);
      if (!store.read().rules.some((rule) => rule.id === id)) fail(`rule '${id}' not found`, ctx.opts);
      store.update((draft) => {
        draft.rules = draft.rules.filter((rule) => rule.id !== id);
      });
      ok(`removed rule ${id}`, ctx.opts);
      return;
    }
    fail(`policy rule ${action}: unknown action`, ctx.opts);
  }

  fail('usage: ocproxy policy client|upstream|rule ...', ctx.opts);
}
