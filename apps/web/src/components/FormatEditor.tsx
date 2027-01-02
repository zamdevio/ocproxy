import { useState } from 'react';
import {
  type FormatEntry,
  type FormatProbeState,
  type ProbeOutcome,
  UPSTREAM_FORMATS,
  type UpstreamFormat,
  api,
} from '../api';
import { Toggle } from './Toggle';

const PROBE_LABEL: Record<FormatProbeState, string> = {
  passed: 'passed',
  failed: 'failed',
  untested: 'untested',
};

export function formatChips(formats: FormatEntry[] = []) {
  return formats.map((entry) => ({ ...entry, label: PROBE_LABEL[entry.probe] }));
}

interface FormatEditorProps {
  formats: FormatEntry[];
  onChange: (formats: FormatEntry[]) => void;
  /** When set, each format row gets a real probe button against this saved upstream. */
  upstreamName?: string;
  onProbe?: (format: UpstreamFormat, outcome: ProbeOutcome) => void;
  onProbeError?: (message: string) => void;
  disabled?: boolean;
  /** When set, probe buttons stay off; the saved provider is what a probe tests. */
  probeBlocked?: string;
}

/**
 * Declare which wire formats an upstream speaks and probe each one. Sending a
 * base URL or API key change resets probe verdicts to `untested` server-side.
 */
export function FormatEditor({
  formats,
  onChange,
  upstreamName,
  onProbe,
  onProbeError,
  disabled = false,
  probeBlocked,
}: FormatEditorProps) {
  const [probing, setProbing] = useState<UpstreamFormat | null>(null);
  const [model, setModel] = useState('');

  const toggle = (format: UpstreamFormat) => {
    const exists = formats.some((entry) => entry.type === format);
    onChange(
      exists ? formats.filter((entry) => entry.type !== format) : [...formats, { type: format, probe: 'untested' }],
    );
  };

  const probe = async (format: UpstreamFormat) => {
    if (!upstreamName) return;
    if (probeBlocked) {
      onProbeError?.(probeBlocked);
      return;
    }
    setProbing(format);
    try {
      const outcome = await api.probeUpstreamFormat(upstreamName, format, model);
      const existing = formats.find((entry) => entry.type === format);
      onChange([
        ...formats.filter((entry) => entry.type !== format),
        { type: format, probe: outcome.probe, ...(existing?.base_url ? { base_url: existing.base_url } : {}) },
      ]);
      onProbe?.(format, outcome);
    } catch (err: any) {
      onProbeError?.(err.message || `Probe failed for ${format}`);
    } finally {
      setProbing(null);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        {UPSTREAM_FORMATS.map((format) => {
          const entry = formats.find((item) => item.type === format);
          const checked = Boolean(entry);
          return (
            <div key={format} className="flex items-center gap-1.5 text-[12px]">
              <Toggle checked={checked} disabled={disabled} onChange={() => toggle(format)} label={format} />
              <span className="font-mono-data text-[var(--ink)]">{format}</span>
              {checked ? (
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded ${
                    entry?.probe === 'passed'
                      ? 'bg-[var(--live)]/15 text-[var(--live)]'
                      : entry?.probe === 'failed'
                        ? 'bg-[var(--danger)]/15 text-[var(--danger)]'
                        : 'bg-[var(--surface-2)] text-[var(--muted)]'
                  }`}
                >
                  {PROBE_LABEL[entry?.probe ?? 'untested']}
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
      {upstreamName ? (
        <div className="space-y-2 pl-0.5">
          {formats.map((entry) => (
            <div
              key={entry.type}
              className="flex flex-wrap items-center gap-2 border border-[var(--rule)] rounded-md p-2"
            >
              <button
                type="button"
                disabled={disabled || probing !== null || Boolean(probeBlocked)}
                onClick={() => void probe(entry.type)}
                className="btn-secondary text-[11px] py-1 px-2"
              >
                {probing === entry.type ? 'Probing…' : `Probe ${entry.type}`}
              </button>
              <input
                type="text"
                value={entry.base_url ?? ''}
                onChange={(e) => {
                  const value = e.target.value;
                  onChange(
                    formats.map((item) =>
                      item.type === entry.type ? { ...item, base_url: value.trim() ? value : null } : item,
                    ),
                  );
                }}
                placeholder={`${entry.type} endpoint (blank: provider base URL)`}
                aria-label={`${entry.type} base URL override`}
                className="font-mono-data text-[11px] flex-1 min-w-[220px]"
              />
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="Probe model (optional, adapter default)"
              aria-label="Probe model"
              className="font-mono-data text-[11px] flex-1 min-w-[200px]"
            />
          </div>
          <p className="text-[11px] text-[var(--muted)]">
            {probeBlocked ??
              'A declared format is unused until its probe passes. Changing the base URLs or API key resets probe verdicts.'}
          </p>
        </div>
      ) : (
        <p className="text-[11px] text-[var(--muted)]">
          Declare the wire formats this provider speaks. Save first, then probe each format to enable protocol
          translation.
        </p>
      )}
    </div>
  );
}
