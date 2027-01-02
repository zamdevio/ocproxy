import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto';
import { VERSION, loadConfig, openStateDb, secretsFileFor, stateDbFile } from '@ocproxy/core';
import { ControlError } from './control';
import type { CliContext } from './types';
import { ZipError, readZip, writeZip } from './zip';

/**
 * Backup archives: selected bundles of ocproxy's files in one zip, sealed
 * with a password (scrypt + AES-256-GCM over the whole zip) when asked or
 * when credentials are included. Restore overwrites only the selected
 * bundles, saves what it replaces first, and rolls back if the restored
 * config does not load. Nothing here prints or exits.
 */

export type Bundle = 'config' | 'secrets' | 'nodes' | 'state' | 'logs';

export const BUNDLES: readonly Bundle[] = ['config', 'secrets', 'nodes', 'state', 'logs'];
/** Bundles holding credentials: upstream keys and identity, node tokens. */
export const SENSITIVE_BUNDLES: ReadonlySet<Bundle> = new Set<Bundle>(['secrets', 'nodes']);
export const DEFAULT_EXPORT: readonly Bundle[] = ['config', 'state'];

export const BUNDLE_SUMMARY: Record<Bundle, string> = {
  config: 'config.json (settings, clients by token hash, policies)',
  secrets: 'secrets.json (upstream keys, free-lane identity)',
  nodes: 'nodes.json (mesh nodes and their tokens)',
  state: 'usage history, dashboard sessions, tunnel timing',
  logs: 'service logs, audit log, inspector traces and media',
};

const MANIFEST = 'ocproxy-backup.json';
const MAGIC = Buffer.from('OCPXBAK1');
const KDF = { N: 2 ** 17, r: 8, p: 1 };
const MAX_KDF_N = 2 ** 20;

interface Member {
  bundle: Bundle;
  /** Archive name; a directory member covers every file below `name/`. */
  name: string;
  path: string;
  dir?: boolean;
}

export interface ManifestFile {
  name: string;
  bundle: Bundle;
  size: number;
  sha256: string;
}

export interface Manifest {
  format: 'ocproxy-backup';
  version: 1;
  created: string;
  ocproxy: string;
  bundles: Bundle[];
  files: ManifestFile[];
}

export interface OpenedBackup {
  manifest: Manifest;
  files: Map<string, Uint8Array>;
  encrypted: boolean;
}

export type RestoreAction = 'create' | 'overwrite' | 'unchanged';

export interface RestoreItem {
  name: string;
  bundle: Bundle;
  target: string;
  action: RestoreAction;
  size: number;
}

export class BackupPasswordRequired extends ControlError {
  constructor() {
    super('this backup is encrypted; a password is required');
  }
}

export function parseBundles(value: string | undefined): Bundle[] | undefined {
  if (value === undefined || value.trim() === '') return undefined;
  const picked = value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (picked.includes('all')) return [...BUNDLES];
  for (const name of picked) {
    if (!(BUNDLES as readonly string[]).includes(name)) {
      throw new ControlError(`unknown bundle ${JSON.stringify(name)}; choose from ${BUNDLES.join(', ')}, or all`);
    }
  }
  return BUNDLES.filter((bundle) => picked.includes(bundle));
}

function members(ctx: CliContext): Member[] {
  const { join } = ctx.runtime.path;
  return [
    { bundle: 'config', name: 'config/config.json', path: ctx.configFile },
    { bundle: 'secrets', name: 'config/secrets.json', path: secretsFileFor(ctx.configFile, ctx.runtime) },
    { bundle: 'nodes', name: 'data/nodes.json', path: join(ctx.paths.data, 'nodes.json') },
    { bundle: 'state', name: 'state/usage', path: join(ctx.paths.state, 'usage'), dir: true },
    { bundle: 'state', name: 'state/ocproxy.db', path: stateDbFile(ctx.runtime, ctx.paths) },
    { bundle: 'state', name: 'state/sessions.json', path: join(ctx.paths.state, 'sessions.json') },
    { bundle: 'state', name: 'state/tunnel-timing.json', path: join(ctx.paths.state, 'tunnel-timing.json') },
    { bundle: 'logs', name: 'logs', path: ctx.paths.logs, dir: true },
    { bundle: 'logs', name: 'state/audit.jsonl', path: join(ctx.paths.state, 'audit.jsonl') },
    { bundle: 'logs', name: 'data/inspector.jsonl', path: join(ctx.paths.data, 'inspector.jsonl') },
    { bundle: 'logs', name: 'data/inspector-media', path: join(ctx.paths.data, 'inspector-media'), dir: true },
  ];
}

