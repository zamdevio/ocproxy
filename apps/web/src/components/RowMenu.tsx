import { useEffect, useRef, useState } from 'react';

export function RowMenu({
  label,
  items,
}: {
  label: string;
  items: Array<{ label: string; danger?: boolean; onSelect: () => void }>;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);

  return (
    <div ref={root} className="relative inline-flex">
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="btn-secondary text-[11px] py-1 px-2"
      >
        ···
      </button>
      {open ? (
        <div className="absolute right-0 top-full z-20 mt-1 min-w-32 rounded-md border border-[var(--rule)] bg-[var(--surface)] py-1 shadow-md">
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
              className={`block w-full px-3 py-1.5 text-left text-[11px] hover:bg-[var(--surface-2)] ${
                item.danger ? 'text-[var(--danger)]' : 'text-[var(--ink)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
