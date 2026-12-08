import { expect, test } from 'bun:test';
import { applyContext, estimateTokens } from './context';

const long = (text: string) => ({ role: 'user', content: text });
const system = { role: 'system', content: 'you are a proxy' };
const tool = (id: number) => ({ role: 'tool', content: `tool result ${id} `.repeat(40) });

test('estimates tokens and is monotonic', () => {
  const small = estimateTokens([long('hi')]);
  const big = estimateTokens([long('hi '.repeat(400))]);
  expect(big).toBeGreaterThan(small);
});

test('passthrough never changes messages', () => {
  const messages = [system, long('hello')];
  const result = applyContext(messages, { strategy: 'passthrough', budgetTokens: 1 });
  expect(result.messages).toBe(messages);
  expect(result.trimmed).toBe(0);
});

test('no budget means no trimming', () => {
  const messages = [system, long('hello')];
  expect(applyContext(messages, { strategy: 'trim-oldest' }).trimmed).toBe(0);
});

test('drop-tool-results removes old tool messages, keeps system and tail', () => {
  const messages = [system, ...Array.from({ length: 10 }, (_, i) => tool(i)), long('final')];
  const result = applyContext(messages, { strategy: 'drop-tool-results', budgetTokens: 120, keepTail: 3 });
  expect(result.trimmed).toBeGreaterThan(0);
  expect((result.messages[0] as { role: string }).role).toBe('system');
  expect(result.after).toBeLessThanOrEqual(result.before);
});

test('trim-oldest never drops the system prompt', () => {
  const messages = [system, ...Array.from({ length: 10 }, (_, i) => long(`message ${i} `.repeat(30)))];
  const result = applyContext(messages, { strategy: 'trim-oldest', budgetTokens: 150, keepTail: 2 });
  expect(result.messages.some((message) => (message as { role?: string }).role === 'system')).toBe(true);
  expect(result.trimmed).toBeGreaterThan(0);
});

test('truncate-middle keeps the head and tail', () => {
  const messages = [
    system,
    long('first'),
    ...Array.from({ length: 12 }, (_, i) => long(`middle ${i} `.repeat(30))),
    long('last'),
  ];
  const result = applyContext(messages, { strategy: 'truncate-middle', budgetTokens: 160, keepTail: 2 });
  expect(result.messages.length).toBeLessThan(messages.length);
  expect((result.messages[1] as { content: string }).content).toBe('first');
});

test('the fallback truncation enforces the budget when the tail is huge', () => {
  const messages = [system, long('x '.repeat(4000)), long('y '.repeat(4000))];
  const result = applyContext(messages, { strategy: 'trim-oldest', budgetTokens: 200, keepTail: 2 });
  expect(result.after).toBeLessThanOrEqual(220);
});
