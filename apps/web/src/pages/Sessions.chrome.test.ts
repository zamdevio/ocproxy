import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync(path.join(import.meta.dir, 'Sessions.tsx'), 'utf8');

test('single current session disables all bulk revoke buttons', () => {
  expect(source).toContain('const singleCurrent = rows.length === 1 && rows[0]?.current === true;');
  expect(source).toContain("disabled={singleCurrent || !rows.some((row) => row.surface !== 'local')}");
  expect(source).toContain('disabled={singleCurrent}');
  expect(source).toContain('disabled={!local || singleCurrent}');
  expect(source).toContain('Only your current session is active');
});

test('single current session keeps the row revoke enabled and signs out after revoking it', () => {
  expect(source).toContain('disabled={!singleCurrent && row.current}');
  expect(source).toContain("window.location.href = '/login'");
  expect(source).toContain('Revoke your only session and sign out');
});

test('2+ sessions keep the current-session row revoke disabled', () => {
  expect(source).toContain('!singleCurrent && row.current');
});
