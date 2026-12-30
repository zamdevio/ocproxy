import { useEffect, useState } from 'react';
import { api } from './api';

/** True when this dashboard session is on loopback. Host-level controls stay disabled otherwise. */
export function useLocalControl(): boolean {
  const [local, setLocal] = useState(false);
  useEffect(() => {
    void api
      .getSession()
      .then((session) => setLocal(session.local !== false))
      .catch(() => setLocal(false));
  }, []);
  return local;
}

export const LOCAL_ONLY_REASON = 'This control can only be run from this machine (127.0.0.1).';
