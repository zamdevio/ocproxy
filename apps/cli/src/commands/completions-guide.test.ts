import { describe, expect, test } from 'bun:test';
import { COMPLETIONS_TAB_TIP, completionsGuideCapabilityRows, formatCompletionsGuide } from './completions';

function stripAnsi(value: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: test helper
  return value.replace(/\x1b\[[0-9;]*m/g, '');
}

describe('completions guide', () => {
  test('lists bash, zsh, fish, and powershell with Tab notes and one load example each', () => {
    const guide = stripAnsi(formatCompletionsGuide());
    expect(guide).toContain('bash');
    expect(guide).toContain('zsh');
    expect(guide).toContain('fish');
    expect(guide).toContain('powershell');
    expect(guide).toMatch(/Tab-functional|Tab /i);
    expect(guide).toMatch(/richer|fish-parity/i);
    expect(guide).toContain('eval "$(ocproxy completions bash)"');
    expect(guide).toContain('eval "$(ocproxy completions zsh)"');
    expect(guide).toContain('ocproxy completions fish | source');
    expect(guide).toContain('ocproxy completions powershell | Out-String | Invoke-Expression');
    expect(guide).toContain('ocproxy completions auto');
    expect(guide.toLowerCase()).not.toContain('completions install');
  });

  test('capability table covers UI richness and auto/man differences', () => {
    const rows = completionsGuideCapabilityRows();
    expect(rows.some((row) => row[0]?.includes('descriptions') && row[3] === 'yes')).toBe(true);
    expect(rows.some((row) => row[0]?.includes('right-arrow') && row[3] === 'yes')).toBe(true);
    expect(rows.some((row) => row[0]?.includes('man') && row[4] === 'no')).toBe(true);
    for (const row of rows) {
      expect(row).toHaveLength(5);
    }
  });

  test('post-auto tip tells the user to press Tab in a new shell', () => {
    expect(COMPLETIONS_TAB_TIP.toLowerCase()).toContain('tab');
    expect(COMPLETIONS_TAB_TIP.toLowerCase()).toContain('new shell');
  });
});
