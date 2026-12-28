import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vitepress';

function titleOf(file: string, fallback: string): string {
  if (!fs.existsSync(file)) return fallback;
  return fs.readFileSync(file, 'utf8').match(/^#\s+(.+)$/m)?.[1] ?? fallback;
}

function contentSidebar() {
  const dir = path.resolve(import.meta.dirname, '..', 'content');
  const page = (rel: string, fallback: string) => ({
    text: titleOf(path.join(dir, rel), fallback),
    link: `/content/${rel.replace(/\.md$/, '')}`,
  });
  return [
    {
      text: 'Start',
      items: [page('index.md', 'Overview'), page('install.md', 'Install'), page('readme.md', 'README')],
    },
    {
      text: 'Reference',
      items: [
        page('cli.md', 'CLI'),
        page('configuration.md', 'Configuration'),
        page('endpoints.md', 'Endpoints'),
        page('dashboard.md', 'Dashboard'),
      ],
    },
    {
      text: 'Guides',
      items: [
        page('guides/pairing.md', 'Pairing'),
        page('guides/tokens.md', 'Tokens and policies'),
        page('guides/exposure.md', 'Exposure'),
        page('guides/backup.md', 'Backup and restore'),
        page('guides/service.md', 'Service'),
      ],
    },
  ];
}

const siteUrl = 'https://theocproxy.pages.dev';
const siteDescription =
  'Local multi-upstream proxy for coding agents, with tokens, policies, tunnels, and a dashboard.';

export default defineConfig({
  title: 'ocproxy',
  description: siteDescription,
  cleanUrls: true,
  lastUpdated: false,
  appearance: true,
  sitemap: {
    hostname: siteUrl,
  },
  head: [
    ['link', { rel: 'icon', href: '/opencode.svg', type: 'image/svg+xml' }],
    ['meta', { name: 'theme-color', content: '#0E0F12' }],
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:site_name', content: 'ocproxy' }],
    ['meta', { property: 'og:title', content: 'ocproxy' }],
    ['meta', { property: 'og:description', content: siteDescription }],
    ['meta', { property: 'og:url', content: `${siteUrl}/` }],
    ['meta', { property: 'og:image', content: `${siteUrl}/opencode.svg` }],
    ['meta', { name: 'twitter:card', content: 'summary' }],
    ['meta', { name: 'twitter:title', content: 'ocproxy' }],
    ['meta', { name: 'twitter:description', content: siteDescription }],
    ['meta', { name: 'twitter:image', content: `${siteUrl}/opencode.svg` }],
  ],
  themeConfig: {
    logo: '/opencode.svg',
    nav: [
      { text: 'Install', link: '/content/install' },
      { text: 'CLI', link: '/content/cli' },
      { text: 'Dashboard', link: '/content/dashboard' },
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
