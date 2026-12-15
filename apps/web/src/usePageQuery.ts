import { type UseQueryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { usePageRefresh } from './usePageRefresh';

/**
 * Page-scoped TanStack query. Shell Refresh / auto-refresh invalidates the
 * key instead of remounting. Shared cache survives navigation.
 */
export function usePageQuery<T>(
  view: string,
  queryFn: () => Promise<T>,
  options?: Omit<UseQueryOptions<T, Error, T, ['page', string]>, 'queryKey' | 'queryFn'>,
) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['page', view] as const,
    queryFn,
    ...options,
  });

  const invalidate = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['page', view] });
  }, [queryClient, view]);

  usePageRefresh(invalidate, view);

  return { ...query, invalidate };
}
