import { describe, expect, test } from 'bun:test';
import { renderQrTerminal } from './qrterm';

describe('renderQrTerminal', () => {
  test('one char per module, half blocks, two module rows per line, border 2', () => {
    const out = renderQrTerminal('HELLO WORLD', { color: false });
    const lines = out.split('\n');
    // version 1 is 21 modules + 4 quiet-zone modules = 25; 13 text lines
    expect(lines.length).toBe(13);
    for (const line of lines) expect(line.length).toBe(25);
    // quiet-zone corners are blank
    expect(lines[0]?.trim()).toBe('');
    // finder top edge: row 0 is solid dark, row 1 has the light gap
    expect(lines[1]?.includes('█▀▀▀▀▀█')).toBe(true);
    // bottom quiet row is blank space too
    expect(lines[12]?.trim()).toBe('');
  });

  test('an odd module count leaves the last bottom half as light', () => {
    // 'a' encodes to version 1 (21, odd) → the final text line has no bottom
    // half, so a dark module there would render ▀, a light one ' '.
    const out = renderQrTerminal('a', { color: false });
    const lines = out.split('\n');
    expect(lines.length).toBe(Math.ceil(25 / 2));
    // the last line must not contain ▄ (nothing dark below it)
    expect(lines[lines.length - 1]).not.toContain('▄');
  });

  test('colour mode paints explicit black-on-white cells', () => {
    const out = renderQrTerminal('a', { color: true });
    expect(out).toContain('\x1b[107m');
    expect(out).toContain('\x1b[30m');
    expect(out).toContain('\x1b[0m');
  });

  test('no-colour mode emits no escape codes', () => {
    const out = renderQrTerminal('a', { color: false });
    expect(out).not.toContain('\x1b');
  });
});
