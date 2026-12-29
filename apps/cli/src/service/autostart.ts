import path from 'node:path';
import type { CliContext } from '../types';

function launch(): { exec: string; args: string[] } {
  const script = process.argv[1] ?? '';
  const base = path.basename(script).toLowerCase();
  if (script.endsWith('.js') || script.endsWith('.ts') || base === 'cli.js') {
    return { exec: process.execPath, args: [script, 'service', 'start'] };
  }
  return { exec: process.execPath, args: ['service', 'start'] };
}

function quote(value: string): string {
  return `"${value.replace(/"/g, '\\"')}"`;
}

export function autostartPath(ctx: CliContext): string {
  const home = ctx.runtime.system.homedir();
  const platform = ctx.runtime.system.platform;
  if (platform === 'win32') {
    const appData = ctx.runtime.system.env('APPDATA') ?? path.join(home, 'AppData', 'Roaming');
    return path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'ocproxy.cmd');
  }
  if (platform === 'darwin') {
    return path.join(home, 'Library', 'LaunchAgents', 'com.zamdevio.ocproxy.plist');
  }
  const configHome = ctx.runtime.system.env('XDG_CONFIG_HOME') ?? path.join(home, '.config');
  return path.join(configHome, 'systemd', 'user', 'ocproxy.service');
}

function desktopPath(ctx: CliContext): string {
  const home = ctx.runtime.system.homedir();
  const configHome = ctx.runtime.system.env('XDG_CONFIG_HOME') ?? path.join(home, '.config');
  return path.join(configHome, 'autostart', 'ocproxy.desktop');
}

export function autostartEnabled(ctx: CliContext): boolean {
  return ctx.runtime.fs.exists(autostartPath(ctx)) || ctx.runtime.fs.exists(desktopPath(ctx));
}

export async function enableAutostart(ctx: CliContext): Promise<string> {
  const { exec, args } = launch();
  const platform = ctx.runtime.system.platform;
  const target = autostartPath(ctx);
  ctx.runtime.fs.mkdirp(path.dirname(target));

  if (platform === 'win32') {
    const line = `@echo off\r\n${quote(exec)} ${args.map(quote).join(' ')}\r\n`;
    ctx.runtime.fs.writeText(target, line);
    return target;
  }

  if (platform === 'darwin') {
    const items = [exec, ...args].map((item) => `    <string>${item}</string>`).join('\n');
    ctx.runtime.fs.writeText(
      target,
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.zamdevio.ocproxy</string>
  <key>ProgramArguments</key>
  <array>
${items}
  </array>
  <key>RunAtLoad</key>
  <true/>
</dict>
</plist>
`,
    );
    await ctx.runtime.process.run('launchctl', ['unload', target]);
    await ctx.runtime.process.run('launchctl', ['load', target]);
    return target;
  }

  const command = [exec, ...args].map((part) => (part.includes(' ') ? quote(part) : part)).join(' ');
  ctx.runtime.fs.writeText(
    target,
    `[Unit]
Description=ocproxy
After=network.target

[Service]
Type=oneshot
ExecStart=${command}
RemainAfterExit=yes

[Install]
WantedBy=default.target
`,
  );
  const enabled = await ctx.runtime.process.run('systemctl', ['--user', 'enable', '--now', 'ocproxy.service']);
  if (enabled.exitCode === 0) return target;

  const desktop = desktopPath(ctx);
  ctx.runtime.fs.mkdirp(path.dirname(desktop));
  ctx.runtime.fs.writeText(
    desktop,
    `[Desktop Entry]
Type=Application
Name=ocproxy
Exec=${command}
X-GNOME-Autostart-enabled=true
`,
  );
  return desktop;
}

export async function disableAutostart(ctx: CliContext): Promise<void> {
  const target = autostartPath(ctx);
  if (ctx.runtime.system.platform === 'linux') {
    await ctx.runtime.process.run('systemctl', ['--user', 'disable', '--now', 'ocproxy.service']);
  }
  if (ctx.runtime.system.platform === 'darwin' && ctx.runtime.fs.exists(target)) {
    await ctx.runtime.process.run('launchctl', ['unload', target]);
  }
  if (ctx.runtime.fs.exists(target)) ctx.runtime.fs.deleteFile(target);
  const desktop = desktopPath(ctx);
  if (ctx.runtime.fs.exists(desktop)) ctx.runtime.fs.deleteFile(desktop);
}

export async function refreshAutostart(ctx: CliContext): Promise<void> {
  if (!autostartEnabled(ctx)) return;
  await enableAutostart(ctx);
}

export function bootHint(platform: string = process.platform): string {
  if (platform === 'win32') return 'service enable writes a Startup shortcut';
  if (platform === 'darwin') return 'service enable writes a LaunchAgent';
  return 'service enable writes a systemd user unit, or an autostart entry when systemd user session is unavailable';
}
