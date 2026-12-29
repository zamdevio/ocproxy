import React, { useEffect, useRef, useState } from 'react';
import { api, subscribeEvents } from '../api';
import { ConfirmDialog } from '../components/Dialog';
import { useToast } from '../components/Toasts';
import { usePageRefresh } from '../usePageRefresh';

export function LogsView() {
  const [serviceName, setServiceName] = useState('proxy');
  const [linesCount, setLinesCount] = useState(300);
  const [logs, setLogs] = useState<string[]>([]);
  const [following, setFollowing] = useState(true);
  const [loading, setLoading] = useState(true);
  const [clearOpen, setClearOpen] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const { showToast } = useToast();

  const fetchLogs = async () => {
    try {
      const res = await api.getLogs(serviceName, linesCount);
      setLogs(res.lines || []);
    } catch (err: any) {
      showToast(err.message || 'Failed to fetch logs', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchLogs();
  }, [serviceName, linesCount]);

  usePageRefresh(() => fetchLogs(), 'logs');

  // Live follow over the push channel; fall back to 3s polling only if the
  // stream fails (e.g. proxy/edge buffering).

  useEffect(() => {
    if (!following) return;
    let poll: ReturnType<typeof setInterval> | null = null;
    const closeStream = subscribeEvents({
      onEvent: (event) => {
        if (event.type !== 'log') return;
        const name = (event.name ?? 'proxy').toLowerCase();
        if (name !== serviceName) return;
        setLogs((prev) => [...prev, event.line ?? ''].slice(-1000));
      },
      onOpen: () => {
        if (poll) {
          clearInterval(poll);
          poll = null;
        }
      },
      onError: () => {
        if (!poll) poll = setInterval(fetchLogs, 3000);
      },
    });
    return () => {
      if (poll) clearInterval(poll);
      closeStream();
    };
  }, [following, serviceName, linesCount]);

  useEffect(() => {
    if (following) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs, following]);

  return (
    <div className="space-y-4 flex flex-col h-[calc(100vh-120px)]">
      <div className="flex justify-between items-center shrink-0 pb-4 border-b border-[var(--rule)]">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Service Logs</h1>
          <p className="text-xs text-[var(--muted)] mt-0.5">Real-time daemon streams and diagnostics.</p>
        </div>

        <div className="flex items-center gap-3">
          <select
            value={serviceName}
            onChange={(e) => setServiceName(e.target.value)}
            className="font-mono-data text-xs cursor-pointer"
          >
            <option value="proxy">proxy</option>
            <option value="cloudflared">cloudflared</option>
          </select>

          <select
            value={linesCount}
            onChange={(e) => setLinesCount(Number(e.target.value))}
            className="font-mono-data text-xs cursor-pointer"
          >
            <option value={100}>100 lines</option>
            <option value={300}>300 lines</option>
            <option value={1000}>1000 lines</option>
          </select>

          <button
            type="button"
            disabled={logs.length === 0}
            onClick={() => setClearOpen(true)}
            className="btn-secondary text-xs"
          >
            Clear log
          </button>

          <button
            type="button"
            onClick={() => setFollowing(!following)}
            className={`btn-secondary text-xs flex items-center gap-2 ${
              following ? 'border-[var(--live)] text-[var(--live)]' : ''
            }`}
          >
            {following && <span className="w-2 h-2 rounded-full bg-[var(--live)] animate-pulse" />}
            {following ? 'Following (Live)' : 'Follow Paused'}
          </button>
        </div>
      </div>

      <ConfirmDialog
        isOpen={clearOpen}
        onClose={() => setClearOpen(false)}
        onConfirm={() => {
          void api
            .clearLogs(serviceName)
            .then(() => {
              setClearOpen(false);
              setLogs([]);
              showToast(`${serviceName} log cleared`, 'success');
            })
            .catch((err: any) => showToast(err.message || 'Could not clear log', 'error'));
        }}
        title="Clear service log"
        message={`Delete the ${serviceName} log file? New entries will start fresh.`}
        confirmText="Clear"
        isDanger
      />

      {/* Monospace log viewer: one scroll container, wrapped lines (no
          horizontal scrollbar), sticky gutter so numbers stay aligned. */}
      <div className="flex-1 min-h-0 bg-[var(--surface)] border border-[var(--rule)] rounded-md font-mono-data text-[12px] overflow-y-auto select-text">
        {loading && logs.length === 0 ? (
          <div className="p-4 text-[var(--muted)]">Connecting to log stream...</div>
        ) : logs.length === 0 ? (
          <div className="p-4 text-[var(--muted)]">No log entries found for {serviceName}.</div>
        ) : (
          <div className="w-full">
            {logs.map((line, idx) => (
              // Log lines are append-only; positional keys keep the gutter aligned.
              // biome-ignore lint/suspicious/noArrayIndexKey: positional key is intentional here
              <div key={idx} className="flex items-start hover:bg-[var(--surface-2)]/60">
                <span className="sticky left-0 z-10 shrink-0 w-12 pr-3 pl-3 py-0.5 text-right select-none bg-[var(--surface-2)] border-r border-[var(--rule)] text-[var(--muted)]">
                  {idx + 1}
                </span>
                <span className="flex-1 min-w-0 py-0.5 px-4 whitespace-pre-wrap break-all text-[var(--ink)]">
                  {line}
                </span>
              </div>
            ))}
            <div ref={bottomRef} />
          </div>
        )}
      </div>
    </div>
  );
}
