import { describe, expect, test } from 'bun:test';
import { idsFromCatalogPayload } from './catalog';

describe('idsFromCatalogPayload', () => {
  test('reads OpenAI data ids and Gemini models[].name', () => {
    expect(idsFromCatalogPayload({ data: [{ id: 'gpt-4o' }] })).toEqual(['gpt-4o']);
    expect(
      idsFromCatalogPayload({
        models: [{ name: 'models/gemini-2.5-flash' }, { name: 'models/gemini-2.5-pro' }],
      }),
    ).toEqual(['gemini-2.5-flash', 'gemini-2.5-pro']);
  });
});
