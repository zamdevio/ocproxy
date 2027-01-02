import type React from 'react';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { type ToastItem, type ToastType, pushToast } from './toastQueue';

interface ToastContextType {
  showToast: (message: string, type?: ToastType) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

/** Dismiss delay once visible. Paused while the pointer is over a toast. */
export const TOAST_TTL_MS = 5000;
/** Timer used while the pointer or focus holds a toast: effectively paused. */
export const TOAST_HOLD_MS = 5 * 60_000;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [collapsed, setCollapsed] = useState(false);
  // Per-toast remaining time and a running timer; hovered toasts have no timer.
  const timers = useRef(new Map<string, { remaining: number; handle: ReturnType<typeof setTimeout> | null }>());

  const stop = (id: string): void => {
    const handle = timers.current.get(id)?.handle;
    if (handle != null) clearTimeout(handle);
  };

  const schedule = useCallback((id: string, delay: number) => {
    const entry = timers.current.get(id);
    if (!entry) return;
    if (entry.handle) clearTimeout(entry.handle);
    entry.handle = setTimeout(() => {
      timers.current.delete(id);
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, delay);
    entry.remaining = delay;
  }, []);

  const showToast = useCallback(
    (message: string, type: ToastType = 'success') => {
      const id = Math.random().toString(36).substring(2, 9);
      timers.current.set(id, { remaining: TOAST_TTL_MS, handle: null });
      setToasts((prev) => pushToast(prev, { id, message, type }));
      setCollapsed(false);
      schedule(id, TOAST_TTL_MS);
    },
    [schedule],
  );

  // Clean up any timers left when the provider unmounts.
  useEffect(
    () => () => {
      for (const entry of timers.current.values()) {
        if (entry.handle != null) clearTimeout(entry.handle);
      }
    },
    [],
  );

  /**
   * Hover/focus/hold pauses the countdown by rescheduling a long timer;
   * leaving restarts it from the full TTL. (A 0 ms "pause" removed the toast
   * on hover — the opposite of the intent.)
   */
  const hold = (id: string) => schedule(id, TOAST_HOLD_MS);
  const resume = (id: string) => schedule(id, TOAST_TTL_MS);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        aria-live="polite"
        className="fixed z-50 flex flex-col gap-2 pointer-events-none
          bottom-20 right-4 left-4 sm:left-auto sm:bottom-6 sm:right-6
          max-w-sm sm:w-full w-auto"
      >
        {toasts.length > 1 ? (
          <button
            type="button"
            onClick={() => setCollapsed((value) => !value)}
            className="pointer-events-auto self-end text-[11px] px-2 py-1 rounded-md border border-[var(--rule)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)] shadow-sm"
          >
            {collapsed ? `Show ${toasts.length - 1} more` : 'Collapse'}
          </button>
        ) : null}
        {(collapsed ? toasts.slice(-1) : toasts.slice(-3)).map((t) => {
          const borderColor =
            t.type === 'error' ? 'var(--danger)' : t.type === 'success' ? 'var(--live)' : 'var(--accent)';
          return (
            <div
              key={t.id}
              onPointerEnter={() => hold(t.id)}
              onPointerLeave={() => resume(t.id)}
              onPointerDown={() => hold(t.id)}
              onFocus={() => hold(t.id)}
              onBlur={() => resume(t.id)}
              className="pointer-events-auto flex items-center gap-2.5 bg-[var(--surface)] text-[var(--ink)] border border-[var(--rule)] rounded-lg px-3.5 py-2.5 text-[13px] shadow-md"
            >
              <span
                aria-hidden="true"
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: borderColor }}
              />
              <span className="flex-1">{t.message}</span>
              <button
                type="button"
                onClick={() => {
                  stop(t.id);
                  timers.current.delete(t.id);
                  setToasts((prev) => prev.filter((x) => x.id !== t.id));
                }}
                className="ml-2 opacity-70 hover:opacity-100 text-[11px] text-[var(--muted)]"
              >
                Close
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used within ToastProvider');
  return context;
}
