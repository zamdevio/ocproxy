import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PathSet } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { presentedClientToken } from '@ocproxy/proxy/src/handler';
import { decodeGemini, encodeGemini } from '@ocproxy/proxy/src/translate/gemini';
import { decodeRequest, encodeRequest } from '@ocproxy/proxy/src/translate/ir';
import type { CliContext } from '../types';
import { readAudit } from './token';
import { clientFormats, probeUpstreamFormat, probeUpstreamsForRefresh } from './translation';

const probeDirs: string[] = [];
const outerHome = process.env.OCPROXY_HOME;

afterEach(() => {
  for (const dir of probeDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  if (outerHome === undefined) Reflect.deleteProperty(process.env, 'OCPROXY_HOME');
  else process.env.OCPROXY_HOME = outerHome;
});

function probeHome(config: Record<string, unknown>): CliContext {
  const runtime = createBunRuntimeAdapters();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-probe-'));
  probeDirs.push(root);
  process.env.OCPROXY_HOME = root;
  const paths: PathSet = {
    config: root,
    data: path.join(root, 'data'),
    state: path.join(root, 'state'),
    cache: path.join(root, 'cache'),
    logs: path.join(root, 'logs'),
    runtime: path.join(root, 'runtime'),
  };
  for (const dir of Object.values(paths)) fs.mkdirSync(dir, { recursive: true });
  const configFile = path.join(root, 'config.json');
  fs.writeFileSync(configFile, JSON.stringify(config), { mode: 0o600 });
  return { runtime, paths, configFile, flags: {}, opts: { quiet: true } };
}

describe('token inherited formats', () => {
  test('tokens inherit only passed formats from their scoped upstreams', () => {
    const cfg = {
      upstreams: {
        a: {
          type: 'openai-compatible' as const,
          formats: [
            { type: 'openai' as const, probe: 'passed' as const },
            { type: 'anthropic' as const, probe: 'failed' as const },
            { type: 'gemini' as const, probe: 'passed' as const },
          ],
        },
        b: {
          type: 'openai-compatible' as const,
          formats: [{ type: 'anthropic' as const, probe: 'passed' as const }],
        },
      },
      clients: {
        scoped: { upstreams: ['a', 'b'] },
        single: { upstream: 'b' },
      },
      rules: [],
    } as never;
    expect(clientFormats(cfg, 'scoped').sort()).toEqual(['anthropic', 'gemini', 'openai']);
    expect(clientFormats(cfg, 'single')).toEqual(['anthropic']);
    expect(clientFormats(cfg, 'missing')).toEqual([]);
  });

  test('tokens inherit the adapter native format when a provider declares none', () => {
    const cfg = {
      upstreams: {
        local: { type: 'openai-compatible' as const },
        claude: { type: 'anthropic' as const },
        google: { type: 'google' as const },
      },
      clients: { scoped: { upstreams: ['local', 'claude', 'google'] } },
      rules: [],
    } as never;
    expect(clientFormats(cfg, 'scoped').sort()).toEqual(['anthropic', 'gemini', 'openai']);
  });
});

describe('Bug A — encode(gemini) builds a full generateContent body', () => {
  test('encodes contents and generationConfig from an OpenAI-decoded IR', () => {
    const ir = decodeRequest('openai', {
      model: 'gemini-2.5-flash',
      messages: [
        { role: 'system', content: 'be brief' },
        { role: 'user', content: 'hello' },
        { role: 'assistant', content: 'hi' },
        { role: 'user', content: 'again' },
      ],
      max_tokens: 32,
    });
    const { body, dropped } = encodeRequest('gemini', ir);
    expect(body.model).toBeUndefined();
    expect(Array.isArray(body.contents)).toBe(true);
    expect(body.systemInstruction).toEqual({ parts: [{ text: 'be brief' }] });
    expect(body.contents).toEqual([
      { role: 'user', parts: [{ text: 'hello' }] },
      { role: 'model', parts: [{ text: 'hi' }] },
      { role: 'user', parts: [{ text: 'again' }] },
    ]);
    expect(body.generationConfig).toEqual({ maxOutputTokens: 32 });
    expect(dropped).not.toContain('gemini:request body (encode not implemented)');
  });

  test('encodes contents and generationConfig from an Anthropic-decoded IR', () => {
    const ir = decodeRequest('anthropic', {
      model: 'claude-sonnet-4-5',
      system: [{ type: 'text', text: 'sys' }],
      messages: [{ role: 'user', content: [{ type: 'text', text: 'ping' }] }],
      max_tokens: 16,
    });
    const { body } = encodeRequest('gemini', ir);
    expect(body.model).toBeUndefined();
    expect(body.systemInstruction).toEqual({ parts: [{ text: 'sys' }] });
    expect(body.contents).toEqual([{ role: 'user', parts: [{ text: 'ping' }] }]);
    expect(body.generationConfig).toEqual({ maxOutputTokens: 16 });
  });
});

describe('Bug B — decode(gemini) lifts model from the request URL', () => {
  test('decodeRequest accepts a URL+body pair and puts the URL model into IR.model', () => {
    const url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';
    const ir = decodeRequest('gemini', { contents: [{ role: 'user', parts: [{ text: 'ping' }] }] }, { url });
    expect(ir.model).toBe('gemini-2.5-flash');
    const prefixed = decodeRequest(
      'gemini',
      { contents: [{ role: 'user', parts: [{ text: 'ping' }] }] },
      { url: 'https://generativelanguage.googleapis.com/v1beta/models/g:m1:generateContent' },
    );
    expect(prefixed.model).toBe('g:m1');
  });
});

describe('Bug C — Gemini client auth variants', () => {
  test('Bearer, x-goog-api-key, and ?key= all extract the client token', () => {
    const body = { contents: [{ role: 'user', parts: [{ text: 'ping' }] }] };
    const base = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';
    expect(
      presentedClientToken(
        new Request(base, { method: 'POST', headers: { authorization: 'Bearer ocp_tok' } }),
        new URL(base),
      ),
    ).toBe('ocp_tok');
    expect(
      presentedClientToken(
        new Request(base, { method: 'POST', headers: { 'x-goog-api-key': 'ocp_tok' } }),
        new URL(base),
      ),
    ).toBe('ocp_tok');
    expect(
      presentedClientToken(new Request(`${base}?key=ocp_tok`, { method: 'POST' }), new URL(`${base}?key=ocp_tok`)),
    ).toBe('ocp_tok');
    expect(presentedClientToken(new Request(base, { method: 'POST' }), new URL(base))).toBe('');
  });
});

describe('tool-call fidelity — declarations and 6-cell request IR', () => {
  const declarations = [
    {
      name: 'get_weather',
      description: 'Look up weather',
      parameters: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] },
    },
  ];
  const anthropicTools = [
    { name: 'get_weather', description: 'Look up weather', input_schema: declarations[0]?.parameters },
  ];
  const openaiTools = [
    {
      type: 'function',
      function: { name: 'get_weather', description: 'Look up weather', parameters: declarations[0]?.parameters },
    },
  ];
  const geminiTools = [{ functionDeclarations: declarations }];

  test('Gemini functionDeclarations decode into canonical tools', () => {
    const ir = decodeRequest('gemini', { contents: [], tools: geminiTools });
    expect(ir.tools).toEqual(openaiTools);
    expect(ir.dropped.filter((d) => d.startsWith('gemini:tools'))).toEqual([]);
  });

  test('canonical tools encode to Gemini functionDeclarations', () => {
    const ir = decodeRequest('openai', { model: 'm', messages: [{ role: 'user', content: 'hi' }], tools: openaiTools });
    const { body, dropped } = encodeRequest('gemini', ir);
    expect(body.tools).toEqual(geminiTools);
    expect(dropped.filter((d) => d.startsWith('gemini:tools'))).toEqual([]);
  });

  const cells: Array<{
    name: string;
    from: 'openai' | 'anthropic' | 'gemini';
    to: 'openai' | 'anthropic' | 'gemini';
    body: Record<string, unknown>;
    url?: string;
    check: (body: Record<string, unknown>) => void;
  }> = [
    {
      name: 'OpenAI → Anthropic',
      from: 'openai',
      to: 'anthropic',
      body: {
        model: 'm',
        tools: openaiTools,
        messages: [
          { role: 'user', content: 'weather?' },
          {
            role: 'assistant',
            content: '',
            tool_calls: [
              { id: 'call_1', type: 'function', function: { name: 'get_weather', arguments: '{"city":"NYC"}' } },
            ],
          },
          { role: 'tool', tool_call_id: 'call_1', content: '{"temp":20}' },
        ],
      },
      check: (b) => {
        expect(b.tools).toEqual(anthropicTools);
        const msgs = b.messages as Array<Record<string, unknown>>;
        expect(JSON.stringify(msgs)).toContain('tool_use');
        expect(JSON.stringify(msgs)).toContain('call_1');
        expect(JSON.stringify(msgs)).toContain('get_weather');
        expect(JSON.stringify(msgs)).toContain('city');
        expect(JSON.stringify(msgs)).toContain('tool_result');
        expect(JSON.stringify(msgs)).toContain('temp');
      },
    },
    {
      name: 'OpenAI → Gemini',
      from: 'openai',
      to: 'gemini',
      body: {
        model: 'm',
        tools: openaiTools,
        messages: [
          { role: 'user', content: 'weather?' },
          {
            role: 'assistant',
            content: '',
            tool_calls: [
              { id: 'call_1', type: 'function', function: { name: 'get_weather', arguments: '{"city":"NYC"}' } },
            ],
          },
          { role: 'tool', tool_call_id: 'call_1', content: '{"temp":20}' },
        ],
      },
      check: (b) => {
        expect(b.tools).toEqual(geminiTools);
        expect(JSON.stringify(b.contents)).toContain('functionCall');
        expect(JSON.stringify(b.contents)).toContain('get_weather');
        expect(JSON.stringify(b.contents)).toContain('"city":"NYC"');
        expect(JSON.stringify(b.contents)).toContain('functionResponse');
        expect(JSON.stringify(b.contents)).toContain('{"temp":20}');
      },
    },
    {
      name: 'Anthropic → OpenAI',
      from: 'anthropic',
      to: 'openai',
      body: {
        model: 'm',
        tools: anthropicTools,
        messages: [
          { role: 'user', content: 'weather?' },
          {
            role: 'assistant',
            content: [{ type: 'tool_use', id: 'toolu_1', name: 'get_weather', input: { city: 'NYC' } }],
          },
          { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: '{"temp":20}' }] },
        ],
      },
      check: (b) => {
        expect(b.tools).toEqual(openaiTools);
        expect(JSON.stringify(b.messages)).toContain('toolu_1');
        expect(JSON.stringify(b.messages)).toContain('get_weather');
        expect(JSON.stringify(b.messages)).toContain('city');
        expect(JSON.stringify(b.messages)).toContain('temp');
      },
    },
    {
      name: 'Anthropic → Gemini',
      from: 'anthropic',
      to: 'gemini',
      body: {
        model: 'm',
        tools: anthropicTools,
        messages: [
          { role: 'user', content: 'weather?' },
          {
            role: 'assistant',
            content: [{ type: 'tool_use', id: 'toolu_1', name: 'get_weather', input: { city: 'NYC' } }],
          },
          { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: '{"temp":20}' }] },
        ],
      },
      check: (b) => {
        expect(b.tools).toEqual(geminiTools);
        expect(JSON.stringify(b.contents)).toContain('functionCall');
        expect(JSON.stringify(b.contents)).toContain('get_weather');
        expect(JSON.stringify(b.contents)).toContain('functionResponse');
        expect(JSON.stringify(b.contents)).toContain('{"temp":20}');
      },
    },
    {
      name: 'Gemini → OpenAI',
      from: 'gemini',
      to: 'openai',
      url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
      body: {
        tools: geminiTools,
        contents: [
          { role: 'user', parts: [{ text: 'weather?' }] },
          { role: 'model', parts: [{ functionCall: { name: 'get_weather', args: { city: 'NYC' } } }] },
          { role: 'user', parts: [{ functionResponse: { name: 'get_weather', response: { temp: 20 } } }] },
        ],
      },
      check: (b) => {
        expect(b.model).toBe('gemini-2.5-flash');
        expect(b.tools).toEqual(openaiTools);
        expect(JSON.stringify(b.messages)).toContain('tool_calls');
        expect(JSON.stringify(b.messages)).toContain('get_weather');
        expect(JSON.stringify(b.messages)).toContain('city');
        expect(JSON.stringify(b.messages)).toContain('role":"tool"');
        expect(JSON.stringify(b.messages)).toContain('temp');
      },
    },
    {
      name: 'Gemini → Anthropic',
      from: 'gemini',
      to: 'anthropic',
      url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
      body: {
        tools: geminiTools,
        contents: [
          { role: 'user', parts: [{ text: 'weather?' }] },
          { role: 'model', parts: [{ functionCall: { name: 'get_weather', args: { city: 'NYC' } } }] },
          { role: 'user', parts: [{ functionResponse: { name: 'get_weather', response: { temp: 20 } } }] },
        ],
      },
      check: (b) => {
        expect(b.model).toBe('gemini-2.5-flash');
        expect(b.tools).toEqual(anthropicTools);
        expect(JSON.stringify(b.messages)).toContain('"type":"tool_use"');
        expect(JSON.stringify(b.messages)).toContain('get_weather');
        expect(JSON.stringify(b.messages)).toContain('"type":"tool_result"');
        expect(JSON.stringify(b.messages)).toContain('temp');
      },
    },
  ];

  for (const cell of cells) {
    test(`${cell.name} preserves tool declarations, calls, and results`, () => {
      const ir = decodeRequest(cell.from, cell.body, cell.url ? { url: cell.url } : undefined);
      const { body } = encodeRequest(cell.to, ir);
      cell.check(body);
    });
  }
});