/** Disk path for an archive name, or null when it is not a known member (never outside one). */
function resolveMember(ctx: CliContext, name: string): { member: Member; target: string } | null {
  if (name.includes('\\') || name.startsWith('/')) return null;
  for (const member of members(ctx)) {
    if (name === member.name && !member.dir) return { member, target: member.path };
    if (member.dir && name.startsWith(`${member.name}/`)) {
      const rest = name.slice(member.name.length + 1).split('/');
      if (rest.some((part) => part === '' || part === '.' || part === '..')) return null;
      return { member, target: ctx.runtime.path.join(member.path, ...rest) };
    }
  }
  return null;
}

function walk(ctx: CliContext, dir: string, prefix: string, out: Array<{ name: string; path: string }>): void {
  for (const entry of ctx.runtime.fs.listDir(dir)) {
    const file = ctx.runtime.path.join(dir, entry.name);
    if (entry.kind === 'directory') walk(ctx, file, `${prefix}/${entry.name}`, out);
    else if (entry.kind === 'file') out.push({ name: `${prefix}/${entry.name}`, path: file });
  }
}

const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');

function collect(
  ctx: CliContext,
  bundles: readonly Bundle[],
): Array<{ name: string; bundle: Bundle; data: Uint8Array }> {
  const out: Array<{ name: string; bundle: Bundle; data: Uint8Array }> = [];
  for (const member of members(ctx)) {
    if (!bundles.includes(member.bundle)) continue;
    const kind = ctx.runtime.fs.statKind(member.path);
    const files: Array<{ name: string; path: string }> = [];
    if (member.dir && kind === 'directory') walk(ctx, member.path, member.name, files);
    else if (!member.dir && kind === 'file') files.push({ name: member.name, path: member.path });
    for (const file of files) {
      out.push({ name: file.name, bundle: member.bundle, data: ctx.runtime.fs.readBinary(file.path) });
    }
  }
  return out;
}

function kdfKey(password: string, salt: Buffer, params: { N: number; r: number; p: number }): Buffer {
  return scryptSync(password.normalize('NFKC'), salt, 32, { ...params, maxmem: 256 * params.N * params.r });
}

function seal(zip: Uint8Array, password: string, params = KDF): Uint8Array {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const header = Buffer.from(
    JSON.stringify({
      cipher: 'aes-256-gcm',
      kdf: 'scrypt',
      ...params,
      salt: salt.toString('base64'),
      iv: iv.toString('base64'),
    }),
  );
  const length = Buffer.alloc(4);
  length.writeUInt32BE(header.length);
  const prefix = Buffer.concat([MAGIC, length, header]);
  const cipher = createCipheriv('aes-256-gcm', kdfKey(password, salt, params), iv);
  cipher.setAAD(prefix);
  const body = Buffer.concat([cipher.update(zip), cipher.final()]);
  return new Uint8Array(Buffer.concat([prefix, body, cipher.getAuthTag()]));
}

export function isSealed(bytes: Uint8Array): boolean {
  return bytes.length > MAGIC.length && Buffer.from(bytes.subarray(0, MAGIC.length)).equals(MAGIC);
}

function unseal(bytes: Uint8Array, password: string): Uint8Array {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (buf.length < MAGIC.length + 4 + 16) throw new ControlError('damaged backup (truncated header)');
  const length = buf.readUInt32BE(MAGIC.length);
  const headerEnd = MAGIC.length + 4 + length;
  if (length > buf.length || headerEnd + 16 > buf.length) {
    throw new ControlError('damaged backup (truncated header)');
  }
  let header: { kdf?: string; cipher?: string; N?: number; r?: number; p?: number; salt?: string; iv?: string };
  try {
    header = JSON.parse(buf.toString('utf8', MAGIC.length + 4, headerEnd));
  } catch {
    throw new ControlError('damaged backup (unreadable header)');
  }
  const { N, r, p } = header;
  if (
    header.kdf !== 'scrypt' ||
    header.cipher !== 'aes-256-gcm' ||
    !Number.isInteger(N) ||
    !Number.isInteger(r) ||
    !Number.isInteger(p) ||
    !N ||
    !r ||
    !p ||
    N > MAX_KDF_N ||
    (N & (N - 1)) !== 0 ||
    r > 32 ||
    p > 16 ||
    N * r > 4_194_304 ||
    !header.salt ||
    !header.iv
  ) {
    throw new ControlError('unsupported backup encryption parameters');
  }
  let salt: Buffer;
  let iv: Buffer;
  try {
    salt = Buffer.from(header.salt, 'base64');
    iv = Buffer.from(header.iv, 'base64');
  } catch {
    throw new ControlError('damaged backup (invalid encryption parameters)');
  }
  if (salt.length !== 16 || iv.length !== 12) throw new ControlError('damaged backup (invalid encryption parameters)');
  let key: Buffer;
  try {
    key = kdfKey(password, salt, { N, r, p });
  } catch {
    throw new ControlError('unsupported backup encryption parameters');
  }
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(buf.subarray(0, headerEnd));
    decipher.setAuthTag(buf.subarray(buf.length - 16));
    return new Uint8Array(Buffer.concat([decipher.update(buf.subarray(headerEnd, buf.length - 16)), decipher.final()]));
  } catch {
    throw new ControlError('wrong password, or the backup is damaged');
  }
}

