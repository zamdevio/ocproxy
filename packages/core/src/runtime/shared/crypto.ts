import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { RuntimeCryptoPort } from '../contracts';

/**
 * Hex alphabet only — no `-`/`_` — so terminal double-click selects the whole
 * token body. Prefixes like `ocp_` / pairing stay outside this helper.
 */
export const sharedCryptoRuntime: RuntimeCryptoPort = {
  sha256: (input) => createHash('sha256').update(input).digest('hex'),
  randomToken: (bytes = 32) => randomBytes(bytes).toString('hex'),
  timingSafeEqual: (a, b) => {
    const left = Buffer.from(a);
    const right = Buffer.from(b);
    if (left.length !== right.length) return false;
    return timingSafeEqual(left, right);
  },
};
