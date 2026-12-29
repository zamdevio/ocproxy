import {
  BUNDLES,
  BUNDLE_SUMMARY,
  BackupPasswordRequired,
  type Bundle,
  DEFAULT_EXPORT,
  type RestoreItem,
  SENSITIVE_BUNDLES,
  applyRestore,
  createBackup,
  isSealed,
  openBackup,
  parseBundles,
  planRestore,
} from '../backup';
import { controlOrFail } from '../control';
import { fail, show, showTable, warn } from '../output';
import { interactive, promptHidden, promptYes } from '../prompt';
import { isRunning, readService } from '../service/services';
import type { CliContext } from '../types';

const BOOLEAN_FLAGS = ['all', 'encrypt', 'plaintext', 'dry-run', 'yes', 'y'];
const PASSWORD_ENV = 'OCPROXY_BACKUP_PASSWORD';

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** --password-file, then $OCPROXY_BACKUP_PASSWORD, then a hidden prompt on a terminal. */
async function readPassword(ctx: CliContext, options: { confirm: boolean }): Promise<string | undefined> {
  const file = ctx.flags['password-file'];
  if (typeof file === 'string') {
    try {
      return ctx.runtime.fs.readText(file).replace(/\r?\n$/, '');
    } catch (e) {
      fail(`could not read --password-file: ${(e as Error).message}`, ctx.opts);
    }
  }
  const env = ctx.runtime.system.env(PASSWORD_ENV);
  if (env) return env;
  if (!interactive()) return undefined;
  const password = await promptHidden('Backup password: ');
  if (!password) fail('empty password', ctx.opts);
  if (options.confirm && (await promptHidden('Repeat password: ')) !== password) {
    fail('passwords do not match', ctx.opts);
  }
  return password;
}

async function exportBackup(ctx: CliContext): Promise<void> {
  const bundles =
    ctx.flags.all === true
      ? [...BUNDLES]
      : ((await controlOrFail(ctx, () => parseBundles(ctx.flags.include as string | undefined))) ?? [
          ...DEFAULT_EXPORT,
        ]);
  const sensitive = bundles.filter((bundle) => SENSITIVE_BUNDLES.has(bundle));
  const plaintext = ctx.flags.plaintext === true;
  const wantsPassword = !plaintext && (sensitive.length > 0 || ctx.flags.encrypt === true);
  const password = wantsPassword ? await readPassword(ctx, { confirm: true }) : undefined;
  if (ctx.flags.encrypt === true && !password) {
    fail(`--encrypt needs a password: --password-file, ${PASSWORD_ENV}, or run in a terminal`, ctx.opts);
  }
  const backup = await controlOrFail(ctx, () => createBackup(ctx, { bundles, password, plaintextSecrets: plaintext }));

  const saveTo = typeof ctx.flags['save-to'] === 'string' ? ctx.flags['save-to'] : backup.filename;
  const target = ctx.runtime.path.resolve(saveTo);
  ctx.runtime.fs.mkdirp(ctx.runtime.path.dirname(target));
  ctx.runtime.fs.writeBinary(target, backup.bytes);
  ctx.runtime.fs.chmod(target, 0o600);
  if (plaintext && sensitive.length) {
    warn(`${sensitive.join(' and ')} are stored unencrypted in ${target}; keep it private`, ctx.opts);
  }
  show(
    'backup export',
    [
      ['file', target],
      ['bundles', backup.manifest.bundles.join(', ')],
      ['files', String(backup.manifest.files.length)],
      ['size', formatSize(backup.bytes.length)],
      ['encrypted', backup.encrypted ? 'yes (scrypt + AES-256-GCM)' : 'no'],
      ['restore', `ocproxy backup import ${saveTo} --dry-run`],
    ],
    ctx.opts,
    {
      file: target,
      bundles: backup.manifest.bundles,
      files: backup.manifest.files.length,
      bytes: backup.bytes.length,
      encrypted: backup.encrypted,
    },
  );
}

function planRows(plan: RestoreItem[]): string[][] {
  return plan.map((item) => [item.action, item.bundle, item.name, formatSize(item.size)]);
}

