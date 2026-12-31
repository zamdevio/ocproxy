import { appendAudit, createConfigStore } from '@ocproxy/core';
import { controlOrFail } from '../control';
import {
  DEFAULT_GRACE_HOURS,
  type TokenPatch,
  type TokenView,
  addToken,
  getToken,
  listTokens,
  readAudit,
  removeToken,
  renameToken,
  rotateClientToken,
  updateToken,
} from '../control/token';
import { fail, print, show, showTable } from '../output';
import type { CliContext } from '../types';
import { acceptUpstreamNames } from '../upstream/names';

function csv(value: string | boolean | undefined): string[] | undefined {
  if (typeof value !== 'string') return undefined;
  return value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

/** `--rpm 60`, or `--rpm none` to clear. A bare flag is an error, never 1. */
function limitFlag(ctx: CliContext, key: string): number | null | undefined {
  const raw = ctx.flags[key];
  if (raw === undefined) return undefined;
  if (raw === 'none' || raw === 'off') return null;
  if (typeof raw !== 'string') fail(`--${key} needs a number (or none)`, ctx.opts);
  return Number(raw);
}

/** Every token setting the shared flags can express (`token add|update`, `policy token`). */
export function tokenPatchFromFlags(ctx: CliContext): TokenPatch {
  const upstreams = acceptUpstreamNames(
    ctx,
    csv(ctx.flags.providers) ?? csv(ctx.flags.provider) ?? csv(ctx.flags.upstreams) ?? csv(ctx.flags.upstream),
  );
  const toolsMode = ctx.flags['tools-mode'];
  return {
    ...(upstreams ? { upstreams } : {}),
    ...(ctx.flags.expires !== undefined ? { expires: String(ctx.flags.expires) } : {}),
    ...(csv(ctx.flags.scopes) ? { scopes: csv(ctx.flags.scopes) } : {}),
    ...(ctx.flags.protocol !== undefined ? { protocol: String(ctx.flags.protocol) } : {}),
    ...(ctx.flags.rpm !== undefined ? { rpm: limitFlag(ctx, 'rpm') } : {}),
    ...(ctx.flags.allow !== undefined ? { allowed_models: csv(ctx.flags.allow) ?? [] } : {}),
    ...(ctx.flags.deny !== undefined ? { denied_models: csv(ctx.flags.deny) ?? [] } : {}),
    ...(ctx.flags['max-body'] !== undefined ? { max_body_bytes: limitFlag(ctx, 'max-body') } : {}),
    ...(toolsMode !== undefined ? { tools_mode: toolsMode === 'default' ? null : String(toolsMode) } : {}),
  };
}

function viewRows(view: TokenView): Array<[string, string]> {
  return [
    ['name', view.name],
    ['prefix', view.prefix ?? '-'],
    ['last used', view.last_used ? new Date(view.last_used).toISOString() : '-'],
    ['protocol', view.protocol],
    ['providers', view.upstreams.join(', ') || '-'],
    ['formats', view.formats.join(', ') || '-'],
    ['expires', view.expires_at],
    ['rpm', view.rpm === null ? '-' : String(view.rpm)],
    ['allow', view.allowed_models.join(', ') || '-'],
    ['deny', view.denied_models.join(', ') || '-'],
    ['max body', view.max_body_bytes === null ? '-' : String(view.max_body_bytes)],
    ['tools mode', view.tools_mode ?? 'default'],
    ['issued', view.issued_at ?? '-'],
  ];
}

export async function tokenCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'list';

  if (sub === 'list') {
    const rows = listTokens(ctx).map((view) => ({
      name: view.name,
      prefix: view.prefix ?? '-',
      scopes: view.scopes,
      expires: view.expires_at,
      last_used: view.last_used ? new Date(view.last_used).toISOString() : '-',
      upstreams: view.upstreams,
      formats: view.formats,
    }));
    showTable(
      'tokens',
      ['name', 'prefix', 'scopes', 'expires', 'last used', 'providers', 'formats'],
      rows.map((r) => [
        r.name,
        r.prefix,
        r.scopes.join(','),
        r.expires,
        r.last_used,
        r.upstreams.join(','),
        r.formats.join(',') || '-',
      ]),
      ctx.opts,
      { tokens: rows },
      'no API tokens. add one with: ocproxy token add NAME',
    );
    return;
  }

  if (sub === 'add') {
    const name = args[1];
    if (!name)
      fail('usage: ocproxy token add NAME [VALUE] [--scopes proxy] [--providers a,b] [--expires never|30d]', ctx.opts);
    if (createConfigStore(ctx.configFile, ctx.runtime).read().clients[name])
      fail(`token '${name}' already exists`, ctx.opts);
    const provided = args[2];
    const patch = tokenPatchFromFlags(ctx);
    const added = await controlOrFail(ctx, () => addToken(ctx, name, { ...patch, value: provided }, 'cli'));
    const { view } = added;
    if (ctx.opts.json) {
      print(
        {
          name: view.name,
          prefix: view.prefix,
          scopes: view.scopes,
          expires_at: view.expires_at,
          upstreams: view.upstreams,
          upstreams_defaulted: added.upstreams_defaulted,
          token: added.token ?? undefined,
          shown_once: added.token !== null,
        },
        ctx.opts,
      );
      return;
    }
    show(
      'token add',
      [
        ['name', view.name],
        ['prefix', view.prefix ?? '-'],
        ['scopes', view.scopes.join(', ')],
        ['expires', view.expires_at],
        ['providers', `${view.upstreams.join(', ') || '-'}${added.upstreams_defaulted ? ' (default)' : ''}`],
        ['token', added.token ?? 'saved'],
        ['note', added.token ? 'shown once; only the hash is saved' : 'stored hash only'],
      ],
      ctx.opts,
    );
    return;
  }

  if (sub === 'get') {
    const name = args[1];
    if (!name) fail('usage: ocproxy token get NAME', ctx.opts);
    const view = await controlOrFail(ctx, () => getToken(ctx, name));
    show('token get', viewRows(view), ctx.opts, { ...view, created_at: view.issued_at });
    return;
  }

  if (sub === 'remove') {
    const name = args[1];
    if (!name) fail('usage: ocproxy token remove NAME', ctx.opts);
    const { remaining } = await controlOrFail(ctx, () => removeToken(ctx, name, 'cli'));
    show(
      'token remove',
      [
        ['name', name],
        ['remaining', String(remaining)],
        ['next', remaining === 0 ? 'ocproxy token add NAME' : 'ocproxy token list'],
      ],
      ctx.opts,
      { name, remaining },
    );
    return;
  }

  if (sub === 'rename') {
    const [from, to] = [args[1], args[2]];
    if (!from || !to) fail('usage: ocproxy token rename OLD NEW', ctx.opts);
    const view = await controlOrFail(ctx, () => renameToken(ctx, from, to, 'cli'));
    show(
      'token rename',
      [
        ['from', from],
        ['to', view.name],
      ],
      ctx.opts,
      { from, to: view.name },
    );
    return;
  }

  if (sub === 'rotate') {
    const name = args[1];
    if (!name) fail('usage: ocproxy token rotate NAME [--grace 24h|--no-grace]', ctx.opts);
    const graceHours = ctx.flags['no-grace']
      ? 0
      : Number(ctx.flags.grace === undefined ? DEFAULT_GRACE_HOURS : String(ctx.flags.grace).replace(/h$/, ''));
    if (Number.isNaN(graceHours) || graceHours < 0) fail('--grace must be hours, e.g. 24', ctx.opts);
    const rotated = await controlOrFail(ctx, () => rotateClientToken(ctx, name, graceHours, 'cli'));
    show(
      'token rotate',
      [
        ['name', name],
        ['prefix', rotated.prefix],
        ['grace', rotated.grace_expires_at ?? 'none'],
        ['token', rotated.token],
        ['note', 'shown once; only the hash is saved'],
      ],
      ctx.opts,
      {
        name,
        token: rotated.token,
        prefix: rotated.prefix,
        grace_expires_at: rotated.grace_expires_at,
      },
    );
    return;
  }

  if (sub === 'migrate') {
    let migrated = 0;
    createConfigStore(ctx.configFile, ctx.runtime).update((draft) => {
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
    show(
      'token migrate',
      [
        ['hashed', String(migrated)],
        ['next', 'ocproxy token list'],
      ],
      ctx.opts,
      { migrated },
    );
    return;
  }

  if (sub === 'update') {
    const name = args[1];
    if (!name) fail('usage: ocproxy token update NAME [flags]', ctx.opts);
    if (!createConfigStore(ctx.configFile, ctx.runtime).read().clients[name])
      fail(`token '${name}' not found`, ctx.opts);
    const patch = tokenPatchFromFlags(ctx);
    if (Object.keys(patch).length === 0) fail('nothing to update; pass at least one flag (see --help)', ctx.opts);
    const { after } = await controlOrFail(ctx, () => updateToken(ctx, name, patch, 'cli'));
    show('token update', viewRows(after), ctx.opts, after);
    return;
  }

  if (sub === 'audit') {
    const lines = Number(ctx.flags.lines ?? 50) || 50;
    const rows = readAudit(ctx, args[1], lines);
    showTable(
      'token audit',
      ['time', 'action', 'subject', 'actor', 'detail'],
      rows.map((r) => [r.time, r.action, r.subject, r.actor, r.detail]),
      ctx.opts,
      { audit: rows },
      'no audit entries',
    );
    return;
  }

  fail(`token ${sub}: unknown subcommand`, ctx.opts);
}
