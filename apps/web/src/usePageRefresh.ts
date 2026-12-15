import { useEffect } from 'react';

/**
 * Soft reload when Shell refresh or the auto-refresh timer fires.
 * Does not remount the page — call sites should avoid full-page skeletons
 * when data already exists (`setLoading(true)` only on first load).
 */
export function usePageRefresh(reload: () => void | Promise<void>, view?: string): void {
  useEffect(() => {
    const onRefresh = (event: Event) => {
      const detail = (event as CustomEvent<{ view?: string }>).detail;
      if (view && detail?.view && detail.view !== view) return;
      void reload();
    };
    window.addEventListener('ocp:refresh', onRefresh);
    return () => window.removeEventListener('ocp:refresh', onRefresh);
  }, [reload, view]);
}
