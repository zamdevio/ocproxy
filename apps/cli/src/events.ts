import type { PathSet, RuntimeAdapters } from '@ocproxy/core';
import { serviceLogFile } from '@ocproxy/core';
import { type TraceRecord, readTraces } from '@ocproxy/proxy';

/**
 * Live event hub for the dashboard: one SSE channel (`GET /api/events`) that
 * pushes log lines, inspector traces and service health. Subscribers are
 * callbacks; a poller tails the service log files and the trace JSONL so
 * every surface (CLI, SSE, web) reads the same state with no extra channels.
 */

export type OcproxyEvent =
  | { type: 'log'; name: string; line: string }
  | { type: 'request'; trace: TraceRecord }
  | { type: 'health'; service: string; running: boolean };

type Listener = (event: OcproxyEvent) => void;

const SERVICES = ['proxy', 'cloudflared'] as const;

export class EventHub {
  private listeners = new Set<Listener>();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private runtime: RuntimeAdapters,
    private paths: PathSet,
  ) {}

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    this.ensureTailer();
    return () => {
      this.listeners.delete(listener);
    };
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private emit(event: OcproxyEvent): void {
    for (const listener of this.listeners) listener(event);
  }

  /** Tail files once per tick and fan out anything new. */
  private ensureTailer(): void {
    if (this.timer) return;
    const offsets = new Map<string, number>();

    const fileOffsets = (): string[] => [
      ...SERVICES.map((name) => serviceLogFile(this.runtime, this.paths, name)),
      this.runtime.path.join(this.paths.data, 'inspector.jsonl'),
    ];

    this.timer = setInterval(() => {
      try {
        for (const file of fileOffsets()) {
          let text = '';
          try {
            if (this.runtime.fs.statKind(file) === 'file') text = this.runtime.fs.readText(file);
          } catch {
            continue;
          }
          const previous = offsets.get(file);
          offsets.set(file, text.length);
          if (previous === undefined || text.length <= previous) continue; // rotated/truncated: wait a tick

          if (file.endsWith('inspector.jsonl')) {
            const fresh = text.slice(previous).split('\n').filter(Boolean);
            for (const line of fresh) {
              try {
                this.emit({ type: 'request', trace: JSON.parse(line) as TraceRecord });
              } catch {}
            }
          } else {
            const name = SERVICES.find((service) => file.endsWith(`${service}.log`)) ?? 'proxy';
            for (const line of text.slice(previous).split('\n')) {
              if (line.trim()) this.emit({ type: 'log', name, line });
            }
          }
        }
      } catch {
        /* the tailer must never throw */
      }
    }, 1000);
    if (typeof this.timer === 'object' && 'unref' in (this.timer as object))
      (this.timer as { unref(): void }).unref?.();
  }
}

/** Initial snapshot for a fresh subscriber: recent log lines + traces. */
export function snapshotEvents(
  runtime: RuntimeAdapters,
  paths: PathSet,
): { logs: Array<{ name: string; line: string }>; traces: TraceRecord[] } {
  const logs: Array<{ name: string; line: string }> = [];
  for (const name of SERVICES) {
    try {
      const file = serviceLogFile(runtime, paths, name);
      if (runtime.fs.statKind(file) === 'file') {
        for (const line of runtime.fs.readText(file).split('\n').slice(-50)) {
          if (line.trim()) logs.push({ name, line });
        }
      }
    } catch {}
  }
  return { logs, traces: readTraces(runtime, 50, paths).reverse() };
}

/** Build the SSE response body for `/api/events` (session already checked). */
export function sseStream(hub: EventHub, runtime: RuntimeAdapters, paths: PathSet): Response {
  const encoder = new TextEncoder();
  const snapshot = snapshotEvents(runtime, paths);
  let unsubscribe: (() => void) | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: unknown): void => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          /* stream closed */
        }
      };
      for (const entry of snapshot.logs) send({ type: 'log', name: entry.name, line: entry.line });
      for (const trace of snapshot.traces) send({ type: 'request', trace });
      unsubscribe = hub.subscribe(send);
      heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': ping\n\n'));
        } catch {}
      }, 20_000);
      if (typeof heartbeat === 'object' && 'unref' in (heartbeat as object)) (heartbeat as { unref(): void }).unref?.();
    },
    cancel() {
      unsubscribe?.();
      if (heartbeat) clearInterval(heartbeat);
    },
  });

  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
    },
  });
}
