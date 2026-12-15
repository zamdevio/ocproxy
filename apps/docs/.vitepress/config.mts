import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vitepress';

// The sidebar is generated from the synced content, so a new docs/*.md page
// appears without editing this file. Titles come from each page's first H1.
function contentSidebar() {
  const dir = path.resolve(import.meta.dirname, '..', 'content');
  if (!fs.existsSync(dir)) return [{ text: 'Overview', link: '/' }];
  const items: Array<{ text: string; link: string }> = [];
  const walk = (current: string, prefix: string) => {
    for (const name of fs.readdirSync(current).sort()) {
      const full = path.join(current, name);
      if (fs.statSync(full).isDirectory()) {
        walk(full, prefix ? `${prefix}/${name}` : name);
        continue;
      }
      if (!name.endsWith('.md')) continue;
      const text = fs.readFileSync(full, 'utf8');
      const title = text.match(/^#\s+(.+)$/m)?.[1] ?? name.replace(/\.md$/, '');
      const slug = name.replace(/\.md$/, '');
      items.push({ text: title, link: `/content/${prefix ? `${prefix}/` : ''}${slug}` });
    }
  };
  walk(dir, '');
  return [{ text: 'Guides', items }];
}

export default defineConfig({
  title: 'ocproxy',
  description: 'Local proxy for AI clients: tokens, upstreams, policies, tunnels and a dashboard.',
  cleanUrls: true,
  lastUpdated: false,
  themeConfig: {
    nav: [
      { text: 'Home', link: '/' },
      { text: 'Endpoints', link: '/content/endpoints' },
      { text: 'GitHub', link: 'https://github.com/zamdevio/ocproxy' },
    ],
    sidebar: contentSidebar(),
    search: { provider: 'local' },
    socialLinks: [{ icon: 'github', link: 'https://github.com/zamdevio/ocproxy' }],
    footer: {
      message: 'Local-first · MIT license',
      copyright: 'ocproxy',
    },
  },
});
