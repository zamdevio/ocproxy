import { ControlError, controlOrFail } from '../control';
import { type SettingsPatch, getSettings, updateSettings } from '../control/settings';
import { fail, show } from '../output';
import type { CliContext } from '../types';

function boolFlag(value: unknown, name: string): boolean | undefined {
  if (value === undefined) return undefined;
  if (value === true || value === 'true') return true;
  if (value === false || value === 'false') return false;
  throw new ControlError(`${name} must be true or false`);
}

function numberFlag(value: unknown, name: string): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new ControlError(`${name} must be a number`);
  return parsed;
}

function rows(view: ReturnType<typeof getSettings>): Array<[string, string]> {
  return [
    ['port', String(view.port)],
    ['host', view.host],
    ['metrics', view.metrics ? 'yes' : 'no'],
    ['expose', view.expose ? 'yes' : 'no'],
    ['expose_tailscale', view.expose_tailscale ? 'yes' : 'no'],
    ['expose_cloudflared', view.expose_cloudflared ? 'yes' : 'no'],
    ['session_ttl_ms', view.session_ttl_ms == null ? 'default' : String(view.session_ttl_ms)],
    ['session_ttl_remote_ms', view.session_ttl_remote_ms == null ? 'default' : String(view.session_ttl_remote_ms)],
    ['session_max_age_ms', view.session_max_age_ms == null ? 'default' : String(view.session_max_age_ms)],
    ['session_max', view.session_max == null ? 'default' : String(view.session_max)],
    ['revoke_on_unexpose', view.revoke_on_unexpose ? 'yes' : 'no'],
    ['tools_mode', view.tools_mode ?? 'merge'],
    ['catalog_url', view.catalog_url ?? 'none'],
    ['timezone', view.timezone ?? 'local'],
  ];
}

/** `ocproxy settings show|set` over the same control module as `/api/settings`. */
export async function settingsCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'show';
  if (sub === 'show') {
    const current = getSettings(ctx);
    show('settings', rows(current), ctx.opts, current);
    return;
  }
  if (sub === 'set') {
    const patch: SettingsPatch = {};
    const port = numberFlag(ctx.flags.port, '--port');
    if (port !== undefined) patch.port = port;
    if (typeof ctx.flags.host === 'string') patch.host = ctx.flags.host;
    const metrics = boolFlag(ctx.flags.metrics, '--metrics');
    if (metrics !== undefined) patch.metrics = metrics;
    const expose = boolFlag(ctx.flags.expose, '--expose');
    if (expose !== undefined) patch.expose = expose;
    const exposeTailscale = boolFlag(ctx.flags['expose-tailscale'], '--expose-tailscale');
    if (exposeTailscale !== undefined) patch.expose_tailscale = exposeTailscale;
    const exposeCloudflared = boolFlag(ctx.flags['expose-cloudflared'], '--expose-cloudflared');
    if (exposeCloudflared !== undefined) patch.expose_cloudflared = exposeCloudflared;
    const ttl = ctx.flags['session-ttl-ms'];
    if (ttl !== undefined)
      patch.session_ttl_ms = ttl === 'none' || ttl === 'null' ? null : numberFlag(ttl, '--session-ttl-ms');
    const remoteTtl = ctx.flags['session-ttl-remote-ms'];
    if (remoteTtl !== undefined) {
      patch.session_ttl_remote_ms =
        remoteTtl === 'none' || remoteTtl === 'null' ? null : numberFlag(remoteTtl, '--session-ttl-remote-ms');
    }
    const maxAge = ctx.flags['session-max-age-ms'];
    if (maxAge !== undefined) {
      patch.session_max_age_ms =
        maxAge === 'none' || maxAge === 'null' ? null : numberFlag(maxAge, '--session-max-age-ms');
    }
    const sessionMax = ctx.flags['session-max'];
    if (sessionMax !== undefined) {
      patch.session_max =
        sessionMax === 'none' || sessionMax === 'null' ? null : numberFlag(sessionMax, '--session-max');
    }
    const revoke = boolFlag(ctx.flags['revoke-on-unexpose'], '--revoke-on-unexpose');
    if (revoke !== undefined) patch.revoke_on_unexpose = revoke;
    if (typeof ctx.flags['tools-mode'] === 'string') {
      patch.tools_mode = ctx.flags['tools-mode'] as SettingsPatch['tools_mode'];
    }
    if (ctx.flags['catalog-url'] !== undefined) {
      patch.catalog_url = ctx.flags['catalog-url'] === 'none' ? null : String(ctx.flags['catalog-url']);
    }
    if (ctx.flags.timezone !== undefined) {
      patch.timezone =
        ctx.flags.timezone === 'local' || ctx.flags.timezone === 'none' ? null : String(ctx.flags.timezone);
    }
    if (Object.keys(patch).length === 0) throw new ControlError('settings set needs at least one flag');
    const current = await controlOrFail(ctx, () => updateSettings(ctx, patch));
    show('settings set', rows(current), ctx.opts, current);
    return;
  }
  fail(`settings ${sub}: unknown subcommand (show, set)`, ctx.opts);
}
