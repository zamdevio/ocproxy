export type ExposureMode = 'local' | 'tailscale' | 'cloudflared';

export interface ExposureStatus {
  mode: ExposureMode;
  url: string | null;
  available: boolean;
  detail?: string;
}
