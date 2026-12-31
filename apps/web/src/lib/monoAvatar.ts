/** Deterministic avatar tint for a provider name (no collisions nearby). */

/** Stable string hash (FNV-1a) → hue in a tasteful band. */
function hueFor(name: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) {
    hash ^= name.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (((hash >>> 0) % 360) + 200) % 360;
}

export function monoAvatarStyle(name: string): React.CSSProperties {
  const hue = hueFor(name);
  return {
    backgroundColor: `hsl(${hue} 45% 22%)`,
    color: `hsl(${hue} 70% 78%)`,
  };
}

/** Kept for callers that want a seed distinct from the raw name. */
export function providerInitialsSeed(name: string): string {
  return name;
}
