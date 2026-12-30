import { type FormEvent, useEffect, useState } from 'react';
import { type ContextBudget, api } from '../api';
import { ConfirmDialog } from '../components/Dialog';
import { LoadingBlock } from '../components/LoadingBlock';
import { useToast } from '../components/Toasts';
import { usePageRefresh } from '../usePageRefresh';
import { ContextOverrides } from './ContextOverrides';

const STRATEGY_LABELS: Record<string, string> = {
  passthrough: 'passthrough (never trim)',
  'drop-tool-results': 'drop-tool-results (oldest tool results first)',
  'trim-oldest': 'trim-oldest (oldest non-system messages first)',
  'truncate-middle': 'truncate-middle (keep first and newest turns)',
};

export function ContextView() {
  const [data, setData] = useState<ContextBudget | null>(null);
  const [loading, setLoading] = useState(true);

  const [enabled, setEnabled] = useState(true);
  const [strategy, setStrategy] = useState<string>('passthrough');
  const [maxTokens, setMaxTokens] = useState('');
  const [useWindow, setUseWindow] = useState(true);
  const [reserveOutput, setReserveOutput] = useState(1024);
  const [safetyMargin, setSafetyMargin] = useState(256);
  const [keepTurns, setKeepTurns] = useState(3);
  const [keepTail, setKeepTail] = useState(8);
  const [resetOpen, setResetOpen] = useState(false);
  const [dirty, setDirty] = useState(false);

  const { showToast } = useToast();

  const apply = (res: ContextBudget) => {
    setData(res);
    setEnabled(res.configured ? res.enabled : true);
    setStrategy(res.strategy);
    setMaxTokens(res.max_tokens == null ? '' : String(res.max_tokens));
    setUseWindow(res.max_tokens == null);
    setReserveOutput(res.reserve_output);
    setSafetyMargin(res.safety_margin);
    setKeepTurns(res.keep_turns);
    setKeepTail(res.keep_tail);
  };

  const loadContext = async (soft = false) => {
    try {
      if (!soft) setLoading(true);
      const next = await api.getContextBudget();
      if (!(soft && dirty)) apply(next);
      else setData(next);
    } catch (err: any) {
      showToast(err.message || 'Failed to load context budgeting', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadContext(false);
  }, []);

  usePageRefresh(() => loadContext(true), 'context');

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!useWindow && !(Number(maxTokens) > 0)) {
      showToast("Enter a max token budget, or use the provider's context window", 'error');
      return;
    }
    try {
      apply(
        await api.saveContextBudget({
          enabled,
          strategy,
          max_tokens: useWindow ? null : Number(maxTokens),
          reserve_output: reserveOutput,
          safety_margin: safetyMargin,
          keep_turns: keepTurns,
          keep_tail: keepTail,
        }),
      );
      setDirty(false);
      showToast('Context settings saved', 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to save context settings', 'error');
    }
  };

  const handleReset = async () => {
    try {
      apply(await api.resetContextBudget());
      showToast('Context settings reset (trimming off)', 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to reset context settings', 'error');
    }
  };

  if (loading && !data) {
    return <LoadingBlock label="Loading context budgeting" />;
  }

  return (
    <div className="space-y-6 max-w-2xl">
      <div className="pb-6 border-b border-[var(--rule)]">
        <h1 className="text-xl font-semibold tracking-tight">Context Budget & Trimming</h1>
        <p className="text-xs text-[var(--muted)] mt-0.5">
          Automated prompt and conversation history trimming to prevent context overflow errors.
        </p>
      </div>

      <div className="p-4 bg-[var(--surface)] border border-[var(--rule)] rounded-md text-xs text-[var(--muted)] leading-relaxed">
        Before a chat request goes upstream, ocproxy estimates its size against the budget (max tokens, or the
        provider's context window, minus the reply reserve and safety margin). Over budget, the strategy trims messages;
        system prompts and the newest messages are kept. Same settings as{' '}
        <span className="font-mono-data text-[var(--ink)]">ocproxy context set</span>.
        {data && !data.configured && ' Not configured yet: trimming is off until you save.'}
      </div>

      <form
        onSubmit={handleSave}
        onInput={() => setDirty(true)}
        className="bg-[var(--surface)] border border-[var(--rule)] rounded-xl p-6 space-y-4"
      >
        <div className="flex items-center justify-between pb-4 border-b border-[var(--rule)]">
          <div>
            <span className="font-semibold text-sm">Enable Context Trimming</span>
            <p className="text-xs text-[var(--muted)]">Active enforcement on provider chat requests</p>
          </div>
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="w-4 h-4 accent-[var(--accent)] cursor-pointer"
          />
        </div>

        <div>
          <label htmlFor="Context-field-0" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
            Trimming Strategy
          </label>
          <select
            id="Context-field-0"
            value={strategy}
            onChange={(e) => setStrategy(e.target.value)}
            className="w-full font-mono-data cursor-pointer"
          >
            {(data?.strategies ?? Object.keys(STRATEGY_LABELS)).map((name) => (
              <option key={name} value={name}>
                {STRATEGY_LABELS[name] ?? name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="Context-field-1" className="block text-[12px] font-medium text-[var(--muted)]">
                Max Tokens
              </label>
              <label className="flex items-center gap-1.5 text-[11px] text-[var(--muted)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={useWindow}
                  onChange={(e) => setUseWindow(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                use provider window
              </label>
            </div>
            <input
              id="Context-field-1"
              type="number"
              min={1}
              step={1}
              disabled={useWindow}
              placeholder={useWindow ? "each provider's context window" : 'tokens'}
              value={useWindow ? '' : maxTokens}
              onChange={(e) => setMaxTokens(e.target.value)}
              className="w-full font-mono-data disabled:opacity-60"
            />
          </div>
          <div>
            <label htmlFor="Context-field-2" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Reserve Output Tokens
            </label>
            <input
              id="Context-field-2"
              type="number"
              value={reserveOutput}
              onChange={(e) => setReserveOutput(Number(e.target.value))}
              className="w-full font-mono-data"
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-4">
          <div>
            <label htmlFor="Context-field-3" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Safety Margin (tokens)
            </label>
            <input
              id="Context-field-3"
              type="number"
              min={0}
              step={1}
              value={safetyMargin}
              onChange={(e) => setSafetyMargin(Number(e.target.value))}
              className="w-full font-mono-data"
            />
          </div>
          <div>
            <label htmlFor="Context-field-4" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Keep Turns
            </label>
            <input
              id="Context-field-4"
              type="number"
              value={keepTurns}
              onChange={(e) => setKeepTurns(Number(e.target.value))}
              className="w-full font-mono-data"
            />
          </div>
          <div>
            <label htmlFor="Context-field-5" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Keep Tail
            </label>
            <input
              id="Context-field-5"
              type="number"
              value={keepTail}
              onChange={(e) => setKeepTail(Number(e.target.value))}
              className="w-full font-mono-data"
            />
          </div>
        </div>

        <div className="flex justify-between items-center pt-4 border-t border-[var(--rule)]">
          <button type="button" onClick={() => setResetOpen(true)} className="btn-danger">
            Reset Defaults
          </button>
          <button type="submit" className="btn-primary">
            Save Context Settings
          </button>
        </div>
      </form>
      {data && <ContextOverrides global={data} onChanged={() => void loadContext(true)} />}
      <ConfirmDialog
        isOpen={resetOpen}
        onClose={() => setResetOpen(false)}
        onConfirm={() => {
          void handleReset();
        }}
        title="Reset context defaults"
        message="Reset the global context settings to the defaults (trimming off)? Token overrides stay."
        confirmText="Reset"
        isDanger
      />
    </div>
  );
}
