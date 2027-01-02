import React, { useEffect, useRef, useState } from 'react';
import { api, subscribeEvents } from '../api';
import { ConfirmDialog } from '../components/Dialog';
import { PageHeader } from '../components/PageHeader';
import { QueryError } from '../components/QueryError';
import { useToast } from '../components/Toasts';
import { usePageQuery } from '../usePageQuery';

export function LogsView() {
  const [serviceName, setServiceName] = useState('proxy');
  const [linesCount, setLinesCount] = useState(300);
  const [liveLogs, setLiveLogs] = useState<string[]>([]);
  const [following, setFollowing] = useState(true);
  const [clearOpen, setClearOpen] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const { showToast } = useToast();

  const { data, isLoading, error, invalidate, refetch } = usePageQuery('logs', () =>
    api.getLogs(serviceName, linesCount),
  );
  const fetched = data?.lines ?? [];
  const logs: string[] =
    liveLogs.length > 0 ? [...fetched, ...liveLogs.filter((line) => !fetched.includes(line))] : fetched;
  const loading = isLoading && !data;

  // Refetch when the log selector changes. Cache still serves the last batch
  // on revisit until it goes stale.
  useEffect(() => {
    setLiveLogs([]);
    invalidate();
  }, [serviceName, linesCount, invalidate]);

  const fetchLogs = async () => {
    try {
      const res = await api.getLogs(serviceName, linesCount);
      setLiveLogs([]);
      invalidate();
      return res;
    } catch (err: any) {
      showToast(err.message || 'Failed to fetch logs', 'error');
    }
  };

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
        setLiveLogs((prev) => [...prev, event.line ?? ''].slice(-1000));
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
      <PageHeader
        title="Service Logs"
        description="Real-time daemon streams and diagnostics."
        actions={
          <>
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
          </>
        }
      />

      <ConfirmDialog
        isOpen={clearOpen}
        onClose={() => setClearOpen(false)}
        onConfirm={() => {
          void api
            .clearLogs(serviceName)
            .then(() => {
              setClearOpen(false);
              setLiveLogs([]);
              invalidate();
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
        {error && !data ? (
          <div className="p-4">
            <QueryError error={error} onRetry={() => void refetch()} label="Could not load service logs" />
          </div>
        ) : loading && logs.length === 0 ? (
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
