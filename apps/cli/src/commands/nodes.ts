import { nodeNameFromEnrollmentUrl, parseNodeTokenEnrollment } from '@ocproxy/core';
import { ControlError, controlOrFail } from '../control';
import {
  type NodeEnrollment,
  type NodePatch,
  addNode,
  enrollNode,
  fingerprintHost,
  nodeCapabilities,
  probeAllNodes,
  probeNodeHealth,
  readNodes,
  removeNode,
  resetNodes,
  setNodeEnabled,
  updateNode,
} from '../control/nodes';
import { mintNodeToken } from '../nodes/rotate';
import { fail, print, show, showTable } from '../output';
import { renderQrTerminal } from '../qrterm';
import { progress, readService } from '../service/services';
import { report } from '../style';
import type { CliContext } from '../types';

function csvFlag(value: string | boolean | undefined): string[] | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  return value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

function defaultAdvertiseUrl(ctx: CliContext): string {
  if (typeof ctx.flags.url === 'string' && ctx.flags.url.trim()) return ctx.flags.url.trim().replace(/\/$/, '');
  const proxy = readService(ctx, 'proxy');
  const port = proxy?.port ?? 7410;
  return `http://127.0.0.1:${port}`;
}

function num(value: string | boolean | undefined): number | undefined {
  if (value === undefined) return undefined;
  return Number(value);
}

