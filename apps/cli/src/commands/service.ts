import { fail, ok, print } from '../output';
import type { CliContext } from '../types';

function unitPath(ctx: CliContext): string {
  return ctx.runtime.path.join(ctx.runtime.system.homedir(), '.config', 'systemd', 'user', 'ocproxy.service');
}

function unitContent(ctx: CliContext): string {
  const entry = ctx.runtime.system.argv[1] ?? 'ocproxy';
  return `[Unit]
Description=ocproxy local proxy
After=network-online.target

[Service]
Type=simple
ExecStart=${ctx.runtime.system.execPath} ${entry} __serve --config ${ctx.configFile}
Restart=on-failure
RestartSec=2
WorkingDirectory=${ctx.runtime.system.cwd()}

[Install]
WantedBy=default.target
`;
}

export async function serviceCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'status';
  if (ctx.runtime.system.platform !== 'linux') {
    fail('the systemd service is Linux-only; use `ocproxy start` on this platform', ctx.opts);
  }
  const run = ctx.runtime.process;

  if (sub === 'install') {
    const file = unitPath(ctx);
    ctx.runtime.fs.mkdirp(ctx.runtime.path.dirname(file));
    ctx.runtime.fs.writeText(file, unitContent(ctx));
    ctx.runtime.fs.chmod(file, 0o644);
    await run.run('systemctl', ['--user', 'daemon-reload']);
    const result = await run.run('systemctl', ['--user', 'enable', '--now', 'ocproxy.service']);
    if (result.exitCode !== 0) fail(result.stderr.trim() || 'systemctl enable failed', ctx.opts);
    ok(`installed ${file}`, ctx.opts);
    return;
  }

  if (sub === 'uninstall') {
    await run.run('systemctl', ['--user', 'disable', '--now', 'ocproxy.service']);
    const file = unitPath(ctx);
    if (ctx.runtime.fs.statKind(file) === 'file') ctx.runtime.fs.deleteFile(file);
    await run.run('systemctl', ['--user', 'daemon-reload']);
    ok('service removed', ctx.opts);
    return;
  }

  if (sub === 'status') {
    const result = await run.run('systemctl', ['--user', 'status', 'ocproxy.service', '--no-pager']);
    print(result.stdout.trim() || result.stderr.trim(), ctx.opts);
    return;
  }

  fail(`service ${sub}: unknown subcommand`, ctx.opts);
}
