import { useEffect, useState } from 'react';

export type ThemePreference = 'system' | 'light' | 'dark';
export type ThemeMode = 'light' | 'dark';

function prefersDark(): boolean {
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function resolveThemePreference(raw: string | null | undefined): ThemePreference {
  if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  return 'system';
}

/** Resolve a stored preference to the painted light or dark mode. */
export function resolveThemeMode(raw: string | null | undefined): ThemeMode {
  const preference = resolveThemePreference(raw);
  if (preference === 'light' || preference === 'dark') return preference;
  return prefersDark() ? 'dark' : 'light';
}

function readStoredPreference(): ThemePreference {
  const cookie = document.cookie.match(/(?:^|; )theme=(light|dark|system)(?:;|$)/);
  if (cookie?.[1]) return resolveThemePreference(cookie[1]);
  try {
    return resolveThemePreference(localStorage.getItem('ocp_theme'));
  } catch {
    return 'system';
  }
}

function applyTheme(preference: ThemePreference) {
  const theme = resolveThemeMode(preference);
  const root = document.documentElement;
  const isDark = theme === 'dark';
  document.cookie = `theme=${preference}; Path=/; Max-Age=31536000; SameSite=Lax`;
  document.cookie = `theme_resolved=${isDark ? 'dark' : 'light'}; Path=/; Max-Age=31536000; SameSite=Lax`;
  try {
    localStorage.setItem('ocp_theme', preference);
  } catch {
    /* ignore */
  }
  if (isDark) {
    root.classList.add('dark');
    root.setAttribute('data-theme', 'dark');
    root.style.backgroundColor = '#101010';
    root.style.colorScheme = 'dark';
  } else {
    root.classList.remove('dark');
    root.setAttribute('data-theme', 'light');
    root.style.backgroundColor = '#f8f8f8';
    root.style.colorScheme = 'light';
  }
}

export function useTheme() {
  const [preference, setPreferenceState] = useState<ThemePreference>(() => readStoredPreference());
  const [theme, setTheme] = useState<ThemeMode>(() => resolveThemeMode(readStoredPreference()));

  useEffect(() => {
    applyTheme(preference);
    setTheme(resolveThemeMode(preference));
    if (preference !== 'system') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      applyTheme('system');
      setTheme(resolveThemeMode('system'));
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [preference]);

  const setPreference = (next: ThemePreference) => {
    setPreferenceState(resolveThemePreference(next));
  };

  const toggleTheme = () => {
    setPreferenceState((prev) => (resolveThemeMode(prev) === 'dark' ? 'light' : 'dark'));
  };

  return { theme, preference, setPreference, setTheme: setPreference, toggleTheme };
}
