import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { type ProviderChoice, providerChoices } from '../components/ProviderPicker';

/**
 * Shared provider + model catalog loader for token/node policy dialogs.
 * Keeps the same `/api/providers` and `/api/models?rich=1` data source across
 * pages so model pickers and allowed/denied lists agree everywhere.
 */
export function useModelCatalog(active: boolean) {
  const [options, setOptions] = useState<ProviderChoice[]>([]);
  const [modelsByProvider, setModelsByProvider] = useState<Record<string, string[]>>({});
  const [upstreamsLoading, setUpstreamsLoading] = useState(false);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [upstreamsError, setUpstreamsError] = useState<string | null>(null);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  const reload = useCallback(() => setNonce((value) => value + 1), []);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    setUpstreamsLoading(true);
    setUpstreamsError(null);
    api
      .getUpstreams()
      .then((res) => {
        if (!cancelled) setOptions(providerChoices(res));
      })
      .catch((err: any) => {
        if (!cancelled) setUpstreamsError(err.message || 'Failed to load providers');
      })
      .finally(() => {
        if (!cancelled) setUpstreamsLoading(false);
      });
    setModelsLoading(true);
    setModelsError(null);
    api
      .getModelsRich()
      .then((res) => {
        if (cancelled) return;
        const map: Record<string, string[]> = {};
        for (const upstream of res?.upstreams ?? []) {
          if (upstream.enabled === false) continue;
          map[String(upstream.name)] = (upstream.models ?? [])
            .map((model: any) => String(model?.id ?? '').trim())
            .filter(Boolean);
        }
        setModelsByProvider(map);
      })
      .catch((err: any) => {
        if (!cancelled) setModelsError(err.message || 'Failed to load provider models');
      })
      .finally(() => {
        if (!cancelled) setModelsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [active, nonce]);

  return {
    options,
    modelsByProvider,
    upstreamsLoading,
    modelsLoading,
    upstreamsError,
    modelsError,
    reload,
  };
}
