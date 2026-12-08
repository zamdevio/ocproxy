import { createConfigStore } from '@ocproxy/core';
import { fail, ok, print } from '../output';
import type { CliContext } from '../types';

function csv(value: string | boolean | undefined): string[] | undefined {
  if (typeof value !== 'string') return undefined;
  return value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

function num(value: string | boolean | undefined): number | undefined {
  return value === undefined ? undefined : Number(value);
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
      const upstreams = csv(ctx.flags.upstreams);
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
    const action = rest[0] ?? 'list';
    if (action === 'list') {
      print(store.read().rules, ctx.opts);
      return;
    }
    if (action === 'add') {
      const id = String(ctx.flags.id ?? `rule_${Date.now().toString(36)}`);
      const matchModel = typeof ctx.flags.model === 'string' ? ctx.flags.model : undefined;
      const matchClient = typeof ctx.flags.client === 'string' ? ctx.flags.client : undefined;
      const ruleAction = String(ctx.flags.action ?? 'deny');
      if (!['allow', 'deny', 'limit'].includes(ruleAction)) fail('--action must be allow, deny, or limit', ctx.opts);
      store.update((draft) => {
        draft.rules.push({
          id,
          match: { ...(matchModel ? { model: matchModel } : {}), ...(matchClient ? { client: matchClient } : {}) },
          action: ruleAction as 'allow' | 'deny' | 'limit',
          limit: {
            ...(ctx.flags.rpm !== undefined ? { rpm: num(ctx.flags.rpm) } : {}),
            ...(ctx.flags['max-output'] !== undefined ? { max_output_tokens: num(ctx.flags['max-output']) } : {}),
          },
        });
      });
      ok(`added rule ${id}`, ctx.opts);
      return;
    }
    if (action === 'rm') {
      const id = rest[1];
      if (!id) fail('usage: ocproxy policy rule rm ID', ctx.opts);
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
