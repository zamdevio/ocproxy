import { clearService, isRunning, readService } from '../service/services';
import type { CliContext } from '../types';
import { ensureTunnel, proxyPortOf, tunnelConfig } from './control';

/**
 * Crash-only cloudflared supervision inside the running service.
 *
 * Only a cloudflared this supervisor has seen alive is restarted, so a
 * record left over from before the service started (reboot, crash while the
 * service was down) never brings exposure back. A record whose process is
 * gone means cloudflared died on its own: every deliberate stop clears the
 * record. The same dead pid must be seen on two ticks before a restart so a
 * concurrent `tunnel start` / `pair` (stop, then rewrite) is never raced.
 */

export type SupervisorTick = 'idle' | 'suspect' | 'restarted' | 'failed' | 'capped' | 'skipped';

export interface SupervisorOptions {
  /** Restarts allowed per window before the supervisor gives up on this tunnel. */
  maxRestarts?: number;
  windowMs?: number;
  log?: (line: string) => void;
  quickRetryMs?: number[];
}

export function createTunnelSupervisor(
  ctx: CliContext,
  options: SupervisorOptions = {},
): { tick: () => Promise<SupervisorTick> } {
  const maxRestarts = options.maxRestarts ?? 3;
  const windowMs = options.windowMs ?? 10 * 60_000;
  const log = options.log ?? ((line: string) => process.stdout.write(`[ocproxy] tunnel supervisor: ${line}\n`));
  const quiet: CliContext = { ...ctx, opts: { ...ctx.opts, quiet: true } };
  const restarts: number[] = [];
  const seenAlive = new Set<number>();
  let suspect: number | null = null;
  let busy = false;

  const tick = async (): Promise<SupervisorTick> => {
    if (busy) return 'idle';
    const record = readService(ctx, 'cloudflared');
    if (!record) {
      suspect = null;
      return 'idle';
    }
    if (ctx.runtime.process.isAlive(record.pid)) {
      seenAlive.add(record.pid);
      suspect = null;
      return 'idle';
    }
    if (!seenAlive.has(record.pid)) return 'idle';
    if (suspect !== record.pid) {
      suspect = record.pid;
      return 'suspect';
    }
    suspect = null;
    seenAlive.delete(record.pid);
    const mode = record.mode ?? 'quick';
    const now = ctx.runtime.system.now();
    while (restarts.length && now - (restarts[0] as number) > windowMs) restarts.shift();
    if (restarts.length >= maxRestarts) {
      clearService(ctx, 'cloudflared');
      log(`cloudflared exited ${maxRestarts} times in ${Math.round(windowMs / 60_000)} min; not restarting`);
      return 'capped';
    }
    if (mode === 'named' && !tunnelConfig(ctx).tunnel) {
      clearService(ctx, 'cloudflared');
      log('cloudflared exited and no named tunnel is configured anymore; not restarting');
      return 'skipped';
    }
    busy = true;
    restarts.push(now);
    try {
      const started = await ensureTunnel(quiet, {
        port: proxyPortOf(ctx),
        forceQuick: mode === 'quick',
        quickRetryMs: options.quickRetryMs,
      });
      log(
        `cloudflared exited (pid ${record.pid}); restarted the ${mode} tunnel${started.url ? ` at ${started.url}` : ''}`,
      );
      return 'restarted';
    } catch (err) {
      // A slow quick tunnel can still be running without a URL yet; keep its record.
      if (!isRunning(ctx, readService(ctx, 'cloudflared'))) clearService(ctx, 'cloudflared');
      log(`cloudflared exited (pid ${record.pid}); restart failed: ${(err as Error).message}`);
      return 'failed';
    } finally {
      busy = false;
    }
  };

  return { tick };
}

/**
 * Only the managed service supervises; a stray foreground `__serve` leaves the
 * tunnel alone. Ownership is checked per tick because the parent writes the
 * proxy record after this process has already started.
 */
export function startTunnelSupervisor(ctx: CliContext, intervalMs = 5_000): () => void {
  let supervisor: ReturnType<typeof createTunnelSupervisor> | null = null;
  const timer = setInterval(() => {
    if (readService(ctx, 'proxy')?.pid !== ctx.runtime.system.pid) return;
    supervisor ??= createTunnelSupervisor(ctx);
    void supervisor.tick();
  }, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}
