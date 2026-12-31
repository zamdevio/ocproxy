import { useState } from 'react';
import { Dialog } from './Dialog';

interface DisabledReasonProps {
  /** Short label for the control being explained. */
  label: string;
  /** Why it is disabled on this surface. */
  reason: string;
  /** Where or how to enable it. */
  remedy: string;
  /** Optional command a user can run on the host. */
  command?: string;
}

/**
 * Info button placed next to a disabled control. Opens a dialog explaining why
 * the control is unavailable on this surface and how to change that from the host.
 */
export function DisabledReason({ label, reason, remedy, command }: DisabledReasonProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-label={`Why is ${label} disabled?`}
        title={`Why is ${label} disabled?`}
        onClick={() => setOpen(true)}
        className="inline-flex items-center justify-center w-5 h-5 shrink-0 rounded-full border border-[var(--rule)] text-[10px] font-semibold text-[var(--muted)] hover:text-[var(--ink)] hover:border-[var(--rule-strong)] transition-colors"
      >
        i
      </button>
      {open && (
        <Dialog isOpen={open} onClose={() => setOpen(false)} title={`Why is ${label} disabled?`}>
          <div className="space-y-3 text-[13px] leading-relaxed">
            <p className="text-[var(--ink)]">{reason}</p>
            <p className="text-[var(--muted)]">{remedy}</p>
            {command ? (
              <p>
                <code className="font-mono-data text-xs bg-[var(--surface-2)] px-1.5 py-0.5 rounded">{command}</code>
              </p>
            ) : null}
            <div className="flex justify-end pt-2">
              <button type="button" className="btn-secondary text-xs" onClick={() => setOpen(false)}>
                Got it
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
