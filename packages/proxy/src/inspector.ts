import type { Database } from 'bun:sqlite';
import {
  DEFAULT_RETENTION,
  type PathSet,
  type RuntimeAdapters,
  configFile,
  loadConfig,
  openStateDb,
  resolvePathSet,
  resolveRetention,
  retentionMs,
  stateDbFile,
} from '@ocproxy/core';

/**
 * Request inspector: the data plane records one JSONL line per proxied
 * completion under the data dir, with request/response headers, body
 * previews, timing and media captures. Media blobs (images/video/audio/pdf
 * from either side) are written to `data/inspector-media/<traceId>/…` and
 * referenced from the record; the dashboard streams them back through
 * `/api/inspector/media/...`.
 */

export interface TraceMedia {
  kind: 'image' | 'video' | 'audio' | 'file';
  direction: 'request' | 'response';
  name: string;
  mime: string;
  bytes: number;
  truncated?: boolean;
}

export interface TraceRecord {
  id: string;
  timestamp: string;
  client: string;
  model: string;
  upstream: string;
  protocol?: string;
  method: string;
  path: string;
  status: number;
  status_text?: string;
  egress?: string;
  streaming?: boolean;
  request_headers?: Record<string, string>;
  request_body?: string;
  response_headers?: Record<string, string>;
  response_content_type?: string;
  response_body?: string;
  media?: TraceMedia[];
  bytes?: number;
  latency_ms: number;
  ttfb_ms?: number;
  prompt?: string;
  /** Classified failure, e.g. `free-gate-tools` (free gate rejected the merged tool roster). */
  reason?: string;
  /** Tools merged into a free-lane request: total roster and the client's own. */
  tools?: { total: number; client: number };
  /** True when an SSE response ended without its terminal event. */
  truncated?: boolean;
}

export const TEXT_PREVIEW_LIMIT = 32 * 1024;
export const MEDIA_CAPTURE_LIMIT = 10 * 1024 * 1024;

/** Headers we never persist. */
const REDACTED = new Set(['authorization', 'x-api-key', 'cookie', 'x-goog-api-key', 'proxy-authorization']);
const KEEP_REQUEST_HEADERS = [
  'user-agent',
  'content-type',
  'accept',
  'x-stainless-lang',
  'x-stainless-package-version',
];

function homePaths(runtime: RuntimeAdapters, paths?: PathSet): PathSet {
  return paths ?? resolvePathSet(runtime);
}

export function traceFile(runtime: RuntimeAdapters, paths?: PathSet): string {
  return runtime.path.join(homePaths(runtime, paths).data, 'inspector.jsonl');
}

export function mediaDir(runtime: RuntimeAdapters, traceId: string, paths?: PathSet): string {
  return runtime.path.join(homePaths(runtime, paths).data, 'inspector-media', traceId);
}

export function mediaRoot(runtime: RuntimeAdapters, paths?: PathSet): string {
  return runtime.path.join(homePaths(runtime, paths).data, 'inspector-media');
}

/** Media folders whose trace id is no longer stored. */
export function listOrphanMedia(runtime: RuntimeAdapters, paths?: PathSet): string[] {
  const root = mediaRoot(runtime, paths);
  if (runtime.fs.statKind(root) !== 'directory') return [];
  const cap = traceCap(runtime, paths);
  const live = new Set(readTraces(runtime, cap ?? 10_000_000, paths).map((row) => row.id));
  return runtime.fs
    .listDir(root)
    .filter((entry) => entry.kind === 'directory' && !live.has(entry.name))
    .map((entry) => entry.name);
}

/** Drop media folders whose trace id is no longer stored. */
export function sweepOrphanMedia(runtime: RuntimeAdapters, paths?: PathSet): string[] {
  const root = mediaRoot(runtime, paths);
  const removed: string[] = [];
  for (const name of listOrphanMedia(runtime, paths)) {
    runtime.fs.removeDir(runtime.path.join(root, name));
    removed.push(name);
  }
  return removed;
}

export function sanitizeHeaders(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  headers.forEach((value, key) => {
    if (REDACTED.has(key.toLowerCase())) {
      out[key] = '***';
      return;
    }
    out[key] = value.length > 512 ? `${value.slice(0, 512)}…` : value;
  });
  return out;
}

export function mediaKindOf(mime: string): TraceMedia['kind'] | null {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime === 'application/pdf' || mime === 'application/zip') return 'file';
  return null;
}

