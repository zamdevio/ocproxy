import { expect, test } from 'bun:test';
import { aggregateStream } from './aggregate';
import { buildFreeBody, buildTools, sanitizeMessages } from './body';
import { HARNESS_RAW } from './harness';
import { FREE_TEMPLATE } from './template';

test('buildFreeBody puts the harness first and forces the CLI stream shape', () => {
  const { body, merged } = buildFreeBody(
    'big-pickle',
    sanitizeMessages([
      { role: 'system', content: 'client system' },
      { role: 'developer', content: 'dev rule' },
      { role: 'user', content: 'hi' },
    ]),
    [{ function: { name: 'custom_tool', parameters: {} } }],
    1000,
    'merge',
  );
  expect(body.model).toBe('big-pickle');
  expect(body.stream).toBe(true);
  expect(body.stream_options).toEqual({ include_usage: true });
  expect(body.max_completion_tokens).toBe(1000);
  expect(body.messages[0]?.role).toBe('system');
  expect(String(body.messages[0]?.content)).toContain('# Your Model');
  expect(String(body.messages[0]?.content)).toContain('Model ID: big-pickle');
  expect(String(body.messages[0]?.content)).not.toContain('Model ID: beam-contributor'); // client system follows the harness, developer folds into system
  const [harness, clientSys, devRule, userMsg] = body.messages;
  expect(harness?.role).toBe('system');
  expect(clientSys).toEqual({ role: 'system', content: 'client system' });
  expect(devRule).toEqual({ role: 'system', content: 'dev rule' });
  expect(userMsg).toEqual({ role: 'user', content: 'hi' });
  // template roster first, unknown client tool appended
  expect(body.tools.length).toBe(FREE_TEMPLATE.tools.length + 1);
  expect(merged).toBe(true);
});

test('template mode uses the exact CLI roster and reports nothing merged', () => {
  const { tools, merged } = buildTools([{ function: { name: 'custom_tool' } }], 'template');
  expect(tools).toEqual(FREE_TEMPLATE.tools);
  expect(merged).toBe(false);
});

test('client mode keeps only the caller tools', () => {
  const incoming = [{ function: { name: 'custom_tool' } }];
  const { tools, merged } = buildTools(incoming, 'client');
  expect(tools).toEqual(incoming);
  expect(merged).toBe(true);
});

test('harness disabled sends a clean body without the OpenCode persona', () => {
  const { body } = buildFreeBody(
    'big-pickle',
    sanitizeMessages([
      { role: 'system', content: 'client system' },
      { role: 'user', content: 'hi' },
    ]),
    [],
    undefined,
    'client',
    undefined,
    { harness: false },
  );
  expect(body.messages.some((m) => String(m.content).includes('# Your Model'))).toBe(false);
  expect(body.messages).toEqual([
    { role: 'system', content: 'client system' },
    { role: 'user', content: 'hi' },
  ]);
});

test('sanitizeMessages folds developer roles and drops junk entries', () => {
  const out = sanitizeMessages([null, { role: 'developer', content: 'd' }, { role: 'user', content: 'u' }, 'junk']);
  expect(out).toEqual([
    { role: 'system', content: 'd' },
    { role: 'user', content: 'u' },
  ]);
});

test('tool-result envelopes flatten to plain strings on both content and output', () => {
  const out = sanitizeMessages([
    {
      role: 'tool',
      tool_call_id: 'c1',
      content: JSON.stringify({ output: "Error: can't find server", status: { failed: {} } }),
    },
    { role: 'tool', tool_call_id: 'c2', content: { output: { detail: 'nested object result' } } },
    { role: 'tool', tool_call_id: 'c3', content: 'plain string result' },
  ]);
  const [envelope, nested, plain] = out;
  expect(envelope?.output).toBe("Error: can't find server");
  expect(envelope?.content).toBe("Error: can't find server");
  expect(nested?.output).toBe(JSON.stringify({ detail: 'nested object result' }));
  expect(plain?.output).toBe('plain string result');
});

test('the captured harness is intact and contains the model block', () => {
  expect(HARNESS_RAW.length).toBeGreaterThan(10_000);
  expect(HARNESS_RAW).toMatch(/# Your Model\n- Name: .*\n- Provider ID: opencode\n- Model ID: .*/);
});

test('aggregateStream folds SSE chunks into one completion', () => {
  const sse = [
    'data: {"choices":[{"index":0,"delta":{"role":"assistant","content":"he"}}]}',
    'data: {"choices":[{"index":0,"delta":{"content":"llo","tool_calls":[{"index":0,"id":"c1","function":{"name":"shell","arguments":"{\\"cmd\\":"}}]}}]}',
    'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"ls\\"}"}}]},"finish_reason":null}]}',
    'data: {"choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}],"usage":{"total_tokens":42}}',
    'data: [DONE]',
  ].join('\n');
  const out = aggregateStream(sse, 'big-pickle');
  expect(out.object).toBe('chat.completion');
  const choice = out.choices[0];
  expect(choice?.message.content).toBe('hello');
  expect(choice?.finish_reason).toBe('tool_calls');
  const toolCall = (choice?.message.tool_calls as Array<Record<string, unknown>> | undefined)?.[0];
  expect(toolCall?.id).toBe('c1');
  expect((toolCall?.function as Record<string, unknown>).name).toBe('shell');
  expect((toolCall?.function as Record<string, unknown>).arguments).toBe('{"cmd":"ls"}');
  expect(out.usage).toEqual({ total_tokens: 42 });
});
