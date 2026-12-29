import { VERSION } from '../version';

export type IssueSeverity = 'error' | 'warning' | 'info';

export interface Issue {
  severity: IssueSeverity;
  code: string;
  message: string;
  hint?: string;
}

export interface ResultMeta {
  command: string;
  version: string;
}

export interface CliJsonEnvelope<K extends string = string, D = unknown> {
  ok: boolean;
  kind: K;
  data: D | null;
  issues: Issue[];
  meta: ResultMeta;
}

export function envelope<K extends string, D>(input: {
  ok: boolean;
  kind: K;
  data: D | null;
  issues?: Issue[];
  command: string;
  version?: string;
}): CliJsonEnvelope<K, D> {
  return {
    ok: input.ok,
    kind: input.kind,
    data: input.data,
    issues: input.issues ?? [],
    meta: { command: input.command, version: input.version ?? VERSION },
  };
}

export function successEnvelope(command: string, data: unknown, issues: Issue[] = []): CliJsonEnvelope {
  const kind = command.trim() ? command.trim().replaceAll(' ', '.') : 'result';
  return envelope({ ok: true, kind, data: data ?? null, issues, command });
}

export function failureEnvelope(command: string, code: string, message: string, hint?: string): CliJsonEnvelope {
  return envelope({
    ok: false,
    kind: 'error',
    data: null,
    issues: [{ severity: 'error', code, message, ...(hint ? { hint } : {}) }],
    command,
  });
}

export function isEnvelope(value: unknown): value is CliJsonEnvelope {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return 'kind' in record && 'data' in record && 'issues' in record && 'meta' in record && 'ok' in record;
}