describe('Gemini response codec tool-call events', () => {
  test('decode emits tool_start/tool_args for functionCall parts', () => {
    const events = decodeGemini(
      JSON.stringify({
        candidates: [
          {
            content: {
              role: 'model',
              parts: [{ text: 'checking' }, { functionCall: { name: 'get_weather', args: { city: 'NYC' } } }],
            },
            finishReason: 'STOP',
          },
        ],
      }),
      'application/json',
    );
    expect(events.some((e) => e.type === 'text' && e.delta === 'checking')).toBe(true);
    const start = events.find((e) => e.type === 'tool_start');
    const args = events.find((e) => e.type === 'tool_args');
    expect(start).toMatchObject({ type: 'tool_start', name: 'get_weather' });
    expect(args?.type).toBe('tool_args');
    expect(JSON.parse(args && 'delta' in args ? args.delta : '{}')).toEqual({ city: 'NYC' });
    expect(events.find((e) => e.type === 'finish')).toMatchObject({ type: 'finish', reason: 'tool_use' });
  });

  test('encode emits functionCall parts from tool events', () => {
    const body = JSON.parse(
      encodeGemini(
        [
          { type: 'start', id: '', model: 'm' },
          { type: 'text', delta: 'checking' },
          { type: 'tool_start', index: 0, id: 'call_1', name: 'get_weather' },
          { type: 'tool_args', index: 0, delta: '{"city":"NYC"}' },
          { type: 'finish', reason: 'tool_use' },
        ],
        { stream: false },
      ),
    );
    expect(body.candidates[0].content.parts).toEqual([
      { text: 'checking' },
      { functionCall: { name: 'get_weather', args: { city: 'NYC' } } },
    ]);
    expect(body.candidates[0].finishReason).toBe('STOP');
  });
});

