export function LoadingBlock({ label }: { label: string }) {
  return (
    <output className="block space-y-4 py-2" aria-live="polite" aria-label={label}>
      <div className="h-7 w-48 rounded bg-[var(--surface-2)] animate-pulse" />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {[0, 1, 2].map((item) => (
          <div key={item} className="h-24 rounded-lg border border-[var(--rule)] bg-[var(--surface)] animate-pulse" />
        ))}
      </div>
      <div className="h-40 rounded-lg border border-[var(--rule)] bg-[var(--surface)] animate-pulse" />
      <p className="text-xs font-mono-data text-[var(--muted)]">{label}</p>
    </output>
  );
}
