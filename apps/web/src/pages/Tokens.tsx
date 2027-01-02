import { type FormEvent, useEffect, useState } from 'react';
import { type AuditRow, TOKEN_PROTOCOLS, type TokenPatch, type TokenView, api } from '../api';
import { type Column, DataTable, Pager } from '../components/DataTable';
import { ConfirmDialog, Dialog } from '../components/Dialog';
import { DisabledReason } from '../components/DisabledReason';
import { EmptyState } from '../components/EmptyState';
import { FormatGlyph } from '../components/FormatGlyph';
import { LoadingBlock } from '../components/LoadingBlock';
import { PageHeader } from '../components/PageHeader';
import { PolicyChip, tokenPolicySummary } from '../components/PolicyChip';
import { ProviderIcon } from '../components/ProviderIcon';
import { type ProviderChoice, ProviderPicker } from '../components/ProviderPicker';
import { ProvidersCell } from '../components/ProvidersCell';
import { RowMenu } from '../components/RowMenu';
import { useToast } from '../components/Toasts';
import { formatDate, formatDateTime, useTimeZone } from '../lib/time';
import { useHashItem } from '../lib/useHashItem';
import { useAccess } from '../useAccess';
import { usePageRefresh } from '../usePageRefresh';

function providerChoices(payload: any): ProviderChoice[] {
  const list = Array.isArray(payload) ? payload : Array.isArray(payload?.upstreams) ? payload.upstreams : [];
  return list
    .map((item: any) => ({
      name: String(item?.name ?? ''),
      type: String(item?.type ?? item?.cfg?.type ?? 'upstream'),
      enabled: item?.enabled !== false && item?.cfg?.enabled !== false,
      builtin: Boolean(item?.builtin),
    }))
    .filter((item: ProviderChoice) => item.name.length > 0);
}

function when(value: string | null): string {
  if (!value || value === 'never') return '—';
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? value : formatDateTime(ms);
}

/** Relative-ish stamp: today/yesterday shows clock time, older shows the date. */
function lastUsedLabel(ms: number | null): string {
  if (!ms) return 'Never used';
  const diff = Date.now() - ms;
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return formatDate(ms);
}

