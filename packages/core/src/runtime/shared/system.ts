import os from 'node:os';
import type { RuntimeSystemPort } from '../contracts';

export const sharedSystemRuntime: RuntimeSystemPort = {
  execPath: process.execPath,
  cwd: () => process.cwd(),
  now: () => Date.now(),
  homedir: () => os.homedir(),
  env: (key) => process.env[key],
  platform: process.platform,
  argv: process.argv,
  exit: (code = 0) => process.exit(code),
  pid: process.pid,
};
