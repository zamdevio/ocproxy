import { decodeRequest, encodeRequest } from './ir';

export interface RequestTranslation<T = Record<string, unknown>> {
  body: T;
  dropped: string[];
}

/**
 * Compatibility wrapper for callers that think in OpenAI terms. Decoding now
 * goes straight into the canonical IR and back out through the OpenAI encoder.
 */
export function anthropicToOpenai(body: Record<string, unknown>, opts?: { stream?: boolean }): RequestTranslation {
  const ir = decodeRequest('anthropic', body, opts);
  const encoded = encodeRequest('openai', ir);
  const dropped = [...ir.dropped];
  for (const item of encoded.dropped) if (!dropped.includes(item)) dropped.push(item);
  return { body: encoded.body, dropped };
}
