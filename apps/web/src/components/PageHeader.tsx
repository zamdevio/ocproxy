import type { ReactNode } from 'react';

export function PageHeader({
  title,
  description,
  actions,
  meta,
}: {
  title: string;
  description: ReactNode;
  actions?: ReactNode;
  meta?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div className="min-w-0">
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="page-title">{title}</h1>
          {meta}
        </div>
        <p className="page-desc">{description}</p>
      </div>
      {actions ? <div className="page-header-actions">{actions}</div> : null}
    </header>
  );
}
