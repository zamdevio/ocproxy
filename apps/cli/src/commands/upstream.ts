import { type FormatType, SESSION_MODES, type SessionMode, type UpstreamFlags } from '@ocproxy/core';
import { controlOrFail } from '../control';
import {
  FORMATS,
  type FormatEntry,
  parseFormat,
  probeUpstreamFormat,
  probeUpstreamsForRefresh,
} from '../control/translation';
import { fail, show, showTable } from '../output';
import type { CliContext } from '../types';
import {
  type UpstreamInfo,
  addUpstream,
  clearDefaultUpstream,
  getUpstream,
  listUpstreams,
  removeUpstream,
  setDefaultUpstream,
  setUpstreamEnabled,
  testUpstream,
  updateUpstream,
  upstreamType,
} from '../upstream/control';
import { listPresets, resolvePreset } from '../upstream/presets';

const CLEAR = new Set(['none', 'off']);

function cleared(value: unknown): boolean {
  return CLEAR.has(String(value).toLowerCase());
}

function numberFlag(value: unknown): number | null {
  return cleared(value) ? null : Number(value);
}

function textFlag(value: unknown): string | null {
  return cleared(value) ? null : String(value);
}

/**
 * `provider add|set` and `policy provider set` flags, parsed once. `none`
 * clears a value (`--base-url none` falls back to the adapter default);
 * `--header none` drops every custom header.
 */
export function upstreamFlagsFrom(ctx: CliContext): UpstreamFlags {
  const raw = ctx.flags;
  const flags: UpstreamFlags = {};
  if (raw.id !== undefined) flags.id = String(raw.id);
  if (raw.type !== undefined) flags.type = upstreamType(String(raw.type));
  if (raw['base-url'] !== undefined) flags.baseUrl = textFlag(raw['base-url']);
  if (raw['api-key'] !== undefined) flags.apiKey = textFlag(raw['api-key']);
  if (raw.session !== undefined) flags.session = textFlag(raw.session);
  if (raw['session-mode'] !== undefined) {
    const mode = String(raw['session-mode']);
    if (!(SESSION_MODES as readonly string[]).includes(mode))
      fail(`--session-mode must be one of: ${SESSION_MODES.join(', ')}`, ctx.opts);
    flags.sessionMode = mode as SessionMode;
  }
  if (raw['context-window'] !== undefined) flags.contextWindow = numberFlag(raw['context-window']);
  if (raw.rpm !== undefined) flags.requestsPerMinute = numberFlag(raw.rpm);
  if (raw.concurrency !== undefined) flags.concurrency = numberFlag(raw.concurrency);
  if (raw['default-model'] !== undefined) flags.defaultModel = textFlag(raw['default-model']);
  if (raw['catalog-url'] !== undefined) flags.catalogUrl = textFlag(raw['catalog-url']);
  if (raw.formats !== undefined) {
    if (cleared(raw.formats)) flags.formats = null;
    else {
      const items = String(raw.formats)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      flags.formats = items.map((item) => {
        const [type, probe = 'untested'] = item.split(':');
        return {
          type: parseFormat(type ?? ''),
          probe: (['untested', 'passed', 'failed'] as const).includes(probe as never)
            ? (probe as FormatEntry['probe'])
            : 'untested',
        };
      });
    }
  }
  if (raw.header !== undefined) {
    if (cleared(raw.header)) flags.headers = null;
    else {
      const headers: Record<string, string> = {};
      for (const line of String(raw.header).split('\n')) {
        const split = line.indexOf(':');
        if (split <= 0) fail('usage: --header "Name: value"', ctx.opts);
        headers[line.slice(0, split).trim()] = line.slice(split + 1).trim();
      }
      flags.headers = headers;
    }
  }
  return flags;
}

function infoRows(info: UpstreamInfo): Array<[string, string]> {
  const headers = Object.entries(info.headers).map(([name, value]) => `${name}: ${value}`);
  return [
    ['name', info.name],
    ['id', info.id],
    ['type', info.type],
    ['base', info.base_url ?? '(adapter default)'],
    ['enabled', info.enabled ? 'yes' : 'no'],
    ['default', info.default ? 'yes' : 'no'],
    ['builtin', info.builtin ? 'yes' : 'no'],
    ['api key', info.has_api_key ? 'set' : '-'],
    ['session', info.has_session ? 'set' : info.session_mode === 'static' ? 'required, missing' : info.session_mode],
    ['context', info.context_window ? String(info.context_window) : '-'],
    ['rpm', info.rpm ? String(info.rpm) : '-'],
    ['concurrency', info.concurrency ? String(info.concurrency) : '-'],
    ['headers', headers.join('; ') || '-'],
    ['formats', info.formats.map((f) => `${f.type}:${f.probe}`).join(', ') || '-'],
    ['default model', info.default_model ?? '-'],
  ];
}

