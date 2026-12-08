import { createConfigStore, isExpired, mintToken, parseExpiry } from '@ocproxy/core';
import { fail, ok, print } from '../output';
import { table } from '../style';
import type { CliContext } from '../types';

function csv(value: string | boolean | undefined): string[] | undefined {
  if (typeof value !== 'string') return undefined;
  return value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

function expiryFlag(ctx: CliContext, now: number): string | 'never' | undefined {
  const raw = ctx.flags.expires;
  if (raw === undefined) return undefined;
  const parsed = parseExpiry(now, String(raw));
  if (!parsed) fail(`invalid --expires '${raw}' (use never, an ISO date, or 30d/12h/30m)`, ctx.opts);
  return parsed;
}

export async function tokenCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'list';
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  const now = ctx.runtime.system.now();

  if (sub === 'list') {
    const cfg = store.read();
    const rows = Object.entries(cfg.clients).map(([name, client]) => {
      const expired = isExpired(now, client.expires_at);
      return {
        name,
        prefix: client.token_prefix ?? (client.token ? 'legacy' : '-'),
        expires: client.expires_at ?? 'never',
        status: expired ? 'expired' : 'active',
        upstreams: client.upstreams ?? (client.upstream ? [client.upstream] : []),
      };
    });
    if (ctx.opts.json) {
      print({ tokens: rows }, ctx.opts);
    } else if (rows.length === 0) {
      print('no client tokens', ctx.opts);
    } else {
      print(
        table(
          ['name', 'prefix', 'expires', 'status', 'upstreams'],
          rows.map((r) => [r.name, r.prefix, r.expires, r.status, r.upstreams.join(',')]),
        ),
        ctx.opts,
      );
    }
    return;
  }

  if (sub === 'add') {
    const name = args[1];
    if (!name) fail('usage: ocproxy token add NAME [VALUE] [--upstreams a,b] [--expires never|30d]', ctx.opts);
    const cfg = store.read();
    if (cfg.clients[name]) fail(`client '${name}' already exists`, ctx.opts);
    const provided = args[2];
    const minted = mintToken(ctx.runtime.crypto);
    const token = provided ?? minted.token;
    const expires = expiryFlag(ctx, now) ?? 'never';
    store.update((draft) => {
      draft.clients[name] = {
        token_hash: ctx.runtime.crypto.sha256(token),
        token_prefix: token.slice(0, 12),
        protocol: (ctx.flags.protocol as 'openai' | 'anthropic' | 'google') ?? 'openai',
        upstreams: csv(ctx.flags.upstreams) ?? csv(ctx.flags.upstream),
        expires_at: expires,
        ...(ctx.flags.rpm !== undefined ? { rate_limit: { requests_per_minute: Number(ctx.flags.rpm) } } : {}),
      };
    });
    if (provided) {
      ok(`token saved for ${name} (prefix ${token.slice(0, 12)})`, ctx.opts);
    } else if (ctx.opts.json) {
      print({ name, token, prefix: minted.token_prefix, expires_at: expires }, ctx.opts);
    } else {
      ok(`created token for ${name}`, ctx.opts);
      print(token, ctx.opts);
      print('  store it now: it is shown once and only the hash is saved', ctx.opts);
    }
    return;
  }

  if (sub === 'get') {
    const name = args[1];
    if (!name) fail('usage: ocproxy token get NAME', ctx.opts);
    const client = store.read().clients[name];
    if (!client) fail(`client '${name}' not found`, ctx.opts);
    print({ ...client, token: undefined, token_hash: '***' }, ctx.opts);
    return;
  }

  if (sub === 'remove') {
    const name = args[1];
    if (!name) fail('usage: ocproxy token remove NAME', ctx.opts);
    store.update((draft) => {
      delete draft.clients[name];
    });
    ok(`removed token ${name}`, ctx.opts);
    return;
  }

  if (sub === 'rename') {
    const [from, to] = [args[1], args[2]];
    if (!from || !to) fail('usage: ocproxy token rename OLD NEW', ctx.opts);
    store.update((draft) => {
      const client = draft.clients[from];
      if (!client) return;
      draft.clients[to] = client;
      delete draft.clients[from];
    });
    ok(`renamed ${from} -> ${to}`, ctx.opts);
    return;
  }

  if (sub === 'rotate') {
    const name = args[1];
    if (!name) fail('usage: ocproxy token rotate NAME', ctx.opts);
    const minted = mintToken(ctx.runtime.crypto);
    store.update((draft) => {
      const client = draft.clients[name];
      if (!client) return;
      client.token_hash = minted.token_hash;
      client.token_prefix = minted.token_prefix;
      client.token = undefined;
    });
    ok(`rotated token for ${name}`, ctx.opts);
    print(minted.token, ctx.opts);
    print('  store it now: it is shown once and only the hash is saved', ctx.opts);
    return;
  }

  if (sub === 'migrate') {
    let migrated = 0;
    store.update((draft) => {
      for (const client of Object.values(draft.clients)) {
        if (client.token) {
          client.token_hash = ctx.runtime.crypto.sha256(client.token);
          client.token_prefix = client.token.slice(0, 12);
          client.token = undefined;
          migrated++;
        }
      }
      if (draft.ui?.token) {
        draft.ui.token_hash = ctx.runtime.crypto.sha256(draft.ui.token);
        draft.ui.token_prefix = draft.ui.token.slice(0, 12);
        draft.ui.token = undefined;
        migrated++;
      }
    });
    ok(`migrated ${migrated} plaintext token(s) to hashes`, ctx.opts);
    return;
  }

  if (sub === 'update') {
    const name = args[1];
    if (!name) fail('usage: ocproxy token update NAME [flags]', ctx.opts);
    const expires = expiryFlag(ctx, now);
    store.update((draft) => {
      const client = draft.clients[name];
      if (!client) return;
      const upstreams = csv(ctx.flags.upstreams);
      if (upstreams) {
        client.upstreams = upstreams;
        client.upstream = upstreams[0];
      }
      if (ctx.flags.protocol !== undefined) client.protocol = ctx.flags.protocol as 'openai' | 'anthropic' | 'google';
      if (ctx.flags.rpm !== undefined)
        client.rate_limit = { ...client.rate_limit, requests_per_minute: Number(ctx.flags.rpm) };
      if (ctx.flags.allow !== undefined) client.allowed_models = csv(ctx.flags.allow) ?? [];
      if (ctx.flags.deny !== undefined) client.denied_models = csv(ctx.flags.deny) ?? [];
      if (ctx.flags['max-body'] !== undefined) client.max_body_bytes = Number(ctx.flags['max-body']);
      if (expires !== undefined) client.expires_at = expires;
    });
    ok(`updated token ${name}`, ctx.opts);
    return;
  }

  fail(`token ${sub}: unknown subcommand`, ctx.opts);
}
