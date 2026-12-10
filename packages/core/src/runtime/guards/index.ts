import type { RuntimeAdapters } from '../contracts';

export function assertRuntimeAdapters(value: Partial<RuntimeAdapters> | undefined): asserts value is RuntimeAdapters {
  if (!value || (value.kind !== 'bun' && value.kind !== 'node')) {
    throw new Error('Runtime adapters kind must be one of bun/node');
  }
  const { fs, path, system, network, crypto: cryptoPort, process: proc, server } = value;
  if (!fs?.exists || !fs.readText || !fs.writeText || !fs.mkdirp) {
    throw new Error('Runtime fs port is incomplete');
  }
  if (!path?.join || !path.resolve || !path.isAbsolute) {
    throw new Error('Runtime path port is incomplete');
  }
  if (!system?.cwd || !system.env || !system.exit) {
    throw new Error('Runtime system port is incomplete');
  }
  if (!network?.fetch) throw new Error('Runtime network port is missing fetch');
  if (!cryptoPort?.sha256 || !cryptoPort.randomToken || !cryptoPort.timingSafeEqual) {
    throw new Error('Runtime crypto port is incomplete');
  }
  if (!proc?.run || !proc.runInherit) throw new Error('Runtime process port is missing run/runInherit');
  if (!server?.serve) throw new Error('Runtime server port is missing serve');
}
