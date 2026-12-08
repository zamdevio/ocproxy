import path from 'node:path';
import type { RuntimePathPort } from '../contracts';

export const sharedPathRuntime: RuntimePathPort = {
  join: (...parts) => path.join(...parts),
  resolve: (...parts) => path.resolve(...parts),
  isAbsolute: (value) => path.isAbsolute(value),
  dirname: (value) => path.dirname(value),
  basename: (value) => path.basename(value),
  extname: (value) => path.extname(value),
};
