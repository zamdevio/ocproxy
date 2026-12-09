/**
 * Minimal QR Code encoder (byte mode, versions 1..40, all four ECC levels).
 * Pure computation with no host access, so it stays portable across runtimes.
 * Returns the module matrix; callers render it (terminal, canvas, SVG).
 *
 * Follows ISO/IEC 18004: mode segment, Reed-Solomon ECC with interleaving,
 * function patterns, format/version info, all eight masks with penalty scoring.
 */

export type QrEcc = 'L' | 'M' | 'Q' | 'H';

const ECC_FORMAT_BITS: Record<QrEcc, number> = { L: 1, M: 0, Q: 3, H: 2 };

/** Index [ecc][version]; index 0 is unused. ECC codewords per block. */
const ECC_CODEWORDS_PER_BLOCK: Record<QrEcc, number[]> = {
  L: [
    -1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30,
    30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
  ],
  M: [
    -1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28,
    28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28,
  ],
  Q: [
    -1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30,
    30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
  ],
  H: [
    -1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30,
    30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
  ],
};

/** Index [ecc][version]; index 0 is unused. Error-correction blocks per symbol. */
const ECC_NUM_BLOCKS: Record<QrEcc, number[]> = {
  L: [
    -1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19,
    19, 20, 21, 22, 24, 25,
  ],
  M: [
    -1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31,
    33, 35, 37, 38, 40, 43, 45, 47, 49,
  ],
  Q: [
    -1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43,
    45, 48, 51, 53, 56, 59, 62, 65, 68,
  ],
  H: [
    -1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48,
    51, 54, 57, 60, 63, 66, 70, 74, 77, 81,
  ],
};

const MASK_COUNT = 8;

function numRawDataModules(ver: number): number {
  let result = (16 * ver + 128) * ver + 64;
  if (ver >= 2) {
    const numAlign = Math.floor(ver / 7) + 2;
    result -= (25 * numAlign - 10) * numAlign - 55;
    if (ver >= 7) result -= 36;
  }
  return result;
}

function numDataCodewords(ver: number, ecl: QrEcc): number {
  const eccPerBlock = ECC_CODEWORDS_PER_BLOCK[ecl]?.[ver] ?? 0;
  const blocks = ECC_NUM_BLOCKS[ecl]?.[ver] ?? 0;
  return Math.floor(numRawDataModules(ver) / 8) - eccPerBlock * blocks;
}

function alignmentPatternPositions(ver: number): number[] {
  if (ver === 1) return [];
  const numAlign = Math.floor(ver / 7) + 2;
  const step = ver === 32 ? 26 : Math.ceil((ver * 4 + 4) / (numAlign * 2 - 2)) * 2;
  const result = [6];
  for (let pos = ver * 4 + 10; result.length < numAlign; pos -= step) result.splice(1, 0, pos);
  return result;
}

/* ---- Reed-Solomon over GF(2^8), modulus polynomial 0x11D ---- */

function rsComputeDivisor(degree: number): number[] {
  const result: number[] = new Array<number>(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      result[j] = rsMultiply(result[j] ?? 0, root);
      if (j + 1 < degree) result[j] = (result[j] ?? 0) ^ (result[j + 1] ?? 0);
    }
    root = rsMultiply(root, 0x02);
  }
  return result;
}

function rsRemainder(data: number[], divisor: number[]): number[] {
  const result: number[] = divisor.map(() => 0);
  for (const b of data) {
    const factor = b ^ (result.shift() ?? 0);
    result.push(0);
    for (let i = 0; i < divisor.length; i++) result[i] = (result[i] ?? 0) ^ rsMultiply(divisor[i] ?? 0, factor);
  }
  return result;
}

function rsMultiply(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xff;
}

/* ---- Segments and codewords ---- */

function byteModeBits(text: string, ver: number): number[] {
  const bytes = new TextEncoder().encode(text);
  const countBits = ver < 10 ? 8 : 16;
  const bits: number[] = [];
  const push = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  push(0b0100, 4); // byte mode indicator
  push(bytes.length, countBits);
  for (const b of bytes) push(b, 8);
  return bits;
}

function dataCodewords(text: string, ver: number, ecl: QrEcc): number[] {
  const bits = byteModeBits(text, ver);
  const capacity = numDataCodewords(ver, ecl) * 8;
  // Terminator of up to four zero bits, then pad to a byte boundary.
  const terminator = Math.min(4, capacity - bits.length);
  for (let i = 0; i < terminator; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const bytes: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | (bits[i + j] as number);
    bytes.push(b);
  }
  // Pad codewords alternate 0xEC / 0x11.
  for (let pad = 0xec; bytes.length * 8 < capacity; pad ^= 0xec ^ 0x11) bytes.push(pad);
  return bytes;
}

