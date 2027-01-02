export type ContextStrategy = 'passthrough' | 'drop-tool-results' | 'trim-oldest' | 'truncate-middle';

export interface ContextOptions {
  strategy: ContextStrategy;
  budgetTokens?: number;
  keepTurns?: number;
  keepTail?: number;
}

export interface ContextResult {
  messages: unknown[];
  before: number;
  after: number;
  strategy: ContextStrategy;
  trimmed: number;
}

function flatten(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(flatten).join(' ');
  if (value && typeof value === 'object') {
    return Object.values(value as Record<string, unknown>)
      .map(flatten)
      .join(' ');
  }
  return '';
}

/** Cheap heuristic: ~4 characters per token plus per-message overhead. */
export function estimateTokens(messages: unknown[]): number {
  return Math.ceil(flatten(messages).length / 4) + messages.length * 4;
}

function roleOf(message: unknown): string | undefined {
  if (!message || typeof message !== 'object') return undefined;
  return (message as { role?: string }).role;
}

function isPinned(message: unknown): boolean {
  const role = roleOf(message);
  return role === 'system' || role === 'developer';
}

function messageText(message: unknown): string {
  if (!message || typeof message !== 'object') return '';
  const record = message as { content?: unknown; parts?: unknown };
  if (typeof record.content === 'string') return record.content;
  if (Array.isArray(record.parts)) {
    return record.parts
      .map((part) => (part && typeof part === 'object' ? String((part as { text?: unknown }).text ?? '') : ''))
      .join('');
  }
  return '';
}

export function applyContext(messages: unknown[], options: ContextOptions): ContextResult {
  const before = estimateTokens(messages);
  const budget = options.budgetTokens;
  if (!budget || options.strategy === 'passthrough' || before <= budget) {
    return { messages, before, after: before, strategy: options.strategy, trimmed: 0 };
  }

  let out = [...messages];
  const keepTail = options.keepTail ?? 8;
  const keepTurns = options.keepTurns ?? 3;
  let contentTrimmed = false;
  const size = () => estimateTokens(out);

  const dropOldest = (predicate: (message: unknown) => boolean, minIndex: number) => {
    for (let i = 0; i < out.length - keepTail && size() > budget; i++) {
      if (i < minIndex) continue;
      if (!predicate(out[i])) continue;
      out.splice(i, 1);
      i--;
    }
  };

  if (options.strategy === 'drop-tool-results') {
    dropOldest((message) => roleOf(message) === 'tool', 0);
  } else if (options.strategy === 'trim-oldest') {
    dropOldest((message) => !isPinned(message), 0);
  } else if (options.strategy === 'truncate-middle') {
    const pinned = out.filter(isPinned);
    const rest = out.filter((message) => !isPinned(message));
    const tailCount = Math.max(keepTail, keepTurns);
    const tailStart = Math.max(0, rest.length - tailCount);
    const head = rest.slice(0, Math.min(1, tailStart));
    const tail = rest.slice(tailStart);
    out = [...pinned, ...head, ...tail];
    while (size() > budget && tail.length > 1) {
      tail.shift();
      out = [...pinned, ...head, ...tail];
    }
  }

  let guard = 0;
  while (size() > budget && guard++ < 20) {
    // Last resort: shrink the largest unprotected text message.
    let bestIndex = -1;
    let bestLength = 0;
    out.forEach((message, index) => {
      if (isPinned(message)) return;
      const content = messageText(message);
      if (content.length > bestLength) {
        bestLength = content.length;
        bestIndex = index;
      }
    });
    if (bestIndex < 0) break;
    const excess = size() - budget;
    const keep = Math.max(0, bestLength - excess * 4 - 20);
    if (keep >= bestLength) break;
    const content = messageText(out[bestIndex]);
    const truncated = `${content.slice(0, keep)}\n…[truncated]`;
    const current = out[bestIndex] as { content?: unknown; parts?: unknown };
    out[bestIndex] = Array.isArray(current.parts)
      ? { ...current, parts: [{ text: truncated }] }
      : { ...current, content: truncated };
    contentTrimmed = true;
  }

  return {
    messages: out,
    before,
    after: size(),
    strategy: options.strategy,
    trimmed: messages.length - out.length + (contentTrimmed ? 1 : 0),
  };
}
