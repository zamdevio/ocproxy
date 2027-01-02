import type { UpstreamConfig } from './config';

/**
 * Provider presets: curated starting configurations layered above the three
 * wire formats (`openai`, `anthropic`, `gemini`). A preset bakes in a base
 * URL, auth shape, and supported formats so adding a known provider is a
 * browse-and-verify flow instead of a form full of endpoints and headers.
 * Presets are data, never code: if a provider needs request-aware behavior or
 * mutable state it belongs in a dedicated handler (Tier 3), not here.
 */

export type PresetAuthShape = 'bearer' | 'x-api-key' | 'x-goog-api-key';

export interface ProviderPreset {
  /** Stable id used by `provider add --preset <id>` and the dashboard gallery. */
  id: string;
  /** Human display name in listings and the gallery. */
  display: string;
  /** Wire formats this provider is known to speak; the user picks one at creation. */
  formats: Array<'openai' | 'anthropic' | 'gemini'>;
  /** Baked-in API root. Users can override it (proxies, mirrors, enterprise endpoints). */
  baseUrl: string;
  /** Where the credential goes. Applied by the generic adapters via `applyWireAuth`. */
  auth: PresetAuthShape;
  /** Static required headers beyond auth (rare; e.g. an API-version pin). */
  headers?: Record<string, string>;
  /** Models endpoint used for the mandatory live probe. Derived from baseUrl when absent. */
  modelsPath?: string;
  /** Short gallery blurb. */
  summary: string;
  /** Official docs page for the credential. */
  docsUrl?: string;
  /**
   * Runtime adapter type written into `upstreams.<name>.type`. Tier 1 presets
   * map onto the generic adapters; retired Tier 2 types (`opencode-go`,
   * `opencode-console`) keep their historical type values so existing
   * configs and the handler keep working.
   */
  upstreamType: UpstreamConfig['type'];
  /**
   * Static session header value carried for providers that route or cache on
   * `x-opencode-session`. Per-conversation derivation is Tier 3
   * (session-affinity), deliberately out of preset scope.
   */
  sessionMode?: 'auto' | 'static' | 'off';
}

/** Probing defaults: how the connection check reaches each preset. */
export function presetModelsUrl(preset: ProviderPreset): string {
  const root = preset.baseUrl.replace(/\/+$/, '');
  return `${root}${preset.modelsPath ?? '/models'}`;
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'openai',
    display: 'OpenAI',
    formats: ['openai'],
    baseUrl: 'https://api.openai.com/v1',
    auth: 'bearer',
    modelsPath: '/models',
    upstreamType: 'openai',
    summary: 'GPT models via the official OpenAI API.',
    docsUrl: 'https://platform.openai.com/api-keys',
  },
  {
    id: 'anthropic',
    display: 'Anthropic',
    formats: ['anthropic'],
    baseUrl: 'https://api.anthropic.com/v1',
    auth: 'x-api-key',
    modelsPath: '/models',
    upstreamType: 'anthropic',
    summary: 'Claude models via the official Anthropic API.',
    docsUrl: 'https://console.anthropic.com/settings/keys',
  },
  {
    id: 'gemini',
    display: 'Google Gemini',
    formats: ['gemini'],
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    auth: 'x-goog-api-key',
    modelsPath: '/models',
    upstreamType: 'google',
    summary: 'Gemini models via the Google AI API.',
    docsUrl: 'https://aistudio.google.com/app/apikey',
  },
  {
    id: 'deepseek',
    display: 'DeepSeek',
    formats: ['openai'],
    baseUrl: 'https://api.deepseek.com/v1',
    auth: 'bearer',
    modelsPath: '/models',
    upstreamType: 'openai-compatible',
    summary: 'DeepSeek chat and reasoner models, OpenAI-compatible endpoint.',
    docsUrl: 'https://platform.deepseek.com/api_keys',
  },
  {
    id: 'openrouter',
    display: 'OpenRouter',
    formats: ['openai'],
    baseUrl: 'https://openrouter.ai/api/v1',
    auth: 'bearer',
    modelsPath: '/models',
    upstreamType: 'openai-compatible',
    summary: 'Hundreds of models behind one OpenAI-compatible gateway.',
    docsUrl: 'https://openrouter.ai/keys',
  },
  {
    id: 'venice',
    display: 'Venice',
    formats: ['openai'],
    baseUrl: 'https://api.venice.ai/api/v1',
    auth: 'bearer',
    modelsPath: '/models',
    upstreamType: 'openai-compatible',
    summary: 'Private, uncensored inference via the Venice API.',
    docsUrl: 'https://venice.ai/settings/api',
  },
  {
    id: 'opencode-console',
    display: 'OpenCode Console',
    formats: ['openai'],
    baseUrl: 'https://opencode.ai/inference',
    auth: 'bearer',
    modelsPath: '/v1/models',
    upstreamType: 'opencode-console',
    summary: 'OpenCode Console Models paid lane (static session caches prompts).',
  },
  {
    id: 'opencode-go',
    display: 'OpenCode Go',
    formats: ['openai', 'anthropic'],
    baseUrl: 'https://opencode.ai/inference/go',
    auth: 'bearer',
    modelsPath: '/v1/models',
    upstreamType: 'opencode-go',
    sessionMode: 'auto',
    summary: 'OpenCode Go lane; requires a session id for routing and caching.',
  },
];

export function presetById(id: string): ProviderPreset | null {
  return PROVIDER_PRESETS.find((preset) => preset.id === id) ?? null;
}

/** Public gallery shape: everything the dashboard/CLI need, nothing secret. */
export interface PresetSummary {
  id: string;
  display: string;
  formats: ProviderPreset['formats'];
  auth: PresetAuthShape;
  base_url: string;
  upstream_type: ProviderPreset['upstreamType'];
  session_mode: 'auto' | 'static' | 'off';
  summary: string;
  docs_url?: string;
  /** Provider name the web brand-icon lookup keys on (defaults to `id`). */
  icon_name?: string;
}

export function presetSummaries(): PresetSummary[] {
  return PROVIDER_PRESETS.map(
    ({ id, display, formats, auth, baseUrl, upstreamType, sessionMode, summary, docsUrl }) => ({
      id,
      display,
      formats,
      auth,
      base_url: baseUrl,
      upstream_type: upstreamType,
      session_mode:
        sessionMode ?? (upstreamType === 'opencode-go' || upstreamType === 'opencode-console' ? 'auto' : 'off'),
      summary,
      // The web brand-icon lookup keys on the market name ('googlegemini',
      // 'deepseek', …); presets whose id differs carry it via icon_name.
      icon_name: PRESET_ICON_NAMES[id] ?? id,
      ...(docsUrl ? { docs_url: docsUrl } : {}),
    }),
  );
}

/** Map a preset id onto its brand asset stem in apps/web/src/assets/providers. */
const PRESET_ICON_NAMES: Record<string, string> = {
  gemini: 'googlegemini',
  google: 'googlegemini',
  openai: 'openai',
  anthropic: 'anthropic',
  deepseek: 'deepseek',
  openrouter: 'openrouter',
  venice: 'venice',
};