function extensionOf(mime: string): string {
  const map: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'audio/mpeg': 'mp3',
    'audio/wav': 'wav',
    'audio/ogg': 'ogg',
    'application/pdf': 'pdf',
    'application/zip': 'zip',
  };
  return map[mime] ?? (mime.split('/')[1] ?? 'bin').split(';')[0] ?? 'bin';
}

/** Persist one trace, trimming the file to the newest MAX_LINES entries.
 * Media captures of dropped traces are removed so disk cannot grow forever. */
function redactPreview(text: string | undefined): string | undefined {
  if (!text) return text;
  return text
    .replace(/("(?:api[_-]?key|authorization|token|secret|password|session)"\s*:\s*")([^"]*)(")/gi, '$1***$3')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/g, '$1***');
}

const INSPECTOR_IMPORT = 'inspector_jsonl_imported';
/** Default newest-trace count cap; `storage.inspector.trace_cap` overrides it. */
export const DEFAULT_TRACE_CAP = 200;

/**
 * The configured newest-trace cap: `storage.inspector.trace_cap` as a positive
 * integer, or `null` for no count cap (the time window still applies).
 */
export function traceCap(runtime: RuntimeAdapters, paths?: PathSet): number | null {
  try {
    const cap = loadConfig(configFile(runtime, homePaths(runtime, paths)), runtime).storage?.inspector?.trace_cap;
    if (cap === null) return null;
    if (typeof cap === 'number' && Number.isInteger(cap) && cap > 0) return cap;
  } catch {
    /* fall through to the default */
  }
  return DEFAULT_TRACE_CAP;
}

function withStateDb<T>(runtime: RuntimeAdapters, paths: PathSet, fn: (db: Database) => T): T {
  runtime.fs.mkdirp(paths.state);
  const db = openStateDb(stateDbFile(runtime, paths));
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

function jsonText(value: unknown): string | null {
  return value === undefined ? null : JSON.stringify(value);
}

function parseJson<T>(value: string | null): T | undefined {
  if (!value) return undefined;
  try {
    return JSON.parse(value) as T;
  } catch {
    return undefined;
  }
}

function upsertTrace(db: Database, record: TraceRecord): void {
  db.query(
    `INSERT INTO inspector_traces (
      id, timestamp, client, model, upstream, protocol, method, path, status, status_text, egress,
      streaming, request_headers, request_body, response_headers, response_content_type, response_body,
      media, bytes, latency_ms, ttfb_ms, prompt, reason, tools, media_path, truncated
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      timestamp = excluded.timestamp,
      client = excluded.client,
      model = excluded.model,
      upstream = excluded.upstream,
      protocol = excluded.protocol,
      method = excluded.method,
      path = excluded.path,
      status = excluded.status,
      status_text = excluded.status_text,
      egress = excluded.egress,
      streaming = excluded.streaming,
      request_headers = excluded.request_headers,
      request_body = excluded.request_body,
      response_headers = excluded.response_headers,
      response_content_type = excluded.response_content_type,
      response_body = excluded.response_body,
      media = excluded.media,
      bytes = excluded.bytes,
      latency_ms = excluded.latency_ms,
      ttfb_ms = excluded.ttfb_ms,
      prompt = excluded.prompt,
      reason = excluded.reason,
      tools = excluded.tools,
      media_path = excluded.media_path,
      truncated = excluded.truncated`,
  ).run(
    record.id,
    record.timestamp,
    record.client,
    record.model,
    record.upstream,
    record.protocol ?? null,
    record.method,
    record.path,
    record.status,
    record.status_text ?? null,
    record.egress ?? null,
    record.streaming ? 1 : 0,
    jsonText(record.request_headers),
    record.request_body ?? null,
    jsonText(record.response_headers),
    record.response_content_type ?? null,
    record.response_body ?? null,
    jsonText(record.media),
    record.bytes ?? null,
    record.latency_ms,
    record.ttfb_ms ?? null,
    record.prompt ?? null,
    record.reason ?? null,
    jsonText(record.tools),
    record.media?.length ? record.id : null,
    record.truncated ? 1 : null,
  );
}

function rowToTrace(row: Record<string, unknown>): TraceRecord {
  const trace: TraceRecord = {
    id: String(row.id),
    timestamp: String(row.timestamp),
    client: String(row.client ?? ''),
    model: String(row.model ?? ''),
    upstream: String(row.upstream ?? ''),
    method: String(row.method ?? ''),
    path: String(row.path ?? ''),
    status: Number(row.status ?? 0),
    latency_ms: Number(row.latency_ms ?? 0),
  };
  if (row.protocol) trace.protocol = String(row.protocol);
  if (row.status_text) trace.status_text = String(row.status_text);
  if (row.egress) trace.egress = String(row.egress);
  if (row.streaming) trace.streaming = true;
  const requestHeaders = parseJson<Record<string, string>>(row.request_headers as string | null);
  if (requestHeaders) trace.request_headers = requestHeaders;
  if (row.request_body) trace.request_body = String(row.request_body);
  const responseHeaders = parseJson<Record<string, string>>(row.response_headers as string | null);
  if (responseHeaders) trace.response_headers = responseHeaders;
  if (row.response_content_type) trace.response_content_type = String(row.response_content_type);
  if (row.response_body) trace.response_body = String(row.response_body);
  const media = parseJson<TraceMedia[]>(row.media as string | null);
  if (media) trace.media = media;
  if (row.bytes != null) trace.bytes = Number(row.bytes);
  if (row.ttfb_ms != null) trace.ttfb_ms = Number(row.ttfb_ms);
  if (row.prompt) trace.prompt = String(row.prompt);
  if (row.reason) trace.reason = String(row.reason);
  const tools = parseJson<{ total: number; client: number }>(row.tools as string | null);
  if (tools) trace.tools = tools;
  if (row.truncated) trace.truncated = true;
  return trace;
}

function inspectorImported(db: Database): boolean {
  const row = db.query('SELECT value FROM meta WHERE key = ?').get(INSPECTOR_IMPORT) as { value: string } | null;
  return row?.value === '1';
}

function importInspectorJsonl(runtime: RuntimeAdapters, paths: PathSet, db: Database): void {
  db.exec('BEGIN IMMEDIATE');
  try {
    if (inspectorImported(db)) {
      db.exec('COMMIT');
      return;
    }
    const file = traceFile(runtime, paths);
    if (runtime.fs.statKind(file) === 'file') {
      for (const line of runtime.fs.readText(file).split('\n')) {
        if (!line.trim()) continue;
        try {
          const record = JSON.parse(line) as TraceRecord;
          if (!record.id) continue;
          upsertTrace(db, { ...record, timestamp: record.timestamp || '' });
        } catch {
          /* skip a broken line */
        }
      }
    }
    db.query('INSERT INTO meta (key, value) VALUES (?, ?)').run(INSPECTOR_IMPORT, '1');
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function dropTraceRow(runtime: RuntimeAdapters, paths: PathSet, db: Database, id: string): void {
  db.query('DELETE FROM inspector_traces WHERE id = ?').run(id);
  const dir = mediaDir(runtime, id, paths);
  if (runtime.fs.statKind(dir) === 'directory') runtime.fs.removeDir(dir);
}

/** Keep the newest configured trace-cap rows and drop media for anything older than retention. */
function trimInspectorRows(runtime: RuntimeAdapters, paths: PathSet, db: Database): void {
  const rows = db.query('SELECT id, timestamp FROM inspector_traces ORDER BY timestamp ASC, id ASC').all() as {
    id: string;
    timestamp: string;
  }[];
  const cap = traceCap(runtime, paths);
  const overflow = cap === null ? [] : rows.slice(0, Math.max(rows.length - cap, 0));
  for (const row of overflow) dropTraceRow(runtime, paths, db, row.id);
  const maxAge = inspectorAgeMs(runtime);
  if (maxAge === null) return;
  const cutoff = runtime.system.now() - maxAge;
  for (const row of rows.slice(overflow.length)) {
    const ts = Date.parse(row.timestamp);
    if (Number.isFinite(ts) && ts < cutoff) dropTraceRow(runtime, paths, db, row.id);
  }
}

function readTraceRows(runtime: RuntimeAdapters, paths: PathSet, limit: number): TraceRecord[] {
  return withStateDb(runtime, paths, (db) => {
    importInspectorJsonl(runtime, paths, db);
    const rows = db
      .query('SELECT * FROM inspector_traces ORDER BY timestamp DESC, id DESC LIMIT ?')
      .all(limit) as Record<string, unknown>[];
    return rows.reverse().map(rowToTrace);
  });
}

/** Delete every inspector row. Media folders are removed by the caller. */
export function clearInspectorRows(runtime: RuntimeAdapters, paths?: PathSet): number {
  const home = homePaths(runtime, paths);
  return withStateDb(runtime, home, (db) => {
    importInspectorJsonl(runtime, home, db);
    return db.query('DELETE FROM inspector_traces').run().changes;
  });
}

export function recordTrace(runtime: RuntimeAdapters, record: TraceRecord): void {
  const paths = homePaths(runtime);
  try {
    const stored: TraceRecord = {
      ...record,
      request_body: redactPreview(record.request_body),
      response_body: redactPreview(record.response_body),
    };
    withStateDb(runtime, paths, (db) => {
      importInspectorJsonl(runtime, paths, db);
      upsertTrace(db, stored);
      trimInspectorRows(runtime, paths, db);
    });
  } catch {
    /* inspector must never break the data plane */
  }
}

function removeTraceMedia(runtime: RuntimeAdapters, line: string): void {
  try {
    const old = JSON.parse(line) as { id?: string };
    if (!old.id) return;
    const dir = mediaDir(runtime, old.id);
    if (runtime.fs.statKind(dir) === 'directory') runtime.fs.removeDir(dir);
  } catch {}
}

function inspectorAgeMs(runtime: RuntimeAdapters): number | null {
  try {
    const preset = resolveRetention(
      loadConfig(configFile(runtime, resolvePathSet(runtime)), runtime).storage?.retention,
    ).inspector;
    return retentionMs(preset);
  } catch {
    return retentionMs(DEFAULT_RETENTION.inspector);
  }
}

/** Drop traces older than the inspector retention window, and their media. */
export function pruneInspectorOlderThan(runtime: RuntimeAdapters, maxAgeMs: number | null, paths?: PathSet): number {
  if (maxAgeMs === null) return 0;
  const home = homePaths(runtime, paths);
  const cutoff = runtime.system.now() - maxAgeMs;
  let removed = 0;
  try {
    removed = withStateDb(runtime, home, (db) => {
      importInspectorJsonl(runtime, home, db);
      const rows = db.query('SELECT id, timestamp FROM inspector_traces').all() as { id: string; timestamp: string }[];
      let count = 0;
      for (const row of rows) {
        const ts = Date.parse(row.timestamp);
        if (!Number.isFinite(ts) || ts >= cutoff) continue;
        dropTraceRow(runtime, home, db, row.id);
        count++;
      }
      return count;
    });
  } catch {
    removed = 0;
  }
  const file = traceFile(runtime, home);
  if (runtime.fs.statKind(file) !== 'file') return removed;
  const lines = runtime.fs.readText(file).split('\n').filter(Boolean);
  const keep: string[] = [];
  let fileRemoved = 0;
  for (const line of lines) {
    try {
      const row = JSON.parse(line) as { timestamp?: string; id?: string };
      const ts = row.timestamp ? Date.parse(row.timestamp) : Number.NaN;
      if (Number.isFinite(ts) && ts < cutoff) {
        fileRemoved++;
        removeTraceMedia(runtime, line);
        continue;
      }
    } catch {}
    keep.push(line);
  }
  if (fileRemoved > 0) runtime.fs.writeText(file, keep.length ? `${keep.join('\n')}\n` : '');
  return removed || fileRemoved;
}

/** Read the newest traces, oldest first. `limit` defaults to the configured trace cap. */
export function readTraces(runtime: RuntimeAdapters, limitArg?: number, paths?: PathSet): TraceRecord[] {
  const limit = limitArg ?? traceCap(runtime, paths) ?? DEFAULT_TRACE_CAP;
  const home = homePaths(runtime, paths);
  try {
    return readTraceRows(runtime, home, limit);
  } catch {
    const file = traceFile(runtime, home);
    try {
      if (runtime.fs.statKind(file) !== 'file') return [];
      const lines = runtime.fs.readText(file).split('\n').filter(Boolean);
      return lines.slice(-limit).map((line) => JSON.parse(line) as TraceRecord);
    } catch {
      return [];
    }
  }
}

/** Resolve a media capture to its absolute path (path-traversal safe). */
export function readMedia(
  runtime: RuntimeAdapters,
  traceId: string,
  name: string,
  paths?: PathSet,
): { bytes: Uint8Array; mime: string } | null {
  if (!/^[A-Za-z0-9._-]+$/.test(traceId) || !/^[A-Za-z0-9._-]+$/.test(name)) return null;
  const file = runtime.path.join(mediaDir(runtime, traceId, paths), name);
  try {
    if (runtime.fs.statKind(file) !== 'file') return null;
    return { bytes: runtime.fs.readBinary(file), mime: 'application/octet-stream' };
  } catch {
    return null;
  }
}

export interface BaseTrace {
  id: string;
  startedAt: number;
  timestamp: string;
  client: string;
  model: string;
  upstream: string;
  protocol?: string;
  method: string;
  path: string;
  egress?: string;
  bytes?: number;
  request_headers?: Record<string, string>;
  request_body?: string;
  prompt?: string;
  streaming?: boolean;
  media?: TraceMedia[];
  reason?: string;
  /** True when an SSE response ended without its terminal event. */
  truncated?: boolean;
  tools?: { total: number; client: number };
}

/**
 * Tee the upstream response: pass everything through to the client while
 * capturing a text preview (json / sse / plain text) or the full media blob.
 * Returns the stream to forward plus a promise that resolves when capture
 * finishes; the caller should then call `recordTrace`.
 */
export function captureUpstreamResponse(
  runtime: RuntimeAdapters,
  base: BaseTrace,
  res: Response,
  status: number,
  ttfbMs: number,
  totalMs: number,
  streamTruncatedFn?: () => boolean,
): { body: ReadableStream<Uint8Array> | null; done: Promise<TraceRecord> } {
  const contentType = (res.headers.get('content-type') ?? 'application/octet-stream').toLowerCase();
  const response_headers = sanitizeHeaders(res.headers);
  const mediaKind = mediaKindOf(contentType);
  const isText = contentType.startsWith('text/') || contentType.includes('json') || contentType.includes('xml');
  const baseRecord: TraceRecord = {
    ...base,
    status,
    status_text: res.statusText || undefined,
    response_headers,
    response_content_type: contentType,
    latency_ms: totalMs,
    ttfb_ms: ttfbMs,
  };
  const finish = (record: TraceRecord): TraceRecord => ({
    ...record,
    latency_ms: Math.max(ttfbMs, runtime.system.now() - base.startedAt),
  });

  if (isText) {
    const collect = captureText(res.body, TEXT_PREVIEW_LIMIT);
    const body = collect.stream;
    const done = collect.done.then((text) =>
      finish({
        ...baseRecord,
        response_body: text || undefined,
        truncated: streamTruncatedFn?.() || base.truncated || undefined,
      }),
    );
    return { body, done };
  }

  if (mediaKind) {
    const collect = captureBinary(res.body, MEDIA_CAPTURE_LIMIT);
    const body = collect.stream;
    const done = collect.done.then(async ({ chunks, truncated }) => {
      const bytes = chunks.reduce((sum, c) => sum + c.length, 0);
      const name = `response.${extensionOf(contentType)}`;
      const media: TraceMedia[] = [];
      if (bytes > 0) {
        try {
          runtime.fs.mkdirp(mediaDir(runtime, base.id));
          const file = runtime.path.join(mediaDir(runtime, base.id), name);
          const merged = new Uint8Array(bytes);
          let offset = 0;
          for (const chunk of chunks) {
            merged.set(chunk, offset);
            offset += chunk.length;
          }
          runtime.fs.writeBinary(file, merged);
          media.push({
            kind: mediaKind,
            direction: 'response',
            name,
            mime: contentType.split(';')[0] ?? contentType,
            bytes,
            truncated: truncated || undefined,
          });
        } catch {
          /* capture must never break the response */
        }
      }
      return finish({
        ...baseRecord,
        media: media.length ? media : undefined,
        truncated: streamTruncatedFn?.() || base.truncated || undefined,
      });
    });
    return { body, done };
  }

  // Unknown binary: forward untouched, headers only.
  return { body: res.body, done: Promise.resolve(finish(baseRecord)) };
}

/** Tee a text stream, keeping the first `limit` bytes. */
function captureText(
  body: ReadableStream<Uint8Array> | null,
  limit: number,
): { stream: ReadableStream<Uint8Array> | null; done: Promise<string> } {
  if (!body) return { stream: null, done: Promise.resolve('') };
  const decoder = new TextDecoder();
  let text = '';
  let captured = 0;
  let settled = false;
  const reader = body.getReader();
  let settle: (value: string) => void = () => {};
  const done = new Promise<string>((resolve) => {
    settle = resolve;
  });
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done: finished, value } = await reader.read();
      if (finished) {
        controller.close();
        if (!settled) {
          settled = true;
          settle(text);
        }
        return;
      }
      if (captured < limit) {
        text += decoder.decode(value, { stream: true });
        captured += value.length;
        if (captured >= limit) text += '\n… (preview truncated)';
      }
      controller.enqueue(value);
    },
    cancel() {
      if (!settled) {
        settled = true;
        settle(text);
      }
      void reader.cancel();
    },
  });
  return { stream, done };
}

