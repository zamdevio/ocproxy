import { useEffect, useState } from 'react';

export type ThemeMode = 'light' | 'dark';

function prefersDark(): boolean {
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

/** Resolve stored/cookie value; migrate legacy `system` once to concrete light|dark. */
export function resolveThemeMode(raw: string | null | undefined): ThemeMode {
  if (raw === 'light' || raw === 'dark') return raw;
  if (raw === 'system') return prefersDark() ? 'dark' : 'light';
  return prefersDark() ? 'dark' : 'light';
}

function readStoredTheme(): ThemeMode {
  const cookie = document.cookie.match(/(?:^|; )theme=(light|dark|system)(?:;|$)/);
  if (cookie?.[1]) return resolveThemeMode(cookie[1]);
  try {
    return resolveThemeMode(localStorage.getItem('ocp_theme'));
  } catch {
    return resolveThemeMode(null);
  }
}

function applyTheme(theme: ThemeMode) {
  const root = document.documentElement;
  const isDark = theme === 'dark';
  document.cookie = `theme=${theme}; Path=/; Max-Age=31536000; SameSite=Lax`;
  document.cookie = `theme_resolved=${isDark ? 'dark' : 'light'}; Path=/; Max-Age=31536000; SameSite=Lax`;
  try {
    localStorage.setItem('ocp_theme', theme);
  } catch {
    /* ignore */
  }
  if (isDark) {
    root.classList.add('dark');
    root.setAttribute('data-theme', 'dark');
    root.style.backgroundColor = '#0E0F12';
    root.style.colorScheme = 'dark';
  } else {
    root.classList.remove('dark');
    root.setAttribute('data-theme', 'light');
    root.style.backgroundColor = '#FAF9F5';
    root.style.colorScheme = 'light';
  }
}

export function useTheme() {
  const [theme, setThemeState] = useState<ThemeMode>(() => readStoredTheme());

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const setTheme = (next: ThemeMode) => {
    setThemeState(resolveThemeMode(next));
  };

  const toggleTheme = () => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  return { theme, setTheme, toggleTheme };
}
