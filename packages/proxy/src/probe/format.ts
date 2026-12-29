import type { FormatType, UpstreamConfig } from '@ocproxy/core';
import { decode } from '../translate';
import { getUpstreamAdapter } from '../upstreams';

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

/** Minimal 1-token completion sent to prove one declared format on an upstream. */
export function formatProbeRequest(cfg: UpstreamConfig, format: FormatType, model: string): FormatProbeRequest {
  const adapter = getUpstreamAdapter(cfg.type);
  const ctx = {
    cfg,
    config: { upstreams: {}, clients: {}, rules: [] } as never,
    protocol: format,
    incomingPath: '',
    now: Date.now(),
  };
  const rawBase = (cfg.base_url ?? adapter.defaultBaseUrl ?? '').replace(/\/+$/, '');
  const root = rawBase.replace(/\/(v1|v1beta|openai\/v1|anthropic\/v1|gemini\/v1beta)$/, '');
  const key = cfg.api_key;
  const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json' };

  if (format === 'openai') {
    const base = rawBase.endsWith('/v1/chat/completions')
      ? rawBase
      : `${rawBase.endsWith('/v1') ? rawBase : `${rawBase}/v1`}/chat/completions`;
    if (key) headers.authorization = key.startsWith('Bearer ') ? key : `Bearer ${key}`;
    if (cfg.requires_session && cfg.session) headers['x-opencode-session'] = cfg.session;
    return {
      url: base,
      headers,
      body: { model, messages: [{ role: 'user', content: 'ping' }], max_completion_tokens: 1, stream: false },
    };
  }
  if (format === 'anthropic') {
    const base = rawBase.endsWith('/v1/messages')
      ? rawBase
      : `${rawBase.endsWith('/v1') ? rawBase : `${rawBase}/v1`}/messages`;
    if (key) headers['x-api-key'] = key;
    headers['anthropic-version'] = '2023-06-01';
    return {
      url: base,
      headers,
      body: { model, max_tokens: 1, messages: [{ role: 'user', content: 'ping' }], stream: false },
    };
  }
  if (key) headers['x-goog-api-key'] = key;
  return {
    url: `${root}/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    headers,
    body: { contents: [{ role: 'user', parts: [{ text: 'ping' }] }], generationConfig: { maxOutputTokens: 1 } },
  };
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
  const hasOutput = events.some((e) => (e.type === 'text' || e.type === 'reasoning') && e.delta.trim().length > 0);
  if (!hasOutput) return { ok: false, status, error: 'empty completion in probe response' };
  if (!events.some((e) => e.type === 'finish'))
    return { ok: false, status, error: 'no finish event in probe response' };
  return { ok: true, status };
}
