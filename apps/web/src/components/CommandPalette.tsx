import React, { useEffect, useState } from 'react';
import {
  IconBackup,
  IconClients,
  IconConfig,
  IconContext,
  IconEgress,
  IconExpose,
  IconFailover,
  IconInspector,
  IconLogs,
  IconModels,
  IconNodes,
  IconOverview,
  IconPairing,
  IconPlayground,
  IconPolicies,
  IconProviders,
  IconSessions,
  IconSettings,
  IconTailscale,
  IconUsage,
} from './Icons';

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate: (view: string) => void;
}

const VIEWS = [
  { id: 'overview', label: 'Overview', icon: IconOverview },
  { id: 'inspector', label: 'Inspector', icon: IconInspector },
  { id: 'failover', label: 'Failover', icon: IconFailover },
  { id: 'tokens', label: 'API Tokens', icon: IconClients },
  { id: 'providers', label: 'Providers', icon: IconProviders },
  { id: 'models', label: 'Models Catalog', icon: IconModels },
  { id: 'nodes', label: 'Nodes', icon: IconNodes },
  { id: 'policies', label: 'Policies', icon: IconPolicies },
  { id: 'context', label: 'Context Budget', icon: IconContext },
  { id: 'tunnel', label: 'Cloudflare Tunnel', icon: IconExpose },
  { id: 'tailscale', label: 'Tailscale', icon: IconTailscale },
  { id: 'logs', label: 'Service Logs', icon: IconLogs },
  { id: 'usage', label: 'Usage & Quotas', icon: IconUsage },
  { id: 'sessions', label: 'Sessions', icon: IconSessions },
  { id: 'pairing', label: 'Pairing', icon: IconPairing },
  { id: 'settings', label: 'Settings', icon: IconSettings },
  { id: 'config', label: 'Config', icon: IconConfig },
  { id: 'backup', label: 'Backup & Restore', icon: IconBackup },
  { id: 'playground', label: 'Playground', icon: IconPlayground },
  { id: 'egress', label: 'Egress Endpoints', icon: IconEgress },
];

export function CommandPalette({ isOpen, onClose, onNavigate }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);

  // Open/close is owned by Shell (Ctrl/Cmd+K). Palette only handles nav while open.
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      const matches = VIEWS.filter((v) => v.label.toLowerCase().includes(query.toLowerCase()));
      const count = Math.max(1, matches.length);
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % count);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 + count) % count);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const target = matches[selectedIndex] || matches[0];
        if (target) {
          onNavigate(target.id);
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, onNavigate, query, selectedIndex]);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      // Focus after paint so the input exists (palette mounts when open).
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const filtered = VIEWS.filter((v) => v.label.toLowerCase().includes(query.toLowerCase()));

  return (
    <div
      onClick={onClose}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
      role="presentation"
      className="fixed inset-0 z-50 flex items-start justify-center pt-24 px-4 bg-black/50 backdrop-blur-sm transition-opacity duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose?.();
        }}
        role="presentation"
        className="bg-[var(--surface)] border border-[var(--rule)] rounded-xl max-w-lg w-full shadow-[var(--shadow-dialog)] overflow-hidden scale-100 transition-transform duration-150"
      >
        <div className="p-3 border-b border-[var(--rule)]">
          <input
            ref={inputRef}
            type="text"
            placeholder="Jump to view (Ctrl+K)..."
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            className="palette-search w-full bg-[var(--surface-2)] text-[13px] text-[var(--ink)] placeholder-[var(--muted)] outline-none px-3 py-2 rounded-lg border border-[var(--rule)]"
          />
        </div>
        <div className="max-h-80 overflow-y-auto p-2 space-y-0.5">
          {filtered.length === 0 ? (
            <div className="py-6 text-center text-xs text-[var(--muted)]">No matching views found</div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const isSelected = idx === selectedIndex;
              return (
                <button
                  type="button"
                  key={item.id}
                  onClick={() => {
                    onNavigate(item.id);
                    onClose();
                  }}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-[13px] text-[var(--ink)] transition-colors text-left ${
                    isSelected ? 'bg-[var(--hover-fill)]' : 'hover:bg-[var(--hover-fill)]'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4 text-[var(--muted)]" />
                    <span>{item.label}</span>
                  </div>
                  {isSelected && <span className="text-[10px] text-[var(--muted)]">↵</span>}
                </button>
              );
            })
          )}
        </div>
        <div className="px-4 py-2 border-t border-[var(--rule)] text-[11px] text-[var(--muted)] flex justify-between">
          <span>↑↓ navigate · ↵ select</span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>
  );
}
