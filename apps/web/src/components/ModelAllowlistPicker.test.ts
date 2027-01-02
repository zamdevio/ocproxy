import { expect, test } from 'bun:test';
import { modelsForProviders, toggleAllowedModel, toggleModelSelection } from './ModelAllowlistPicker';

test('modelsForProviders returns unique sorted models for selected providers only', () => {
  const models = {
    a: ['gpt-4o', 'demo-chat'],
    b: ['demo-chat', 'claude'],
    c: ['ignored'],
  };
  expect(modelsForProviders(models, ['a', 'b'])).toEqual(['claude', 'demo-chat', 'gpt-4o']);
  expect(modelsForProviders(models, [])).toEqual([]);
});

test('allow-all defaults every model on; toggling one off leaves the rest allowed', () => {
  const available = ['a', 'b', 'c'];
  expect(toggleAllowedModel([], available, 'b')).toEqual(['a', 'c']);
  expect(toggleAllowedModel(['a', 'c'], available, 'b')).toEqual([]);
  expect(toggleAllowedModel(['a', 'b', 'c'], available, 'c')).toEqual(['a', 'b']);
});

test('denylist toggles one model without collapsing to allow-all', () => {
  expect(toggleModelSelection([], 'a')).toEqual(['a']);
  expect(toggleModelSelection(['a', 'b'], 'a')).toEqual(['b']);
});
