import { expect, test } from 'bun:test';
import { generateCompletions } from './completions';
import { buildRegistry } from './registry';

const root = buildRegistry();

test('completions cover nested commands and flags', () => {
  for (const shell of ['bash', 'zsh', 'fish', 'powershell']) {
    const script = generateCompletions(root, shell);
    expect(script).toContain('rule');
    expect(script.includes('--port') || script.includes('-l port')).toBe(true);
    expect(script.includes('--remote') || script.includes('-l remote')).toBe(true);
    expect(script).toContain('tailscale');
  }
});

test('version and upgrade completions omit json', () => {
  const script = generateCompletions(root, 'bash');
  expect(script).toContain('"version") cmds=""; flags="--verbose -v --quiet -q --help -h --config"');
  expect(script).toContain(
    '"service start") cmds=""; flags="--port --host --fg --yes -y --json -j --verbose -v --quiet -q --help -h --config"',
  );
});
