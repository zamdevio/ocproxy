import { describe, expect, test } from 'bun:test';
import { decodeAnthropic, encodeAnthropic, encodeAnthropicJson, encodeAnthropicSse } from './anthropic';
import { anthropicErrorBody, errorKindForStatus } from './errors';
import type { StreamEvent } from './events';
import { decodeGemini, encodeGemini } from './gemini';
import {
  decode,
  encode,
  estimateRequestTokens,
  selectFormat,
  translateError,
  translateRequest,
  translateResponse,
} from './index';
import { decodeRequest, encodeRequest } from './ir';
import { decodeOpenai, encodeOpenai } from './openai';
import { anthropicToOpenai } from './request';
import { translateSseStream } from './stream';

describe('anthropicToOpenai', () => {
  test('maps system, text, tool use, tool results, images, and options', () => {
    const { body, dropped } = anthropicToOpenai({
      model: 'claude-sonnet',
      max_tokens: 128,
      system: [{ type: 'text', text: 'be brief' }],
      temperature: 0.2,
      top_p: 0.9,
      top_k: 5,
      stop_sequences: ['a', 'b', 'c', 'd', 'e'],
      metadata: { user_id: 'u1', extra: 'x' },
      thinking: { budget_tokens: 8000 },
      stream: true,
      tools: [
        { name: 'read', description: 'read file', input_schema: { type: 'object' } },
        { type: 'web_search_20250305', name: 'web_search' },
      ],
      tool_choice: { type: 'tool', name: 'read', disable_parallel_tool_use: true },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAA' } },
            { type: 'text', text: 'what is this?' },
          ],
        },
        {
          role: 'assistant',
          content: [
            { type: 'thinking', thinking: 'secret', signature: 'ocproxy:stale' },
            { type: 'text', text: 'reading' },
            { type: 'tool_use', id: 'toolu_1', name: 'read', input: { path: 'a.txt' } },
          ],
        },
        {
          role: 'user',
          content: [
            { type: 'tool_result', tool_use_id: 'toolu_1', content: 'hello', is_error: true },
            { type: 'text', text: 'again' },
          ],
        },
      ],
    });
    const out = body as Record<string, unknown>;
    expect(out.model).toBe('claude-sonnet');
    expect(out.max_tokens).toBe(128);
    expect(out.stream).toBe(true);
    expect(out.stream_options).toEqual({ include_usage: true });
    expect(out.reasoning_effort).toBe('medium');
    expect(out.stop).toEqual(['a', 'b', 'c', 'd']);
    expect(out.user).toBe('u1');
    expect(out.parallel_tool_calls).toBe(false);
    expect(out.tool_choice).toEqual({ type: 'function', function: { name: 'read' } });
    expect(out.tools).toEqual([
      { type: 'function', function: { name: 'read', description: 'read file', parameters: { type: 'object' } } },
    ]);
    const messages = out.messages as Array<Record<string, unknown>>;
    expect(messages[0]).toEqual({ role: 'system', content: 'be brief' });
    expect(messages[1]?.content).toEqual([
      { type: 'image_url', image_url: { url: 'data:image/png;base64,AAA' } },
      { type: 'text', text: 'what is this?' },
    ]);
    expect(messages[2]?.content).toBe('reading');
    expect(messages[2]?.tool_calls).toEqual([
      { id: 'toolu_1', type: 'function', function: { name: 'read', arguments: '{"path":"a.txt"}' } },
    ]);
    expect(messages[3]).toEqual({ role: 'tool', tool_call_id: 'toolu_1', content: 'Error: hello' });
    expect(messages[4]).toEqual({ role: 'user', content: 'again' });
    expect(dropped).toContain('top_k');
    expect(dropped).toContain('metadata');
    expect(dropped.some((d) => d.includes('web_search'))).toBe(true);
    expect(dropped.some((d) => d.includes('thinking'))).toBe(true);
    expect(dropped.some((d) => d.includes('stop_sequences'))).toBe(true);
  });
});

