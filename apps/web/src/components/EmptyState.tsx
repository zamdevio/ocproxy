import React from 'react';

interface EmptyStateProps {
  title: string;
  description: string;
  actionText?: string;
  onAction?: () => void;
}

export function EmptyState({ title, description, actionText, onAction }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center py-16 px-4 text-center border border-dashed border-[var(--rule)] rounded-lg my-4">
      <h4 className="font-semibold text-base mb-1">{title}</h4>
      <p className="text-sm text-[var(--muted)] max-w-md mb-6">{description}</p>
      {actionText && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="px-4 py-2 text-xs font-medium bg-[var(--accent)] text-white rounded hover:opacity-95 transition-opacity"
        >
          {actionText}
        </button>
      )}
    </div>
  );
}
