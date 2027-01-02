import { expect, test } from 'bun:test';
import { modelsForProviders } from './ModelAllowlistPicker';

test('modelsForProviders returns unique sorted models for selected providers only', () => {
  const models = {
    a: ['gpt-4o', 'demo-chat'],
    b: ['demo-chat', 'claude'],
    c: ['ignored'],
  };
  expect(modelsForProviders(models, ['a', 'b'])).toEqual(['claude', 'demo-chat', 'gpt-4o']);
  expect(modelsForProviders(models, [])).toEqual([]);
});
