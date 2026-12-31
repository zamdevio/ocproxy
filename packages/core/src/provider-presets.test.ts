import { describe, expect, test } from 'bun:test';
import { FORMAT_TYPES } from './config';
import { PROVIDER_PRESETS, presetById, presetModelsUrl, presetSummaries } from './provider-presets';

describe('provider presets registry', () => {
  test('every preset id is unique and kebab-safe', () => {
    const ids = PROVIDER_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]+$/);
  });

  test('every preset format is a real wire format', () => {
    for (const preset of PROVIDER_PRESETS) {
      expect(preset.formats.length).toBeGreaterThan(0);
      for (const format of preset.formats) expect(FORMAT_TYPES as readonly string[]).toContain(format);
    }
  });

  test('multi-format presets exist (opencode-go speaks more than one wire)', () => {
    const go = presetById('opencode-go');
    expect(go?.formats.length).toBeGreaterThan(1);
  });

  test('base URLs are https roots without trailing slash', () => {
    for (const preset of PROVIDER_PRESETS) {
      expect(preset.baseUrl.startsWith('https://')).toBe(true);
      expect(preset.baseUrl.endsWith('/')).toBe(false);
    }
  });

  test('tier discipline: no preset requires bespoke per-request logic notes in code', () => {
    // Presets are pure data. The only allowed adapter types are the generic
    // wires plus the two retired-but-supported OpenCode types.
    const allowed = new Set(['openai', 'anthropic', 'google', 'openai-compatible', 'opencode-go', 'opencode-console']);
    for (const preset of PROVIDER_PRESETS) expect(allowed.has(preset.upstreamType)).toBe(true);
    // opencode-free is Tier 3 (dedicated handler) and must never become a preset.
    expect(PROVIDER_PRESETS.some((p) => p.upstreamType === 'opencode-free')).toBe(false);
  });

  test('presetModelsUrl joins root and models path', () => {
    const openai = presetById('openai');
    const consolePreset = presetById('opencode-console');
    expect(openai && presetModelsUrl(openai)).toBe('https://api.openai.com/v1/models');
    expect(consolePreset && presetModelsUrl(consolePreset)).toBe('https://opencode.ai/inference/v1/models');
  });

  test('summaries expose no secrets and carry docs where known', () => {
    const summaries = presetSummaries();
    expect(summaries.length).toBe(PROVIDER_PRESETS.length);
    const openai = summaries.find((s) => s.id === 'openai');
    expect(openai?.docs_url).toContain('platform.openai.com');
    expect(JSON.stringify(summaries)).not.toContain('sk-');
  });
});