describe('request normalization across translation', () => {
  test('Anthropic tool_result-only turn does not create an empty OpenAI user message', () => {
    const out = anthropicToOpenai({
      model: 'm',
      max_tokens: 16,
      messages: [
        { role: 'user', content: 'weather?' },
        {
          role: 'assistant',
          content: [{ type: 'tool_use', id: 'toolu_1', name: 'get_weather', input: { city: 'NYC' } }],
        },
        { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: '{"temp":20}' }] },
      ],
    });
    const messages = out.body.messages as Array<Record<string, unknown>>;
    expect(messages).toEqual([
      { role: 'user', content: 'weather?' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          { id: 'toolu_1', type: 'function', function: { name: 'get_weather', arguments: '{"city":"NYC"}' } },
        ],
      },
      { role: 'tool', tool_call_id: 'toolu_1', content: '{"temp":20}' },
    ]);
    expect(out.dropped.some((item) => item.includes('tool_use') || item.includes('tool_result'))).toBe(false);
  });

  test('Gemini functionCall-only turn becomes a null-content OpenAI assistant message', () => {
    const ir = decodeRequest('gemini', {
      contents: [
        { role: 'user', parts: [{ text: 'weather?' }] },
        { role: 'model', parts: [{ functionCall: { name: 'get_weather', args: { city: 'NYC' } } }] },
      ],
    });
    const body = encodeRequest('openai', ir).body as { messages: Array<Record<string, unknown>> };
    expect(body.messages[1]?.role).toBe('assistant');
    expect(body.messages[1]?.content).toBeNull();
    expect(body.messages[1]?.tool_calls).toHaveLength(1);
  });

  test('OpenAI parallel tool results merge into one alternating Anthropic user turn', () => {
    const ir = decodeRequest('openai', {
      model: 'm',
      messages: [
        { role: 'user', content: 'two lookups' },
        {
          role: 'assistant',
          content: '',
          tool_calls: [
            { id: 'call_a', type: 'function', function: { name: 'lookup', arguments: '{"key":"a"}' } },
            { id: 'call_b', type: 'function', function: { name: 'lookup', arguments: '{"key":"b"}' } },
          ],
        },
        { role: 'tool', tool_call_id: 'call_a', content: '{"value":1}' },
        { role: 'tool', tool_call_id: 'call_b', content: '{"value":2}' },
      ],
    });
    const body = encodeRequest('anthropic', ir).body as { messages: Array<Record<string, unknown>> };
    expect(body.messages.map((message) => message.role)).toEqual(['user', 'assistant', 'user']);
    const toolResults = body.messages[2]?.content as Array<Record<string, unknown>>;
    expect(toolResults).toHaveLength(2);
    expect(toolResults.every((block) => block.type === 'tool_result')).toBe(true);
    const toolUses = body.messages[1]?.content as Array<Record<string, unknown>>;
    expect(toolUses.filter((block) => block.type === 'tool_use')).toHaveLength(2);
    expect(toolUses.some((block) => block.type === 'text' && block.text === '')).toBe(false);
  });

  test('translateError uses the Gemini error shape for google', () => {
    expect(translateError('gemini', 429, 'slow down')).toEqual({
      error: { code: 429, message: 'slow down', status: 'RATE_LIMIT_ERROR' },
    });
  });
});

