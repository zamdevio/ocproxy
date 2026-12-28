import { type FormEvent, useEffect, useId, useState } from 'react';
import { type PolicyRule, RULE_ACTIONS, type RulePatch, api } from '../api';
import { ConfirmDialog, Dialog } from '../components/Dialog';
import { EmptyState } from '../components/EmptyState';
import { useToast } from '../components/Toasts';

const ACTION_LABELS: Record<PolicyRule['action'], string> = {
  allow: 'Allow',
  deny: 'Deny',
  limit: 'Limit (rate / output tokens)',
};

function limitText(rule: PolicyRule): string {
  if (!rule.limit) return '—';
  const parts = [
    rule.limit.rpm ? `${rule.limit.rpm} rpm` : null,
    rule.limit.max_output_tokens ? `${rule.limit.max_output_tokens} out` : null,
  ];
  return parts.filter(Boolean).join(' · ') || '—';
}

function limitInput(value: string): number | null {
  return value.trim() ? Number(value) : null;
}

/**
 * Rules tab of the Policies page: list, add/edit dialog, reorder, remove. Same
 * operations as `ocproxy policy rule add|set|move|rm`.
 */
export function RulesPanel({
  rules,
  tokenNames,
  models,
  focusName,
  adding,
  onAdd,
  onAddClose,
  onChanged,
}: {
  rules: PolicyRule[];
  tokenNames: string[];
  models: string[];
  focusName: string;
  adding: boolean;
  onAdd: () => void;
  onAddClose: () => void;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState<PolicyRule | null>(null);
  const [reorderFrom, setReorderFrom] = useState<PolicyRule[] | null>(null);
  const [removeTarget, setRemoveTarget] = useState<string | null>(null);
  const { showToast } = useToast();

  const handleRemove = async (id: string) => {
    try {
      await api.removeRule(id);
      onChanged();
      showToast(`Rule ${id} removed`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to remove rule', 'error');
    }
  };

  return (
    <>
      <div className="p-4 bg-[var(--surface)] border border-[var(--rule)] rounded-md text-xs text-[var(--muted)] flex items-center justify-between gap-4">
        <span>
          Order matters: ocproxy evaluates rules top to bottom. First match decides allow, rate-limit, or deny. Token
          and model take globs (<span className="font-mono-data">*</span> = any).
        </span>
        <div className="flex items-center gap-3 shrink-0">
          <span className="font-mono-data">{rules.length} active</span>
          <button
            type="button"
            onClick={() => setReorderFrom(rules)}
            disabled={rules.length < 2}
            className="btn-secondary text-[11px] py-1 px-2"
          >
            Reorder
          </button>
        </div>
      </div>
      {rules.length === 0 ? (
        <EmptyState
          title="No policy rules configured"
          description="Add rules to rate-limit, allow, or deny requests by token and model."
          actionText="Add Rule"
          onAction={onAdd}
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--rule-strong)] font-mono-data text-[var(--muted)] text-[11px] tracking-[.04em] uppercase">
                <th className="py-3 px-3 font-semibold">#</th>
                <th className="py-3 px-3 font-semibold">ID</th>
                <th className="py-3 px-3 font-semibold">Action</th>
                <th className="py-3 px-3 font-semibold">Token</th>
                <th className="py-3 px-3 font-semibold">Model</th>
                <th className="py-3 px-3 font-semibold">Limits</th>
                <th className="py-3 px-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rule)] font-mono-data">
              {rules.map((rule, index) => {
                const highlighted =
                  focusName &&
                  (rule.id === focusName ||
                    rule.match?.model === focusName ||
                    (focusName !== '*' && String(rule.match?.model ?? '').includes(focusName)));
                return (
                  <tr
                    key={rule.id}
                    className={`hover:bg-[var(--surface-2)] transition-colors ${highlighted ? 'bg-[var(--accent)]/5' : ''}`}
                  >
                    <td className="py-3 px-3 text-[var(--muted)]">{index}</td>
                    <td className="py-3 px-3 font-semibold text-[var(--ink)]">{rule.id}</td>
                    <td className="py-3 px-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          rule.action === 'allow'
                            ? 'bg-[var(--live)]/10 text-[var(--live)]'
                            : rule.action === 'limit'
                              ? 'bg-[var(--warn)]/10 text-[var(--warn)]'
                              : 'bg-[var(--danger)]/10 text-[var(--danger)]'
                        }`}
                      >
                        {rule.action}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-[var(--muted)]">{rule.match?.client || '*'}</td>
                    <td className="py-3 px-3 text-[var(--muted)]">{rule.match?.model || '*'}</td>
                    <td className="py-3 px-3 text-[var(--muted)]">{limitText(rule)}</td>
                    <td className="py-3 px-3 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setEditing(rule)}
                        className="btn-secondary text-[11px] py-1 px-2"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setRemoveTarget(rule.id)}
                        className="btn-danger text-[11px] py-1 px-2"
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <RuleDialog
        rule={editing}
        isOpen={adding || Boolean(editing)}
        tokenNames={tokenNames}
        models={models}
        onClose={() => {
          setEditing(null);
          onAddClose();
        }}
        onSaved={onChanged}
      />
      <ReorderDialog rules={reorderFrom} onClose={() => setReorderFrom(null)} onSaved={onChanged} />
      <ConfirmDialog
        isOpen={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        onConfirm={() => removeTarget && handleRemove(removeTarget)}
        title="Remove Policy Rule"
        message={`Remove rule "${removeTarget}"? Rules below it move up one place.`}
        confirmText="Remove Rule"
        isDanger
      />
    </>
  );
}

/** Add (rule = null) or edit one rule. Edit sends only the fields that changed. */
function RuleDialog({
  rule,
  isOpen,
  tokenNames,
  models,
  onClose,
  onSaved,
}: {
  rule: PolicyRule | null;
  isOpen: boolean;
  tokenNames: string[];
  models: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const ids = useId();
  const [id, setId] = useState('');
  const [action, setAction] = useState<PolicyRule['action']>('deny');
  const [token, setToken] = useState('*');
  const [model, setModel] = useState('*');
  const [rpm, setRpm] = useState('');
  const [maxOutput, setMaxOutput] = useState('');
  const [saving, setSaving] = useState(false);
  const { showToast } = useToast();

  useEffect(() => {
    if (!isOpen) return;
    setId(rule?.id ?? '');
    setAction(rule?.action ?? 'deny');
    setToken(rule?.match?.client ?? '*');
    setModel(rule?.match?.model ?? '*');
    setRpm(rule?.limit?.rpm ? String(rule.limit.rpm) : '');
    setMaxOutput(rule?.limit?.max_output_tokens ? String(rule.limit.max_output_tokens) : '');
  }, [isOpen, rule]);

  const patchFor = (): RulePatch => {
    const full: RulePatch = {
      action,
      token,
      model,
      rpm: action === 'limit' ? limitInput(rpm) : null,
      max_output_tokens: action === 'limit' ? limitInput(maxOutput) : null,
    };
    if (!rule) return { ...(id.trim() ? { id: id.trim() } : {}), ...full };
    const patch: RulePatch = {};
    if (id.trim() && id.trim() !== rule.id) patch.id = id.trim();
    if (action !== rule.action) patch.action = action;
    if ((token.trim() || '*') !== (rule.match.client ?? '*')) patch.token = token;
    if ((model.trim() || '*') !== (rule.match.model ?? '*')) patch.model = model;
    if (action === 'limit') {
      if (full.rpm !== (rule.limit?.rpm ?? null)) patch.rpm = full.rpm;
      if (full.max_output_tokens !== (rule.limit?.max_output_tokens ?? null)) {
        patch.max_output_tokens = full.max_output_tokens;
      }
    }
    return patch;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const patch = patchFor();
    if (rule && Object.keys(patch).length === 0) {
      onClose();
      return;
    }
    setSaving(true);
    try {
      if (rule) {
        const res = await api.updateRule(rule.id, patch);
        showToast(`Rule ${res.rule.id} updated`, 'success');
      } else {
        const res = await api.addRule(patch);
        showToast(`Rule ${res.rule.id} added at position ${res.position}`, 'success');
      }
      onSaved();
      onClose();
    } catch (err: any) {
      showToast(err.message || 'Failed to save rule', 'error');
    } finally {
      setSaving(false);
    }
  };

  const label = 'block text-[12px] font-medium text-[var(--muted)] mb-1';
  return (
    <Dialog isOpen={isOpen} onClose={onClose} title={rule ? `Edit rule ${rule.id}` : 'Add policy rule'}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor={`${ids}-id`} className={label}>
              ID
            </label>
            <input
              id={`${ids}-id`}
              value={id}
              onChange={(e) => setId(e.target.value)}
              placeholder={rule ? rule.id : 'generated'}
              className="w-full font-mono-data"
            />
          </div>
          <div>
            <label htmlFor={`${ids}-action`} className={label}>
              Action
            </label>
            <select
              id={`${ids}-action`}
              value={action}
              onChange={(e) => setAction(e.target.value as PolicyRule['action'])}
              className="w-full font-mono-data cursor-pointer"
            >
              {RULE_ACTIONS.map((name) => (
                <option key={name} value={name}>
                  {ACTION_LABELS[name]}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor={`${ids}-token`} className={label}>
            Token match
          </label>
          <input
            id={`${ids}-token`}
            list={`${ids}-tokens`}
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="* (any token)"
            className="w-full font-mono-data"
          />
          <datalist id={`${ids}-tokens`}>
            <option value="*" />
            {tokenNames.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </div>
        <div>
          <label htmlFor={`${ids}-model`} className={label}>
            Model match
          </label>
          <input
            id={`${ids}-model`}
            list={`${ids}-models`}
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="* (any model), or a glob like claude-*"
            className="w-full font-mono-data"
          />
          <datalist id={`${ids}-models`}>
            <option value="*" />
            {models.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </div>
        {action === 'limit' && (
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor={`${ids}-rpm`} className={label}>
                Requests per minute
              </label>
              <input
                id={`${ids}-rpm`}
                type="number"
                min={1}
                step={1}
                placeholder="no limit"
                value={rpm}
                onChange={(e) => setRpm(e.target.value)}
                className="w-full font-mono-data"
              />
            </div>
            <div>
              <label htmlFor={`${ids}-max-out`} className={label}>
                Max output tokens
              </label>
              <input
                id={`${ids}-max-out`}
                type="number"
                min={1}
                step={1}
                placeholder="no cap"
                value={maxOutput}
                onChange={(e) => setMaxOutput(e.target.value)}
                className="w-full font-mono-data"
              />
            </div>
          </div>
        )}
        <div className="flex justify-end gap-3 pt-4">
          <button type="button" onClick={onClose} className="btn-secondary">
            Cancel
          </button>
          <button type="submit" disabled={saving} className="btn-primary">
            {rule ? 'Save' : 'Add Rule'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/**
 * One dialog for the whole order; Save sends one move per rule that changed
 * place. `rules` is the order when the dialog opened (null = closed).
 */
function ReorderDialog({
  rules,
  onClose,
  onSaved,
}: {
  rules: PolicyRule[] | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [order, setOrder] = useState<PolicyRule[]>([]);
  const [saving, setSaving] = useState(false);
  const { showToast } = useToast();

  useEffect(() => {
    if (rules) setOrder(rules);
  }, [rules]);

  const shift = (index: number, by: number) => {
    const next = [...order];
    const [rule] = next.splice(index, 1);
    next.splice(index + by, 0, rule as PolicyRule);
    setOrder(next);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    let current = (rules ?? []).map((rule) => rule.id);
    const target = order.map((rule) => rule.id);
    setSaving(true);
    try {
      let moves = 0;
      for (let index = 0; index < target.length; index++) {
        const id = target[index] as string;
        if (current[index] === id) continue;
        await api.moveRule(id, index);
        current = current.filter((other) => other !== id);
        current.splice(index, 0, id);
        moves++;
      }
      if (moves) {
        onSaved();
        showToast('Rule order saved', 'success');
      }
      onClose();
    } catch (err: any) {
      onSaved();
      showToast(err.message || 'Failed to reorder rules', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog isOpen={Boolean(rules)} onClose={onClose} title="Reorder rules">
      <form onSubmit={handleSave} className="space-y-4">
        <p className="text-xs text-[var(--muted)]">Top is evaluated first. Same as `ocproxy policy rule move`.</p>
        <ol className="divide-y divide-[var(--rule)] border border-[var(--rule)] rounded-md font-mono-data text-xs">
          {order.map((rule, index) => (
            <li key={rule.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="truncate">
                <span className="text-[var(--muted)] mr-2">{index}</span>
                <span className="text-[var(--ink)] font-semibold">{rule.id}</span>
                <span className="text-[var(--muted)] ml-2">
                  {rule.action} token={rule.match?.client || '*'} model={rule.match?.model || '*'}
                </span>
              </span>
              <span className="flex gap-1 shrink-0">
                <button
                  type="button"
                  aria-label={`Move ${rule.id} up`}
                  disabled={index === 0}
                  onClick={() => shift(index, -1)}
                  className="btn-secondary text-[11px] py-0.5 px-2"
                >
                  ↑
                </button>
                <button
                  type="button"
                  aria-label={`Move ${rule.id} down`}
                  disabled={index === order.length - 1}
                  onClick={() => shift(index, 1)}
                  className="btn-secondary text-[11px] py-0.5 px-2"
                >
                  ↓
                </button>
              </span>
            </li>
          ))}
        </ol>
        <div className="flex justify-end gap-3 pt-2">
          <button type="button" onClick={onClose} className="btn-secondary">
            Cancel
          </button>
          <button type="submit" disabled={saving} className="btn-primary">
            Save Order
          </button>
        </div>
      </form>
    </Dialog>
  );
}
