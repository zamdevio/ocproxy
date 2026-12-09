import { appendAudit, createConfigStore, loadConfig } from '@ocproxy/core';
import { ok, print } from '../output';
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

function openCodeDbPath(ctx: CliContext): string | null {
  const home = ctx.runtime.system.homedir();
  const xdgData = ctx.runtime.system.env('XDG_DATA_HOME') ?? `${home}/.local/share`;
  return ctx.runtime.path.join(xdgData, 'opencode', 'opencode.db');
}

export async function captureCommand(ctx: CliContext): Promise<void> {
  const dbPath = openCodeDbPath(ctx);
  if (!dbPath || ctx.runtime.fs.statKind(dbPath) === 'missing') {
    process.exitCode = 1;
    process.stderr.write('✗ OpenCode CLI not found (no opencode.db); sign in with `opencode` first\n');
    return;
  }

  // bun:sqlite is allowed here: the CLI is the Bun-only composition root.
  const { Database } = await import('bun:sqlite');
  let db: import('bun:sqlite').Database;
  try {
    db = new Database(dbPath, { readonly: true });
  } catch (e) {
    process.exitCode = 1;
    process.stderr.write(`✗ could not read ${dbPath}: ${String((e as Error).message)}\n`);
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
      process.exitCode = 1;
      process.stderr.write('✗ no OpenCode oauth credential found; sign in with `opencode` first\n');
      return;
    }
    const now = ctx.runtime.system.now();
    const valid = credentials.find((entry) => !entry.credential.expires || entry.credential.expires > now);
    const chosen = valid ?? credentials[0];
    if (!chosen) {
      process.exitCode = 1;
      process.stderr.write('✗ no usable OpenCode credential\n');
      return;
    }
    if (!valid) {
      process.stderr.write('⚠ the stored credential is past its expiry; importing anyway (the CLI refreshes it)\n');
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
    ok(`imported OpenCode identity (${chosen.label ?? 'default'}) — credential ${masked}`, ctx.opts);
    print(`  org ${identity.org ?? '-'} · project ${identity.project ?? '-'} · cli ${version ?? '-'}`, ctx.opts);
    print('  restart the server to pick it up: ocproxy pair rotate (or ocproxy restart)', ctx.opts);
  } finally {
    db.close();
  }
}