async function importBackup(ctx: CliContext, file: string | undefined): Promise<void> {
  if (!file) fail('usage: ocproxy backup import FILE [--only BUNDLES] [--dry-run] [--yes]', ctx.opts);
  let bytes: Uint8Array;
  try {
    bytes = ctx.runtime.fs.readBinary(file);
  } catch (e) {
    fail(`could not read ${file}: ${(e as Error).message}`, ctx.opts);
  }
  const password = isSealed(bytes) ? await readPassword(ctx, { confirm: false }) : undefined;
  if (isSealed(bytes) && !password) {
    fail(`${new BackupPasswordRequired().message}: --password-file, ${PASSWORD_ENV}, or run in a terminal`, ctx.opts);
  }
  const opened = await controlOrFail(ctx, () => openBackup(bytes, password));
  const only = await controlOrFail(ctx, () => parseBundles(ctx.flags.only as string | undefined));
  const plan = await controlOrFail(ctx, () => planRestore(ctx, opened, only));
  const changes = plan.filter((item) => item.action !== 'unchanged').length;
  const summary = {
    file,
    created: opened.manifest.created,
    ocproxy: opened.manifest.ocproxy,
    bundles: only ?? opened.manifest.bundles,
    encrypted: opened.encrypted,
  };

  const dryRun = ctx.flags['dry-run'] === true;
  if (dryRun || changes === 0) {
    showTable(
      dryRun ? 'backup import (dry run)' : 'backup import (nothing to change)',
      ['action', 'bundle', 'file', 'size'],
      planRows(plan),
      ctx.opts,
      { ...summary, dry_run: dryRun, plan },
    );
    return;
  }
  let confirmed = ctx.flags.yes === true || ctx.flags.y === true;
  if (!confirmed && interactive() && !ctx.opts.json) {
    showTable('backup import', ['action', 'bundle', 'file', 'size'], planRows(plan), ctx.opts);
    confirmed = await promptYes(`Write ${changes} file(s)? Replaced files are saved first.`);
    if (!confirmed) fail('import cancelled', ctx.opts);
  }
  if (!confirmed) fail(`import writes ${changes} file(s); review with --dry-run, then re-run with --yes`, ctx.opts);

  const result = await controlOrFail(ctx, () => applyRestore(ctx, opened, plan));
  const serviceRunning = isRunning(ctx, readService(ctx, 'proxy'));
  const rows: Array<[string, string]> = [
    ['file', file],
    ['from', `${opened.manifest.created} (ocproxy ${opened.manifest.ocproxy})`],
    ['bundles', summary.bundles.join(', ')],
    ['written', String(result.written)],
    ['unchanged', String(result.unchanged)],
    ['replaced files saved to', result.safety ?? '-'],
  ];
  if (serviceRunning) rows.push(['next', 'ocproxy service restart (loads restored secrets, nodes, and sessions)']);
  show('backup import', rows, ctx.opts, { ...summary, ...result, restart_suggested: serviceRunning });
}

function listBundles(ctx: CliContext): void {
  showTable(
    'backup bundles',
    ['bundle', 'default', 'password', 'contents'],
    BUNDLES.map((bundle: Bundle) => [
      bundle,
      DEFAULT_EXPORT.includes(bundle) ? 'yes' : '-',
      SENSITIVE_BUNDLES.has(bundle) ? 'required' : 'optional',
      BUNDLE_SUMMARY[bundle],
    ]),
    ctx.opts,
    {
      bundles: BUNDLES.map((bundle) => ({
        name: bundle,
        default: DEFAULT_EXPORT.includes(bundle),
        sensitive: SENSITIVE_BUNDLES.has(bundle),
        summary: BUNDLE_SUMMARY[bundle],
      })),
    },
  );
}

export async function backupCommand(ctx: CliContext, args: string[]): Promise<void> {
  const positional = [...args];
  // The arg parser gives a following word to any flag; boolean flags hand it back.
  for (const name of BOOLEAN_FLAGS) {
    const value = ctx.flags[name];
    if (typeof value === 'string') {
      positional.push(value);
      ctx.flags[name] = true;
    }
  }
  const sub = positional[0] ?? 'bundles';
  switch (sub) {
    case 'export':
      return exportBackup(ctx);
    case 'import':
      return importBackup(ctx, positional[1]);
    case 'bundles':
      return listBundles(ctx);
    default:
      fail(`backup ${sub}: unknown subcommand`, ctx.opts);
  }
}