describe('openai-wire', () => {
  test('decodes SSE text, reasoning, parallel tool calls, usage, and finish', () => {
    const sse = [
      'data: {"id":"c1","model":"m","choices":[{"index":0,"delta":{"role":"assistant","reasoning_content":"hmm"},"finish_reason":null}]}',
      'data: {"id":"c1","model":"m","choices":[{"index":0,"delta":{"content":"hi"},"finish_reason":null}]}',
      'data: {"id":"c1","model":"m","choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"a","arguments":"{\\"x\\":1}"}}]},"finish_reason":null}]}',
      'data: {"id":"c1","model":"m","choices":[{"index":0,"delta":{"tool_calls":[{"index":1,"id":"call_2","type":"function","function":{"name":"b","arguments":"{\\"y\\":2}"}}]},"finish_reason":"tool_calls"}],"usage":{"prompt_tokens":10,"completion_tokens":4}}',
      'data: [DONE]',
      '',
    ].join('\n');
    const events = decodeOpenai(sse, 'text/event-stream');
    expect(events[0]).toEqual({ type: 'start', id: 'c1', model: 'm' });
    expect(events.filter((e) => e.type === 'reasoning')).toEqual([{ type: 'reasoning', delta: 'hmm' }]);
    expect(events.filter((e) => e.type === 'text')).toEqual([{ type: 'text', delta: 'hi' }]);
    expect(events.filter((e) => e.type === 'tool_start')).toHaveLength(2);
    expect(events.filter((e) => e.type === 'usage')).toEqual([{ type: 'usage', input: 10, output: 4 }]);
    expect(events.at(-1)).toEqual({ type: 'finish', reason: 'tool_use' });
    const encoded = encodeAnthropic(events, { stream: true, inputTokens: 10 });
    expect(encoded).toContain('event: message_start');
    expect(encoded).toContain('"type":"thinking_delta"');
    expect(encoded).toContain('"type":"text_delta"');
    expect(encoded).toContain('"type":"input_json_delta"');
    expect(encoded).toContain('event: message_stop');
  });

  test('decodes JSON completion and buffers name-only tool chunks', () => {
    const json = JSON.stringify({
      id: 'c2',
      model: 'm',
      choices: [{ message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
    });
    expect(decodeOpenai(json, 'application/json')).toEqual([
      { type: 'start', id: 'c2', model: 'm' },
      { type: 'text', delta: 'ok' },
      { type: 'finish', reason: 'stop' },
    ]);
    const events = decodeOpenai(
      [
        'data: {"id":"c3","model":"m","choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"name":"lookup"}}]},"finish_reason":null}]}',
        'data: {"id":"c3","model":"m","choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{}"}}]},"finish_reason":"tool_calls"}]}',
        'data: [DONE]',
      ].join('\n'),
      'text/event-stream',
    );
    expect(events.some((e) => e.type === 'tool_start')).toBe(true);
    expect(events.some((e) => e.type === 'tool_args')).toBe(true);
  });

  test('encodes events to OpenAI JSON completion', () => {
    const events: StreamEvent[] = [
      { type: 'start', id: 'c4', model: 'm' },
      { type: 'text', delta: 'hello' },
      { type: 'finish', reason: 'stop' },
    ];
    const parsed = JSON.parse(encodeOpenai(events, { stream: false })) as {
      choices: Array<{ message: { content: string } }>;
    };
    expect(parsed.choices[0]?.message.content).toBe('hello');
  });
});

describe('anthropic-wire', () => {
  test('decodes Anthropic SSE and JSON into events and re-encodes', () => {
    const sse = [
      'event: message_start',
      'data: {"type":"message_start","message":{"id":"msg_1","model":"claude","usage":{"input_tokens":7}}}',
      'event: content_block_start',
      'data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}',
      'event: content_block_delta',
      'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"hey"}}',
      'event: content_block_stop',
      'data: {"type":"content_block_stop","index":0}',
      'event: content_block_start',
      'data: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_9","name":"bash","input":{}}}',
      'event: content_block_delta',
      'data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"cmd\\":\\"ls\\"}"}}',
      'event: content_block_stop',
      'data: {"type":"content_block_stop","index":1}',
      'event: message_delta',
      'data: {"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":3}}',
      'event: message_stop',
      'data: {"type":"message_stop"}',
      '',
    ].join('\n');
    const events = decodeAnthropic(sse);
    expect(events[0]).toEqual({ type: 'start', id: 'msg_1', model: 'claude' });
    expect(events.filter((e) => e.type === 'text')).toEqual([{ type: 'text', delta: 'hey' }]);
    expect(events.filter((e) => e.type === 'tool_start')).toEqual([
      { type: 'tool_start', index: 1, id: 'toolu_9', name: 'bash' },
    ]);
    expect(events.filter((e) => e.type === 'tool_args')).toEqual([
      { type: 'tool_args', index: 1, delta: '{"cmd":"ls"}' },
    ]);
    expect(events.at(-1)).toEqual({ type: 'finish', reason: 'tool_use', stopSequence: undefined });
    const openai = encodeOpenai(events, { stream: false });
    const parsed = JSON.parse(openai) as {
      choices: Array<{ message: { tool_calls: Array<{ function: { arguments: string } }> } }>;
    };
    expect(parsed.choices[0]?.message.tool_calls?.[0]?.function.arguments).toBe('{"cmd":"ls"}');
  });

  test('encodes Anthropic SSE in strict block order', () => {
    const events: StreamEvent[] = [
      { type: 'start', id: 'msg_2', model: 'claude' },
      { type: 'reasoning', delta: 'think', signature: 'ocproxy:openai' },
      { type: 'text', delta: 'answer' },
      { type: 'usage', input: 9, output: 2 },
      { type: 'finish', reason: 'stop' },
    ];
    const out = encodeAnthropicSse(events, 9);
    expect(out.indexOf('message_start')).toBeLessThan(out.indexOf('content_block_start'));
    expect(out.indexOf('thinking_delta')).toBeLessThan(out.indexOf('text_delta'));
    expect(out.indexOf('content_block_stop')).toBeLessThan(out.indexOf('message_delta'));
    expect(out.indexOf('message_delta')).toBeLessThan(out.indexOf('message_stop'));
    expect(out).toContain('"signature":"ocproxy:openai"');
  });
});

describe('errors', () => {
  test('maps error statuses to Anthropic and OpenAI bodies', () => {
    expect(errorKindForStatus(429)).toBe('rate_limit_error');
    expect(errorKindForStatus(529)).toBe('overloaded_error');
    expect(errorKindForStatus(401)).toBe('authentication_error');
    expect(translateError('openai', 429, 'slow down')).toEqual({
      error: { message: 'slow down', type: 'rate_limit_error', code: 'rate_limit_error' },
    });
    expect(translateError('anthropic', 401, 'bad token')).toEqual({
      type: 'error',
      error: { type: 'authentication_error', message: 'bad token' },
    });
    expect(estimateRequestTokens({ messages: [{ role: 'user', content: 'hi' }] }, ['top_k'])).toBeGreaterThan(0);
    expect(anthropicErrorBody(429, 'slow down')).toEqual({
      type: 'error',
      error: { type: 'rate_limit_error', message: 'slow down' },
    });
    expect(
      encodeAnthropic([{ type: 'error', status: 429, kind: 'rate_limit_error', message: 'slow down' }], {
        stream: true,
        inputTokens: 0,
      }),
    ).toContain('"type":"rate_limit_error"');
    expect(
      translateResponse('openai', 'anthropic', '{"error":{"message":"slow down","status":429}}', 'application/json', {
        stream: false,
        inputTokens: 0,
      }),
    ).toEqual({
      body: JSON.stringify({ type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } }),
      contentType: 'application/json',
      dropped: [],
    });
  });
});

describe('provider registry and two-mode selection', () => {
  test('decode/encode work across all declared formats through StreamEvent IR', () => {
    const openai = JSON.stringify({
      id: 'chatcmpl-1',
      model: 'm',
      choices: [{ index: 0, message: { role: 'assistant', content: 'hello' }, finish_reason: 'stop' }],
    });
    const events = decode('openai', openai, 'application/json');
    expect(events.some((e) => e.type === 'text' && e.delta === 'hello')).toBe(true);
    const anthropic = encode('anthropic', events, { stream: false, inputTokens: 4 });
    expect(JSON.parse(anthropic).content[0]).toEqual({ type: 'text', text: 'hello' });
    const gemini = encode('gemini', events, { stream: false });
    expect(JSON.parse(gemini).candidates[0].content.parts[0]).toEqual({ text: 'hello' });
    expect(decode('gemini', gemini, 'application/json').some((e) => e.type === 'text' && e.delta === 'hello')).toBe(
      true,
    );
  });

  test('selectFormat chooses native, or a deterministic conversion target', () => {
    const base = { type: 'openai-compatible' as const };
    expect(selectFormat('openai', { ...base, formats: [{ type: 'openai', probe: 'passed' }] })).toEqual({
      kind: 'native',
      format: 'openai',
    });
    expect(selectFormat('anthropic', { ...base, formats: [{ type: 'openai', probe: 'passed' }] })).toEqual({
      kind: 'convert',
      from: 'anthropic',
      to: 'openai',
    });
    expect(selectFormat('anthropic', { ...base, formats: [{ type: 'openai', probe: 'failed' }] }).kind).toBe('none');
    expect(selectFormat('openai', { ...base })).toEqual({ kind: 'native', format: 'openai' });
    expect(selectFormat('anthropic', { type: 'anthropic' })).toEqual({ kind: 'native', format: 'anthropic' });
    expect(selectFormat('gemini', { type: 'google' })).toEqual({ kind: 'native', format: 'gemini' });
    expect(selectFormat('anthropic', { ...base })).toEqual({ kind: 'convert', from: 'anthropic', to: 'openai' });
    expect(
      selectFormat('gemini', {
        ...base,
        formats: [
          { type: 'openai', probe: 'passed' },
          { type: 'anthropic', probe: 'passed' },
        ],
      }),
    ).toEqual({ kind: 'convert', from: 'gemini', to: 'openai' });
    expect(
      selectFormat('openai', {
        type: 'anthropic',
        formats: [
          { type: 'openai', probe: 'passed' },
          { type: 'anthropic', probe: 'passed' },
        ],
      }),
    ).toEqual({ kind: 'native', format: 'openai' });
    expect(
      selectFormat('gemini', {
        type: 'anthropic',
        formats: [
          { type: 'openai', probe: 'passed' },
          { type: 'anthropic', probe: 'passed' },
        ],
      }),
    ).toEqual({ kind: 'convert', from: 'gemini', to: 'anthropic' });
    expect(
      selectFormat('gemini', {
        type: 'openai-compatible',
        formats: [
          { type: 'anthropic', probe: 'passed' },
          { type: 'gemini', probe: 'passed' },
        ],
      }),
    ).toEqual({ kind: 'native', format: 'gemini' });
    expect(
      selectFormat('openai', {
        type: 'google',
        formats: [
          { type: 'anthropic', probe: 'passed' },
          { type: 'gemini', probe: 'passed' },
        ],
      }),
    ).toEqual({ kind: 'convert', from: 'openai', to: 'gemini' });
    expect(
      selectFormat('gemini', {
        type: 'openai-compatible',
        formats: [
          { type: 'anthropic', probe: 'passed' },
          { type: 'openai', probe: 'failed' },
        ],
      }),
    ).toEqual({ kind: 'convert', from: 'gemini', to: 'anthropic' });
  });

  test('request IR converts Anthropic to OpenAI and OpenAI to Anthropic without pair converters', () => {
    const anthropicReq = {
      model: 'claude',
      max_tokens: 64,
      system: 'be brief',
      messages: [{ role: 'user', content: 'hi' }],
    };
    const openai = translateRequest('anthropic', 'openai', anthropicReq);
    expect(openai.body.messages).toEqual([
      { role: 'system', content: 'be brief' },
      { role: 'user', content: 'hi' },
    ]);
    const back = translateRequest('openai', 'anthropic', openai.body as Record<string, unknown>);
    expect(back.body.system).toEqual([{ type: 'text', text: 'be brief' }]);
    expect(back.body.messages).toEqual([{ role: 'user', content: 'hi' }]);
  });

  test('Gemini JSON and SSE decode to events', () => {
    const json = JSON.stringify({
      candidates: [{ content: { role: 'model', parts: [{ text: 'hi' }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2 },
    });
    const events = decode('gemini', json, 'application/json');
    expect(events).toContainEqual({ type: 'text', delta: 'hi' });
    expect(events).toContainEqual({ type: 'usage', input: 5, output: 2, cacheRead: undefined });
    const sse = `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'a' }] } }] })}\n\n`;
    expect(decode('gemini', sse, 'text/event-stream').some((e) => e.type === 'text')).toBe(true);
  });
});

describe('stream and parameter fidelity', () => {
  test('encodeAnthropicSse gives parallel tool calls distinct block indices', () => {
    const sse = encodeAnthropicSse(
      [
        { type: 'start', id: 'msg_1', model: 'm' },
        { type: 'tool_start', index: 0, id: 'toolu_1', name: 'a' },
        { type: 'tool_args', index: 0, delta: '{"x":1}' },
        { type: 'tool_start', index: 1, id: 'toolu_2', name: 'b' },
        { type: 'tool_args', index: 1, delta: '{"y":2}' },
        { type: 'finish', reason: 'tool_use' },
      ],
      5,
    );
    const starts = sse
      .split('\n\n')
      .filter((line) => line.includes('event: content_block_start'))
      .map((line) => JSON.parse(line.split('data: ')[1] ?? '{}'));
    expect(starts.map((s: Record<string, unknown>) => s.index)).toEqual([0, 1]);
    expect(starts.map((s: Record<string, unknown>) => (s.content_block as Record<string, unknown>).id)).toEqual([
      'toolu_1',
      'toolu_2',
    ]);
    const events = decodeAnthropic(sse);
    expect(events.filter((e) => e.type === 'tool_start')).toHaveLength(2);
    expect(events.find((e) => e.type === 'finish')).toMatchObject({ type: 'finish', reason: 'tool_use' });
  });

  test('decodeAnthropic maps JSON stop_reason instead of hardcoding stop', () => {
    const max = JSON.stringify({
      id: 'm',
      model: 'c',
      content: [{ type: 'text', text: 'hi' }],
      stop_reason: 'max_tokens',
    });
    expect(decodeAnthropic(max).find((e) => e.type === 'finish')).toMatchObject({ type: 'finish', reason: 'length' });
    const tool = JSON.stringify({
      id: 'm',
      model: 'c',
      content: [{ type: 'tool_use', id: 't1', name: 'fn', input: { a: 1 } }],
      stop_reason: 'tool_use',
    });
    expect(decodeAnthropic(tool).find((e) => e.type === 'finish')).toMatchObject({
      type: 'finish',
      reason: 'tool_use',
    });
    expect(encodeAnthropicJson(decodeAnthropic(tool), 3)).toContain('"stop_reason":"tool_use"');
  });

  test('encodeGemini emits incremental SSE chunks with usage and parts', () => {
    const sse = encodeGemini(
      [
        { type: 'start', id: 'r1', model: 'gemini' },
        { type: 'text', delta: 'hel' },
        { type: 'text', delta: 'lo' },
        { type: 'tool_start', index: 0, id: 'c1', name: 'fn' },
        { type: 'tool_args', index: 0, delta: '{"k":1}' },
        { type: 'usage', input: 7, output: 3 },
        { type: 'finish', reason: 'tool_use' },
      ],
      { stream: true },
    );
    const chunks = sse
      .trim()
      .split('\n\n')
      .map((line) => JSON.parse(line.replace(/^data: /, '')));
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => Array.isArray(chunk.candidates))).toBe(true);
    expect(chunks.at(-1)?.candidates[0].finishReason).toBe('STOP');
    expect(chunks.at(-1)?.candidates[0].content.parts).toContainEqual({ functionCall: { name: 'fn', args: { k: 1 } } });
    expect(chunks.at(-1)?.usageMetadata).toMatchObject({ promptTokenCount: 7, candidatesTokenCount: 3 });
  });

  test('encodeGemini keeps candidates on every chunk of a three-part stream', () => {
    const sse = encodeGemini(
      [
        { type: 'start', id: 'r3', model: 'gemini' },
        { type: 'text', delta: 'one' },
        { type: 'text', delta: 'two' },
        { type: 'text', delta: 'three' },
        { type: 'finish', reason: 'stop' },
      ],
      { stream: true },
    );
    const chunks = sse
      .trim()
      .split('\n\n')
      .map((line) => JSON.parse(line.replace(/^data: /, '')));
    expect(chunks).toHaveLength(3);
    expect(chunks.map((chunk) => chunk.candidates[0].content.parts[0].text)).toEqual(['one', 'two', 'three']);
    expect(chunks[1]?.candidates[0].finishReason).toBeUndefined();
    expect(chunks[2]?.candidates[0].finishReason).toBe('STOP');
    const decoded = decodeGemini(sse, 'text/event-stream');
    expect(
      decoded.filter((event) => event.type === 'text').map((event) => (event.type === 'text' ? event.delta : '')),
    ).toEqual(['one', 'two', 'three']);
  });

  test('chat sampling and format fields map across OpenAI/Gemini; truly unmapped fields are dropped', () => {
    const ir = decodeRequest('openai', {
      model: 'm',
      messages: [{ role: 'user', content: 'hi' }],
      response_format: { type: 'json_object' },
      seed: 42,
      presence_penalty: 0.5,
      frequency_penalty: 0.25,
      n: 2,
      logprobs: true,
    });
    expect(ir.dropped).toEqual(['logprobs']);
    const gemini = encodeRequest('gemini', ir);
    expect(gemini.body.generationConfig).toEqual({
      responseMimeType: 'application/json',
      seed: 42,
      presencePenalty: 0.5,
      frequencyPenalty: 0.25,
      candidateCount: 2,
    });
    const openai = encodeRequest('openai', ir);
    expect(openai.body.response_format).toEqual({ type: 'json_object' });
    expect(openai.body.seed).toBe(42);
    expect(openai.body.presence_penalty).toBe(0.5);
    expect(openai.body.frequency_penalty).toBe(0.25);
    expect(openai.body.n).toBe(2);

    const geminiReq = decodeRequest(
      'gemini',
      {
        contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
        generationConfig: {
          topK: 4,
          seed: 7,
          candidateCount: 1,
          presencePenalty: 0.1,
          frequencyPenalty: 0.2,
          responseMimeType: 'application/json',
        },
        toolConfig: { functionCallingConfig: { mode: 'ANY', allowedFunctionNames: ['lookup'] } },
        cachedContent: 'caches/1',
      },
      { url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent' },
    );
    expect(geminiReq.toolChoice).toEqual({ type: 'function', function: { name: 'lookup' } });
    expect(geminiReq.topK).toBe(4);
    expect(geminiReq.seed).toBe(7);
    expect(geminiReq.candidateCount).toBe(1);
    expect(geminiReq.presencePenalty).toBe(0.1);
    expect(geminiReq.frequencyPenalty).toBe(0.2);
    expect(geminiReq.responseFormat).toEqual({ type: 'json_object' });
    expect(geminiReq.dropped).toContain('gemini:cachedContent');
    expect(geminiReq.dropped).not.toContain('gemini:toolConfig');

    const openaiOut = encodeRequest('openai', geminiReq);
    expect(openaiOut.body.tool_choice).toEqual({ type: 'function', function: { name: 'lookup' } });
    expect(openaiOut.body.response_format).toEqual({ type: 'json_object' });
    expect(openaiOut.body.seed).toBe(7);
    expect(openaiOut.body.n).toBe(1);
    expect(openaiOut.dropped).toContain('top_k');
    expect(openaiOut.dropped).toContain('gemini:cachedContent');

    const geminiOut = encodeRequest('gemini', geminiReq);
    expect(geminiOut.body.toolConfig).toEqual({
      functionCallingConfig: { mode: 'ANY', allowedFunctionNames: ['lookup'] },
    });
    expect(geminiOut.body.generationConfig).toMatchObject({
      topK: 4,
      seed: 7,
      candidateCount: 1,
      presencePenalty: 0.1,
      frequencyPenalty: 0.2,
      responseMimeType: 'application/json',
    });
    expect(geminiOut.dropped).toContain('gemini:cachedContent');
  });

  test('Anthropic top_k survives to Gemini and is dropped only for OpenAI', () => {
    const ir = decodeRequest('anthropic', {
      model: 'm',
      max_tokens: 16,
      top_k: 5,
      messages: [{ role: 'user', content: 'hi' }],
    });
    expect(ir.topK).toBe(5);
    expect(encodeRequest('anthropic', ir).body.top_k).toBe(5);
    expect(encodeRequest('gemini', ir).body.generationConfig).toEqual({ maxOutputTokens: 16, topK: 5 });
    const openai = encodeRequest('openai', ir);
    expect(openai.body.top_k).toBeUndefined();
    expect(openai.dropped).toContain('top_k');
  });
});

describe('multimodal and rich-block accounting', () => {
  const base64 = 'data:image/png;base64,iVBORw0KGgo=';

  test('Anthropic image source (base64/url) survives Anthropic → OpenAI → Gemini', () => {
    const src = {
      model: 'm',
      max_tokens: 16,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'what is this' },
            { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' } },
            { type: 'image', source: { type: 'url', url: 'https://example.com/a.png' } },
            { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'JVBERi0=' } },
          ],
        },
      ],
    };
    const ir = decodeRequest('anthropic', src);
    expect(ir.dropped.join(' ')).toContain('document (PDF)');
    const openai = encodeRequest('openai', ir).body as { messages: Array<{ content: unknown[] }> };
    expect(openai.messages[0]?.content).toContainEqual({ type: 'image_url', image_url: { url: base64 } });
    expect(openai.messages[0]?.content).toContainEqual({
      type: 'image_url',
      image_url: { url: 'https://example.com/a.png' },
    });
    const gemini = encodeRequest('gemini', ir).body as { contents: Array<{ parts: unknown[] }> };
    expect(gemini.contents[0]?.parts).toContainEqual({ inlineData: { mimeType: 'image/png', data: 'iVBORw0KGgo=' } });
    expect(gemini.contents[0]?.parts).toContainEqual({
      fileData: { mimeType: 'image/png', fileUrl: 'https://example.com/a.png' },
    });
  });

  test('Gemini inlineData/fileData images survive Gemini → OpenAI/Anthropic', () => {
    const src = {
      contents: [
        {
          role: 'user',
          parts: [
            { text: 'describe' },
            { inlineData: { mimeType: 'image/jpeg', data: 'AAA' } },
            { fileData: { mimeType: 'image/png', fileUrl: 'https://example.com/b.png' } },
            { text: 'more', thought: true },
          ],
        },
      ],
    };
    const ir = decodeRequest('gemini', src);
    expect(ir.dropped).toContain('gemini:thought');
    const openai = encodeRequest('openai', ir).body as { messages: Array<{ content: unknown[] }> };
    expect(openai.messages[0]?.content).toContainEqual({
      type: 'image_url',
      image_url: { url: 'data:image/jpeg;base64,AAA' },
    });
    expect(openai.messages[0]?.content).toContainEqual({
      type: 'image_url',
      image_url: { url: 'https://example.com/b.png' },
    });
    const anthropic = encodeRequest('anthropic', ir).body as { messages: Array<{ content: unknown[] }> };
    expect(anthropic.messages[0]?.content).toContainEqual({
      type: 'image',
      source: { type: 'base64', media_type: 'image/jpeg', data: 'AAA' },
    });
    expect(anthropic.messages[0]?.content).toContainEqual({
      type: 'image',
      source: { type: 'url', url: 'https://example.com/b.png' },
    });
  });

  test('unsupported rich blocks are recorded in dropped', () => {
    const ir = decodeRequest('anthropic', {
      model: 'm',
      max_tokens: 16,
      thinking: { type: 'enabled', budget_tokens: 2048 },
      messages: [
        {
          role: 'assistant',
          content: [{ type: 'thinking', thinking: 'secret', signature: 'sig' }],
        },
        { role: 'user', content: [{ type: 'text', text: 'hi' }] },
      ],
    });
    expect(ir.dropped.join(' ')).toContain('thinking');
    expect(ir.reasoningEffort).toBe('low');
    const dropped = encodeRequest('gemini', ir).dropped;
    expect(dropped.join(' ')).toContain('thinking');
    const geminiThought = decodeRequest('gemini', {
      contents: [{ role: 'model', parts: [{ text: 'reasoning', thought: true }, { text: 'answer' }] }],
    });
    expect(geminiThought.dropped).toContain('gemini:thought');
    expect((geminiThought.messages[0] as { content?: unknown })?.content).toBe('answer');
  });
});

