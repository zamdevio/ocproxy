import { type FormEvent, useEffect, useState } from 'react';
import { api } from '../api';
import { ConfirmDialog } from '../components/Dialog';
import { LoadingBlock } from '../components/LoadingBlock';
import { useToast } from '../components/Toasts';
import { usePageRefresh } from '../usePageRefresh';

export function ContextView() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const [enabled, setEnabled] = useState(true);
  const [strategy, setStrategy] = useState('smart_truncate');
  const [maxTokens, setMaxTokens] = useState(128000);
  const [reserveOutput, setReserveOutput] = useState(4096);
  const [safetyMargin, setSafetyMargin] = useState(0.1);
  const [keepTurns, setKeepTurns] = useState(8);
  const [keepTail, setKeepTail] = useState(4);
  const [resetOpen, setResetOpen] = useState(false);

  const { showToast } = useToast();

  const loadContext = async (soft = false) => {
    try {
      if (!soft) setLoading(true);
      const res = await api.getContextBudget();
      setData(res);
      if (res) {
        setEnabled(res.enabled ?? true);
        setStrategy(res.strategy || 'smart_truncate');
        setMaxTokens(res.max_tokens || 128000);
        setReserveOutput(res.reserve_output || 4096);
        setSafetyMargin(res.safety_margin || 0.1);
        setKeepTurns(res.keep_turns || 8);
        setKeepTail(res.keep_tail || 4);
      }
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
    try {
      await api.saveContextBudget({
        configured: true,
        enabled,
        strategy,
        max_tokens: Number(maxTokens),
        reserve_output: Number(reserveOutput),
        safety_margin: Number(safetyMargin),
        keep_turns: Number(keepTurns),
        keep_tail: Number(keepTail),
      });
      showToast('Context budgeting settings saved', 'success');
      loadContext();
    } catch (err: any) {
      showToast(err.message || 'Failed to save context settings', 'error');
    }
  };

  const handleReset = async () => {
    try {
      await api.resetContextBudget();
      showToast('Context budgeting reset to defaults', 'success');
      loadContext();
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
        <h1 className="text-xl font-semibold tracking-tight">Context Budgeting & Trimming</h1>
        <p className="text-xs text-[var(--muted)] mt-0.5">
          Automated prompt and conversation history trimming to prevent context overflow errors.
        </p>
      </div>

      <div className="p-4 bg-[var(--surface)] border border-[var(--rule)] rounded-md text-xs text-[var(--muted)] leading-relaxed">
        Context budgeting monitors incoming message lengths against upstream token windows. When a conversation exceeds
        limits, trimming algorithms selectively prune older turns or summarize intermediate messages while preserving
        the system prompt and recent tail messages for continuity.
      </div>

      <form onSubmit={handleSave} className="bg-[var(--surface)] border border-[var(--rule)] rounded-md p-6 space-y-4">
        <div className="flex items-center justify-between pb-4 border-b border-[var(--rule)]">
          <div>
            <span className="font-semibold text-sm">Enable Context Trimming</span>
            <p className="text-xs text-[var(--muted)]">Active enforcement on upstream chat requests</p>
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
            <option value="smart_truncate">Smart Truncate (Prune older turns)</option>
            <option value="sliding_window">Sliding Window (Keep fixed tail)</option>
            <option value="summarize">Summarize Intermediate (LLM distillation)</option>
            <option value="strict_reject">Strict Reject (Return 400 error)</option>
          </select>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor="Context-field-1" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Max Tokens
            </label>
            <input
              id="Context-field-1"
              type="number"
              value={maxTokens}
              onChange={(e) => setMaxTokens(Number(e.target.value))}
              className="w-full font-mono-data"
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
              Safety Margin
            </label>
            <input
              id="Context-field-3"
              type="number"
              step="0.05"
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
      <ConfirmDialog
        isOpen={resetOpen}
        onClose={() => setResetOpen(false)}
        onConfirm={() => {
          void handleReset();
        }}
        title="Reset context defaults"
        message="Reset context budgeting to the default settings?"
        confirmText="Reset"
        isDanger
      />
    </div>
  );
}
