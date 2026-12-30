import { describe, expect, test } from 'bun:test';
import { pairPreferredPort } from './pair';

describe('pairPreferredPort', () => {
  test('explicit --port wins over the running record and config', () => {
    expect(pairPreferredPort('7455', 7450, 7410)).toBe(7455);
  });

  test('a running service port wins over config when --port is omitted', () => {
    expect(pairPreferredPort(undefined, 7450, 7410)).toBe(7450);
  });

  test('config port is used when nothing is running', () => {
    expect(pairPreferredPort(undefined, undefined, 7410)).toBe(7410);
  });
});
