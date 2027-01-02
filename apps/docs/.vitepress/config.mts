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
    link: `/${rel.replace(/\.md$/, '')}`,
  });
  return [
    {
      text: 'Start',
      items: [page('install.md', 'Install'), page('quick-start.md', 'Quick start')],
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
        page('guides/providers.md', 'Providers'),
        page('guides/protocol-translation.md', 'Protocol translation'),
        page('guides/clients.md', 'Connect a client'),
        page('guides/pairing.md', 'Pairing'),
        page('guides/tokens.md', 'Tokens and policies'),
        page('guides/session-affinity.md', 'Session affinity'),
        page('guides/exposure.md', 'Exposure'),
        page('guides/backup.md', 'Backup and restore'),
        page('guides/service.md', 'Service'),
        page('guides/nodes.md', 'Nodes'),
        page('guides/playground.md', 'Playground'),
      ],
    },
  ];
}

const siteUrl = 'https://theocproxy.pages.dev';
const siteDescription =
  'Local multi-provider proxy for coding agents, with API tokens, policies, protocol translation, tunnels, and a dashboard.';

export default defineConfig({
  title: 'ocproxy',
  description: siteDescription,
  cleanUrls: true,
  lastUpdated: false,
  // Generated content/*.md live under a build-artifact directory; publish them at root URLs.
  // content/index.md is skipped by sync.js so it cannot collide with the home page.
  rewrites: (page: string) => (page.startsWith('content/') ? page.slice('content/'.length) : page),
  appearance: true,
  sitemap: {
    hostname: siteUrl,
  },
  head: [
    ['link', { rel: 'icon', href: '/ocproxy.svg', type: 'image/svg+xml' }],
    ['meta', { name: 'theme-color', content: '#101010' }],
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:site_name', content: 'ocproxy' }],
    ['meta', { property: 'og:title', content: 'ocproxy' }],
    ['meta', { property: 'og:description', content: siteDescription }],
    ['meta', { property: 'og:url', content: `${siteUrl}/` }],
    ['meta', { property: 'og:image', content: `${siteUrl}/og.png` }],
    ['meta', { property: 'og:image:width', content: '1200' }],
    ['meta', { property: 'og:image:height', content: '630' }],
    ['meta', { property: 'og:image:alt', content: 'ocproxy — one port for every provider' }],
    ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
    ['meta', { name: 'twitter:title', content: 'ocproxy' }],
    ['meta', { name: 'twitter:description', content: siteDescription }],
    ['meta', { name: 'twitter:image', content: `${siteUrl}/og.png` }],
  ],
  themeConfig: {
    logo: '/ocproxy.svg',
    nav: [
      { text: 'Install', link: '/install' },
      { text: 'Quick start', link: '/quick-start' },
      { text: 'CLI', link: '/cli' },
      { text: 'Dashboard', link: '/dashboard' },
      { text: 'Endpoints', link: '/endpoints' },
      { text: 'GitHub', link: 'https://github.com/zamdevio/ocproxy' },
    ],
    sidebar: contentSidebar(),
    search: { provider: 'local' },
    socialLinks: [{ icon: 'github', link: 'https://github.com/zamdevio/ocproxy' }],
    editLink: {
      pattern: ({ relativePath }) => {
        const clean = relativePath.replace(/^content\//, '').replace(/\/index\.md$/, '.md');
        return `https://github.com/zamdevio/ocproxy/edit/main/docs/${clean}`;
      },
      text: 'Edit this page on GitHub',
    },
    footer: {
      message: 'Local-first · MIT license',
      copyright: 'ocproxy',
    },
  },
});
