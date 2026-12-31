import { type ProviderPreset, presetById, presetSummaries } from '@ocproxy/core';
import { ControlError } from '../control';
import type { CliContext } from '../types';

/**
 * Preset-aware provider creation: a preset bakes in base URL, auth, and the
 * supported format set, so `provider add --preset <id>` only needs a name and
 * a credential. The mandatory live probe still runs — a preset is
 * convenience, never a trust signal.
 */

export function listPresets(_ctx: CliContext) {
  return presetSummaries();
}

export interface PresetCreation {
  preset: ProviderPreset;
  format: 'openai' | 'anthropic' | 'gemini';
  baseUrl: string | undefined;
}

/**
 * Resolve a preset into concrete creation flags. Explicit CLI flags win over
 * preset defaults so power users can redirect a preset at a mirror endpoint.
 */
export function resolvePreset(
  _ctx: CliContext,
  presetId: string,
  overrides: { format?: string; baseUrl?: string },
): PresetCreation {
  const preset = presetById(presetId);
  if (!preset) throw new ControlError(`unknown preset '${presetId}'; run ocproxy provider presets`);
  const first = preset.formats[0];
  if (!first) throw new ControlError(`preset '${preset.id}' declares no formats`);
  const raw = overrides.format;
  let format = first;
  if (raw !== undefined) {
    if (raw !== 'openai' && raw !== 'anthropic' && raw !== 'gemini') {
      throw new ControlError(`format must be one of: openai, anthropic, gemini`);
    }
    if (!preset.formats.includes(raw)) {
      throw new ControlError(`preset '${preset.id}' supports formats: ${preset.formats.join(', ')}`);
    }
    format = raw;
  }
  const baseUrl = overrides.baseUrl ?? preset.baseUrl;
  return { preset, format, baseUrl };
}
