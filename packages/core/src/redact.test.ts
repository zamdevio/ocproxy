import { describe, expect, test } from 'bun:test';
import { redactConfig } from './redact';

describe('redactConfig', () => {
  test('masks previous_token_hash during rotation grace', () => {
    const redacted = redactConfig({
      clients: {
        cursor: {
          token_hash: 'current-hash',
          previous_token_hash: 'grace-hash-secret',
          previous_token_prefix: 'ocp_oldpref',
        },
      },
    }) as { clients: { cursor: { token_hash: string; previous_token_hash: string; previous_token_prefix: string } } };
    expect(redacted.clients.cursor.token_hash).toBe('***');
    expect(redacted.clients.cursor.previous_token_hash).toBe('***');
    expect(redacted.clients.cursor.previous_token_prefix).toBe('ocp_oldpref');
  });
});
