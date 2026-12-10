import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

interface Toast {
  id: number;
  text: string;
  tone: 'ok' | 'error';
}

interface ShellApi {
  toast: (text: string, tone?: 'ok' | 'error') => void;
  confirm: (message: string) => Promise<boolean>;
  openPalette: () => void;
}

const ShellContext = createContext<ShellApi | null>(null);

export function useShell(): ShellApi {
  const api = useContext(ShellContext);
  if (!api) throw new Error('useShell must be used inside <Shell>');
  return api;
}

let nextId = 1;

export function Shell({ children, onNavigate }: { children: ReactNode; onNavigate?: (target: string) => void }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [dialog, setDialog] = useState<{ message: string; resolve: (value: boolean) => void } | null>(null);
  const [palette, setPalette] = useState(false);
  const [query, setQuery] = useState('');

  const toast = useCallback((text: string, tone: 'ok' | 'error' = 'ok') => {
    const id = nextId++;
    setToasts((list) => [...list, { id, text, tone }]);
    setTimeout(() => setToasts((list) => list.filter((item) => item.id !== id)), 3500);
  }, []);

  const confirm = useCallback(
    (message: string) => new Promise<boolean>((resolve) => setDialog({ message, resolve })),
    [],
  );
  const openPalette = useCallback(() => setPalette(true), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPalette((value) => !value);
      }
      if (event.key === 'Escape') setPalette(false);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  const api = useMemo(() => ({ toast, confirm, openPalette }), [toast, confirm, openPalette]);
  const targets = [
    'overview',
    'clients',
    'upstreams',
    'config',
    'nodes',
    'egress',
    'models',
    'logs',
    'usage',
    'context',
    'playground',
    'policies',
    'expose',
    'settings',
  ];
  const filtered = targets.filter((target) => target.includes(query.toLowerCase()));

  const closeDialog = (value: boolean) => {
    dialog?.resolve(value);
    setDialog(null);
  };

  return (
    <ShellContext.Provider value={api}>
      {children}

      <div className="toasts" aria-live="polite">
        {toasts.map((item) => (
          <div key={item.id} className={`toast ${item.tone}`}>
            {item.text}
          </div>
        ))}
      </div>

      {dialog && (
        <div
          className="overlay"
          role="presentation"
          onClick={() => closeDialog(false)}
          onKeyDown={(event) => event.key === 'Escape' && closeDialog(false)}
        >
          <dialog
            open
            className="dialog"
            aria-label="confirm"
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
          >
            <p>{dialog.message}</p>
            <div className="row">
              <button type="button" onClick={() => closeDialog(false)}>
                cancel
              </button>
              <button type="button" className="danger" onClick={() => closeDialog(true)}>
                confirm
              </button>
            </div>
          </dialog>
        </div>
      )}

      {palette && (
        <div
          className="overlay"
          role="presentation"
          onClick={() => setPalette(false)}
          onKeyDown={(event) => event.key === 'Escape' && setPalette(false)}
        >
          <dialog
            open
            className="dialog palette"
            aria-label="command palette"
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
          >
            <input
              aria-label="command"
              placeholder="jump to…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {filtered.map((target) => (
              <button
                key={target}
                type="button"
                className="ghost"
                onClick={() => {
                  onNavigate?.(target);
                  setPalette(false);
                  setQuery('');
                }}
              >
                {target}
              </button>
            ))}
          </dialog>
        </div>
      )}
    </ShellContext.Provider>
  );
}
