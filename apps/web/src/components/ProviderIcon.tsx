import { useMemo, useState } from 'react';
import anthropic from '../assets/providers/anthropic.svg';
import deepseek from '../assets/providers/deepseek.svg';
import googlegemini from '../assets/providers/googlegemini.svg';
import openai from '../assets/providers/openai.svg';
import openrouter from '../assets/providers/openrouter.svg';
import { monoAvatarStyle } from '../lib/monoAvatar';

const BRAND_ICONS: Record<string, string> = {
  openai,
  anthropic,
  gemini: googlegemini,
  google: googlegemini,
  deepseek,
  openrouter,
  venice: '',
  'opencode-free': '',
  'opencode-console': '',
  'opencode-go': '',
};

/** Brand glyph for known providers; null → caller decides (monogram fallback). */
export function providerBrandIcon(name: string): string | null {
  return BRAND_ICONS[name] || null;
}

/**
 * First-two-letters monogram ("Zed" → "Ze", "open-router" → "OP").
 * Two-part names take each part's first letter; single words take 2 letters.
 */
export function monogram(name: string): string {
  const parts = name.split(/[\s_-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

/** Text that seeds the monogram — display name minus common noise. */
export function providerInitialsSeed(name: string): string {
  return name.replace(/^(opencode[-_]?(free|go|console))$/i, 'OpenCode');
}

const SIZE_CLASSES: Record<string, string> = {
  xs: 'w-4 h-4 text-[8px]',
  sm: 'w-5 h-5 text-[9px]',
  md: 'w-6 h-6 text-[10px]',
  lg: 'w-8 h-8 text-[12px]',
};

/** REST path for a provider's uploaded custom icon. */
export function providerCustomIconUrl(name: string): string {
  return `/api/providers/${encodeURIComponent(name)}/icon`;
}

/**
 * Provider identity mark. Order: a custom uploaded icon (missing ones 404
 * cheaply and fall back), then a brand SVG for known presets, else a
 * deterministic two-letter avatar (stable hue hashed from the name).
 */
export function ProviderIcon({ name, size = 'md' }: { name: string; size?: 'xs' | 'sm' | 'md' | 'lg' }) {
  const box = SIZE_CLASSES[size] ?? SIZE_CLASSES.md;
  const brand = providerBrandIcon(name);
  const style = useMemo(() => monoAvatarStyle(name), [name]);
  const [customState, setCustomState] = useState<'unknown' | 'ok' | 'miss'>('unknown');
  if (customState === 'unknown' || customState === 'ok') {
    return (
      <img
        src={providerCustomIconUrl(name)}
        alt=""
        aria-hidden="true"
        onError={() => setCustomState('miss')}
        className={`${box} shrink-0 rounded-[4px] bg-transparent object-cover`}
        draggable={false}
      />
    );
  }
  if (brand) {
    return (
      <img
        src={brand}
        alt=""
        aria-hidden="true"
        className={`${box} shrink-0 rounded-[4px] bg-transparent object-contain`}
        draggable={false}
      />
    );
  }
  return (
    <span
      className={`${box} shrink-0 rounded-full border border-white/10 flex items-center justify-center font-semibold uppercase leading-none`}
      style={style}
      title={name}
    >
      {monogram(providerInitialsSeed(name))}
    </span>
  );
}
