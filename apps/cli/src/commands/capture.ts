import { Database } from 'bun:sqlite';
import { appendAudit, createConfigStore, failureEnvelope } from '@ocproxy/core';
import { show, warn } from '../output';
import type { CliContext } from '../types';

/**
 * `ocproxy capture`: import the local OpenCode CLI identity so the free-lane
 * upstream authenticates exactly like the CLI. Reads OpenCode's own credential
 * store (SQLite), picks the active oauth credential, and records authorization,
 * org, project and user-agent into the config identity. Secrets land in the
 * 0600 secrets file through the normal config write path.
 */

interface OpencodeCredential {
  type: string;
  refresh?: string;
  access?: string;
  expires?: number;
  metadata?: { orgID?: string; orgName?: string; email?: string };
}

function captureFail(ctx: CliContext, message: string): void {
  if (ctx.opts.json) {
    process.stderr.write(
      `${JSON.stringify(failureEnvelope(ctx.opts.command ?? 'capture', 'error', message), null, 2)}\n`,
    );
  } else {
    process.stderr.write(`[ocproxy] [error] ${message}\n`);
  }
  process.exitCode = 1;
}

function openCodeDbPath(ctx: CliContext): string | null {
  const home = ctx.runtime.system.homedir();
  const xdgData = ctx.runtime.system.env('XDG_DATA_HOME') ?? `${home}/.local/share`;
  return ctx.runtime.path.join(xdgData, 'opencode', 'opencode.db');
}

export async function captureCommand(ctx: CliContext): Promise<void> {
  const dbPath = openCodeDbPath(ctx);
  if (!dbPath || ctx.runtime.fs.statKind(dbPath) === 'missing') {
    captureFail(ctx, 'OpenCode CLI not found (no opencode.db); sign in with `opencode` first');
    return;
  }

  // bun:sqlite is allowed here: the CLI is the Bun-only composition root.
  let db: Database;
  try {
    db = new Database(dbPath, { readonly: true });
  } catch (e) {
    captureFail(ctx, `could not read ${dbPath}: ${String((e as Error).message)}`);
    return;
  }

  try {
    const rows = db
      .query("SELECT id, label, value, time_updated FROM credential WHERE integration_id = 'opencode'")
      .all() as Array<{
      id: string;
      label: string | null;
      value: string;
      time_updated: number;
    }>;
    const credentials = rows
      .map((row) => {
        let parsed: OpencodeCredential | null = null;
        try {
          parsed = JSON.parse(row.value) as OpencodeCredential;
        } catch {
          return null;
        }
        return { id: row.id, label: row.label, credential: parsed, updated: row.time_updated };
      })
      .filter(
        (entry): entry is { id: string; label: string | null; credential: OpencodeCredential; updated: number } =>
          entry !== null && entry.credential?.type === 'oauth' && Boolean(entry.credential.access),
      )
      .sort((a, b) => b.updated - a.updated);
    if (credentials.length === 0) {
      captureFail(ctx, 'no OpenCode oauth credential found; sign in with `opencode` first');
      return;
    }
    const now = ctx.runtime.system.now();
    const valid = credentials.find((entry) => !entry.credential.expires || entry.credential.expires > now);
    const chosen = valid ?? credentials[0];
    if (!chosen) {
      captureFail(ctx, 'no usable OpenCode credential');
      return;
    }
    if (!valid) {
      warn('the stored credential is past its expiry; importing anyway (the CLI refreshes it)', ctx.opts);
    }

    // Project id for the current working directory, from OpenCode's own registry.
    let project: string | undefined;
    try {
      const cwd = ctx.runtime.system.cwd();
      const projectRows = db
        .query('SELECT id FROM project WHERE worktree = ? ORDER BY time_updated DESC LIMIT 1')
        .all(cwd) as Array<{ id: string }>;
      project = projectRows[0]?.id;
    } catch {
      /* project id is optional */
    }

    let version: string | undefined;
    try {
      const result = await ctx.runtime.process.run('opencode', ['--version'], { timeoutMs: 10_000 });
      const match = result.stdout.match(/v?(\d+\.\d+\.\d+)/);
      if (match) version = match[1] as string;
    } catch {
      /* version is cosmetic */
    }

    const store = createConfigStore(ctx.configFile, ctx.runtime);
    const identity = {
      authorization: chosen.credential.access as string,
      org: chosen.credential.metadata?.orgID,
      project,
      client: 'cli',
      user_agent: `opencode/latest/${version ?? '2.4.6'}/cli`,
    };
    store.update((draft) => {
      draft.identity = { ...draft.identity, ...identity };
    });
    appendAudit(ctx.runtime, {
      actor: 'cli',
      event: 'token.updated',
      name: 'opencode-free-identity',
      prefix: `${identity.authorization.slice(0, 6)}…`,
      detail: `org=${identity.org ?? '-'} project=${identity.project ?? '-'} cli=${version ?? '-'}`,
    });

    const masked = `${identity.authorization.slice(0, 6)}…${identity.authorization.slice(-4)}`;
    show(
      'capture',
      [
        ['identity', chosen.label ?? 'default'],
        ['credential', masked],
        ['prefix', `${identity.authorization.slice(0, 6)}…`],
        ['org', identity.org ?? '-'],
        ['project', identity.project ?? '-'],
        ['cli', version ?? '-'],
        ['next', 'ocproxy service restart'],
      ],
      ctx.opts,
      {
        identity: chosen.label ?? 'default',
        credential: masked,
        prefix: identity.authorization.slice(0, 6),
        org: identity.org ?? null,
        project: identity.project ?? null,
        cli: version ?? null,
      },
    );
  } finally {
    db.close();
  }
}
