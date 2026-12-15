import { useEffect, useState } from 'react';

export type ThemeMode = 'system' | 'light' | 'dark';

export function useTheme() {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const cookie = document.cookie.match(/(?:^|; )theme=(light|dark|system)(?:;|$)/);
    if (cookie?.[1] === 'light' || cookie?.[1] === 'dark' || cookie?.[1] === 'system') return cookie[1];
    return (localStorage.getItem('ocp_theme') as ThemeMode) || 'system';
  });

  useEffect(() => {
    localStorage.setItem('ocp_theme', theme);
    const root = document.documentElement;
    const isDark =
      theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.cookie = `theme=${theme}; Path=/; Max-Age=31536000; SameSite=Lax`;
    document.cookie = `theme_resolved=${isDark ? 'dark' : 'light'}; Path=/; Max-Age=31536000; SameSite=Lax`;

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
  }, [theme]);

  return { theme, setTheme };
}
