import { appendAudit, createConfigStore, isExpired, mintToken, parseExpiry, rotateToken } from '@ocproxy/core';
import { fail, ok, print } from '../output';
import { table } from '../style';
import type { CliContext } from '../types';

const SCOPES = ['proxy', 'gateway'] as const;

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

function scopesFlag(ctx: CliContext): Array<'proxy' | 'gateway'> | undefined {
  const raw = csv(ctx.flags.scopes);
  if (!raw) return undefined;
  for (const scope of raw) {
    if (!SCOPES.includes(scope as (typeof SCOPES)[number])) {
      fail(`--scopes must be one of ${SCOPES.join(',')}`, ctx.opts);
    }
  }
  return raw as Array<'proxy' | 'gateway'>;
}

/** Warn when a referenced upstream is missing or disabled, so the mistake is visible immediately. */
function warnUpstreamHealth(ctx: CliContext, names: string[] | undefined): void {
  if (!names || names.length === 0) return;
  const upstreams = createConfigStore(ctx.configFile, ctx.runtime).read().upstreams;
  for (const name of names) {
    const cfg = upstreams[name];
    if (!cfg) {
      process.stderr.write(`⚠ upstream '${name}' does not exist; requests will fail until you add it\n`);
      continue;
    }
    if (cfg.enabled === false) {
      process.stderr.write(
        `⚠ upstream '${name}' is disabled; requests will 403 until you run: ocproxy upstream enable ${name}\n`,
      );
    }
  }
}