describe('doctor format refresh — re-probe stale formats', () => {
  test('re-probes only untested/failed formats and preserves passed ones', async () => {
    const calls: string[] = [];
    const ctx = probeHome({
      upstreams: {
        local: {
          type: 'openai',
          base_url: 'http://127.0.0.1:9999/v1',
          api_key: 'sk-test',
          enabled: true,
          formats: [
            { type: 'openai', probe: 'passed' },
            { type: 'anthropic', probe: 'untested' },
            { type: 'gemini', probe: 'failed' },
          ],
        },
      },
    });
    ctx.runtime.network.fetch = async (input: string | URL | Request) => {
      const url = String(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      calls.push(url);
      return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };
    const outcomes = await probeUpstreamsForRefresh(ctx);
    expect(outcomes.map((o) => `${o.format}:${o.probe}`).sort()).toEqual(['anthropic:failed', 'gemini:failed']);
    expect(calls.length).toBe(2);
    const cfg = JSON.parse(fs.readFileSync(ctx.configFile, 'utf8'));
    expect(cfg.upstreams.local.formats.find((f: { type: string }) => f.type === 'openai').probe).toBe('passed');
    const audit = readAudit(ctx)
      .map((row) => row.detail)
      .join('\n');
    expect(audit).toContain('probe anthropic:failed');
    expect(audit).toContain('probe gemini:failed');
    expect(audit).not.toContain('sk-test');
  });

  test('probes an undeclared native format and skips disabled providers', async () => {
    const calls: string[] = [];
    const ctx = probeHome({
      upstreams: {
        local: {
          type: 'openai-compatible',
          base_url: 'http://127.0.0.1:9999/v1',
          api_key: 'sk-test',
          enabled: true,
        },
        off: {
          type: 'openai-compatible',
          base_url: 'http://127.0.0.1:9998/v1',
          api_key: 'sk-off',
          enabled: false,
          formats: [{ type: 'openai', probe: 'untested' }],
        },
      },
    });
    ctx.runtime.network.fetch = async (input, init) => {
      const url = String(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      calls.push(url);
      const body = JSON.parse(String(init?.body ?? '{}')) as { model?: string };
      expect(body.model).toBe('gpt-4o-mini');
      const headers = new Headers(init?.headers);
      expect(headers.get('authorization')).toBe('Bearer sk-test');
      return new Response(JSON.stringify({ choices: [{ message: { content: '' }, finish_reason: 'stop' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };
    const outcomes = await probeUpstreamsForRefresh(ctx);
    expect(outcomes).toEqual([expect.objectContaining({ upstream: 'local', format: 'openai', probe: 'passed' })]);
    expect(calls).toEqual(['http://127.0.0.1:9999/v1/chat/completions']);
  });
});

describe('format probe model, cache, and egress', () => {
  test('uses a cached catalog model instead of a hardcoded Gemini id', async () => {
    const ctx = probeHome({
      upstreams: {
        local: {
          type: 'openai-compatible',
          base_url: 'http://127.0.0.1:9999/v1',
          api_key: 'sk-test',
        },
      },
    });
    fs.mkdirSync(path.join(ctx.paths.cache, 'models'), { recursive: true });
    fs.writeFileSync(path.join(ctx.paths.cache, 'models', 'local.json'), JSON.stringify(['cached-model']));
    let sentModel = '';
    ctx.runtime.network.fetch = async (_input, init) => {
      sentModel = (JSON.parse(String(init?.body ?? '{}')) as { model?: string }).model ?? '';
      const headers = new Headers(init?.headers);
      expect(headers.get('x-custom')).toBeNull();
      return new Response(JSON.stringify({ choices: [{ message: { content: 'pong' }, finish_reason: 'stop' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };
    const outcome = await probeUpstreamFormat(ctx, 'local', 'openai');
    expect(sentModel).toBe('cached-model');
    expect(outcome.model).toBe('cached-model');
    expect(outcome.probe).toBe('passed');
  });

  test('sends probes through configured egress', async () => {
    const ctx = probeHome({
      egress: 'http://127.0.0.1:9050',
      upstreams: {
        local: {
          type: 'openai-compatible',
          base_url: 'http://127.0.0.1:9999/v1',
          api_key: 'sk-test',
          headers: { 'x-custom': 'yes' },
          default_model: 'local-model',
        },
      },
    });
    const proxied: string[] = [];
    ctx.runtime.network.fetch = async () => {
      throw new Error('direct fetch should not run');
    };
    ctx.runtime.network.fetchViaProxy = async (input, init, proxyUrl) => {
      proxied.push(proxyUrl);
      const headers = new Headers(init?.headers);
      expect(headers.get('x-custom')).toBe('yes');
      expect((JSON.parse(String(init?.body ?? '{}')) as { model?: string }).model).toBe('local-model');
      return new Response(JSON.stringify({ choices: [{ message: { content: 'pong' }, finish_reason: 'stop' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };
    const outcome = await probeUpstreamFormat(ctx, 'local', 'openai');
    expect(proxied).toEqual(['http://127.0.0.1:9050']);
    expect(outcome.probe).toBe('passed');
  });
});

describe('tool-call fidelity matrix — extended coverage', () => {
  const decl = {
    name: 'lookup',
    description: 'Lookup a key',
    parameters: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'] },
  };
  const calls = [
    { id: 'call_a', type: 'function', function: { name: 'lookup', arguments: '{"key":"a"}' } },
    { id: 'call_b', type: 'function', function: { name: 'lookup', arguments: '{"key":"b"}' } },
  ];
  const openaiMessages = [
    { role: 'user', content: 'two lookups' },
    { role: 'assistant', content: '', tool_calls: calls },
    { role: 'tool', tool_call_id: 'call_a', content: '{"value":1}' },
    { role: 'tool', tool_call_id: 'call_b', content: '{"value":2}' },
  ];

  test('parallel tool calls and ordered results survive OpenAI → Gemini → Anthropic', () => {
    const first = encodeRequest(
      'gemini',
      decodeRequest('openai', { model: 'm', tools: [{ type: 'function', function: decl }], messages: openaiMessages }),
    );
    const contents = first.body.contents as Array<{ role: string; parts: Array<Record<string, unknown>> }>;
    const modelTurn = contents.find((c) => c.role === 'model');
    const fnCalls = modelTurn?.parts.filter((p) => p.functionCall) ?? [];
    expect(fnCalls).toHaveLength(2);
    const responseParts = contents
      .filter((c) => c.role === 'user')
      .flatMap((c) => c.parts)
      .filter((p) => p.functionResponse);
    expect(responseParts).toHaveLength(2);
    expect(JSON.stringify(responseParts)).toContain('lookup');
    expect(JSON.stringify(responseParts)).toContain('"value":1');
    expect(JSON.stringify(responseParts)).toContain('"value":2');
    const viaGemini = decodeRequest('gemini', first.body);
    const anthropic = encodeRequest('anthropic', viaGemini);
    const msgs = anthropic.body.messages as Array<Record<string, unknown>>;
    const toolUses = JSON.stringify(msgs).match(/"type":"tool_use"/g) ?? [];
    const toolResults = JSON.stringify(msgs).match(/"type":"tool_result"/g) ?? [];
    expect(toolUses).toHaveLength(2);
    expect(toolResults).toHaveLength(2);
  });

  test('tool declarations with missing/invalid schemas are recorded in dropped', () => {
    const ir = decodeRequest('gemini', {
      contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
      tools: [{ functionDeclarations: [{ name: 'ok', parameters: { type: 'object' } }, { description: 'no name' }] }],
    });
    expect(ir.tools).toHaveLength(1);
    expect(ir.dropped).toContain('gemini:functionDeclaration without name');
    const encoded = encodeRequest('gemini', ir);
    expect(encoded.body.tools).toEqual([{ functionDeclarations: [{ name: 'ok', parameters: { type: 'object' } }] }]);
  });

  test('Gemini response tool calls round-trip through the neutral event union', () => {
    const events = decodeGemini(
      JSON.stringify({
        candidates: [
          {
            content: { role: 'model', parts: [{ functionCall: { name: 'lookup', args: { key: 'a' } } }] },
            finishReason: 'STOP',
          },
        ],
      }),
      'application/json',
    );
    expect(events.filter((e) => e.type === 'tool_start')).toHaveLength(1);
    expect(events.find((e) => e.type === 'finish')).toMatchObject({ reason: 'tool_use' });
  });
});
