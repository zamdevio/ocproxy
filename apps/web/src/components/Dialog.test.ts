import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

test('dialogs fit the screen and scroll their body', () => {
  const source = fs.readFileSync(path.join(import.meta.dir, 'Dialog.tsx'), 'utf8');
  expect(source).toContain('max-h-[calc(100dvh-5.5rem)]');
  expect(source).toContain('md:max-h-[min(90dvh,calc(100dvh-1.5rem))]');
  expect(source).toContain('mb-[4.75rem]');
  expect(source).toContain('md:m-auto');
  expect(source).toContain('overflow-y-auto');
  expect(source).toContain('flex flex-col');
  expect(source).toContain("align?: 'center' | 'bottom-left'");
  expect(source).toContain("align === 'bottom-left'");
});
