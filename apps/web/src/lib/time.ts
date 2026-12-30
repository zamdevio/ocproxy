import { useSyncExternalStore } from 'react';

export interface TimeZoneChoice {
  value: string;
  label: string;
}

let configured: string | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function setConfiguredTimeZone(zone: string | null) {
  const next = zone && zone.length > 0 ? zone : null;
  if (next === configured) return;
  configured = next;
  emit();
}

export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function resolveTimeZone(setting: string | null | undefined, local = browserTimeZone()): string {
  return setting && setting.length > 0 ? setting : local;
}

export function activeTimeZone(): string {
  return resolveTimeZone(configured);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useTimeZone(): string {
  return useSyncExternalStore(subscribe, activeTimeZone, () => 'UTC');
}

export function timezoneChoices(zones?: string[]): TimeZoneChoice[] {
  const supported =
    zones ?? (typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : ['UTC']);
  const rest = [...new Set(supported.filter((zone) => zone !== 'UTC'))].sort((a, b) => a.localeCompare(b));
  return [
    { value: 'UTC', label: 'UTC' },
    { value: '', label: 'Local' },
    ...rest.map((zone) => ({ value: zone, label: zone })),
  ];
}

function asDate(value: string | number | Date): Date | null {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDateTime(value: string | number | Date, zone = activeTimeZone()): string {
  const date = asDate(value);
  if (!date) return String(value);
  return new Intl.DateTimeFormat(undefined, {
    timeZone: zone,
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function formatDate(value: string | number | Date, zone = activeTimeZone()): string {
  const date = asDate(value);
  if (!date) return String(value);
  return new Intl.DateTimeFormat(undefined, {
    timeZone: zone,
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

export function formatTime(value: string | number | Date, zone = activeTimeZone()): string {
  const date = asDate(value);
  if (!date) return String(value);
  return new Intl.DateTimeFormat(undefined, {
    timeZone: zone,
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  }).format(date);
}