export async function tokenCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'list';
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  const now = ctx.runtime.system.now();

  if (sub === 'list') {
    const cfg = store.read();
    const rows = Object.entries(cfg.clients).map(([name, client]) => {
      const expired = isExpired(now, client.expires_at);
      const graceLive =
        !expired &&
        Boolean(client.previous_token_hash) &&
        (client.grace_expires_at === 'never' || !isExpired(now, client.grace_expires_at));
      return {
        name,
        prefix: client.token_prefix ?? (client.token ? 'legacy' : '-'),
        scopes: client.scopes ?? ['proxy'],
        expires: client.expires_at ?? 'never',
        status: expired ? 'expired' : graceLive ? 'grace' : 'active',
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
          ['name', 'prefix', 'scopes', 'expires', 'status', 'upstreams'],
          rows.map((r) => [r.name, r.prefix, r.scopes.join(','), r.expires, r.status, r.upstreams.join(',')]),
        ),
        ctx.opts,
      );
    }
    return;
  }

  if (sub === 'add') {
    const name = args[1];
    if (!name)
      fail(
        'usage: ocproxy token add NAME [VALUE] [--scopes proxy,gateway] [--upstreams a,b] [--expires never|30d]',
        ctx.opts,
      );
    const cfg = store.read();
    if (cfg.clients[name]) fail(`client '${name}' already exists`, ctx.opts);
    const provided = args[2];
    const minted = mintToken(ctx.runtime.crypto);
    const token = provided ?? minted.token;
    const expires = expiryFlag(ctx, now) ?? 'never';
    const scopes = scopesFlag(ctx) ?? ['proxy'];
    // Default routing: an explicit flag wins; otherwise the config's default
    // upstream, else every enabled upstream. A client with no upstreams 404s
    // on every request, which is a bad first-run experience.
    const upstreamFlags = csv(ctx.flags.upstreams) ?? csv(ctx.flags.upstream);
    let defaultUpstreams: string[] | undefined = upstreamFlags;
    if (!defaultUpstreams) {
      const cfg = store.read();
      const configDefault = cfg.defaults?.upstream;
      const enabled = Object.entries(cfg.upstreams)
        .filter(([, u]) => (u as { enabled?: boolean })?.enabled !== false)
        .map(([n]) => n);
      defaultUpstreams =
        configDefault !== undefined
          ? [configDefault]
          : enabled.length > 1
            ? enabled.filter((n) => n !== 'opencode-free')
            : enabled;
      if (!defaultUpstreams.length) defaultUpstreams = enabled.length ? enabled : undefined;
    }
    warnUpstreamHealth(ctx, upstreamFlags ?? defaultUpstreams);
    store.update((draft) => {
      draft.clients[name] = {
        token_hash: ctx.runtime.crypto.sha256(token),
        token_prefix: token.slice(0, 12),
        scopes,
        protocol: (ctx.flags.protocol as 'openai' | 'anthropic' | 'google') ?? 'openai',
        upstreams: defaultUpstreams,
        expires_at: expires,
        ...(ctx.flags.rpm !== undefined ? { rate_limit: { requests_per_minute: Number(ctx.flags.rpm) } } : {}),
      };
    });
    appendAudit(ctx.runtime, {
      actor: 'cli',
      event: 'token.created',
      name,
      prefix: token.slice(0, 12),
      detail: `scopes=${scopes.join(',')} expires=${expires}`,
    });
    if (provided) {
      ok(`token saved for ${name} (prefix ${token.slice(0, 12)})`, ctx.opts);
    } else if (ctx.opts.json) {
      print({ name, token, prefix: minted.token_prefix, scopes, expires_at: expires }, ctx.opts);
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
    print({ ...client, token: undefined, token_hash: '***', previous_token_hash: '***' }, ctx.opts);
    return;
  }

  if (sub === 'remove') {
    const name = args[1];
    if (!name) fail('usage: ocproxy token remove NAME', ctx.opts);
    store.update((draft) => {
      delete draft.clients[name];
    });
    appendAudit(ctx.runtime, { actor: 'cli', event: 'token.removed', name });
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
    appendAudit(ctx.runtime, { actor: 'cli', event: 'token.renamed', name: to, detail: `from=${from}` });
    ok(`renamed ${from} -> ${to}`, ctx.opts);
    return;
  }

  if (sub === 'rotate') {
    const name = args[1];
    if (!name) fail('usage: ocproxy token rotate NAME [--grace 24h|--no-grace]', ctx.opts);
    const client = store.read().clients[name];
    if (!client) fail(`client '${name}' not found`, ctx.opts);
    const graceRaw = ctx.flags['no-grace'] ? 0 : Number(ctx.flags.grace === undefined ? 24 : ctx.flags.grace);
    if (Number.isNaN(graceRaw) || graceRaw < 0) fail('--grace must be hours, e.g. 24', ctx.opts);
    const rotated = rotateToken(ctx.runtime.crypto, client, now, graceRaw * 3_600_000);
    store.update((draft) => {
      const stored = draft.clients[name];
      if (!stored) return;
      stored.token_hash = rotated.token_hash;
      stored.token_prefix = rotated.token_prefix;
      stored.token = undefined;
      if (rotated.previous_token_hash) {
        stored.previous_token_hash = rotated.previous_token_hash;
        stored.previous_token_prefix = rotated.previous_token_prefix;
        stored.grace_expires_at = rotated.grace_expires_at;
      }
    });
    appendAudit(ctx.runtime, {
      actor: 'cli',
      event: 'token.rotated',
      name,
      prefix: rotated.token_prefix,
      detail: graceRaw > 0 ? `grace until ${rotated.grace_expires_at}` : 'no grace window',
    });
    ok(
      `rotated token for ${name}${graceRaw > 0 ? ` (old token valid until ${rotated.grace_expires_at})` : ''}`,
      ctx.opts,
    );
    print(rotated.token, ctx.opts);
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
    appendAudit(ctx.runtime, { actor: 'cli', event: 'token.migrated', detail: `${migrated} hashed` });
    ok(`migrated ${migrated} plaintext token(s) to hashes`, ctx.opts);
    return;
  }

  if (sub === 'update') {
    const name = args[1];
    if (!name) fail('usage: ocproxy token update NAME [flags]', ctx.opts);
    if (!store.read().clients[name]) fail(`client '${name}' not found`, ctx.opts);
    const expires = expiryFlag(ctx, now);
    const scopes = scopesFlag(ctx);
    warnUpstreamHealth(ctx, csv(ctx.flags.upstreams));
    store.update((draft) => {
      const client = draft.clients[name];
      if (!client) return;
      const upstreams = csv(ctx.flags.upstreams);
      if (upstreams) {
        client.upstreams = upstreams;
        client.upstream = upstreams[0];
      }
      if (scopes) client.scopes = scopes;
      if (ctx.flags.protocol !== undefined) client.protocol = ctx.flags.protocol as 'openai' | 'anthropic' | 'google';
      if (ctx.flags.rpm !== undefined)
        client.rate_limit = { ...client.rate_limit, requests_per_minute: Number(ctx.flags.rpm) };
      if (ctx.flags.allow !== undefined) client.allowed_models = csv(ctx.flags.allow) ?? [];
      if (ctx.flags.deny !== undefined) client.denied_models = csv(ctx.flags.deny) ?? [];
      if (ctx.flags['max-body'] !== undefined) client.max_body_bytes = Number(ctx.flags['max-body']);
      if (expires !== undefined) client.expires_at = expires;
    });
    appendAudit(ctx.runtime, {
      actor: 'cli',
      event: 'token.updated',
      name,
      detail: [
        scopes ? `scopes=${scopes.join(',')}` : null,
        expires ? `expires=${expires}` : null,
        ctx.flags.rpm !== undefined ? `rpm=${Number(ctx.flags.rpm)}` : null,
      ]
        .filter(Boolean)
        .join(' '),
    });
    ok(`updated token ${name}`, ctx.opts);
    return;
  }

  if (sub === 'audit') {
    const file = ctx.runtime.path.join(ctx.paths.state, 'audit.jsonl');
    if (ctx.runtime.fs.statKind(file) !== 'file') {
      print('no audit entries yet', ctx.opts);
      return;
    }
    const lines = ctx.runtime.fs.readText(file).split('\n').filter(Boolean);
    const target = args[1];
    const rows = lines
      .map((line) => JSON.parse(line) as Record<string, string>)
      .filter((entry) => !target || entry.name === target)
      .slice(-(Number(ctx.flags.lines ?? 50) || 50));
    if (ctx.opts.json) print({ audit: rows }, ctx.opts);
    else if (rows.length === 0) print('no audit entries', ctx.opts);
    else
      print(
        table(
          ['ts', 'actor', 'event', 'name', 'detail'],
          rows.map((r) => [r.ts ?? '', r.actor ?? '', r.event ?? '', r.name ?? '', r.detail ?? '']),
        ),
        ctx.opts,
      );
    return;
  }

  fail(`token ${sub}: unknown subcommand`, ctx.opts);
}
