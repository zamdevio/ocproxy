import { type FormEvent, useEffect, useId, useState } from 'react';
import { type ContextBudget, type ContextOverride, api } from '../api';
import { ConfirmDialog, Dialog } from '../components/Dialog';
import { useToast } from '../components/Toasts';

const NUMBER_FIELDS = [
  ['max_tokens', 'Max tokens'],
  ['reserve_output', 'Reserve output'],
  ['safety_margin', 'Safety margin'],
  ['keep_turns', 'Keep turns'],
  ['keep_tail', 'Keep tail'],
] as const;

type OverrideKey = keyof ContextOverride;
type OverridePatch = { [K in OverrideKey]?: ContextOverride[K] | null };

function describe(override: ContextOverride): string {
  return (
    Object.entries(override)
      .map(([key, value]) => `${key}=${typeof value === 'boolean' ? (value ? 'on' : 'off') : value}`)
      .join(' ') || '—'
  );
}

/**
 * Per-token context settings (`clients.<name>.context`), same as
 * `ocproxy context set|reset --token NAME`. Fields left on "global" follow the
 * settings above.
 */
export function ContextOverrides({ global, onChanged }: { global: ContextBudget; onChanged: () => void }) {
  const overrides = global.overrides ?? [];
  const [tokenNames, setTokenNames] = useState<string[]>([]);
  const [editing, setEditing] = useState<{ token: string; override: ContextOverride } | null>(null);
  const [removeTarget, setRemoveTarget] = useState<string | null>(null);
  const { showToast } = useToast();

  useEffect(() => {
    api
      .listTokens()
      .then((res) => setTokenNames(res.tokens.map((token) => token.name)))
      .catch(() => setTokenNames([]));
  }, []);

  const handleRemove = async (token: string) => {
    try {
      await api.resetTokenContext(token);
      onChanged();
      showToast(`${token} follows the global context settings again`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to remove override', 'error');
    }
  };

  return (
    <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-md p-6 space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <span className="font-semibold text-sm">Token overrides</span>
          <p className="text-xs text-[var(--muted)]">
            Context settings for one API token. Fields it does not set follow the settings above.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setEditing({ token: '', override: {} })}
          disabled={tokenNames.length === 0}
          className="btn-secondary shrink-0"
        >
          Add Override
        </button>
      </div>
      {overrides.length === 0 ? (
        <p className="text-xs text-[var(--muted)]">No token has its own context settings.</p>
      ) : (
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[var(--rule-strong)] font-mono-data text-[var(--muted)] text-[11px] tracking-[.04em] uppercase">
              <th className="py-2 px-2 font-semibold">Token</th>
              <th className="py-2 px-2 font-semibold">Overrides</th>
              <th className="py-2 px-2 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--rule)] font-mono-data">
            {overrides.map((item) => (
              <tr key={item.token}>
                <td className="py-2 px-2 font-semibold text-[var(--ink)]">{item.token}</td>
                <td className="py-2 px-2 text-[var(--muted)]">{describe(item.override)}</td>
                <td className="py-2 px-2 text-right space-x-2 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => setEditing(item)}
                    className="btn-secondary text-[11px] py-1 px-2"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setRemoveTarget(item.token)}
                    className="btn-danger text-[11px] py-1 px-2"
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <OverrideDialog
        target={editing}
        global={global}
        tokenNames={tokenNames}
        onClose={() => setEditing(null)}
        onSaved={onChanged}
      />
      <ConfirmDialog
        isOpen={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        onConfirm={() => removeTarget && handleRemove(removeTarget)}
        title="Remove token override"
        message={`Drop ${removeTarget}'s own context settings? It follows the global settings again.`}
        confirmText="Remove"
        isDanger
      />
    </div>
  );
}

/** Blank number / "global" select = inherit. Save sends only the fields that changed. */
function OverrideDialog({
  target,
  global,
  tokenNames,
  onClose,
  onSaved,
}: {
  target: { token: string; override: ContextOverride } | null;
  global: ContextBudget;
  tokenNames: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const ids = useId();
  const [token, setToken] = useState('');
  const [enabled, setEnabled] = useState('');
  const [strategy, setStrategy] = useState('');
  const [numbers, setNumbers] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const { showToast } = useToast();
  const adding = target?.token === '';

  useEffect(() => {
    if (!target) return;
    const override = target.override;
    setToken(target.token);
    setEnabled(override.enabled === undefined ? '' : override.enabled ? 'on' : 'off');
    setStrategy(override.strategy ?? '');
    setNumbers(
      Object.fromEntries(
        NUMBER_FIELDS.map(([key]) => [
          key,
          override[key] === undefined || override[key] === null ? '' : String(override[key]),
        ]),
      ),
    );
  }, [target]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!target) return;
    if (!token) {
      showToast('Pick a token', 'error');
      return;
    }
    const before = adding ? {} : target.override;
    const wanted: OverridePatch = {
      enabled: enabled === '' ? null : enabled === 'on',
      strategy: strategy || null,
      ...Object.fromEntries(NUMBER_FIELDS.map(([key]) => [key, numbers[key]?.trim() ? Number(numbers[key]) : null])),
    };
    const patch: OverridePatch = {};
    for (const [key, value] of Object.entries(wanted) as Array<[OverrideKey, unknown]>) {
      if (value !== (before[key] ?? null)) (patch as Record<string, unknown>)[key] = value;
    }
    if (Object.keys(patch).length === 0) {
      onClose();
      return;
    }
    setSaving(true);
    try {
      await api.saveTokenContext(token, patch);
      showToast(`Context override saved for ${token}`, 'success');
      onSaved();
      onClose();
    } catch (err: any) {
      showToast(err.message || 'Failed to save override', 'error');
    } finally {
      setSaving(false);
    }
  };

  const label = 'block text-[12px] font-medium text-[var(--muted)] mb-1';
  const globalNumber = (key: (typeof NUMBER_FIELDS)[number][0]) =>
    key === 'max_tokens' && global.max_tokens === null ? 'upstream window' : String(global[key]);
  return (
    <Dialog
      isOpen={Boolean(target)}
      onClose={onClose}
      title={adding ? 'Add token context override' : `Context override: ${target?.token}`}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {adding && (
          <div>
            <label htmlFor={`${ids}-token`} className={label}>
              Token
            </label>
            <select
              id={`${ids}-token`}
              value={token}
              onChange={(e) => setToken(e.target.value)}
              className="w-full font-mono-data cursor-pointer"
            >
              <option value="">Pick a token…</option>
              {tokenNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        )}
        <p className="text-xs text-[var(--muted)]">
          Leave a field blank (or on "global") to follow the global settings.
        </p>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor={`${ids}-enabled`} className={label}>
              Trimming
            </label>
            <select
              id={`${ids}-enabled`}
              value={enabled}
              onChange={(e) => setEnabled(e.target.value)}
              className="w-full font-mono-data cursor-pointer"
            >
              <option value="">global ({global.enabled ? 'on' : 'off'})</option>
              <option value="on">on</option>
              <option value="off">off</option>
            </select>
          </div>
          <div>
            <label htmlFor={`${ids}-strategy`} className={label}>
              Strategy
            </label>
            <select
              id={`${ids}-strategy`}
              value={strategy}
              onChange={(e) => setStrategy(e.target.value)}
              className="w-full font-mono-data cursor-pointer"
            >
              <option value="">global ({global.strategy})</option>
              {global.strategies.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          {NUMBER_FIELDS.map(([key, text]) => (
            <div key={key}>
              <label htmlFor={`${ids}-${key}`} className={label}>
                {text}
              </label>
              <input
                id={`${ids}-${key}`}
                type="number"
                min={key === 'max_tokens' || key === 'keep_tail' ? 1 : 0}
                step={1}
                placeholder={`global (${globalNumber(key)})`}
                value={numbers[key] ?? ''}
                onChange={(e) => setNumbers({ ...numbers, [key]: e.target.value })}
                className="w-full font-mono-data"
              />
            </div>
          ))}
        </div>
        <div className="flex justify-end gap-3 pt-2">
          <button type="button" onClick={onClose} className="btn-secondary">
            Cancel
          </button>
          <button type="submit" disabled={saving} className="btn-primary">
            Save Override
          </button>
        </div>
      </form>
    </Dialog>
  );
}
