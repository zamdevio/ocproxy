import type { OcproxyEvent } from './types';

/** Live event stream and UI notification hooks. */

export function subscribeEvents(handlers: {
  onEvent?: (event: OcproxyEvent) => void;
  onOpen?: () => void;
  onError?: () => void;
}): () => void {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') return () => {};
  try {
    const source = new EventSource('/api/events');
    source.onmessage = (message) => {
      try {
        handlers.onEvent?.(JSON.parse(message.data) as OcproxyEvent);
      } catch {}
    };
    source.onopen = () => handlers.onOpen?.();
    source.onerror = () => handlers.onError?.();
    return () => source.close();
  } catch {
    return () => {};
  }
}

export function notifyNotImplemented(path: string) {
  try {
    window.dispatchEvent(new CustomEvent('ocp:not-implemented', { detail: { path } }));
  } catch {}
}
