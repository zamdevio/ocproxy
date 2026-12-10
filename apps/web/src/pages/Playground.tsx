import { type FormEvent, useEffect, useState } from 'react';
import { api } from '../api';
import { useToast } from '../components/Toasts';

export function PlaygroundView() {
  const [token, setToken] = useState('');
  const [modelsMap, setModelsMap] = useState<any>({});
  const [selectedModel, setSelectedModel] = useState('claude-3-5-sonnet-20241022');
  const [prompt, setPrompt] = useState('Hello, explain proxy routing in one sentence.');
  const [stream, setStream] = useState(false);
  const [loading, setLoading] = useState(false);
  const [reply, setReply] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { showToast } = useToast();

  useEffect(() => {
    api
      .getModels()
      .then((res) => {
        const map = res.models || {};
        setModelsMap(map);
        const firstModels = Object.values(map)[0];
        if (Array.isArray(firstModels) && firstModels.length > 0) {
          setSelectedModel(firstModels[0]);
        }
        // Preselect a model handed over from the Models page.
        try {
          const preselect = localStorage.getItem('ocp_playground_model');
          if (preselect && Object.values(map).some((list: any) => Array.isArray(list) && list.includes(preselect))) {
            setSelectedModel(preselect);
          }
          localStorage.removeItem('ocp_playground_model');
        } catch {}
      })
      .catch(() => {});
  }, []);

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

      if (stream) {
        const text = await api.chatCompletionStream(token.trim(), payload, (_delta, full) => {
          setReply(full || '…');
        });
        setReply(text || '(empty response)');
      } else {
        const res = await api.chatCompletion(token.trim(), payload);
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
          Test chat completion routing directly against the ocproxy endpoint using a client token.
        </p>
      </div>

      <form onSubmit={handleSend} className="bg-[var(--surface)] border border-[var(--rule)] rounded-md p-6 space-y-4">
        <div>
          <label htmlFor="Playground-field-0" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
            Client Bearer Token (`ocp_…`)
          </label>
          <input
            id="Playground-field-0"
            type="password"
            required
            placeholder="ocp_..."
            value={token}
            onChange={(e) => setToken(e.target.value)}
            className="w-full font-mono-data"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="Playground-field-1" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Target Model
            </label>
            <select
              id="Playground-field-1"
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              className="w-full font-mono-data cursor-pointer"
            >
              {Object.entries(modelsMap).map(([upName, mList]: [string, any]) => (
                <optgroup key={upName} label={upName}>
                  {mList.map((m: string) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between pt-6">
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
          <button type="submit" disabled={loading} className="btn-primary disabled:opacity-50">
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
