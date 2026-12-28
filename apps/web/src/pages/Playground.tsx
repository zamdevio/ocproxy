import { type FormEvent, useEffect, useState } from 'react';
import { api } from '../api';
import { useToast } from '../components/Toasts';

const PLAYGROUND_TOKEN = 'playground';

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
      try {
        const preselect = localStorage.getItem('ocp_playground_model');
        if (preselect && ids.includes(preselect)) next = preselect;
        localStorage.removeItem('ocp_playground_model');
      } catch {}
      setSelectedModel((current) => (ids.includes(current) ? current : next));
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

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!token.trim()) {
      showToast('Please enter an ocp_… client token', 'error');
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
      <div className="pb-6 border-b border-[var(--rule)]">
        <h1 className="text-xl font-semibold tracking-tight">Data Plane Playground</h1>
        <p className="text-xs text-[var(--muted)] mt-0.5">
          Hits this machine’s <code className="font-mono-data">/v1</code> with a primary client token. Mesh is automatic
          — the primary picks local or node backends. Optional pin is debug-only.
        </p>
      </div>

      <form onSubmit={handleSend} className="bg-[var(--surface)] border border-[var(--rule)] rounded-md p-6 space-y-4">
        <div>
          <label htmlFor="Playground-field-0" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
            Client Bearer Token (`ocp_…`)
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
              disabled={preparingToken}
              onClick={() => {
                void (async () => {
                  setPreparingToken(true);
                  try {
                    const config = await api.getConfig();
                    if (config?.clients?.[PLAYGROUND_TOKEN]) {
                      const rotated = await api.rotateClientToken(PLAYGROUND_TOKEN, 0);
                      setToken(rotated.token);
                    } else {
                      const ups = await api.getUpstreams();
                      const upstreams = (ups.upstreams ?? []).map((item: { name: string }) => item.name);
                      const created = await api.createClient({ name: PLAYGROUND_TOKEN, upstreams });
                      setToken(created.token);
                    }
                    showToast(`Using the ${PLAYGROUND_TOKEN} token`, 'success');
                  } catch (err: any) {
                    showToast(err.message || `Could not prepare the ${PLAYGROUND_TOKEN} token`, 'error');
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
            Creates a token named <span className="font-mono-data">playground</span> (or issues it a new value, keeping
            its settings) and fills it in. Other tokens are not touched.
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
                <option value="local">Local upstreams only</option>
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
              <input
                type="checkbox"
                checked={stream}
                onChange={(e) => setStream(e.target.checked)}
                className="w-4 h-4 accent-[var(--accent)] cursor-pointer"
              />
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
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-md p-6 space-y-3">
          <h2 className="font-semibold text-xs text-[var(--muted)] uppercase tracking-wider">
            {errorMsg ? 'Error Response' : 'Assistant Reply'}
          </h2>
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