export async function upstreamCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'list';
  const name = args[1];

  if (sub === 'list') {
    const rows = listUpstreams(ctx);
    showTable(
      'providers',
      ['name', 'id', 'type', 'enabled', 'default', 'base'],
      rows.map((r) => [
        r.name,
        r.id,
        r.type,
        r.enabled ? 'yes' : 'no',
        r.default ? 'yes' : '-',
        r.base_url ?? '(adapter default)',
      ]),
      ctx.opts,
      {
        upstreams: rows.map((r) => ({
          name: r.name,
          id: r.id,
          type: r.type,
          base: r.base_url ?? '(adapter default)',
          enabled: r.enabled ? 'yes' : 'no',
          builtin: r.builtin ? 'yes' : '',
          default: r.default ? 'yes' : '',
        })),
      },
      'no providers. add one with: ocproxy provider add NAME --type TYPE',
    );
    return;
  }

  if (sub === 'get') {
    if (!name) fail('usage: ocproxy provider get NAME', ctx.opts);
    const info = await controlOrFail(ctx, () => getUpstream(ctx, name));
    show('provider', infoRows(info), ctx.opts, info);
    return;
  }

  if (sub === 'presets') {
    const rows = listPresets(ctx);
    showTable(
      'provider presets',
      ['id', 'display', 'formats', 'auth', 'base url'],
      rows.map((r) => [r.id, r.display, r.formats.join(','), r.auth, r.base_url]),
      ctx.opts,
      { presets: rows },
      'add one with: ocproxy provider add NAME --preset ID --api-key KEY',
    );
    return;
  }

  if (sub === 'add') {
    if (!name)
      fail('usage: ocproxy provider add NAME (--preset ID | --type TYPE) [--base-url URL] [--api-key KEY]', ctx.opts);
    if (ctx.flags.preset !== undefined) {
      // Preset path: defaults from the registry, explicit flags win, formats
      // start untested until the mandatory live probe runs below.
      const resolved = await controlOrFail(ctx, () =>
        resolvePreset(ctx, String(ctx.flags.preset), {
          format: ctx.flags.format !== undefined ? String(ctx.flags.format) : undefined,
          baseUrl: ctx.flags['base-url'] !== undefined ? String(ctx.flags['base-url']) : undefined,
        }),
      );
      const presetFlags = upstreamFlagsFrom(ctx);
      presetFlags.type = resolved.preset.upstreamType;
      presetFlags.baseUrl = resolved.baseUrl;
      if (resolved.preset.sessionMode) presetFlags.sessionMode = resolved.preset.sessionMode;
      const info = await controlOrFail(ctx, () => addUpstream(ctx, name, presetFlags, 'cli'));
      show(
        'provider add (preset)',
        [
          ['name', name],
          ['preset', resolved.preset.id],
          ['format', resolved.format],
          ['base', info.base_url ?? '(adapter default)'],
          ['probe', `pending — run ocproxy provider probe ${name}`],
        ],
        ctx.opts,
        { name, preset: resolved.preset.id, format: resolved.format, base_url: info.base_url },
      );
      return;
    }
    const info = await controlOrFail(ctx, () => addUpstream(ctx, name, upstreamFlagsFrom(ctx), 'cli'));
    show(
      'provider add',
      [
        ['name', name],
        ['id', info.id],
        ['type', info.type],
        ['base', info.base_url ?? '(adapter default)'],
        ['enabled', info.enabled ? 'yes' : 'no'],
      ],
      ctx.opts,
      { name, id: info.id, type: info.type, base_url: info.base_url, enabled: info.enabled },
    );
    return;
  }

  if (sub === 'set') {
    if (!name) fail('usage: ocproxy provider set NAME [flags]', ctx.opts);
    const flags = await controlOrFail(ctx, () => upstreamFlagsFrom(ctx));
    const changed = Object.entries(flags)
      .filter(([, value]) => value !== undefined)
      .map(([key]) => key);
    if (!changed.length) fail('nothing to update; see ocproxy provider set --help', ctx.opts);
    await controlOrFail(ctx, () => updateUpstream(ctx, name, flags, 'cli'));
    show(
      'provider set',
      [
        ['name', name],
        ['changed', changed.join(', ')],
      ],
      ctx.opts,
      { name, changed },
    );
    return;
  }

  if (sub === 'remove') {
    if (!name) fail('usage: ocproxy provider remove NAME', ctx.opts);
    await controlOrFail(ctx, () => removeUpstream(ctx, name, 'cli'));
    show(
      'provider remove',
      [
        ['name', name],
        ['next', 'ocproxy provider list'],
      ],
      ctx.opts,
      { name, removed: true },
    );
    return;
  }

  if (sub === 'enable' || sub === 'disable') {
    if (!name) fail(`usage: ocproxy provider ${sub} NAME`, ctx.opts);
    await controlOrFail(ctx, () => setUpstreamEnabled(ctx, name, sub === 'enable', 'cli'));
    show(
      `provider ${sub}`,
      [
        ['name', name],
        ['enabled', sub === 'enable' ? 'yes' : 'no'],
        ...(sub === 'disable' ? ([['requests', '403 while disabled']] as Array<[string, string]>) : []),
      ],
      ctx.opts,
      { name, enabled: sub === 'enable', ...(sub === 'disable' ? { requests: 403 } : {}) },
    );
    return;
  }

  if (sub === 'default') {
    if (ctx.flags.clear !== undefined) {
      if (name) fail('usage: ocproxy provider default --clear (no NAME)', ctx.opts);
      const previous = await controlOrFail(ctx, () => clearDefaultUpstream(ctx, 'cli'));
      show(
        'provider default',
        [
          ['previous', previous ?? '-'],
          ['default', '-'],
          ['tokens', 'new tokens without --providers get every enabled provider'],
        ],
        ctx.opts,
        { previous, default: null },
      );
      return;
    }
    if (!name) fail('usage: ocproxy provider default NAME | --clear', ctx.opts);
    const previous = await controlOrFail(ctx, () => setDefaultUpstream(ctx, name, 'cli'));
    show(
      'provider default',
      [
        ['previous', previous ?? '-'],
        ['default', name],
      ],
      ctx.opts,
      { previous, default: name },
    );
    return;
  }

  if (sub === 'probe') {
    if (ctx.flags.all !== undefined) {
      const outcomes = await controlOrFail(ctx, () => probeUpstreamsForRefresh(ctx));
      show(
        'provider probe --all',
        [
          ['re-probed', String(outcomes.length)],
          ['passed', String(outcomes.filter((o) => o.probe === 'passed').length)],
          ['failed', String(outcomes.filter((o) => o.probe === 'failed').length)],
        ],
        ctx.opts,
        outcomes,
      );
      if (outcomes.some((o) => o.probe !== 'passed'))
        fail('some format probes failed; inspect the outcome rows', ctx.opts);
      return;
    }
    if (!name)
      fail('usage: ocproxy provider probe NAME [--format openai|anthropic|gemini] [--model ID] | --all', ctx.opts);
    const format = ctx.flags.format !== undefined ? String(ctx.flags.format) : 'openai';
    const outcome = await controlOrFail(ctx, () =>
      probeUpstreamFormat(ctx, name, format, ctx.flags.model !== undefined ? String(ctx.flags.model) : undefined),
    );
    show(
      `provider probe ${outcome.format}`,
      [
        ['provider', outcome.upstream],
        ['format', outcome.format],
        ['probe', outcome.probe],
        ['status', outcome.status === null ? '-' : `HTTP ${outcome.status}`],
        ['model', outcome.model],
        ...(outcome.error ? ([['error', outcome.error]] as Array<[string, string]>) : []),
      ],
      ctx.opts,
      outcome,
    );
    if (outcome.probe !== 'passed')
      fail(`${name}: ${outcome.format} probe failed: ${outcome.error ?? 'invalid response'}`, ctx.opts);
    return;
  }

  if (sub === 'test') {
    if (!name) fail('usage: ocproxy provider test NAME', ctx.opts);
    const health = await controlOrFail(ctx, () => testUpstream(ctx, name));
    if (!health.ok) fail(`${name}: ${health.error ?? 'unhealthy'} in ${health.ms}ms`, ctx.opts);
    show(
      'provider test',
      [
        ['name', name],
        ['reachable', 'yes'],
        ['status', `HTTP ${health.status}`],
        ['latency', `${health.ms}ms`],
        ['cache', '60s'],
      ],
      ctx.opts,
      { name, reachable: true, status: health.status, latency_ms: health.ms },
    );
    return;
  }

  fail(`provider ${sub}: unknown subcommand`, ctx.opts);
}
