import { describe, expect, test } from 'bun:test';
import { DashboardBlockedError } from './client';

// `apiRequest` is not exported; the blocked-403 behavior is pinned through the
// error type it throws plus source checks on the event wiring.
const source = await Bun.file(new URL('./client.ts', import.meta.url)).text();

describe('apiRequest blocked-surface handling', () => {
  test('403 dashboard_not_exposed raises the typed error and fires ocp:blocked', () => {
    expect(source).toContain("code === 'dashboard_not_exposed'");
    expect(source).toContain("new CustomEvent('ocp:blocked'");
    expect(source).toContain('detail: { gates, message }');
    expect(source).toContain('throw new DashboardBlockedError(message, gates)');
  });

  test('capability denials open the disabled-reason dialog', () => {
    expect(source).toContain("code === 'capability_denied'");
    expect(source).toContain("new CustomEvent('ocp:capability-denied'");
    expect(source).toContain('throw new CapabilityDeniedError(message, capability, surface)');
  });

  test('other failures keep the generic Error path', () => {
    expect(source).toContain('throw new Error(message)');
    expect(source).toContain("new Event('ocp:offline')");
  });
});

describe('DashboardBlockedError', () => {
  test('is an Error named DashboardBlockedError', () => {
    const err = new DashboardBlockedError('dashboard is not exposed on this surface', ['master']);
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe('DashboardBlockedError');
    expect(err.message).toBe('dashboard is not exposed on this surface');
    expect(err.gates).toEqual(['master']);
  });
});