function allCodewords(text: string, ver: number, ecl: QrEcc): number[] {
  const data = dataCodewords(text, ver, ecl);
  const numBlocks = ECC_NUM_BLOCKS[ecl]?.[ver] ?? 0;
  const blockEccLen = ECC_CODEWORDS_PER_BLOCK[ecl]?.[ver] ?? 0;
  const rawCodewords = Math.floor(numRawDataModules(ver) / 8);
  const numShortBlocks = numBlocks - (rawCodewords % numBlocks);
  const numShortBlockData = Math.floor(rawCodewords / numBlocks) - blockEccLen;

  const div = rsComputeDivisor(blockEccLen);
  const blocks: Array<{ dat: number[]; ecc: number[] }> = [];
  let k = 0;
  for (let i = 0; i < numBlocks; i++) {
    const datLen = numShortBlockData + (i < numShortBlocks ? 0 : 1);
    const dat = data.slice(k, k + datLen);
    k += datLen;
    blocks.push({ dat, ecc: rsRemainder(dat, div) });
  }

  // Interleave: data column-wise (short blocks first), the long blocks' extra
  // data codeword last, then ECC column-wise.
  const result: number[] = [];
  for (let j = 0; j < numShortBlockData; j++) for (const b of blocks) result.push(b.dat[j] ?? 0);
  for (let i = numShortBlocks; i < numBlocks; i++) result.push(blocks[i]?.dat[numShortBlockData] ?? 0);
  for (let j = 0; j < blockEccLen; j++) for (const b of blocks) result.push(b.ecc[j] ?? 0);
  return result;
}

/* ---- Matrix drawing ---- */

interface Grid {
  size: number;
  modules: Array<Array<boolean | null>>;
  isFunction: boolean[][];
}

function makeGrid(ver: number): Grid {
  const size = ver * 4 + 17;
  return {
    size,
    modules: Array.from({ length: size }, () => new Array<boolean | null>(size).fill(null)),
    isFunction: Array.from({ length: size }, () => new Array<boolean>(size).fill(false)),
  };
}

function setFunction(grid: Grid, x: number, y: number, dark: boolean): void {
  const row = grid.modules[y];
  if (row) row[x] = dark;
  const fnRow = grid.isFunction[y];
  if (fnRow) fnRow[x] = true;
}

function drawFinder(grid: Grid, cx: number, cy: number): void {
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx;
      const y = cy + dy;
      if (x >= 0 && x < grid.size && y >= 0 && y < grid.size) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        setFunction(grid, x, y, dist !== 2 && dist !== 4);
      }
    }
  }
}

function drawAlignment(grid: Grid, cx: number, cy: number): void {
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      setFunction(grid, cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }
}

function drawFormat(grid: Grid, ecl: QrEcc, mask: number): void {
  const data = (ECC_FORMAT_BITS[ecl] << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const bits = ((data << 10) | rem) ^ 0x5412;
  const bit = (i: number) => ((bits >>> i) & 1) !== 0;
  const s = grid.size;
  for (let i = 0; i <= 5; i++) setFunction(grid, 8, i, bit(i));
  setFunction(grid, 8, 7, bit(6));
  setFunction(grid, 8, 8, bit(7));
  setFunction(grid, 7, 8, bit(8));
  for (let i = 9; i < 15; i++) setFunction(grid, 14 - i, 8, bit(i));
  // Second copy: row 8 to the right gets bits 0..7, col 8 downward gets 8..14.
  for (let i = 0; i < 8; i++) setFunction(grid, s - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) setFunction(grid, 8, s - 15 + i, bit(i));
  setFunction(grid, 8, s - 8, true); // dark module
}

function drawVersion(grid: Grid, ver: number): void {
  let rem = ver;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  const bits = (ver << 12) | rem;
  const s = grid.size;
  for (let i = 0; i < 18; i++) {
    const dark = ((bits >>> i) & 1) !== 0;
    const a = s - 11 + (i % 3);
    const b = Math.floor(i / 3);
    setFunction(grid, a, b, dark);
    setFunction(grid, b, a, dark);
  }
}

function drawFunctionPatterns(grid: Grid, ver: number, ecl: QrEcc, mask: number): void {
  // Timing first, full length; the finder patterns are drawn on top and fix
  // the corners they cross.
  for (let i = 0; i < grid.size; i++) {
    setFunction(grid, i, 6, i % 2 === 0);
    setFunction(grid, 6, i, i % 2 === 0);
  }
  drawFinder(grid, 3, 3);
  drawFinder(grid, grid.size - 4, 3);
  drawFinder(grid, 3, grid.size - 4);
  // Alignment patterns are drawn everywhere except the three finder corners;
  // the ones at row or column 6 legitimately overwrite the timing pattern.
  const align = alignmentPatternPositions(ver);
  for (let i = 0; i < align.length; i++) {
    for (let j = 0; j < align.length; j++) {
      const corner = (i === 0 && j === 0) || (i === 0 && j === align.length - 1) || (i === align.length - 1 && j === 0);
      if (corner) continue;
      drawAlignment(grid, align[i] as number, align[j] as number);
    }
  }
  drawFormat(grid, ecl, mask);
  if (ver >= 7) drawVersion(grid, ver);
}

function drawCodewords(grid: Grid, data: number[]): void {
  let i = 0;
  for (let right = grid.size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < grid.size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? grid.size - 1 - vert : vert;
        if (!grid.isFunction[y]?.[x] && i < data.length * 8) {
          const row = grid.modules[y];
          if (row) row[x] = (((data[i >>> 3] as number) >>> (7 - (i & 7))) & 1) === 1;
          i++;
        }
      }
    }
  }
}

