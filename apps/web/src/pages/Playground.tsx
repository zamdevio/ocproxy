import { type FormEvent, useEffect, useState } from 'react';
import { api } from '../api';
import { PageHeader } from '../components/PageHeader';
import { useToast } from '../components/Toasts';
import { Toggle } from '../components/Toggle';
import { playgroundSelection } from '../lib/playgroundLink';
import { useAccess } from '../useAccess';

export function PlaygroundView() {
  const [token, setToken] = useState('');
  const [modelsMap, setModelsMap] = useState<Record<string, string[]>>({});
  const [modelsLoading, setModelsLoading] = useState(false);
  const [selectedModel, setSelectedModel] = useState('');
  const [preparingToken, setPreparingToken] = useState(false);
  const [prompt, setPrompt] = useState('Hello, explain proxy routing in one sentence.');
  const [stream, setStream] = useState(false);
  const [loading, setLoading] = useState(false);
  const [reply, setReply] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  /** Debug pin: empty = auto mesh; `local` = local upstreams only; else node name. */
  const [pinNode, setPinNode] = useState('');
  const [nodeNames, setNodeNames] = useState<string[]>([]);

  const { showToast } = useToast();
  const access = useAccess();
  const canTokens = access.can('manage-tokens');

  useEffect(() => {
    void api
      .getNodes()
      .then((res) => {
        const names = (res.nodes ?? [])
          .map((n: { name?: string; enabled?: boolean }) => n.name)
          .filter((name: string | undefined): name is string => Boolean(name));
        setNodeNames(names);
      })
      .catch(() => setNodeNames([]));
  }, []);

  const loadModelsForToken = async (value: string) => {
    const tokenValue = value.trim();
    if (!tokenValue) {
      setModelsMap({});
      setSelectedModel('');
      return;
    }
    setModelsLoading(true);
    try {
      const res = await api.listModelsForToken(tokenValue);
      const map: Record<string, string[]> = {};
      for (const model of res.data ?? []) {
        const group = model.owned_by || 'models';
        map[group] = [...(map[group] ?? []), model.id];
      }
      setModelsMap(map);
      const ids = Object.values(map).flat();
      let next = ids[0] ?? '';
      const wanted = playgroundSelection(window.location.hash);
      const explicit = Boolean(wanted.model || wanted.provider);
      if (wanted.model && ids.includes(wanted.model)) next = wanted.model;
      else if (wanted.provider) {
        const grouped = map[wanted.provider] ?? [];
        if (wanted.model && grouped.includes(wanted.model)) next = wanted.model;
        else if (grouped[0]) next = grouped[0];
      }
      setSelectedModel((current) => (explicit ? next : ids.includes(current) ? current : next));
    } catch (err: any) {
      setModelsMap({});
      setSelectedModel('');
      showToast(err.message || 'Could not load models for this token', 'error');
    } finally {
      setModelsLoading(false);
    }
  };

  useEffect(() => {
    const handle = window.setTimeout(() => {
      void loadModelsForToken(token);
    }, 250);
    return () => window.clearTimeout(handle);
  }, [token]);

  useEffect(() => {
    if (!canTokens) return;
    void (async () => {
      setPreparingToken(true);
      try {
        const prepared = await api.preparePlaygroundToken();
        setToken(prepared.token);
      } catch (err: any) {
        showToast(err.message || 'Could not prepare the playground token', 'error');
      } finally {
        setPreparingToken(false);
      }
    })();
  }, [showToast, canTokens]);

  useEffect(() => {
    const onHash = () => {
      if (token.trim()) void loadModelsForToken(token);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [token]);

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!token.trim()) {
      showToast('Please enter an ocp_… API token', 'error');
      return;
    }
    if (!prompt.trim()) return;

    setLoading(true);
    setReply(null);
    setErrorMsg(null);

    try {
      const payload = {
        model: selectedModel,
        messages: [{ role: 'user', content: prompt.trim() }],
        stream,
        max_completion_tokens: 1024,
      };

      const pinOpts = pinNode ? { pinNode } : undefined;
      if (stream) {
        const text = await api.chatCompletionStream(
          token.trim(),
          payload,
          (_delta, full) => {
            setReply(full || '…');
          },
          pinOpts,
        );
        setReply(text || '(empty response)');
      } else {
        const res = await api.chatCompletion(token.trim(), payload, pinOpts);
        if (res.choices?.[0]?.message?.content) {
          setReply(res.choices[0].message.content);
        } else {
          setReply(JSON.stringify(res, null, 2));
        }
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Playground request failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader
        title="Data Plane Playground"
        description={
          <>
            Hits this machine’s <code className="font-mono-data">/openai/v1/...</code> with a primary API token. Mesh is
            automatic — the primary picks local or node backends. Optional pin is debug-only.
          </>
        }
      />

      <form onSubmit={handleSend} className="bg-[var(--surface)] border border-[var(--rule)] rounded-xl p-6 space-y-4">
        <div>
          <label htmlFor="Playground-field-0" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
            API Token (`ocp_…`)
          </label>
          <div className="flex gap-2">
            <input
              id="Playground-field-0"
              type="password"
              required
              placeholder="ocp_..."
              value={token}
              onChange={(e) => setToken(e.target.value)}
              className="w-full font-mono-data"
            />
            <button
              type="button"
              className="btn-secondary text-xs shrink-0"
              disabled={preparingToken || !canTokens}
              title={canTokens ? undefined : access.reason('manage-tokens').reason}
              onClick={() => {
                void (async () => {
                  setPreparingToken(true);
                  try {
                    const prepared = await api.preparePlaygroundToken();
                    setToken(prepared.token);
                    showToast('Using the playground token', 'success');
                  } catch (err: any) {
                    showToast(err.message || 'Could not prepare the playground token', 'error');
                  } finally {
                    setPreparingToken(false);
                  }
                })();
              }}
            >
              {preparingToken ? 'Preparing…' : 'Use playground token'}
            </button>
          </div>
          <p className="text-[10px] text-[var(--muted)] mt-1">
            Playground uses a hidden dashboard token. It is not listed with the other API tokens.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="Playground-field-1" className="block text-[12px] font-medium text-[var(--muted)]">
                Target Model
              </label>
              <button
                type="button"
                className="btn-secondary text-[11px] py-1 px-2"
                disabled={modelsLoading || !token.trim()}
                onClick={() => void loadModelsForToken(token)}
              >
                {modelsLoading ? 'Refreshing…' : 'Refresh'}
              </button>
            </div>
            <select
              id="Playground-field-1"
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              className="w-full font-mono-data cursor-pointer"
              disabled={modelsLoading || Object.keys(modelsMap).length === 0}
            >
              {Object.keys(modelsMap).length === 0 ? (
                <option value="">
                  {token.trim() ? 'No models available for this token' : 'Enter a token to load models'}
                </option>
              ) : (
                Object.entries(modelsMap).map(([upName, mList]) => (
                  <optgroup key={upName} label={upName}>
                    {mList.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </optgroup>
                ))
              )}
            </select>
          </div>

          <div className="space-y-3 pt-1">
            <div>
              <label htmlFor="Playground-pin" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
                Backend pin (debug)
              </label>
              <select
                id="Playground-pin"
                value={pinNode}
                onChange={(e) => setPinNode(e.target.value)}
                className="w-full font-mono-data cursor-pointer"
              >
                <option value="">Auto mesh (default)</option>
                <option value="local">Local providers only</option>
                {nodeNames.map((name) => (
                  <option key={name} value={name}>
                    Prefer node: {name}
                  </option>
                ))}
              </select>
              <p className="text-[10px] text-[var(--muted)] mt-1">
                Default leaves routing to the primary. Pin sends{' '}
                <code className="font-mono-data">x-ocproxy-pin-node</code>.
              </p>
            </div>
            <div className="flex items-center justify-between">
              <div>
                <span className="font-semibold text-xs">Stream Response (SSE)</span>
                <p className="text-[10px] text-[var(--muted)]">Parse server-sent events data stream</p>
              </div>
              <Toggle checked={stream} onChange={setStream} label="Stream Response (SSE)" />
            </div>
          </div>
        </div>

        <div>
          <label htmlFor="Playground-field-2" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
            Prompt / Message
          </label>
          <textarea
            id="Playground-field-2"
            rows={4}
            required
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            className="w-full font-mono-data resize-none"
          />
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={loading || !selectedModel} className="btn-primary disabled:opacity-50">
            {loading ? 'Sending Request...' : 'Send Completion'}
          </button>
        </div>
      </form>

      {(reply || errorMsg) && (
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-xl p-6 space-y-3">
          <h2 className="text-xs font-medium text-[var(--muted)]">{errorMsg ? 'Error Response' : 'Assistant Reply'}</h2>
          {errorMsg ? (
            <div className="p-3 bg-[var(--danger)]/10 border border-[var(--danger)] text-[var(--danger)] rounded font-mono-data text-xs">
              {errorMsg}
            </div>
          ) : (
            <div className="p-4 bg-[var(--surface-2)] border border-[var(--rule)] rounded font-mono-data text-xs whitespace-pre-wrap leading-relaxed select-text">
              {reply}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
