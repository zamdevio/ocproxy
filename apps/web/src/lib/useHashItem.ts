import { useEffect, useRef } from 'react';
import { clearHashItem, hashItem } from './hashItem';

/** Open a hash `item` once the list is ready, skip a miss, then drop the query. */
export function useHashItem(view: string, ready: boolean, onItem: (name: string) => boolean | undefined): void {
  const onItemRef = useRef(onItem);
  onItemRef.current = onItem;

  useEffect(() => {
    if (!ready) return;
    const apply = () => {
      const item = hashItem(window.location.hash, view);
      if (!item) return;
      const handled = onItemRef.current(item);
      if (handled === false) return;
      const next = clearHashItem(window.location.hash, view);
      if (window.location.hash !== next) {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${next}`);
      }
    };
    apply();
    window.addEventListener('hashchange', apply);
    return () => window.removeEventListener('hashchange', apply);
  }, [view, ready]);
}