describe('SSE semantics: heartbeats, final usage chunk, message_delta ordering', () => {
  test('Gemini SSE ignores comments/heartbeats and keeps usage in the final chunk', () => {
    const sse = [
      ': keepalive',
      '',
      `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'he' }] } }] })}`,
      '',
      ': ping',
      `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'llo' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 2 } })}`,
      '',
      'data: [DONE]',
      '',
    ].join('\n');
    const events = decode('gemini', sse, 'text/event-stream');
    expect(events.filter((e) => e.type === 'text').map((e) => (e.type === 'text' ? e.delta : ''))).toEqual([
      'he',
      'llo',
    ]);
    expect(events.at(-2)).toMatchObject({ type: 'usage', input: 4, output: 2 });
    expect(events.at(-1)).toMatchObject({ type: 'finish', reason: 'stop' });
    const encoded = encodeGemini(events, { stream: true });
    const chunks = encoded
      .trim()
      .split('\n\n')
      .map((l) => JSON.parse(l.replace(/^data: /, '')));
    expect(chunks.at(-1)?.usageMetadata).toEqual({ promptTokenCount: 4, candidatesTokenCount: 2 });
    expect(chunks.at(-1)?.candidates[0].finishReason).toBe('STOP');
  });

  test('Anthropic SSE emits message_delta after content_block_stop, before message_stop', () => {
    const sse = encodeAnthropicSse(
      [
        { type: 'start', id: 'msg_x', model: 'm' },
        { type: 'text', delta: 'hi' },
        { type: 'usage', input: 9, output: 2 },
        { type: 'finish', reason: 'stop' },
      ],
      9,
    );
    const order = sse
      .split('\n\n')
      .map((block) => block.match(/^event: (\S+)/)?.[1])
      .filter(Boolean);
    expect(order).toEqual([
      'message_start',
      'content_block_start',
      'content_block_delta',
      'content_block_stop',
      'message_delta',
      'message_stop',
    ]);
    expect(sse).toContain('"input_tokens":9');
    expect(sse).toContain('"output_tokens":2');
  });
});

