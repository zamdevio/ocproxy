import type React from 'react';
import { useEffect, useRef } from 'react';

interface DialogProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  wide?: boolean;
  align?: 'center' | 'bottom-left';
}

export function Dialog({ isOpen, onClose, title, children, wide = false, align = 'center' }: DialogProps) {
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
      className={`${align === 'bottom-left' ? 'm-0 ml-3 mb-3 mt-auto mr-auto' : 'mx-auto mt-3 mb-[4.75rem] md:m-auto'} inset-0 bg-[var(--surface)] text-[var(--ink)] border border-[var(--rule)] rounded-xl p-0 ${wide ? 'max-w-[min(520px,calc(100vw-1.5rem))]' : 'max-w-[min(420px,calc(100vw-1.5rem))]'} w-full max-h-[calc(100dvh-5.5rem)] md:max-h-[min(90dvh,calc(100dvh-1.5rem))] backdrop:bg-black/50 backdrop-blur-sm shadow-[var(--shadow-dialog)] overflow-hidden flex flex-col`}
    >
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--rule)] shrink-0">
        <h3 className="font-medium text-sm text-[var(--ink)]">{title}</h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-[var(--muted)] hover:text-[var(--ink)] text-[11px] px-2 py-1 rounded-md hover:bg-[var(--hover-fill)] transition-colors"
        >
          Esc
        </button>
      </div>
      <div className="p-5 overflow-y-auto min-h-0">{children}</div>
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
      <p className="text-[13px] text-[var(--muted)] mb-5 leading-relaxed">{message}</p>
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
