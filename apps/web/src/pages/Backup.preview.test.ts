import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync(path.join(import.meta.dir, 'Backup.tsx'), 'utf8');

test('restore preview shows the file plan in a dialog, not inline only', () => {
  // The confirm step opens the shared Dialog (wide) with the plan rows visible,
  // so the user reviews what will be written before confirming.
  expect(source).toContain('title="Restore backup"');
  expect(source).toContain('wide');
  expect(source).toContain('plan.plan.map');
  // The plan list is rendered next to the confirm buttons inside the dialog.
  const dialogStart = source.indexOf('title="Restore backup"');
  const confirmPlan = source.indexOf('plan.plan.map', dialogStart);
  expect(confirmPlan).toBeGreaterThan(dialogStart);
});

test('plan rows keep action color coding', () => {
  expect(source).toContain("'overwrite'");
  expect(source).toContain("'create'");
});
