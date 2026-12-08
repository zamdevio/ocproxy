import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { RuntimeCryptoPort } from '../contracts';

export const sharedCryptoRuntime: RuntimeCryptoPort = {
  sha256: (input) => createHash('sha256').update(input).digest('hex'),
  randomToken: (bytes = 32) => randomBytes(bytes).toString('base64url'),
  timingSafeEqual: (a, b) => {
    const left = Buffer.from(a);
    const right = Buffer.from(b);
    if (left.length !== right.length) return false;
    return timingSafeEqual(left, right);
  },
};
