import { describe, expect, test } from 'bun:test';

function catalogKey(providerType: string, modelId: string): string {
  return `${providerType}\0${modelId}`;
}

describe('mesh catalog keys', () => {
  test('same provider+model share one key', () => {
    expect(catalogKey('azure', 'gpt-4o')).toBe(catalogKey('azure', 'gpt-4o'));
    expect(catalogKey('azure', 'gpt-4o')).not.toBe(catalogKey('openai', 'gpt-4o'));
  });
});
