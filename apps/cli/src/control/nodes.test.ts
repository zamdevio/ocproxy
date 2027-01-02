import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PathSet } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { ControlError } from '.';
import { handleNodesApi } from '../api/nodes';
import type { CliContext } from '../types';
import {
  addNode,
  enrollNode,
  nodeCapabilities,
  nodeCounts,
  probeNodeHealth,
  publicNode,
  readNodes,
  removeNode,
  resetNodes,
  setNodeEnabled,
  testNodeConnection,
  updateNode,
} from './nodes';

const dirs: string[] = [];
const runtime = createBunRuntimeAdapters();

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function home(): CliContext {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-nodes-'));
  dirs.push(root);
  const paths: PathSet = {
    config: root,
    data: path.join(root, 'data'),
    state: path.join(root, 'state'),
    cache: path.join(root, 'cache'),
    logs: path.join(root, 'logs'),
    runtime: path.join(root, 'runtime'),
  };
  for (const dir of Object.values(paths)) fs.mkdirSync(dir, { recursive: true });
  return { runtime, paths, configFile: path.join(root, 'config.json'), flags: {}, opts: { quiet: true } };
}

const request = (url: string, method: string, body?: unknown) =>
  new Request(`http://127.0.0.1${url}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
  });

async function api(ctx: CliContext, method: string, url: string, body?: unknown) {
  const res = (await handleNodesApi(ctx, request(url, method, body), new URL(`http://127.0.0.1${url}`))) as Response;
  return { status: res.status, body: (await res.json()) as any };
}

