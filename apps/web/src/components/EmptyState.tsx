import React from 'react';

interface EmptyStateProps {
  title: string;
  description: string;
  actionText?: string;
  onAction?: () => void;
}

export function EmptyState({ title, description, actionText, onAction }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center py-14 px-4 text-center border border-[var(--rule)] rounded-xl bg-[var(--surface)] my-4">
      <h4 className="font-medium text-[15px] mb-1.5">{title}</h4>
      <p className="text-[13px] text-[var(--muted)] max-w-md mb-5">{description}</p>
      {actionText && onAction && (
        <button type="button" onClick={onAction} className="btn-primary text-xs">
          {actionText}
        </button>
      )}
    </div>
  );
}
