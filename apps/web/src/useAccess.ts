import { useEffect, useState } from 'react';
import { api } from './api';

export type AccessCapability =
  | 'view'
  | 'manage-data'
  | 'manage-upstreams'
  | 'manage-tokens'
  | 'manage-exposure'
  | 'manage-settings';

export interface AccessState {
  local: boolean;
  surface: string;
  can: (capability: AccessCapability) => boolean;
  reason: (capability: AccessCapability) => { reason: string; remedy: string; command?: string };
}

const CAPABILITY_LABELS: Record<AccessCapability, string> = {
  view: 'view',
  'manage-data': 'manage data',
  'manage-upstreams': 'manage providers',
  'manage-tokens': 'manage tokens',
  'manage-exposure': 'manage exposure',
  'manage-settings': 'manage settings',
};

export function accessCopy(capability: AccessCapability, surface = 'this surface') {
  const label = CAPABILITY_LABELS[capability];
  return {
    reason: `This ${surface} surface does not have the "${label}" capability.`,
    remedy: `Public surfaces start read-only. Allow "${label}" for ${surface} in Settings → General → Public surface access, or from the host machine.`,
    command: `ocproxy config set ui.access.${surface}.${capability} true`,
  };
}

/** Reads the session's surface capability map; loopback always has full access. */
export function useAccess(): AccessState {
  const [state, setState] = useState<{ local: boolean; surface: string; access: Record<string, boolean> }>({
    local: false,
    surface: 'local',
    access: {},
  });

  useEffect(() => {
    void api
      .getSession()
      .then((session) =>
        setState({
          local: session.local !== false,
          surface: session.surface ?? 'local',
          access: session.access ?? {},
        }),
      )
      .catch(() => setState({ local: false, surface: 'local', access: {} }));
  }, []);

  return {
    local: state.local,
    surface: state.surface,
    can: (capability) => state.local || state.access[capability] === true,
    reason: (capability) => accessCopy(capability, state.surface),
  };
}
