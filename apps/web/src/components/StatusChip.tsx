import type { ReactNode } from 'react';

export function StatusChip({
  tone = 'muted',
  children,
}: {
  tone?: 'live' | 'muted' | 'warn' | 'danger' | 'accent';
  children: ReactNode;
}) {
  return <span className={`chip chip-${tone}`}>{children}</span>;
}