function csv(value: string): string[] {
  return value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

function optionalNumber(value: string): number | null {
  return value.trim() ? Number(value) : null;
}

interface EditForm {
  name: string;
  protocol: string;
  upstreams: string[];
  expires: string;
  rpm: string;
  maxBody: string;
  allow: string;
  deny: string;
  toolsMode: string;
}

function formFor(view: TokenView): EditForm {
  return {
    name: view.name,
    protocol: view.protocol,
    upstreams: view.upstreams,
    expires: view.expires_at,
    rpm: view.rpm === null ? '' : String(view.rpm),
    maxBody: view.max_body_bytes === null ? '' : String(view.max_body_bytes),
    allow: view.allowed_models.join(', '),
    deny: view.denied_models.join(', '),
    toolsMode: view.tools_mode ?? '',
  };
}

/** Only the fields the user changed, so an untouched form writes nothing. */
function patchFor(view: TokenView, form: EditForm): TokenPatch {
  const before = formFor(view);
  const patch: TokenPatch = {};
  if (form.protocol !== before.protocol) patch.protocol = form.protocol;
  if (form.upstreams.join(',') !== before.upstreams.join(',')) patch.upstreams = form.upstreams;
  if (form.expires.trim() !== before.expires) patch.expires = form.expires.trim() || 'never';
  if (form.rpm.trim() !== before.rpm) patch.rpm = optionalNumber(form.rpm);
  if (form.maxBody.trim() !== before.maxBody) patch.max_body_bytes = optionalNumber(form.maxBody);
  if (csv(form.allow).join(',') !== view.allowed_models.join(',')) patch.allowed_models = csv(form.allow);
  if (csv(form.deny).join(',') !== view.denied_models.join(',')) patch.denied_models = csv(form.deny);
  if (form.toolsMode !== before.toolsMode) patch.tools_mode = form.toolsMode || null;
  return patch;
}

const FIELD_LABEL = 'block text-[12px] font-medium text-[var(--muted)] mb-1';

export function TokensView() {
  const access = useAccess();
  const canTokens = access.can('manage-tokens');
  const tokenCopy = access.reason('manage-tokens');
  const [tokens, setTokens] = useState<TokenView[] | null>(null);
  const [total, setTotal] = useState(0);
  const [nodeTokenCount, setNodeTokenCount] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newUpstreams, setNewUpstreams] = useState<string[]>([]);
  const [upstreamOptions, setUpstreamOptions] = useState<ProviderChoice[]>([]);
  const [upstreamsLoading, setUpstreamsLoading] = useState(false);
  const [upstreamsError, setUpstreamsError] = useState<string | null>(null);
  const [newExpires, setNewExpires] = useState('');

  const [editTarget, setEditTarget] = useState<TokenView | null>(null);
  const [editForm, setEditForm] = useState<EditForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState<{ name: string | null; rows: AuditRow[] | null } | null>(null);

  const [tokenModalData, setTokenModalData] = useState<{ name: string; token: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [rotateTarget, setRotateTarget] = useState<string | null>(null);

  const { showToast } = useToast();
  useTimeZone();

  const loadTokens = async (soft = false) => {
    try {
      if (!soft) setLoading(true);
      const res = await api.listTokens({ limit: pageSize, offset: (page - 1) * pageSize });
      const rows = res.tokens ?? [];
      const reportedTotal = typeof res.total === 'number' ? res.total : rows.length;
      // Deleting the last row on a page should not strand the user on an empty page.
      if (rows.length === 0 && page > 1 && reportedTotal > 0) {
        setPage(Math.max(1, Math.ceil(reportedTotal / pageSize)));
        return;
      }
      setTokens(rows);
      setTotal(reportedTotal);
      setNodeTokenCount(typeof res.node_link_total === 'number' ? res.node_link_total : 0);
    } catch (err: any) {
      showToast(err.message || 'Failed to load tokens', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadTokens(false);
  }, [page, pageSize]);

  usePageRefresh(() => loadTokens(true), 'tokens');

  const needUpstreams = createOpen || Boolean(editTarget);
  useEffect(() => {
    if (!needUpstreams) return;
    let cancelled = false;
    setUpstreamsLoading(true);
    setUpstreamsError(null);
    api
      .getUpstreams()
      .then((res) => {
        if (!cancelled) setUpstreamOptions(providerChoices(res));
      })
      .catch((err: any) => {
        if (!cancelled) setUpstreamsError(err.message || 'Failed to load providers');
      })
      .finally(() => {
        if (!cancelled) setUpstreamsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [needUpstreams]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    try {
      const res = await api.createToken({
        name: newName.trim(),
        upstreams: newUpstreams.length > 0 ? newUpstreams : undefined,
        expires: newExpires || undefined,
      });
      setTokenModalData({ name: res.name, token: res.token });
      setCreateOpen(false);
      setNewName('');
      setNewUpstreams([]);
      setNewExpires('');
      void loadTokens(true);
      showToast(
        res.upstreams_defaulted
          ? `Token ${res.name} created; providers: ${res.upstreams.join(', ') || 'none'} (default)`
          : `Token ${res.name} created`,
        'success',
      );
    } catch (err: any) {
      showToast(err.message || 'Failed to create token', 'error');
    }
  };

  const openEdit = (view: TokenView) => {
    setEditTarget(view);
    setEditForm(formFor(view));
  };

  useHashItem('tokens', tokens !== null, (name) => {
    const found = tokens?.find((token) => token.name === name);
    if (found) {
      openEdit(found);
      return true;
    }
    void api
      .getToken(name)
      .then((view) => openEdit(view))
      .catch(() => {});
    return true;
  });

  const closeEdit = () => {
    setEditTarget(null);
    setEditForm(null);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!editTarget || !editForm) return;
    const patch = patchFor(editTarget, editForm);
    const rename = editForm.name.trim() !== editTarget.name ? editForm.name.trim() : null;
    if (Object.keys(patch).length === 0 && !rename) {
      closeEdit();
      return;
    }
    setSaving(true);
    try {
      if (Object.keys(patch).length > 0) await api.updateToken(editTarget.name, patch);
      if (rename) await api.renameToken(editTarget.name, rename);
      showToast(`Token ${rename ?? editTarget.name} saved`, 'success');
      closeEdit();
      void loadTokens(true);
    } catch (err: any) {
      showToast(err.message || 'Failed to save token', 'error');
    } finally {
      setSaving(false);
    }
  };

  const openHistory = async (name: string | null) => {
    setHistory({ name, rows: null });
    try {
      const res = await api.getAudit(name ?? undefined);
      setHistory({ name, rows: [...res.audit].reverse() });
    } catch (err: any) {
      setHistory(null);
      showToast(err.message || 'Failed to load the audit log', 'error');
    }
  };

  const handleRotate = async (name: string) => {
    try {
      const res = await api.rotateToken(name);
      setTokenModalData({ name: res.name, token: res.token });
      const until = res.grace_expires_at ? formatDateTime(res.grace_expires_at) : null;
      showToast(
        until ? `Token rotated for ${name}; the old token works until ${until}` : `Token rotated for ${name}`,
        'success',
      );
      void loadTokens(true);
    } catch (err: any) {
      showToast(err.message || 'Failed to rotate token', 'error');
    }
  };

  const handleDelete = async (name: string) => {
    try {
      await api.deleteToken(name);
      showToast(`Token ${name} removed`, 'success');
      void loadTokens(true);
    } catch (err: any) {
      showToast(err.message || 'Failed to remove token', 'error');
    }
  };

  if (loading && !tokens) {
    return <LoadingBlock label="Loading tokens" />;
  }

  const tokenEntries = tokens ?? [];

  const tokenColumns: Array<Column<TokenView>> = [
    {
      key: 'name',
      header: 'Name',
      cellClass: 'font-semibold text-[var(--ink)]',
      render: (view) => (
        <span className="flex flex-col gap-0.5 min-w-0">
          <span className="truncate">{view.name}</span>
          <span className="flex items-center gap-1.5 text-[10px] font-normal text-[var(--muted)]">
            <span className="font-mono-data">{view.prefix ?? '—'}…</span>
            <span className="inline-flex items-center gap-1" title={`Speaks: ${view.formats.join(', ') || 'none'}`}>
              {view.formats.map((format) => (
                <FormatGlyph key={format} format={format} className="w-3 h-3" />
              ))}
            </span>
          </span>
        </span>
      ),
    },
    {
      key: 'providers',
      header: 'Providers',
      truncate: true,
      render: (view) => <ProvidersCell names={view.upstreams} />,
    },
    {
      key: 'policy',
      header: 'Policy',
      render: (view) => (
        <PolicyChip
          type="tokens"
          name={view.name}
          summary={tokenPolicySummary({
            rate_limit: view.rpm ?? undefined,
            allowed_models: view.allowed_models,
            denied_models: view.denied_models,
            upstreams: view.upstreams,
          })}
        />
      ),
    },
    {
      key: 'last_used',
      header: 'Last used',
      cellClass: 'text-[var(--muted)] whitespace-nowrap tabular-nums',
      title: (view) => (view.last_used ? new Date(view.last_used).toLocaleString() : undefined),
      render: (view) => lastUsedLabel(view.last_used),
    },
    {
      key: 'expires',
      header: 'Expires',
      cellClass: 'text-[var(--muted)] whitespace-nowrap',
      render: (view) => (view.expires_at === 'never' ? 'No expiry' : formatDate(view.expires_at)),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      cellClass: 'whitespace-nowrap w-10',
      render: (view) => (
        <RowMenu
          label={`Actions for ${view.name}`}
          items={[
            { label: 'Edit', onSelect: () => openEdit(view) },
            { label: 'Rotate token', onSelect: () => setRotateTarget(view.name) },
            { label: 'History', onSelect: () => void openHistory(view.name) },
            { label: 'Remove', danger: true, onSelect: () => setDeleteTarget(view.name) },
          ]}
        />
      ),
    },
  ];
  const setField = <K extends keyof EditForm>(key: K, value: EditForm[K]) =>
    setEditForm((prev) => (prev ? { ...prev, [key]: value } : prev));

  return (
    <div className="space-y-6">
      <PageHeader
        title="API Tokens"
        description={
          <>
            Manage authenticated `ocp_…` tokens and their provider permissions. Same store as `ocproxy token`.
            {nodeTokenCount > 0
              ? ` ${nodeTokenCount} node token${nodeTokenCount === 1 ? '' : 's'} (mesh workers) are managed on the Nodes page.`
              : ''}
          </>
        }
        actions={
          <>
            <button type="button" onClick={() => void openHistory(null)} className="btn-secondary">
              Audit log
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              disabled={!canTokens}
              title={canTokens ? undefined : tokenCopy.reason}
              className="btn-primary"
            >
              Create Token
            </button>
            {!canTokens ? (
              <DisabledReason
                label="Create Token"
                reason={tokenCopy.reason}
                remedy={tokenCopy.remedy}
                command={tokenCopy.command}
              />
            ) : null}
          </>
        }
      />

      {tokenEntries.length === 0 ? (
        <EmptyState
          title="No API tokens"
          description="Create a token to start routing API requests through ocproxy."
          actionText="Create Token"
          onAction={() => {
            if (canTokens) setCreateOpen(true);
          }}
        />
      ) : (
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg shadow-xs overflow-hidden">
          <DataTable columns={tokenColumns} rows={tokenEntries} rowKey={(view) => view.name} />
          <Pager
            page={page}
            pageSize={pageSize}
            total={total}
            onPage={setPage}
            onPageSize={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        </div>
      )}

      {/* Create Token Modal */}
      <Dialog isOpen={createOpen} onClose={() => setCreateOpen(false)} title="Create API Token" wide>
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label htmlFor="Tokens-field-0" className={FIELD_LABEL}>
              Token Name
            </label>
            <input
              id="Tokens-field-0"
              type="text"
              required
              placeholder="e.g. cursor-ide, my-script"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          <ProviderPicker
            options={upstreamOptions}
            selected={newUpstreams}
            onChange={setNewUpstreams}
            loading={upstreamsLoading}
            error={upstreamsError}
          />
          <div>
            <label htmlFor="Tokens-field-2" className={FIELD_LABEL}>
              Expires: never, a date, or 30d / 12h / 30m
            </label>
            <input
              id="Tokens-field-2"
              type="text"
              placeholder="never"
              value={newExpires}
              onChange={(e) => setNewExpires(e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          <div className="flex justify-end gap-3 pt-4">
            <button type="button" onClick={() => setCreateOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              Generate Token
            </button>
          </div>
        </form>
      </Dialog>

      {/* Edit Token Modal */}
      <Dialog isOpen={Boolean(editTarget)} onClose={closeEdit} title={`Edit token · ${editTarget?.name ?? ''}`} wide>
        {editTarget && editForm ? (
          <form onSubmit={handleSave} className="space-y-4">
            <p className="text-[11px] text-[var(--muted)] font-mono-data">
              {editTarget.prefix ?? '—'}…
              {editTarget.last_used
                ? ` · last used ${when(new Date(editTarget.last_used).toISOString())}`
                : ' · never used'}
              {editTarget.grace_expires_at ? ` · old token works until ${when(editTarget.grace_expires_at)}` : ''}
              {editTarget.issued_at ? ` · issued ${when(editTarget.issued_at)}` : ''}
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="Tokens-edit-name" className={FIELD_LABEL}>
                  Name
                </label>
                <input
                  id="Tokens-edit-name"
                  type="text"
                  required
                  value={editForm.name}
                  onChange={(e) => setField('name', e.target.value)}
                  className="w-full font-mono-data"
                />
              </div>
              <div>
                <label htmlFor="Tokens-edit-protocol" className={FIELD_LABEL}>
                  Protocol
                </label>
                <select
                  id="Tokens-edit-protocol"
                  value={editForm.protocol}
                  onChange={(e) => setField('protocol', e.target.value)}
                  className="w-full font-mono-data"
                >
                  {TOKEN_PROTOCOLS.map((protocol) => (
                    <option key={protocol} value={protocol}>
                      {protocol}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <ProviderPicker
              options={upstreamOptions}
              selected={editForm.upstreams}
              onChange={(next) => setField('upstreams', next)}
              loading={upstreamsLoading}
              error={upstreamsError}
              emptyNote="Pick at least one provider; a token with none fails every request."
            />
            <div>
              <label htmlFor="Tokens-edit-expires" className={FIELD_LABEL}>
                Expires: never, a date, or 30d / 12h / 30m
              </label>
              <input
                id="Tokens-edit-expires"
                type="text"
                value={editForm.expires}
                onChange={(e) => setField('expires', e.target.value)}
                className="w-full font-mono-data"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="Tokens-edit-rpm" className={FIELD_LABEL}>
                  Requests per minute
                </label>
                <input
                  id="Tokens-edit-rpm"
                  type="number"
                  min={1}
                  placeholder="no limit"
                  value={editForm.rpm}
                  onChange={(e) => setField('rpm', e.target.value)}
                  className="w-full font-mono-data"
                />
              </div>
              <div>
                <label htmlFor="Tokens-edit-body" className={FIELD_LABEL}>
                  Max body bytes
                </label>
                <input
                  id="Tokens-edit-body"
                  type="number"
                  min={1}
                  placeholder="no cap"
                  value={editForm.maxBody}
                  onChange={(e) => setField('maxBody', e.target.value)}
                  className="w-full font-mono-data"
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="Tokens-edit-allow" className={FIELD_LABEL}>
                  Allowed models (globs, comma-separated)
                </label>
                <input
                  id="Tokens-edit-allow"
                  type="text"
                  placeholder="all"
                  value={editForm.allow}
                  onChange={(e) => setField('allow', e.target.value)}
                  className="w-full font-mono-data"
                />
              </div>
              <div>
                <label htmlFor="Tokens-edit-deny" className={FIELD_LABEL}>
                  Denied models
                </label>
                <input
                  id="Tokens-edit-deny"
                  type="text"
                  placeholder="none"
                  value={editForm.deny}
                  onChange={(e) => setField('deny', e.target.value)}
                  className="w-full font-mono-data"
                />
              </div>
            </div>
            <div>
              <label htmlFor="Tokens-edit-tools" className={FIELD_LABEL}>
                Free-lane tools mode
              </label>
              <select
                id="Tokens-edit-tools"
                value={editForm.toolsMode}
                onChange={(e) => setField('toolsMode', e.target.value)}
                className="w-full font-mono-data"
              >
                <option value="">default (global setting)</option>
                <option value="merge">merge (CLI roster + the app's tools)</option>
                <option value="template">template (CLI roster only; chat apps)</option>
                <option value="client">client (the app's tools only)</option>
              </select>
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button type="button" onClick={closeEdit} className="btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="btn-primary">
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        ) : null}
      </Dialog>

      {/* Audit History Modal */}
      <Dialog
        isOpen={Boolean(history)}
        onClose={() => setHistory(null)}
        title={history?.name ? `History · ${history.name}` : 'Audit log'}
        wide
      >
        <div className="space-y-3">
          <p className="text-[11px] text-[var(--muted)]">
            Token and provider changes, newest first. Same log as `ocproxy token audit`. Secrets never appear here.
          </p>
          {!history?.rows ? (
            <LoadingBlock label="Loading history" />
          ) : history.rows.length === 0 ? (
            <p className="text-xs text-[var(--muted)]">No entries yet.</p>
          ) : (
            <div className="max-h-80 overflow-y-auto border border-[var(--rule)] rounded-md divide-y divide-[var(--rule)]">
              {history.rows.map((row, index) => (
                <div key={`${row.time}-${index}`} className="px-3 py-2 text-[11px] font-mono-data">
                  <div className="flex justify-between gap-3">
                    <span className="text-[var(--ink)]">
                      {row.action.replace(/^upstream\./, 'provider.')}
                      {history.name ? '' : ` · ${row.subject || '—'}`}
                    </span>
                    <span className="text-[var(--muted)] shrink-0">
                      {when(row.time)} · {row.actor}
                    </span>
                  </div>
                  {row.detail ? <div className="text-[var(--muted)] break-all mt-0.5">{row.detail}</div> : null}
                </div>
              ))}
            </div>
          )}
        </div>
      </Dialog>

      {/* One-Time Token Reveal Modal */}
      <Dialog isOpen={Boolean(tokenModalData)} onClose={() => setTokenModalData(null)} title="API Token Created">
        <div className="space-y-4">
          <p className="text-xs text-[var(--danger)] font-medium">Copy this token now. It will never be shown again!</p>
          <div className="p-3 bg-[var(--surface-2)] border border-[var(--rule)] rounded font-mono-data text-xs break-all select-all">
            {tokenModalData?.token}
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => {
                if (tokenModalData?.token) {
                  navigator.clipboard.writeText(tokenModalData.token);
                  setCopied(true);
                  showToast('Token copied to clipboard', 'success');
                  setTimeout(() => setCopied(false), 2000);
                }
              }}
              className="btn-primary"
            >
              {copied ? 'Copied!' : 'Copy to Clipboard'}
            </button>
            <button type="button" onClick={() => setTokenModalData(null)} className="btn-secondary">
              Close
            </button>
          </div>
        </div>
      </Dialog>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && handleDelete(deleteTarget)}
        title="Remove API Token"
        message={`Remove the token "${deleteTarget}"? Requests using it fail immediately.`}
        confirmText="Remove"
        isDanger
      />
      <ConfirmDialog
        isOpen={Boolean(rotateTarget)}
        onClose={() => setRotateTarget(null)}
        onConfirm={() => rotateTarget && handleRotate(rotateTarget)}
        title="Rotate API token"
        message={`Rotate the token for "${rotateTarget}"? The current token keeps working for 24 hours, then stops.`}
        confirmText="Rotate"
        isDanger
      />
    </div>
  );
}
