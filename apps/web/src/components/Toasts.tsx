import type React from 'react';
import { createContext, useCallback, useContext, useState } from 'react';

type ToastType = 'success' | 'error' | 'info';

interface Toast {
  id: string;
  message: string;
  type: ToastType;
}

interface ToastContextType {
  showToast: (message: string, type?: ToastType) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const showToast = useCallback((message: string, type: ToastType = 'success') => {
    const id = Math.random().toString(36).substring(2, 9);
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-6 right-6 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none"
      >
        {toasts.map((t) => {
          const borderColor =
            t.type === 'error' ? 'var(--danger)' : t.type === 'success' ? 'var(--live)' : 'var(--accent)';
          return (
            <div
              key={t.id}
              className="pointer-events-auto bg-[var(--surface)] text-[var(--ink)] border border-[var(--rule)] rounded-[6px] px-4 py-3 text-xs font-medium shadow-lg flex items-center justify-between transition-all duration-160 ease-out relative overflow-hidden"
              style={{ borderLeft: `3px solid ${borderColor}` }}
            >
              <span>{t.message}</span>
              <button
                type="button"
                onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
                className="ml-4 opacity-70 hover:opacity-100 text-[10px] font-mono-data uppercase tracking-wider text-[var(--muted)]"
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
