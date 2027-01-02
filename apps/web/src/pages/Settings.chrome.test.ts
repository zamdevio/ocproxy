import { describe, expect, test } from 'bun:test';

const source = await Bun.file(new URL('./Settings.tsx', import.meta.url)).text();

describe('settings layout and autosave (console-tweaks)', () => {
  test('Save Settings sits at the top of Network & Session and applies to it only', () => {
    const card = source.slice(source.indexOf('Network & Session'), source.indexOf('Free lane'));
    expect(card).toContain('Save Settings');
    expect(card).toContain('Daemon Port');
    expect(card).toContain('Listen Host');
    expect(card).toContain('Time zone');
    // the old bottom-of-page save button is gone
    const afterFreeLane = source.slice(source.indexOf('Free lane'));
    expect(afterFreeLane).not.toContain('Save Settings');
  });

  test('handleSave no longer writes tools_mode', () => {
    const save = source.slice(source.indexOf('const handleSave'), source.indexOf('const applySettings'));
    expect(save).not.toContain('tools_mode');
  });

  test('tools mode autosaves on change and refreshes from the response', () => {
    expect(source).toContain('saveSettings({ tools_mode: next as any })');
    expect(source).toContain('applySettings(updated)');
  });

  test('free lane card holds tools mode and the harness toggle', () => {
    const card = source.slice(
      source.indexOf('Free lane'),
      source.indexOf('>General<') === -1 ? source.length : source.indexOf('>General<'),
    );
    expect(card).toContain('Global tools mode');
    expect(card).toContain('Free-lane harness prompt');
  });

  test('expose toggles confirm before turning off on a remote surface', () => {
    expect(source).toContain('saveExpose');
    expect(source).toContain('setExposeConfirm(key)');
    expect(source).toContain('Turn the dashboard off on this surface?');
    expect(source).toContain('lock you out');
  });

  test('ui.expose is labelled as the master remote-surface switch', () => {
    expect(source).toContain('Allow dashboard on remote surfaces');
    expect(source).toContain('Turning on a surface below also enables this');
  });
});
