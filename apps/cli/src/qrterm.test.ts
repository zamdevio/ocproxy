import { describe, expect, test } from 'bun:test';
import { renderQrTerminal } from './qrterm';

describe('renderQrTerminal', () => {
  test('renders a square character grid with a quiet zone', () => {
    const out = renderQrTerminal('HELLO WORLD', { color: false });
    const lines = out.split('\n');
    // version 1 is 21 modules + 8 quiet-zone modules, doubled horizontally
    expect(lines.length).toBe(Math.ceil(29 / 2));
    for (const line of lines) expect(line.length).toBe(58);
    // corners of the quiet zone are blank
    expect(lines[0]?.trim()).toBe('');
    // finder top edge: dark module row above a light ring row
    expect(lines[2]?.includes('██▀▀▀▀▀▀▀▀▀▀██')).toBe(true);
  });

  test('colour mode wraps modules in explicit ANSI colours', () => {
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
