(() => {
  function cookie(name) {
    const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
    return match ? decodeURIComponent(match[1]) : '';
  }
  let theme = cookie('theme');
  if (theme !== 'light' && theme !== 'dark' && theme !== 'system') {
    try {
      const stored = localStorage.getItem('ocp_theme');
      if (stored === 'light' || stored === 'dark' || stored === 'system') theme = stored;
    } catch {}
  }
  if (theme !== 'light' && theme !== 'dark' && theme !== 'system') theme = 'system';
  const dark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const root = document.documentElement;
  root.classList.toggle('dark', dark);
  root.dataset.theme = dark ? 'dark' : 'light';
  root.style.backgroundColor = dark ? '#0E0F12' : '#FAF9F5';
  root.style.colorScheme = dark ? 'dark' : 'light';
  document.cookie = `theme=${theme}; Path=/; Max-Age=31536000; SameSite=Lax`;
  document.cookie = `theme_resolved=${dark ? 'dark' : 'light'}; Path=/; Max-Age=31536000; SameSite=Lax`;
})();