describe('nodes control', () => {
  test('add validates name and URL, rejects duplicates, hides tokens in public view', async () => {
    const ctx = home();
    const node = await addNode(
      ctx,
      { name: 'worker1', url: 'http://127.0.0.1:7410/', cap: 200, token: 'secret-token-value', label: 'desk' },
      'cli',
    );
    expect(node.url).toBe('http://127.0.0.1:7410');
    expect(node.softCap).toBe(200);
    const view = publicNode(node);
    expect(view.has_token).toBe(true);
    expect(view.token_count).toBe(1);
    expect(view.tokens?.[0]?.prefix).toBe('secret-token');
    expect(JSON.stringify(view)).not.toContain('secret-token-value');
    await expect(addNode(ctx, { name: 'worker1', url: 'http://other:7410' }, 'cli')).rejects.toThrow(/already exists/);
    await expect(addNode(ctx, { name: 'bad name', url: 'http://other:7410' }, 'cli')).rejects.toThrow(ControlError);
    await expect(addNode(ctx, { name: 'ok', url: 'ftp://other' }, 'cli')).rejects.toThrow(/http/);
    await expect(addNode(ctx, { name: 'ok', url: 'http://other', cap: 0 }, 'cli')).rejects.toThrow(/cap/);
  });

  test('enroll merges by host_id and keeps multiple tokens', () => {
    const ctx = home();
    const first = enrollNode(
      ctx,
      { url: 'http://127.0.0.1:7410', token: 'tok-1', host_id: 'host-abc', label: 'box' },
      { name: 'from-url', cap: 120 },
    );
    expect(first.created).toBe(true);
    expect(first.node.name).toBe('from-url');
    const second = enrollNode(
      ctx,
      { url: 'http://127.0.0.1:7411', token: 'tok-2', host_id: 'host-abc' },
      { name: 'different-name' },
    );
    expect(second.updated).toBe(true);
    expect(second.node.name).toBe('from-url');
    expect(second.token_count).toBe(2);
    expect(second.node.url).toBe('http://127.0.0.1:7411');
    expect(() =>
      enrollNode(ctx, { url: 'http://other', token: 'tok-3', host_id: 'other-host' }, { name: 'from-url' }),
    ).toThrow(ControlError);
  });

  test('update, enable, reset, and remove share one code path', async () => {
    const ctx = home();
    await addNode(ctx, { name: 'n1', url: 'http://127.0.0.1:7410', token: 'tok-1' }, 'cli');
    const updated = updateNode(ctx, 'n1', { cap: 30, label: 'new', token: null }, 'cli');
    expect(updated.softCap).toBe(30);
    expect(updated.label).toBe('new');
    expect(updated.token).toBeUndefined();
    expect(setNodeEnabled(ctx, 'n1', false, 'cli').enabled).toBe(false);
    expect(nodeCounts(readNodes(ctx)).disabled).toBe(1);
    expect(() => updateNode(ctx, 'n1', {}, 'cli')).toThrow('nothing to update');
    expect(() => updateNode(ctx, 'missing', { cap: 10 }, 'cli')).toThrow('not found');
    resetNodes(ctx, 'n1', 'cli');
    expect(readNodes(ctx)[0]?.usedToday).toBe(0);
    expect(removeNode(ctx, 'n1', 'cli')).toEqual({ remaining: 0 });
    expect(() => removeNode(ctx, 'n1', 'cli')).toThrow('not found');
  });

  test('auto label falls back to the fingerprint hostname and user', () => {
    const node = {
      name: 'n1',
      url: 'http://127.0.0.1:7410',
      enabled: true,
      softCap: 150,
      usedToday: 0,
      cooldownUntil: 0,
      fingerprint: { os: 'linux', arch: 'x64', hostname: 'box', user: 'me', host_id: 'h1' },
    };
    expect(publicNode(node).auto_label).toBe('box · me');
    expect(publicNode(node).display_label).toBe('box · me');
    expect(publicNode({ ...node, label: 'ME' }).display_label).toBe('ME');
  });

  test('node capabilities groups advertised providers/models and serves the shared API', async () => {
    const ctx = home();
    await addNode(ctx, { name: 'caps', url: 'http://127.0.0.1:7410', token: 'tok-caps' }, 'cli');
    ctx.runtime.network.fetch = async () =>
      Response.json({
        data: [
          { id: 'gpt-4o', provider: 'openai', owned_by: 'main' },
          { id: 'demo-fast', provider: 'openai', owned_by: 'main' },
          { id: 'claude', provider: 'anthropic', owned_by: 'main' },
        ],
      });
    const caps = await nodeCapabilities(ctx, 'caps');
    expect(caps.ok).toBe(true);
    expect(caps.model_count).toBe(3);
    expect(caps.providers).toEqual([
      { upstream: 'main', providerType: 'anthropic', models: ['claude'] },
      { upstream: 'main', providerType: 'openai', models: ['demo-fast', 'gpt-4o'] },
    ]);
    const viaApi = await api(ctx, 'GET', '/api/nodes/caps/capabilities');
    expect(viaApi.status).toBe(200);
    expect(viaApi.body.model_count).toBe(3);
    expect((await api(ctx, 'GET', '/api/nodes/missing/capabilities')).status).toBe(404);
  });

  test('test connection checks health and advertises providers/models before adding', async () => {
    const ctx = home();
    ctx.runtime.network.fetch = async (input) => {
      const pathname = new URL(String(input)).pathname;
      if (pathname === '/health') return Response.json({ ok: true });
      if (pathname === '/api/node-info') {
        return Response.json({ os: 'linux', arch: 'x64', hostname: 'box', user: 'me', host_id: 'h-box' });
      }
      return Response.json({ data: [{ id: 'demo-chat', provider: 'openai', owned_by: 'main' }] });
    };
    const result = await testNodeConnection(ctx, { url: 'http://127.0.0.1:7410', token: 'tok-test' });
    expect(result.ok).toBe(true);
    expect(result.detail).toBe('HTTP 200');
    expect(result.auto_label).toBe('box · me');
    expect(result.models_ok).toBe(true);
    expect(result.model_count).toBe(1);
    expect(result.providers).toEqual([{ upstream: 'main', providerType: 'openai', models: ['demo-chat'] }]);

    const viaApi = await api(ctx, 'POST', '/api/nodes/test', { url: 'http://127.0.0.1:7410', token: 'tok-test' });
    expect(viaApi.status).toBe(200);
    expect(viaApi.body.ok).toBe(true);
    expect((await api(ctx, 'POST', '/api/nodes/test', { url: 'ftp://bad' })).status).toBe(400);
  });

  test('single probe persists lastProbe and cooldown for the node card', async () => {
    const ctx = home();
    await addNode(ctx, { name: 'n2', url: 'http://127.0.0.1:7410', token: 'tok-2' }, 'cli');
    ctx.runtime.network.fetch = async (input) => {
      const pathname = new URL(String(input)).pathname;
      if (pathname === '/health') return Response.json({ ok: true });
      return Response.json({ host_id: 'host-n2', hostname: 'worker' });
    };
    const result = await probeNodeHealth(ctx, 'n2');
    expect(result.reachable).toBe(true);
    const stored = readNodes(ctx).find((node) => node.name === 'n2');
    expect(stored?.lastProbe?.ok).toBe(true);
    expect(stored?.lastProbe?.detail).toBe('HTTP 200');
    expect(stored?.cooldownUntil).toBe(0);
  });

  test('API covers add, enroll, actions, patch, and delete', async () => {
    const ctx = home();
    const created = await api(ctx, 'POST', '/api/nodes', {
      name: 'n1',
      url: 'http://127.0.0.1:7410',
      cap: 100,
      token: 'a-secret-token',
    });
    expect(created.status).toBe(200);
    expect(created.body.node.softCap).toBe(100);
    expect(created.status).toBe(200);
    expect((await api(ctx, 'POST', '/api/nodes', { name: 'n1', url: 'http://other' })).status).toBe(400);
    const enrollPayload = JSON.stringify({
      v: 1,
      kind: 'ocproxy-node-link',
      url: 'http://127.0.0.1:7410',
      token: 'tok-2',
    });
    const enrolled = await api(ctx, 'POST', '/api/nodes/enroll', { enrollment: enrollPayload, name: 'n1' });
    expect(enrolled.status).toBe(200);
    expect(enrolled.body.already_exists).toBe(true);
    expect(enrolled.body.node.name).toBe('n1');
    expect((await api(ctx, 'POST', '/api/nodes/enroll', { enrollment: '{}' })).status).toBe(400);
    expect((await api(ctx, 'POST', '/api/nodes/n1/disable')).body.node.enabled).toBe(false);
    expect((await api(ctx, 'POST', '/api/nodes/reset')).body.reset).toBe(1);
    expect((await api(ctx, 'PATCH', '/api/nodes/n1', { cap: 50, token: null })).body.node.softCap).toBe(50);
    expect((await api(ctx, 'PATCH', '/api/nodes/n1', { cap: 0 })).status).toBe(400);
    expect((await api(ctx, 'DELETE', '/api/nodes/n1')).body.nodes).toEqual([]);
    expect((await api(ctx, 'DELETE', '/api/nodes/n1')).body.missing).toBe(true);
    expect([400, 404]).toContain((await api(ctx, 'POST', '/api/nodes/probe')).status);
    expect(await handleNodesApi(ctx, request('/api/other', 'GET'), new URL('http://h/api/other'))).toBeNull();
  });
});
