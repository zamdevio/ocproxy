import { type ChangeEvent, useEffect, useState } from 'react';
import { api } from '../api';
import { Dialog } from '../components/Dialog';
import { LoadingBlock } from '../components/LoadingBlock';
import { PageHeader } from '../components/PageHeader';
import { useToast } from '../components/Toasts';
import { Toggle } from '../components/Toggle';

type BundleInfo = { name: string; default: boolean; sensitive: boolean; available: boolean; summary: string };
type Plan = Awaited<ReturnType<typeof api.importBackup>>;

const SEALED_MAGIC = 'OCPXBAK1';

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export function BackupView() {
  const [info, setInfo] = useState<{ local: boolean; bundles: BundleInfo[] } | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [encrypt, setEncrypt] = useState(false);
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const [archive, setArchive] = useState<{ name: string; data: string; sealed: boolean } | null>(null);
  const [importPassword, setImportPassword] = useState('');
  const [only, setOnly] = useState<string[]>([]);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [confirming, setConfirming] = useState(false);
  const { showToast } = useToast();

  useEffect(() => {
    api
      .getBackupBundles()
      .then((res) => {
        setInfo(res);
        setPicked(res.bundles.filter((bundle) => bundle.default && bundle.available).map((bundle) => bundle.name));
      })
      .catch((err: Error) => showToast(err.message || 'Failed to load backup options', 'error'));
  }, [showToast]);

  if (!info) return <LoadingBlock label="Loading backup" />;

  const sensitivePicked = info.bundles.some((bundle) => bundle.sensitive && picked.includes(bundle.name));
  const needsPassword = sensitivePicked || encrypt;
  const exportBlocked = !picked.length || (needsPassword && (!password || password !== repeat));

  const toggle = (list: string[], name: string) =>
    list.includes(name) ? list.filter((item) => item !== name) : [...list, name];

  const runExport = async () => {
    setBusy('export');
    try {
      const res = await api.exportBackup(picked, needsPassword ? password : undefined);
      const url = URL.createObjectURL(res.blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = res.filename;
      link.click();
      URL.revokeObjectURL(url);
      showToast(`Backup downloaded${res.encrypted ? ' (encrypted)' : ''}`, 'success');
      setPassword('');
      setRepeat('');
    } catch (err: any) {
      showToast(err.message || 'Backup failed', 'error');
    } finally {
      setBusy(null);
    }
  };

  const pickArchive = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setPlan(null);
    setOnly([]);
    if (!file) {
      setArchive(null);
      return;
    }
    const buffer = await file.arrayBuffer();
    const head = new TextDecoder().decode(new Uint8Array(buffer).subarray(0, SEALED_MAGIC.length));
    setArchive({ name: file.name, data: toBase64(buffer), sealed: head === SEALED_MAGIC });
  };

  const check = async (apply: boolean) => {
    if (!archive) return;
    setBusy(apply ? 'apply' : 'check');
    try {
      const res = await api.importBackup({
        data: archive.data,
        password: archive.sealed ? importPassword : undefined,
        only: only.length ? only : undefined,
        apply,
      });
      setPlan(res);
      if (apply) {
        showToast(
          `Restored ${res.written ?? 0} file(s)${res.restart_suggested ? '; restart the service to load secrets, nodes, and sessions' : ''}`,
          'success',
        );
      }
    } catch (err: any) {
      showToast(err.message || 'Restore failed', 'error');
    } finally {
      setBusy(null);
    }
  };

  const changes = plan ? plan.plan.filter((item) => item.action !== 'unchanged').length : 0;

  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader
        title="Backup"
        description="Back up and restore config, secrets, nodes, and state. Same archives as ocproxy backup."
      />

      {!info.local ? (
        <div className="text-xs text-[var(--warn)] border border-[var(--rule)] rounded-md p-3">
          Secrets and nodes hold credentials, so they can only be backed up or restored from the local dashboard
          (127.0.0.1).
        </div>
      ) : null}

      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-xl p-6 space-y-4">
        <h2 className="font-semibold text-sm">Export</h2>
        <div className="space-y-2">
          {info.bundles.map((bundle) => (
            <div key={bundle.name} className="flex items-start gap-3 text-xs">
              <Toggle
                disabled={!bundle.available}
                checked={picked.includes(bundle.name)}
                onChange={() => setPicked(toggle(picked, bundle.name))}
                label={bundle.name}
              />
              <span>
                <span className="font-mono-data">{bundle.name}</span>
                {bundle.sensitive ? <span className="text-[var(--warn)]"> · password required</span> : null}
                {!bundle.available ? <span className="text-[var(--muted)]"> · local dashboard only</span> : null}
                <span className="block text-[var(--muted)]">{bundle.summary}</span>
              </span>
            </div>
          ))}
        </div>
        {!sensitivePicked ? (
          <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
            <Toggle checked={encrypt} onChange={setEncrypt} label="Encrypt with a password anyway" />
            Encrypt with a password anyway
          </div>
        ) : null}
        {needsPassword ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              type="password"
              autoComplete="new-password"
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <input
              type="password"
              autoComplete="new-password"
              placeholder="Repeat password"
              value={repeat}
              onChange={(e) => setRepeat(e.target.value)}
            />
          </div>
        ) : null}
        {needsPassword && repeat && password !== repeat ? (
          <p className="text-xs text-[var(--warn)]">Passwords do not match.</p>
        ) : null}
        <button
          type="button"
          className="btn-primary"
          disabled={busy !== null || exportBlocked}
          onClick={() => void runExport()}
        >
          {busy === 'export' ? 'Preparing…' : 'Download backup'}
        </button>
      </div>

      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-xl p-6 space-y-4">
        <div>
          <h2 className="font-semibold text-sm">Restore</h2>
          <p className="text-xs text-[var(--muted)]">
            Overwrites only the bundles you restore. Files it replaces are saved under state/backups first.
          </p>
        </div>
        <input type="file" accept=".zip,.ocbackup" onChange={(e) => void pickArchive(e)} className="text-xs" />
        {archive?.sealed ? (
          <input
            type="password"
            autoComplete="off"
            placeholder="Backup password"
            value={importPassword}
            onChange={(e) => setImportPassword(e.target.value)}
          />
        ) : null}
        {plan ? (
          <div className="space-y-3">
            <p className="text-xs text-[var(--muted)]">
              From {plan.created} (ocproxy {plan.ocproxy}){plan.encrypted ? ', encrypted' : ''}. Restore only:
            </p>
            <div className="flex flex-wrap gap-3 text-xs">
              {plan.bundles.map((bundle) => (
                <div key={bundle} className="flex items-center gap-2">
                  <Toggle
                    checked={!only.length || only.includes(bundle)}
                    onChange={() => {
                      const current = only.length ? only : plan.bundles;
                      setOnly(toggle(current, bundle));
                      setPlan(null);
                    }}
                    label={bundle}
                  />
                  <span className="font-mono-data">{bundle}</span>
                </div>
              ))}
            </div>
            <div className="divide-y divide-[var(--rule)] border border-[var(--rule)] rounded-lg text-xs">
              {plan.plan.map((item) => (
                <div key={item.name} className="flex gap-3 px-3 py-2">
                  <span
                    className={`w-20 shrink-0 ${item.action === 'overwrite' ? 'text-[var(--warn)]' : item.action === 'create' ? 'text-[var(--live)]' : 'text-[var(--muted)]'}`}
                  >
                    {item.action}
                  </span>
                  <span className="font-mono-data break-all flex-1">{item.name}</span>
                  <span className="text-[var(--muted)]">{formatSize(item.size)}</span>
                </div>
              ))}
            </div>
            {plan.applied ? (
              <p className="text-xs text-[var(--muted)]">
                Restored {plan.written} file(s).{plan.safety ? ` Replaced files saved to ${plan.safety}.` : ''}
                {plan.restart_suggested ? ' Restart the service to load restored secrets, nodes, and sessions.' : ''}
              </p>
            ) : null}
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-secondary"
            disabled={busy !== null || !archive || (archive.sealed && !importPassword)}
            onClick={() => void check(false)}
          >
            {busy === 'check' ? 'Checking…' : 'Check backup'}
          </button>
          <button
            type="button"
            className="btn-danger"
            disabled={busy !== null || !plan || plan.applied || changes === 0}
            onClick={() => setConfirming(true)}
          >
            {busy === 'apply' ? 'Restoring…' : `Restore ${changes} file(s)`}
          </button>
        </div>
      </div>

      <Dialog isOpen={confirming} onClose={() => setConfirming(false)} title="Restore backup" wide>
        <div className="space-y-3">
          <p className="text-[13px] text-[var(--muted)] leading-relaxed">
            Write {changes} file(s) from {archive?.name ?? 'the backup'}? Files it replaces are saved first, and the
            restore is rolled back if the config does not load.
          </p>
          {plan ? (
            <div className="divide-y divide-[var(--rule)] border border-[var(--rule)] rounded-lg text-xs max-h-[40dvh] overflow-y-auto">
              {plan.plan.map((item) => (
                <div key={item.name} className="flex gap-3 px-3 py-2">
                  <span
                    className={`w-20 shrink-0 ${item.action === 'overwrite' ? 'text-[var(--warn)]' : item.action === 'create' ? 'text-[var(--live)]' : 'text-[var(--muted)]'}`}
                  >
                    {item.action}
                  </span>
                  <span className="font-mono-data break-all flex-1">{item.name}</span>
                  <span className="text-[var(--muted)]">{formatSize(item.size)}</span>
                </div>
              ))}
            </div>
          ) : null}
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" className="btn-secondary text-xs" onClick={() => setConfirming(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn-danger text-xs"
              onClick={() => {
                setConfirming(false);
                void check(true);
              }}
            >
              Restore
            </button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
