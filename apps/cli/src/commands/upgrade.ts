import { VERSION } from '@ocproxy/core';
import { fail, ok, print } from '../output';
import type { CliContext } from '../types';

const RELEASES = 'https://api.github.com/repos/zamdevio/ocproxy/releases/latest';

function newer(latest: string, current: string): boolean {
  const a = latest.split('.').map((part) => Number(part) || 0);
  const b = current.split('.').map((part) => Number(part) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const left = a[i] ?? 0;
    const right = b[i] ?? 0;
    if (left !== right) return left > right;
  }
  return false;
}

export async function upgradeCommand(ctx: CliContext): Promise<void> {
  let tag = '';
  let url = '';
  try {
    const res = await ctx.runtime.network.fetch(RELEASES, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': `ocproxy/${VERSION}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 404) {
      ok(`no releases published yet; running ${VERSION}`, ctx.opts);
      return;
    }
    if (!res.ok) fail(`could not check releases (HTTP ${res.status})`, ctx.opts);
    const data = (await res.json()) as { tag_name?: string; html_url?: string };
    tag = String(data.tag_name ?? '').replace(/^v/, '');
    url = data.html_url ?? '';
  } catch (e) {
    fail(`could not check releases: ${String((e as Error).message)}`, ctx.opts);
  }

  const update = tag ? newer(tag, VERSION) : false;
  if (ctx.opts.json) {
    print({ current: VERSION, latest: tag || null, update, url }, ctx.opts);
    return;
  }
  if (!tag) {
    ok(`no releases found; running ${VERSION}`, ctx.opts);
    return;
  }
  if (!update) {
    ok(`up to date (${VERSION})`, ctx.opts);
    return;
  }
  print(`update available: ${VERSION} -> ${tag}`, ctx.opts);
  print('  npm:  npm i -g @zamdevio/ocproxy@latest', ctx.opts);
  print('  bun:  bun add -g @zamdevio/ocproxy@latest', ctx.opts);
  if (url) print(`  release: ${url}`, ctx.opts);
}
