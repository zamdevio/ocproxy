import { type Config, ConfigSchema, type FormatType, type UpstreamConfig } from '@ocproxy/core';
import { decode } from '../translate';
import { getUpstreamAdapter } from '../upstreams';
import { FORMAT_PATHS } from '../upstreams/types';

export interface FormatProbeRequest {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

export interface FormatProbeResult {
  ok: boolean;
  status: number | null;
  error?: string;
}

const PROBE_TOKENS = 16;

function headerRecord(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  headers.forEach((value, key) => {
    out[key] = value;
  });
  return out;
}

const EMPTY_CONFIG = ConfigSchema.parse({});

/** Minimal completion sent through the same adapter URL and auth as live traffic. */
export function formatProbeRequest(
  cfg: UpstreamConfig,
  format: FormatType,
  model: string,
  config: Config = EMPTY_CONFIG,
): FormatProbeRequest {
  const adapter = getUpstreamAdapter(cfg.type ?? 'openai-compatible', format);
  const perFormat = cfg.formats?.find((entry) => entry.type === format)?.base_url;
  const root = (perFormat ?? cfg.base_url ?? adapter.defaultBaseUrl ?? '').replace(/\/+$/, '');
  if (!root) throw new Error('provider has no base URL');
  const hasVersion = /\/(v\d+(?:beta)?)$/.test(root);
  const url = `${root}${FORMAT_PATHS[format](model, hasVersion, false)}`;
  const headers = new Headers({ 'content-type': 'application/json', accept: 'application/json' });
  adapter.applyAuth(
    {
      cfg,
      config,
      protocol: format,
      incomingPath: FORMAT_PATHS[format](model, hasVersion, false),
      now: Date.now(),
    },
    headers,
  );
  for (const [key, value] of Object.entries(cfg.headers ?? {})) headers.set(key, value);

  if (format === 'openai') {
    return {
      url,
      headers: headerRecord(headers),
      body: {
        model,
        messages: [{ role: 'user', content: 'ping' }],
        max_completion_tokens: PROBE_TOKENS,
        stream: false,
      },
    };
  }
  if (format === 'anthropic') {
    return {
      url,
      headers: headerRecord(headers),
      body: {
        model,
        max_tokens: PROBE_TOKENS,
        messages: [{ role: 'user', content: 'ping' }],
        stream: false,
      },
    };
  }
  return {
    url,
    headers: headerRecord(headers),
    body: {
      contents: [{ role: 'user', parts: [{ text: 'ping' }] }],
      generationConfig: { maxOutputTokens: PROBE_TOKENS },
    },
  };
}

function recognizedCompletion(format: FormatType, body: string, contentType: string): boolean {
  if (contentType.includes('event-stream') || body.includes('data:')) {
    if (format === 'openai') return body.includes('"choices"') || body.includes('chat.completion');
    if (format === 'anthropic') return body.includes('message_start') || body.includes('"content"');
    return body.includes('"candidates"');
  }
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
    if (format === 'openai') return Array.isArray(parsed.choices);
    if (format === 'anthropic') {
      return parsed.type === 'message' || Array.isArray(parsed.content) || typeof parsed.stop_reason === 'string';
    }
    return Array.isArray(parsed.candidates);
  } catch {
    return false;
  }
}

/** Validate a probe response through the canonical StreamEvent decoder. */
export function formatProbeVerdict(
  format: FormatType,
  status: number,
  body: string,
  contentType: string,
): FormatProbeResult {
  if (status < 200 || status >= 300) {
    return { ok: false, status, error: `HTTP ${status}` };
  }
  const events = decode(format, body, contentType);
  const err = events.find((e) => e.type === 'error');
  if (err) {
    return { ok: false, status, error: err.message };
  }
  const hasOutput = events.some(
    (e) => ((e.type === 'text' || e.type === 'reasoning') && e.delta.trim().length > 0) || e.type === 'tool_start',
  );
  const finished = events.some((e) => e.type === 'finish');
  if (hasOutput) return { ok: true, status };
  if (finished && recognizedCompletion(format, body, contentType)) return { ok: true, status };
  return { ok: false, status, error: 'empty completion in probe response' };
}
