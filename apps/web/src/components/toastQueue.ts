export type ToastType = 'success' | 'error' | 'info';

export interface ToastItem {
  id: string;
  message: string;
  type: ToastType;
}

export const TOAST_LIMIT = 3;

/** Keep at most `limit` toasts. A new one drops the oldest. */
export function pushToast(toasts: ToastItem[], next: ToastItem, limit = TOAST_LIMIT): ToastItem[] {
  return [...toasts, next].slice(-limit);
}
