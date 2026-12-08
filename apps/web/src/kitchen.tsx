import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Variant = 'default' | 'primary' | 'ghost' | 'danger';

export function Button({
  variant = 'default',
  loading,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean }) {
  return (
    <button className={variant === 'default' ? undefined : variant} disabled={loading || rest.disabled} {...rest}>
      {loading ? '…' : children}
    </button>
  );
}

export function Badge({
  tone = 'neutral',
  children,
}: { tone?: 'neutral' | 'ok' | 'warn' | 'danger'; children: ReactNode }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

export function Card({ title, actions, children }: { title?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="card">
      {(title || actions) && (
        <div className="card-title">
          <span>{title}</span>
          <span className="spacer" />
          {actions}
        </div>
      )}
      {children}
    </div>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {hint && <p className="muted">{hint}</p>}
    </div>
  );
}

export function Skeleton({ width = '100%', height = 14 }: { width?: string | number; height?: number }) {
  return <span className="skeleton" style={{ width, height }} />;
}

export function DataTable({ head, rows }: { head: string[]; rows: Array<Record<string, ReactNode>> }) {
  const first = head[0] ?? '';
  return (
    <table>
      <thead>
        <tr>
          {head.map((cell) => (
            <th key={cell}>{cell}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={String(row[first])}>
            {head.map((cell) => (
              <td key={cell}>{row[cell]}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function KitchenSink() {
  return (
    <div className="app">
      <h2>Kitchen sink</h2>
      <h3>Buttons</h3>
      <div className="row">
        <Button>default</Button>
        <Button variant="primary">primary</Button>
        <Button variant="ghost">ghost</Button>
        <Button variant="danger">danger</Button>
        <Button loading>loading</Button>
        <Button disabled>disabled</Button>
      </div>
      <h3>Badges</h3>
      <div className="row">
        <Badge>neutral</Badge>
        <Badge tone="ok">ok</Badge>
        <Badge tone="warn">warn</Badge>
        <Badge tone="danger">danger</Badge>
      </div>
      <h3>Card</h3>
      <Card title="Service" actions={<Button variant="ghost">action</Button>}>
        <p className="muted">Card content.</p>
      </Card>
      <h3>Table</h3>
      <DataTable
        head={['name', 'state', 'port']}
        rows={[{ name: 'proxy', state: <Badge tone="ok">ready</Badge>, port: '7410' }]}
      />
      <h3>Empty</h3>
      <EmptyState title="Nothing here" hint="Add something to see it." />
      <h3>Skeleton</h3>
      <Skeleton width={220} />
    </div>
  );
}
