import type React from 'react';
import { useEffect, useRef } from 'react';

interface DialogProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  wide?: boolean;
}

export function Dialog({ isOpen, onClose, title, children, wide = false }: DialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) dialog.showModal();
    } else {
      if (dialog.open) dialog.close();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      className={`m-auto inset-0 bg-[var(--surface)] text-[var(--ink)] border border-[var(--rule-strong)] rounded-lg p-0 ${wide ? 'max-w-[min(520px,calc(100vw-1.5rem))]' : 'max-w-[min(420px,calc(100vw-1.5rem))]'} w-full backdrop:bg-black/50 backdrop-blur-sm shadow-[var(--shadow-dialog)] overflow-hidden`}
    >
      <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--rule)] bg-[var(--surface-2)]">
        <h3 className="font-semibold text-sm text-[var(--ink)]">{title}</h3>
        <button
          type="button"
          onClick={onClose}
          className="text-[var(--muted)] hover:text-[var(--ink)] text-xs font-mono-data px-2 py-1 rounded hover:bg-[var(--surface)] transition-colors"
        >
          [ESC]
        </button>
      </div>
      <div className="p-6">{children}</div>
    </dialog>
  );
}

export interface ConfirmDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmText?: string;
  isDanger?: boolean;
}

export function ConfirmDialog({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmText = 'Confirm',
  isDanger = false,
}: ConfirmDialogProps) {
  return (
    <Dialog isOpen={isOpen} onClose={onClose} title={title}>
      <p className="text-xs text-[var(--muted)] mb-6 leading-relaxed">{message}</p>
      <div className="flex justify-end gap-3">
        <button type="button" onClick={onClose} className="btn-secondary text-xs">
          Cancel
        </button>
        <button
          type="button"
          onClick={() => {
            onConfirm();
            onClose();
          }}
          className={isDanger ? 'btn-danger text-xs' : 'btn-primary text-xs'}
        >
          {confirmText}
        </button>
      </div>
    </Dialog>
  );
}
