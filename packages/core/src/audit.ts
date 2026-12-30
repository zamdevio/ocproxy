import { type UpstreamConfig, isBuiltinUpstream, loadConfig } from './config';
import { AUDIT_RETENTION, rotateIfNeeded } from './logs';
import { configFile, resolvePathSet } from './paths';
import { DEFAULT_RETENTION, pruneJsonlTree, resolveRetention, retentionMs } from './retention';
import type { RuntimeAdapters } from './runtime/contracts';
import type { StoredTokenFields } from './tokens';

/**
 * Configuration audit trail: one JSONL line per token, upstream, rule, or
 * context mutation.
 * Never carries secrets — credentials appear as prefixes only.
 */

export interface AuditEntry {
  actor: 'cli' | 'dashboard' | 'proxy';
  event:
    | 'token.created'
    | 'token.rotated'
    | 'token.updated'
    | 'token.renamed'
    | 'token.removed'
    | 'token.migrated'
    | 'upstream.created'
    | 'upstream.updated'
    | 'upstream.enabled'
    | 'upstream.disabled'
    | 'upstream.removed'
    | 'upstream.default'
    | 'rule.created'
    | 'rule.updated'
    | 'rule.moved'
    | 'rule.removed'
    | 'context.updated'
    | 'context.reset';
  name?: string;
  /** Credential prefix (never the secret). */
  prefix?: string;
  detail?: string;
}

/** Append one line; auditing must never break the command that triggers it. */
export function appendAudit(runtime: RuntimeAdapters, entry: AuditEntry): void {
  try {
    const paths = resolvePathSet(runtime);
    runtime.fs.mkdirp(paths.state);
    const line = JSON.stringify({
      ts: new Date(runtime.system.now()).toISOString(),
      actor: entry.actor,
      event: entry.event,
      ...(entry.name !== undefined ? { name: entry.name } : {}),
      ...(entry.prefix !== undefined ? { prefix: entry.prefix } : {}),
      ...(entry.detail !== undefined ? { detail: entry.detail } : {}),
    });
    const file = runtime.path.join(paths.state, 'audit.jsonl');
    rotateIfNeeded(runtime, file, AUDIT_RETENTION);
    runtime.fs.appendText(file, `${line}\n`);
    let preset = DEFAULT_RETENTION.audit;
    try {
      preset = resolveRetention(loadConfig(configFile(runtime, paths), runtime).storage?.retention).audit;
    } catch {
      /* keep the default window when config cannot be read */
    }
    pruneJsonlTree(runtime, file, retentionMs(preset));
  } catch {
    /* never throw from auditing */
  }
}

/** Describe a credential for the audit log without exposing it. */
export function auditPrefix(stored: StoredTokenFields): string | undefined {
  return stored.token_prefix ?? undefined;
}

/** Describe an upstream mutation without its credentials. */
export function upstreamDetail(cfg: UpstreamConfig): string {
  const parts = [`type=${cfg.type}`];
  if (cfg.base_url) parts.push(`base_url=${cfg.base_url}`);
  if (isBuiltinUpstream(cfg.type) || cfg.type === 'opencode-free') parts.push('builtin');
  if (cfg.enabled === false) parts.push('disabled');
  return parts.join(' ');
}
