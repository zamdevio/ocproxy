import { qrMatrix } from '@ocproxy/core';

/**
 * Renders a URL as a scannable terminal QR code, matching opencode's
 * `renderUnicodeCompact`: half-block glyphs (█▀▄), one character per module,
 * two module rows per text line, compact quiet zone (border 2). Dark modules
 * draw as blocks; light modules show the background.
 *
 * Colours are explicit (black on white) so it scans on any terminal theme;
 * without colour support it degrades to plain block characters.
 */

const QUIET_ZONE = 2;

const RESET = '\x1b[0m';
const BLACK_FG = '\x1b[30m';
const WHITE_BG = '\x1b[107m';

function colorEnabled(forced?: boolean): boolean {
  if (forced !== undefined) return forced;
  return Boolean(process.stdout.isTTY) && !process.env.NO_COLOR && process.env.TERM !== 'dumb';
}

export function renderQrTerminal(text: string, options: { color?: boolean } = {}): string {
  const matrix = qrMatrix(text);
  const size = matrix.length;
  const color = colorEnabled(options.color);
  const isDark = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < size && y < size && matrix[y]?.[x] === true;

  const dim = size + QUIET_ZONE * 2;
  const lines: string[] = [];
  for (let row = 0; row < Math.ceil(dim / 2); row++) {
    let line = color ? WHITE_BG + BLACK_FG : '';
    for (let x = 0; x < dim; x++) {
      const top = isDark(x - QUIET_ZONE, row * 2 - QUIET_ZONE);
      const bottom =
        row * 2 + 1 - QUIET_ZONE < size + QUIET_ZONE ? isDark(x - QUIET_ZONE, row * 2 + 1 - QUIET_ZONE) : false;
      line += top ? (bottom ? '█' : '▀') : bottom ? '▄' : ' ';
    }
    if (color) line += RESET;
    lines.push(line);
  }
  return lines.join('\n');
}
