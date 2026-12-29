import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 30 * 60_000,
      refetchOnWindowFocus: false,
    },
  },
});

export function rememberPage<T>(key: string, value: T): void {
  queryClient.setQueryData(['page', key], value);
  try {
    sessionStorage.setItem(`ocp-page:${key}`, JSON.stringify(value));
  } catch {}
}

export function recallPage<T>(key: string): T | undefined {
  const cached = queryClient.getQueryData<T>(['page', key]);
  if (cached !== undefined) return cached;
  try {
    const raw = sessionStorage.getItem(`ocp-page:${key}`);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as T;
    queryClient.setQueryData(['page', key], parsed);
    return parsed;
  } catch {
    return undefined;
  }
}