describe('incremental SSE translation', () => {
  test('emits the first converted delta before the upstream body ends', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(
          encoder.encode(
            'data: {"id":"x","object":"chat.completion.chunk","model":"m","choices":[{"index":0,"delta":{"content":"he"}}]}\n\n',
          ),
        );
        await gate;
        controller.enqueue(
          encoder.encode(
            'data: {"id":"x","object":"chat.completion.chunk","model":"m","choices":[{"index":0,"delta":{"content":"llo"},"finish_reason":"stop"}]}\n\n',
          ),
        );
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      },
    });
    const reader = translateSseStream('openai', 'anthropic', body, { inputTokens: 1 }).getReader();
    const decoder = new TextDecoder();
    let seen = '';
    const deadline = Date.now() + 1500;
    while (!seen.includes('he') && Date.now() < deadline) {
      const chunk = await Promise.race([
        reader.read(),
        new Promise<{ done: true; value: undefined }>((resolve) =>
          setTimeout(() => resolve({ done: true, value: undefined }), 200),
        ),
      ]);
      if (chunk.value) seen += decoder.decode(chunk.value, { stream: true });
      if (chunk.done && !chunk.value) break;
    }
    expect(seen).toContain('he');
    expect(seen).not.toContain('llo');
    release();
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      seen += decoder.decode(chunk.value, { stream: true });
    }
    expect(seen).toContain('llo');
    expect(seen).toContain('message_stop');
  });
});