/** Tee a binary stream, keeping up to `limit` bytes. */
function captureBinary(
  body: ReadableStream<Uint8Array> | null,
  limit: number,
): { stream: ReadableStream<Uint8Array> | null; done: Promise<{ chunks: Uint8Array[]; truncated: boolean }> } {
  if (!body) return { stream: null, done: Promise.resolve({ chunks: [], truncated: false }) };
  const chunks: Uint8Array[] = [];
  let captured = 0;
  let truncated = false;
  let settled = false;
  const reader = body.getReader();
  let settle: (value: { chunks: Uint8Array[]; truncated: boolean }) => void = () => {};
  const done = new Promise<{ chunks: Uint8Array[]; truncated: boolean }>((resolve) => {
    settle = resolve;
  });
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done: finished, value } = await reader.read();
      if (finished) {
        controller.close();
        if (!settled) {
          settled = true;
          settle({ chunks, truncated });
        }
        return;
      }
      if (captured < limit) {
        chunks.push(value);
        captured += value.length;
      } else {
        truncated = true;
      }
      controller.enqueue(value);
    },
    cancel() {
      if (!settled) {
        settled = true;
        settle({ chunks, truncated });
      }
      void reader.cancel();
    },
  });
  return { stream, done };
}

const DATA_URL = /^data:([^;,]+);base64,(.*)$/s;

