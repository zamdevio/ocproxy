/**
 * Classify failures of the external CLIs we spawn (tailscale, cloudflared) so
 * the user gets a native explanation and the exact fix instead of raw stderr:
 * a missing binary, a permission/sudo/admin problem, or a daemon that is not
 * running. Never throws.
 */

export type ExternalTool = 'tailscale' | 'cloudflared';

export interface CliFailure {
  kind: 'missing' | 'permission' | 'daemon' | 'other';
  message: string;
  hint?: string;
}

interface CliResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

const INSTALL: Record<ExternalTool, string> = {
  tailscale: 'install tailscale: https://tailscale.com/download (or your package manager)',
  cloudflared:
    'install cloudflared: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/',
};

const PERMISSION_HINT: Record<ExternalTool, string> = {
  tailscale:
    'run it with sudo, or grant your user access once: sudo tailscale set --operator=$USER (then retry without sudo)',
  cloudflared:
    'retry with sudo/administrator, or fix ownership: chown -R $USER ~/.cloudflared (Windows: run the terminal as administrator)',
};

export function classifyCliFailure(tool: ExternalTool, result: CliResult): CliFailure | null {
  const text = `${result.stdout}\n${result.stderr}`.toLowerCase();
  const failed = result.exitCode !== 0;
  if (!failed && !text.includes('permission denied')) return null;

  if (/command not found|no such file|not found|not recognized|is not recognized/.test(text)) {
    return { kind: 'missing', message: `${tool} is not installed or not on PATH`, hint: INSTALL[tool] };
  }
  if (
    /permission denied|operation not permitted|must be root|requires? (root|admin|elevat)|access is denied|administrator/.test(
      text,
    )
  ) {
    return {
      kind: 'permission',
      message: `${tool} needs more privileges for that action`,
      hint: PERMISSION_HINT[tool],
    };
  }
  if (/failed to connect|daemon|not running|service is not running|needs to be running/.test(text)) {
    return {
      kind: 'daemon',
      message: `${tool}'s background service is not running`,
      hint:
        tool === 'tailscale'
          ? 'start it: sudo systemctl start tailscaled (or open the Tailscale app)'
          : `start it: ${tool} tunnel login`,
    };
  }
  if (failed) {
    return { kind: 'other', message: `${tool} exited ${result.exitCode}`, hint: result.stderr.trim().split('\n')[0] };
  }
  return null;
}

/** One printable block for a classified failure (message + hint). */
export function formatCliFailure(tool: ExternalTool, result: CliResult): string | null {
  const failure = classifyCliFailure(tool, result);
  if (!failure) return null;
  return failure.hint ? `${failure.message}\n  ${failure.hint}` : failure.message;
}
