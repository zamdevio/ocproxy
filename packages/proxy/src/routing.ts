/**
 * Chat-endpoint detection for the translation gate.
 *
 * Translation decodes the chat IR (messages / contents / inlineData) — feeding
 * it an embeddings payload or an image-generation multipart corrupts the
 * request. Only the chat endpoints below are eligible; every other path
 * (`/v1/images/*`, `/v1/audio/*`, `/v1/videos/*`, `/v1/embeddings`, `/v1/files`,
 * `/v1/batch`, ...) passes through with the raw body untouched.
 */

/** Paths (suffix match on the routed remainder) that carry chat traffic. */
const CHAT_SUFFIXES: ReadonlyArray<string> = [
  // OpenAI
  '/chat/completions',
  // Anthropic
  '/v1/messages',
  // Gemini actions
  ':generateContent',
  ':streamGenerateContent',
  ':countTokens',
];

/**
 * Whether `pathname` (the part after the protocol prefix removed by
 * `routeProtocol`) is a chat endpoint eligible for format selection.
 * Gemini action suffixes may carry a query string — callers pass pathname only.
 */
export function isChatEndpoint(pathname: string): boolean {
  const bare = pathname.split('?')[0] ?? pathname;
  return CHAT_SUFFIXES.some((suffix) => {
    if (suffix.startsWith(':')) return bare.includes(suffix);
    return bare.endsWith(suffix);
  });
}

/** True when the path is a known non-chat passthrough (embeddings, media, files, batch). */
export function isPassthroughEndpoint(pathname: string): boolean {
  const bare = pathname.split('?')[0] ?? pathname;
  const prefixes = ['/embeddings', '/images/', '/audio/', '/videos/', '/files', '/batch', '/rerank'];
  return prefixes.some((prefix) => bare === prefix || bare.includes(prefix));
}
