import { nodeNameFromEnrollmentUrl, parseNodeTokenEnrollment } from '@ocproxy/core';
import { ControlError } from '../control';
import {
  type NodeEnrollment,
  type NodePatch,
  addNode,
  enrollNode,
  nodeCapabilities,
  probeAllNodes,
  probeNodeHealth,
  publicNode,
  readNodes,
  removeNode,
  resetNodes,
  setNodeEnabled,
  testNodeConnection,
  updateNode,
} from '../control/nodes';
import type { CliContext } from '../types';
import { control, json, readBody } from './util';

function enrollmentFrom(raw: Record<string, unknown>): NodeEnrollment {
  const payload =
    typeof raw.enrollment === 'string'
      ? raw.enrollment
      : typeof raw.payload === 'object' && raw.payload
        ? JSON.stringify(raw.payload)
        : JSON.stringify(raw);
  const parsed = parseNodeTokenEnrollment(payload);
  if (!parsed) throw new ControlError('invalid enrollment JSON');
  return {
    url: parsed.url,
    token: parsed.token,
    host_id: parsed.host_id,
    label: parsed.label,
    expires_at: parsed.expires_at,
  };
}

function capOf(raw: Record<string, unknown>): number | undefined {
  return raw.cap === undefined ? undefined : (raw.cap as number);
}

/**
 * `/api/nodes*`: the dashboard side of `ocproxy nodes`, through
 * `../control/nodes.ts`. Returns null for paths it does not own.
 */
export async function handleNodesApi(ctx: CliContext, req: Request, url: URL): Promise<Response | null> {
  const path = url.pathname;
  if (path !== '/api/nodes' && !path.startsWith('/api/nodes/')) return null;

  if (path === '/api/nodes' && req.method === 'GET') {
    return json(200, { nodes: readNodes(ctx).map(publicNode) });
  }
  if (path === '/api/nodes' && req.method === 'POST') {
    const raw = await readBody(req);
    return control(async () => {
      const node = await addNode(
        ctx,
        {
          name: String(raw.name ?? ''),
          url: String(raw.url ?? ''),
          token: typeof raw.token === 'string' ? raw.token : undefined,
          label: typeof raw.label === 'string' ? raw.label : undefined,
          cap: capOf(raw),
        },
        'dashboard',
      );
      return json(200, { nodes: readNodes(ctx).map(publicNode), node: publicNode(node) });
    });
  }

  if (path === '/api/nodes/enroll' && req.method === 'POST') {
    const raw = await readBody(req);
    return control(() => {
      const enrollment = enrollmentFrom(raw);
      const name =
        typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : nodeNameFromEnrollmentUrl(enrollment.url);
      const res = enrollNode(ctx, enrollment, { name, cap: capOf(raw) });
      return json(200, {
        ok: true,
        created: res.created,
        updated: res.updated,
        already_exists: res.updated,
        message: res.updated ? `node already exists as '${res.node.name}'` : undefined,
        node: publicNode(res.node),
        token_count: res.token_count,
      });
    });
  }

  if (path === '/api/nodes/test' && req.method === 'POST') {
    const raw = await readBody(req);
    return control(async () =>
      json(
        200,
        await testNodeConnection(ctx, {
          url: String(raw.url ?? ''),
          token: typeof raw.token === 'string' ? raw.token : undefined,
        }),
      ),
    );
  }
  if (path === '/api/nodes/test') return json(405, { error: 'method not allowed' });

  const bulk = path.match(/^\/api\/nodes\/(probe|wake|reset)$/);
  if (bulk && req.method === 'POST') {
    const action = bulk[1];
    return control(async () => {
      if (action === 'reset')
        return json(200, {
          ok: true,
          ...resetNodes(ctx, undefined, 'dashboard'),
          counters: 'reset',
          cooldown: 'cleared',
        });
      const nodes = await probeAllNodes(ctx);
      return json(200, { ok: true, action, nodes });
    });
  }

  const action = path.match(/^\/api\/nodes\/([^/]+)\/(probe|wake|reset|enable|disable)$/);
  if (action && req.method === 'POST') {
    const name = decodeURIComponent(action[1] as string);
    const verb = action[2];
    return control(async () => {
      if (verb === 'enable' || verb === 'disable') {
        return json(200, { ok: true, node: publicNode(setNodeEnabled(ctx, name, verb === 'enable', 'dashboard')) });
      }
      if (verb === 'reset') {
        resetNodes(ctx, name, 'dashboard');
        return json(200, {
          ok: true,
          node: publicNode(
            readNodes(ctx).find((n) => n.name === name) as NonNullable<ReturnType<typeof readNodes>[number]>,
          ),
          counters: 'reset',
          cooldown: 'cleared',
        });
      }
      const probed = await probeNodeHealth(ctx, name);
      return json(200, {
        ok: true,
        action: verb,
        reachable: probed.reachable,
        detail: probed.detail,
        latency_ms: probed.latency_ms,
        node: publicNode(
          readNodes(ctx).find((n) => n.name === name) as NonNullable<ReturnType<typeof readNodes>[number]>,
        ),
      });
    });
  }

  const capabilities = path.match(/^\/api\/nodes\/([^/]+)\/capabilities$/);
  if (capabilities) {
    if (req.method !== 'GET') return json(405, { error: 'method not allowed' });
    const name = decodeURIComponent(capabilities[1] as string);
    return control(async () => json(200, await nodeCapabilities(ctx, name, url.searchParams.has('refresh'))));
  }

  const item = path.match(/^\/api\/nodes\/([^/]+)$/);
  if (item) {
    const name = decodeURIComponent(item[1] as string);
    if (req.method === 'PATCH') {
      const raw = await readBody(req);
      const patch: NodePatch = {};
      if (raw.url !== undefined) patch.url = raw.url as string;
      if (raw.label !== undefined) patch.label = raw.label === null ? null : String(raw.label);
      if (raw.cap !== undefined) patch.cap = raw.cap === null ? null : (raw.cap as number);
      if (raw.token !== undefined) patch.token = raw.token === null || raw.token === '' ? null : String(raw.token);
      if (raw.enabled !== undefined) patch.enabled = Boolean(raw.enabled);
      return control(() => json(200, { ok: true, node: publicNode(updateNode(ctx, name, patch, 'dashboard')) }));
    }
    if (req.method === 'DELETE') {
      return control(() => {
        try {
          return json(200, { ok: true, ...removeNode(ctx, name, 'dashboard'), nodes: readNodes(ctx).map(publicNode) });
        } catch (e) {
          if (e instanceof ControlError && e.message.endsWith('not found')) {
            return json(200, { ok: true, missing: true, nodes: readNodes(ctx).map(publicNode) });
          }
          throw e;
        }
      });
    }
    return json(405, { error: 'method not allowed' });
  }
  return json(405, { error: 'method not allowed' });
}
