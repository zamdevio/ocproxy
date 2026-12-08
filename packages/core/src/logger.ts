export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVELS: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };

export function createLogger(level: LogLevel = 'info') {
  const threshold = LEVELS[level] ?? 1;
  const emit = (lvl: LogLevel, ...args: unknown[]) => {
    if ((LEVELS[lvl] ?? 1) < threshold) return;
    const ts = new Date().toISOString();
    // eslint-disable-next-line no-console
    console.log(`[${ts}] [${lvl.toUpperCase()}]`, ...args);
  };
  return {
    debug: (...a: unknown[]) => emit('debug', ...a),
    info: (...a: unknown[]) => emit('info', ...a),
    warn: (...a: unknown[]) => emit('warn', ...a),
    error: (...a: unknown[]) => emit('error', ...a),
  };
}
