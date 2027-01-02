export interface OnboardingPreset {
  id: 'local' | 'tailnet' | 'public' | 'custom';
  label: string;
  blurb: string;
  changes: Array<{ key: string; value: unknown }>;
}

export const ONBOARDING_PRESETS: OnboardingPreset[] = [
  {
    id: 'local',
    label: 'Local only',
    blurb: 'Recommended. Keep every dashboard surface off; the dashboard answers on this machine only.',
    changes: [
      { key: 'ui.expose', value: false },
      { key: 'ui.expose_tailscale', value: false },
      { key: 'ui.expose_cloudflared', value: false },
    ],
  },
  {
    id: 'tailnet',
    label: 'Tailnet',
    blurb: 'Expose the dashboard on the tailnet (`ui.expose_tailscale`). Everything else stays off.',
    changes: [
      { key: 'ui.expose', value: true },
      { key: 'ui.expose_tailscale', value: true },
      { key: 'ui.expose_cloudflared', value: false },
    ],
  },
  {
    id: 'public',
    label: 'Public tunnel',
    blurb:
      'Expose the dashboard through the tunnel (`ui.expose` + `ui.expose_cloudflared`). Shows the lockout warning inline.',
    changes: [
      { key: 'ui.expose', value: true },
      { key: 'ui.expose_tailscale', value: false },
      { key: 'ui.expose_cloudflared', value: true },
    ],
  },
  {
    id: 'custom',
    label: 'Custom',
    blurb: 'Choose exposure, access tiers, and retention yourself. Nothing is saved until you confirm.',
    changes: [],
  },
];
