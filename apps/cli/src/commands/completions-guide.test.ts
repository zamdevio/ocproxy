import { describe, expect, test } from 'bun:test';
import { COMPLETIONS_TAB_TIP, formatCompletionsGuide } from './completions';

describe('completions guide', () => {
  test('lists bash, zsh, fish, and powershell with Tab notes and one load example each', () => {
    const guide = formatCompletionsGuide();
    expect(guide).toContain('ocproxy completions — shell guide');
    expect(guide).toContain('bash');
    expect(guide).toContain('zsh');
    expect(guide).toContain('fish');
    expect(guide).toContain('powershell');
    expect(guide).toMatch(/Tab completion/);
    expect(guide).toMatch(/richer arrow|right arrow/i);
    expect(guide).toContain('eval "$(ocproxy completions bash)"');
    expect(guide).toContain('eval "$(ocproxy completions zsh)"');
    expect(guide).toContain('ocproxy completions fish | source');
    expect(guide).toContain('ocproxy completions powershell | Out-String | Invoke-Expression');
    expect(guide).toContain('ocproxy completions auto');
  });

  test('post-auto tip tells the user to press Tab in a new shell', () => {
    expect(COMPLETIONS_TAB_TIP.toLowerCase()).toContain('tab');
    expect(COMPLETIONS_TAB_TIP.toLowerCase()).toContain('new shell');
  });
});