export async function nodesCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'list';
  const store = readNodes(ctx);
  const now = ctx.runtime.system.now();

  switch (sub) {
    case 'list':
    case 'status': {
      const rows = store.map((node) => ({
        name: node.name,
        url: node.url,
        label: node.label,
        enabled: node.enabled,
        state: !node.enabled
          ? 'disabled'
          : node.cooldownUntil > now
            ? 'cooling'
            : node.usedToday >= node.softCap
              ? 'capped'
              : 'ready',
        used: `${node.usedToday}/${node.softCap}`,
        last: node.lastProbe?.detail,
        fingerprint: node.fingerprint,
        host: fingerprintHost(node),
      }));
      const ready = rows.filter((row) => row.state === 'ready').length;
      const cooling = rows.filter((row) => row.state === 'cooling').length;
      const capped = rows.filter((row) => row.state === 'capped').length;
      if (sub === 'status' && !ctx.opts.json && !ctx.opts.quiet) {
        show(
          'nodes status',
          [
            ['ready', String(ready)],
            ['cooling', String(cooling)],
            ['capped', String(capped)],
            ['total', String(rows.length)],
          ],
          ctx.opts,
        );
      }
      showTable(
        sub === 'status' ? 'nodes' : 'nodes list',
        ['name', 'enabled', 'state', 'used', 'host', 'address'],
        rows.map((row) => [row.name, row.enabled ? 'yes' : 'no', row.state, row.used, row.host, row.url]),
        ctx.opts,
        sub === 'status' ? { ready, cooling, capped, nodes: rows } : { nodes: rows },
        'no nodes registered. add one with: ocproxy nodes add NAME URL',
      );
      return;
    }
    case 'add': {
      const name = args[1];
      const url = args[2];
      if (!name || !url) fail('usage: ocproxy nodes add NAME URL [--token T] [--label L] [--cap N]', ctx.opts);
      const node = await controlOrFail(ctx, () =>
        addNode(
          ctx,
          {
            name,
            url,
            token: typeof ctx.flags.token === 'string' ? ctx.flags.token : undefined,
            label: typeof ctx.flags.label === 'string' ? ctx.flags.label : undefined,
            cap: num(ctx.flags.cap),
          },
          'cli',
        ),
      );
      show(
        'nodes add',
        [
          ['name', node.name],
          ['address', node.url],
          ['enabled', 'yes'],
          ['host_id', node.host_id ?? '-'],
        ],
        ctx.opts,
        { name: node.name, url: node.url, enabled: true, host_id: node.host_id ?? null },
      );
      return;
    }
    case 'remove':
    case 'rm': {
      const name = args[1];
      if (!name) fail('usage: ocproxy nodes remove NAME', ctx.opts);
      const { remaining } = await controlOrFail(ctx, () => removeNode(ctx, name, 'cli'));
      show(
        'nodes remove',
        [
          ['name', name],
          ['remaining', String(remaining)],
        ],
        ctx.opts,
        { name, remaining },
      );
      return;
    }
    case 'enable':
    case 'disable': {
      const name = args[1];
      if (!name) fail(`usage: ocproxy nodes ${sub} NAME`, ctx.opts);
      const node = await controlOrFail(ctx, () => setNodeEnabled(ctx, name, sub === 'enable', 'cli'));
      show(
        `nodes ${sub}`,
        [
          ['name', node.name],
          ['enabled', node.enabled ? 'yes' : 'no'],
        ],
        ctx.opts,
        { name: node.name, enabled: node.enabled },
      );
      return;
    }
    case 'probe':
    case 'wake': {
      const target = args[1];
      const targets = target ? store.filter((node) => node.name === target) : store;
      if (targets.length === 0) fail('no nodes to probe', ctx.opts);
      const verb = sub === 'wake' ? 'waking' : 'probing';
      if (targets.length > 1) progress(ctx, `${verb} ${targets.length} nodes`);
      const probed = target
        ? [await controlOrFail(ctx, () => probeNodeHealth(ctx, target))]
        : await controlOrFail(ctx, () => probeAllNodes(ctx));
      showTable(
        sub === 'wake' ? 'nodes wake' : 'nodes probe',
        ['name', 'reachable', 'host', 'detail', 'latency'],
        probed.map((row) => [
          row.name,
          row.reachable ? 'yes' : 'no',
          row.host,
          row.detail,
          row.latency_ms === null ? '-' : `${row.latency_ms}ms`,
        ]),
        ctx.opts,
        { nodes: probed },
      );
      return;
    }
    case 'capabilities': {
      const name = args[1];
      if (!name) fail('usage: ocproxy nodes capabilities NAME [--refresh]', ctx.opts);
      const caps = await controlOrFail(ctx, () => nodeCapabilities(ctx, name, ctx.flags.refresh !== undefined));
      showTable(
        'node capabilities',
        ['provider', 'type', 'models'],
        caps.providers.map((provider) => [
          provider.upstream,
          provider.providerType,
          provider.models.length
            ? `${provider.models.length} (${provider.models.slice(0, 3).join(', ')}${provider.models.length > 3 ? ', …' : ''})`
            : '0',
        ]),
        ctx.opts,
        caps,
        `node '${name}' advertises no models`,
      );
      if (!caps.ok && caps.error && !ctx.opts.json) fail(`${name}: ${caps.error}`, ctx.opts);
      return;
    }
    case 'reset': {
      const { reset } = await controlOrFail(ctx, () => resetNodes(ctx, args[1], 'cli'));
      show(
        'nodes reset',
        [
          ['nodes', String(reset)],
          ['counters', 'reset'],
          ['cooldown', 'cleared'],
        ],
        ctx.opts,
        { reset, counters: 'reset', cooldown: 'cleared' },
      );
      return;
    }
    case 'rotate': {
      // Worker-side: mint a **new** node-session token (never replaces). Multiple coexist.
      const upstreams =
        csvFlag(ctx.flags.providers) ??
        csvFlag(ctx.flags.provider) ??
        csvFlag(ctx.flags.upstreams) ??
        csvFlag(ctx.flags.upstream);
      const from = typeof args[1] === 'string' && args[1].trim() ? args[1].trim() : undefined;
      const expiresFlag =
        typeof ctx.flags.expires === 'string' ? ctx.flags.expires : ctx.flags['never-expires'] ? 'never' : undefined;
      try {
        const result = mintNodeToken(ctx, {
          url: defaultAdvertiseUrl(ctx),
          upstreams,
          label: typeof ctx.flags.label === 'string' ? ctx.flags.label : undefined,
          expires: expiresFlag,
          from,
          actor: 'cli',
        });
        if (ctx.opts.json) {
          print(
            {
              prefix: result.prefix,
              url: result.payload.url,
              token: result.token,
              enrollment: result.enrollment,
              issued_at: result.issued_at,
              expires_at: result.expires_at,
              host_id: result.host_id,
              action: 'minted',
            },
            ctx.opts,
          );
          return;
        }
        if (ctx.opts.quiet) return;
        print('');
        print('new node session token. paste via Nodes → Scan / `nodes enroll` (show once).');
        print('');
        print(
          report('nodes rotate', [
            ['url', result.payload.url],
            ['token', `${result.prefix}…`],
            ['expires', result.expires_at],
            ['host_id', result.host_id],
            ['action', 'minted'],
          ]),
        );
        print('');
        print(renderQrTerminal(result.enrollment));
        print('');
        print('scan the qr on the primary; use --json when you need the full enrollment payload');
      } catch (e) {
        fail(String((e as Error).message), ctx.opts);
      }
      return;
    }
    case 'set': {
      const name = args[1];
      if (!name) fail('usage: ocproxy nodes set NAME [--cap N] [--url U] [--token T] [--label L]', ctx.opts);
      const patch: NodePatch = {
        cap: num(ctx.flags.cap),
        url: typeof ctx.flags.url === 'string' ? ctx.flags.url : undefined,
        token: typeof ctx.flags.token === 'string' ? ctx.flags.token : undefined,
        label: typeof ctx.flags.label === 'string' ? ctx.flags.label : undefined,
      };
      const node = await controlOrFail(ctx, () => updateNode(ctx, name, patch, 'cli'));
      const changed = ['cap', 'url', 'token', 'label'].filter((key) => ctx.flags[key] !== undefined);
      show(
        'nodes set',
        [
          ['name', node.name],
          ['changed', changed.join(', ') || '-'],
          ['address', node.url],
          ['cap', String(node.softCap)],
        ],
        ctx.opts,
        { name: node.name, changed, url: node.url, softCap: node.softCap, label: node.label ?? null },
      );
      return;
    }
    case 'enroll': {
      // Primary-side: accept enrollment JSON (arg or --enrollment).
      const raw = typeof ctx.flags.enrollment === 'string' ? ctx.flags.enrollment : args[1];
      if (!raw || typeof raw !== 'string') {
        fail("usage: ocproxy nodes enroll '<enrollment-json>' [--name NAME] [--cap N]", ctx.opts);
      }
      const parsed = parseNodeTokenEnrollment(raw);
      if (!parsed) fail('invalid enrollment JSON', ctx.opts);
      const enrollment: NodeEnrollment = {
        url: parsed.url,
        token: parsed.token,
        host_id: parsed.host_id,
        label: parsed.label,
        expires_at: parsed.expires_at,
      };
      const name =
        typeof ctx.flags.name === 'string' && ctx.flags.name.trim()
          ? ctx.flags.name.trim()
          : nodeNameFromEnrollmentUrl(parsed.url);
      const result = await controlOrFail(ctx, () => enrollNode(ctx, enrollment, { name, cap: num(ctx.flags.cap) }));
      show(
        'nodes enroll',
        [
          ['name', result.node.name],
          ['address', result.node.url],
          ['host_id', result.node.host_id ?? '-'],
          ['created', result.created ? 'yes' : 'no'],
          ['tokens', String(result.token_count)],
          ...(result.updated
            ? ([['note', `node already exists as '${result.node.name}'`]] as Array<[string, string]>)
            : []),
        ],
        ctx.opts,
        {
          name: result.node.name,
          url: result.node.url,
          host_id: result.node.host_id ?? null,
          created: result.created,
          updated: result.updated,
          already_exists: result.updated,
          token_count: result.token_count,
        },
      );
      return;
    }
    default:
      fail(`nodes ${sub}: unknown subcommand`, ctx.opts);
  }
}