const MASK_FORMULAS: Array<(x: number, y: number) => boolean> = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

function applyMask(grid: Grid, mask: number): void {
  const formula = MASK_FORMULAS[mask] ?? (() => false);
  for (let y = 0; y < grid.size; y++) {
    for (let x = 0; x < grid.size; x++) {
      if (grid.isFunction[y]?.[x]) continue;
      // Invert only where the formula holds, so unplaced remainder modules
      // (null) stay light where the formula is false, like the spec requires.
      if (formula(x, y)) {
        const row = grid.modules[y];
        if (row) row[x] = !(row[x] as boolean);
      }
    }
  }
}

/* ---- Mask penalty (ISO/IEC 18004 appendix) ---- */

function penalty(grid: Grid): number {
  const size = grid.size;
  const at = (x: number, y: number): boolean => grid.modules[y]?.[x] === true;
  let result = 0;

  // N1: runs of five or more same-coloured modules, rows and columns.
  for (let y = 0; y < size; y++) {
    let run = 1;
    for (let x = 1; x < size; x++) {
      if (at(x, y) === at(x - 1, y)) {
        run++;
      } else {
        if (run >= 5) result += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) result += 3 + (run - 5);
  }
  for (let x = 0; x < size; x++) {
    let run = 1;
    for (let y = 1; y < size; y++) {
      if (at(x, y) === at(x, y - 1)) {
        run++;
      } else {
        if (run >= 5) result += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) result += 3 + (run - 5);
  }

  // N2: 2x2 blocks of the same colour.
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const c = at(x, y);
      if (c === at(x + 1, y) && c === at(x, y + 1) && c === at(x + 1, y + 1)) result += 3;
    }
  }

  // N3: finder-like 1:1:3:1:1 patterns with light on both sides.
  result += 40 * finderLikePatterns(grid, true);
  result += 40 * finderLikePatterns(grid, false);

  // N4: deviation of the dark proportion from 50 %.
  let dark = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (at(x, y)) dark++;
  const total = size * size;
  const k = Math.floor(Math.abs(dark * 20 - total * 10) / total);
  result += k * 10;

  return result;
}

/**
 * Count 1:1:3:1:1 runs along one axis. Runs are taken with a virtual light
 * border of `size` modules on both ends, so patterns touching the edge count.
 */
function finderLikePatterns(grid: Grid, horizontal: boolean): number {
  const size = grid.size;
  const get = (i: number, j: number): boolean =>
    horizontal ? grid.modules[j]?.[i] === true : grid.modules[i]?.[j] === true;
  let count = 0;

  for (let j = 0; j < size; j++) {
    const runs: number[] = [size]; // virtual leading light border
    let cur = false;
    let len = 0;
    for (let i = 0; i < size; i++) {
      const dark = get(i, j);
      if (i === 0 || dark !== cur) {
        runs.push(len);
        cur = dark;
        len = 1;
      } else {
        len++;
      }
    }
    runs.push(len);
    runs.push(size); // virtual trailing light border
    // runs[0] is light; odd indices are dark runs.
    for (let k = 3; k <= runs.length - 4; k += 2) {
      const three = runs[k] as number;
      if (three < 3 || three % 3 !== 0) continue;
      const n = three / 3;
      if (runs[k - 2] !== n || runs[k - 1] !== n || runs[k + 1] !== n || runs[k + 2] !== n) continue;
      if ((runs[k - 3] as number) >= n * 4 && (runs[k + 3] as number) >= n) count++;
    }
  }
  return count;
}

/* ---- Public API ---- */

/** Encode text as a QR matrix. `matrix[y][x]` is true when the module is dark. */
export function qrMatrix(text: string, ecc: QrEcc = 'M', opts: { mask?: number } = {}): boolean[][] {
  if (text.length === 0) throw new RangeError('qr: empty payload');
  const bytes = new TextEncoder().encode(text);
  let ver = 1;
  for (; ver <= 40; ver++) {
    const headerBits = 4 + (ver < 10 ? 8 : 16);
    if (numDataCodewords(ver, ecc) * 8 >= headerBits + bytes.length * 8) break;
  }
  if (ver > 40) throw new RangeError('qr: payload too long');

  const masks = opts.mask !== undefined ? [opts.mask] : Array.from({ length: MASK_COUNT }, (_, i) => i);
  let best: { matrix: boolean[][]; score: number } | null = null;
  for (const mask of masks) {
    const grid = makeGrid(ver);
    drawFunctionPatterns(grid, ver, ecc, mask);
    drawCodewords(grid, allCodewords(text, ver, ecc));
    applyMask(grid, mask);
    const score = penalty(grid);
    if (!best || score < best.score) {
      best = { matrix: grid.modules.map((row) => row.map((m) => m === true)), score };
    }
  }
  return (best as { matrix: boolean[][] }).matrix;
}