export interface CreatedBackup {
  bytes: Uint8Array;
  manifest: Manifest;
  encrypted: boolean;
  filename: string;
}

/** Fold the WAL back into `ocproxy.db` so the copied file is complete. */
function checkpointStateDb(ctx: CliContext): void {
  const file = stateDbFile(ctx.runtime, ctx.paths);
  if (ctx.runtime.fs.statKind(file) !== 'file') return;
  const db = openStateDb(file);
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  } finally {
    db.close();
  }
}

function dropStateWal(ctx: CliContext): void {
  const file = stateDbFile(ctx.runtime, ctx.paths);
  for (const side of [`${file}-wal`, `${file}-shm`]) {
    if (ctx.runtime.fs.statKind(side) === 'file') ctx.runtime.fs.deleteFile(side);
  }
}

export function createBackup(
  ctx: CliContext,
  options: { bundles: readonly Bundle[]; password?: string; plaintextSecrets?: boolean; kdf?: typeof KDF },
): CreatedBackup {
  const bundles = BUNDLES.filter((bundle) => options.bundles.includes(bundle));
  if (!bundles.length) throw new ControlError('choose at least one bundle');
  const sensitive = bundles.filter((bundle) => SENSITIVE_BUNDLES.has(bundle));
  if (sensitive.length && !options.password && !options.plaintextSecrets) {
    throw new ControlError(
      `${sensitive.join(' and ')} hold credentials; set a password, or pass --plaintext to write them unencrypted`,
    );
  }
  if (bundles.includes('state')) checkpointStateDb(ctx);
  const files = collect(ctx, bundles);
  const now = new Date(ctx.runtime.system.now());
  const manifest: Manifest = {
    format: 'ocproxy-backup',
    version: 1,
    created: now.toISOString(),
    ocproxy: VERSION,
    bundles,
    files: files.map((file) => ({
      name: file.name,
      bundle: file.bundle,
      size: file.data.length,
      sha256: sha256(file.data),
    })),
  };
  const zip = writeZip([
    { name: MANIFEST, data: new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`), mtime: now },
    ...files.map((file) => ({ name: file.name, data: file.data, mtime: now })),
  ]);
  const encrypted = Boolean(options.password);
  const stamp = now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  return {
    bytes: encrypted ? seal(zip, options.password as string, options.kdf) : zip,
    manifest,
    encrypted,
    filename: `ocproxy-backup-${stamp}.${encrypted ? 'ocbackup' : 'zip'}`,
  };
}

export function openBackup(bytes: Uint8Array, password?: string): OpenedBackup {
  const encrypted = isSealed(bytes);
  if (encrypted && !password) throw new BackupPasswordRequired();
  let files: Map<string, Uint8Array>;
  try {
    files = readZip(encrypted ? unseal(bytes, password as string) : bytes);
  } catch (e) {
    if (e instanceof ZipError) throw new ControlError(`not an ocproxy backup (${e.message})`);
    throw e;
  }
  const raw = files.get(MANIFEST);
  if (!raw) throw new ControlError(`not an ocproxy backup (no ${MANIFEST})`);
  let manifest: Manifest;
  try {
    manifest = JSON.parse(new TextDecoder().decode(raw)) as Manifest;
  } catch {
    throw new ControlError(`damaged backup (${MANIFEST} is not JSON)`);
  }
  if (manifest.format !== 'ocproxy-backup' || manifest.version !== 1) {
    throw new ControlError('unsupported backup format or version');
  }
  for (const file of manifest.files) {
    const data = files.get(file.name);
    if (!data || sha256(data) !== file.sha256) throw new ControlError(`damaged backup (${file.name} does not match)`);
  }
  return { manifest, files, encrypted };
}

export function planRestore(ctx: CliContext, backup: OpenedBackup, only?: readonly Bundle[]): RestoreItem[] {
  const selected = only ?? backup.manifest.bundles;
  for (const bundle of selected) {
    if (!backup.manifest.bundles.includes(bundle)) throw new ControlError(`this backup has no ${bundle} bundle`);
  }
  const items: RestoreItem[] = [];
  for (const file of backup.manifest.files) {
    if (!selected.includes(file.bundle)) continue;
    const resolved = resolveMember(ctx, file.name);
    if (!resolved || resolved.member.bundle !== file.bundle) {
      throw new ControlError(`refusing unexpected path in backup: ${file.name}`);
    }
    const exists = ctx.runtime.fs.statKind(resolved.target) === 'file';
    const action: RestoreAction = !exists
      ? 'create'
      : sha256(ctx.runtime.fs.readBinary(resolved.target)) === file.sha256
        ? 'unchanged'
        : 'overwrite';
    items.push({ name: file.name, bundle: file.bundle, target: resolved.target, action, size: file.size });
  }
  return items;
}

export interface RestoreResult {
  written: number;
  unchanged: number;
  /** Zip of the files this restore replaced; null when nothing was overwritten. */
  safety: string | null;
}

export function applyRestore(ctx: CliContext, backup: OpenedBackup, plan: RestoreItem[]): RestoreResult {
  const { fs, path } = ctx.runtime;
  const changes = plan.filter((item) => item.action !== 'unchanged');
  const previous = changes
    .filter((item) => item.action === 'overwrite')
    .map((item) => ({ item, data: fs.readBinary(item.target) }));
  const stateDb = stateDbFile(ctx.runtime, ctx.paths);
  const stateFiles = [stateDb, `${stateDb}-wal`, `${stateDb}-shm`];
  const stateSnapshot = new Map<string, Uint8Array | null>();
  if (changes.some((item) => item.bundle === 'state')) {
    for (const file of stateFiles) {
      stateSnapshot.set(file, fs.statKind(file) === 'file' ? fs.readBinary(file) : null);
    }
  }

  let safety: string | null = null;
  if (previous.length) {
    const dir = path.join(ctx.paths.state, 'backups');
    fs.mkdirp(dir);
    fs.chmod(dir, 0o700);
    const stamp = new Date(ctx.runtime.system.now()).toISOString().replace(/[-:.]/g, '').slice(0, 15);
    safety = path.join(dir, `pre-import-${stamp}.zip`);
    fs.writeBinary(safety, writeZip(previous.map(({ item, data }) => ({ name: item.name, data }))));
    fs.chmod(safety, 0o600);
  }

  const write = (target: string, data: Uint8Array) => {
    fs.mkdirp(path.dirname(target));
    const temp = `${target}.ocproxy-import`;
    fs.writeBinary(temp, data);
    fs.chmod(temp, 0o600);
    fs.rename(temp, target);
  };
  const rollback = () => {
    for (const { item, data } of previous) write(item.target, data);
    for (const item of changes) if (item.action === 'create' && fs.exists(item.target)) fs.deleteFile(item.target);
    for (const [file, data] of stateSnapshot) {
      if (data !== null) write(file, data);
      else if (fs.exists(file)) fs.deleteFile(file);
    }
  };

  try {
    for (const item of changes) write(item.target, backup.files.get(item.name) as Uint8Array);
    if (changes.some((item) => item.name === 'state/ocproxy.db')) dropStateWal(ctx);
    const restoredState = changes.some((item) => item.bundle === 'state');
    const restoredDb = backup.manifest.files.some((file) => file.name === 'state/ocproxy.db');
    if (restoredState && !restoredDb) {
      const file = stateDbFile(ctx.runtime, ctx.paths);
      if (ctx.runtime.fs.statKind(file) === 'file') ctx.runtime.fs.deleteFile(file);
      dropStateWal(ctx);
    }
  } catch (e) {
    rollback();
    throw new ControlError(`restore failed and was rolled back: ${(e as Error).message}`);
  }
  if (changes.some((item) => item.bundle === 'config' || item.bundle === 'secrets')) {
    try {
      loadConfig(ctx.configFile, ctx.runtime);
    } catch (e) {
      rollback();
      throw new ControlError(`restored config does not load (${(e as Error).message}); rolled back`);
    }
  }
  return { written: changes.length, unchanged: plan.length - changes.length, safety };
}
