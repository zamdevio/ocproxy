import { describe, expect, test } from 'bun:test';
import { buildRegistry } from '../registry';

describe('doctor format refresh surface', () => {
  test('doctor check has a --refresh-formats flag and upstream probe --all refreshes stale formats', () => {
    const root = buildRegistry();
    const doctor = root.commands?.find((c) => c.name === 'doctor');
    const check = doctor?.commands?.find((c) => c.name === 'check');
    expect(check?.options?.some((o) => o.flags.includes('--refresh-formats'))).toBe(true);
    const upstream = root.commands?.find((c) => c.name === 'upstream');
    const probe = upstream?.commands?.find((c) => c.name === 'probe');
    expect(probe?.options?.some((o) => o.flags.includes('--all'))).toBe(true);
  });
});
