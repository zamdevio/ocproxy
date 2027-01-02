import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const hook = fs.readFileSync(path.join(import.meta.dir, 'useAccess.ts'), 'utf8');
const app = fs.readFileSync(path.join(import.meta.dir, 'App.tsx'), 'utf8');

test('useAccess reads the session capability map with loopback override', () => {
  expect(hook).toContain('.getSession()');
  expect(hook).toContain('state.local || state.access[capability] === true');
  expect(hook).toContain('ui.access.${surface}.${capability} true');
});

test('App renders a capability denied dialog with Settings deep link', () => {
  expect(app).toContain("'ocp:capability-denied'");
  expect(app).toContain('Not allowed on this surface');
  expect(app).toContain('#/settings?section=public-access');
});