interface ContentPart {
  type?: string;
  text?: unknown;
  image_url?: { url?: string } | string;
  input_image?: { image_url?: string } | string;
  file?: { file_data?: string; filename?: string };
  inlineData?: { mimeType?: string; data?: string };
  fileData?: { mimeType?: string; fileUrl?: string };
}

/** Persist request-side media attachments (base64 data URLs) to disk. */
export function captureRequestMedia(
  runtime: RuntimeAdapters,
  traceId: string,
  json: Record<string, unknown> | null,
): TraceMedia[] {
  const media: TraceMedia[] = [];
  if (!json) return media;
  let index = 0;
  const captureParts = (parts: unknown[]) => {
    for (const part of parts as ContentPart[]) {
      if (!part || typeof part !== 'object') continue;
      let dataUrl: string | undefined;
      let mime = 'application/octet-stream';
      if (typeof part.image_url === 'string') dataUrl = part.image_url;
      else if (part.image_url && typeof part.image_url === 'object') dataUrl = part.image_url.url;
      else if (typeof part.input_image === 'string') dataUrl = part.input_image;
      else if (part.input_image && typeof part.input_image === 'object') dataUrl = part.input_image.image_url;
      else if (part.file?.file_data) dataUrl = part.file.file_data;
      else if (part.inlineData && typeof part.inlineData === 'object') {
        const d = part.inlineData as { mimeType?: string; data?: string };
        if (typeof d.data === 'string') dataUrl = `data:${d.mimeType ?? 'image/png'};base64,${d.data}`;
        mime = d.mimeType ?? mime;
      } else if (part.fileData && typeof part.fileData === 'object') {
        const d = part.fileData as { mimeType?: string; fileUrl?: string };
        if (typeof d.fileUrl === 'string' && d.fileUrl.startsWith('data:')) {
          dataUrl = d.fileUrl;
          mime = d.mimeType ?? mime;
        }
      }
      if (!dataUrl?.startsWith('data:')) continue;
      const match = DATA_URL.exec(dataUrl);
      if (!match) continue;
      mime = match[1] ?? mime;
      const kind = mediaKindOf(mime);
      if (!kind) continue;
      try {
        const bytes = Uint8Array.from(atob(match[2] ?? ''), (c) => c.charCodeAt(0));
        const name = `request-${index}.${extensionOf(mime)}`;
        index += 1;
        runtime.fs.mkdirp(mediaDir(runtime, traceId));
        const file = runtime.path.join(mediaDir(runtime, traceId), name);
        runtime.fs.writeBinary(file, bytes);
        media.push({ kind, direction: 'request', name, mime, bytes: bytes.length });
      } catch {
        /* skip malformed attachment */
      }
    }
  };
  if (Array.isArray(json.messages)) {
    for (const raw of json.messages as Array<{ content?: unknown }>) {
      if (Array.isArray(raw?.content)) captureParts(raw.content as unknown[]);
    }
  }
  if (Array.isArray(json.contents)) {
    for (const raw of json.contents as Array<{ parts?: unknown }>) {
      if (Array.isArray(raw?.parts)) captureParts(raw.parts as unknown[]);
    }
  }
  return media;
}
