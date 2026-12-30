export function rankUsage(
  map: Record<string, { requests?: number }>,
): Array<{ name: string; requests: number; stats: { requests?: number } }> {
  return Object.entries(map)
    .map(([name, stats]) => ({ name, requests: Number(stats.requests) || 0, stats }))
    .sort((a, b) => b.requests - a.requests || a.name.localeCompare(b.name));
}
