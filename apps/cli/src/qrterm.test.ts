import { describe, expect, test } from 'bun:test';
import { renderQrTerminal } from './qrterm';

describe('renderQrTerminal', () => {
  test('one line per module row, two chars per module, quiet zone included', () => {
    const out = renderQrTerminal('HELLO WORLD', { color: false });
    const lines = out.split('\n');
    // version 1 is 21 modules + 8 quiet-zone modules
    expect(lines.length).toBe(29);
    for (const line of lines) expect(line.length).toBe(58);
    // quiet-zone corners are blank
    expect(lines[0]?.trim()).toBe('');
    // finder top edge is a solid dark run
    expect(lines[4]?.includes('██████████████')).toBe(true);
  });

  test('colour mode paints explicit black-on-white cells', () => {
    const out = renderQrTerminal('a', { color: true });
    expect(out).toContain('\x1b[30m');
    expect(out).toContain('\x1b[107m');
    expect(out).toContain('\x1b[0m');
  });

  test('no-colour mode emits no escape codes', () => {
    const out = renderQrTerminal('a', { color: false });
    expect(out).not.toContain('\x1b');
  });
});
