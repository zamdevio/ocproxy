import { qrMatrix } from '@ocproxy/core';

/**
 * Renders a URL as a scannable terminal QR code.
 *
 * One text line per module row, two characters per module for the terminal's
 * ~1:2 cell aspect, full block characters only. Half-block rendering leaves
 * hairline seams between rows on terminals with non-zero line spacing, which
 * phone cameras refuse to scan; full blocks do not.
 *
 * Colours are explicit (black on white) so it scans on any terminal theme;
 * without colour support it degrades to plain block characters.
 */

const QUIET_ZONE = 4;

const RESET = '\x1b[0m';
const BLACK_FG = '\x1b[30m';
const WHITE_BG = '\x1b[107m';
const BLACK_BG = '\x1b[40m';

function colorEnabled(forced?: boolean): boolean {
  if (forced !== undefined) return forced;
  return Boolean(process.stdout.isTTY) && !process.env.NO_COLOR && process.env.TERM !== 'dumb';
}

export function renderQrTerminal(text: string, options: { color?: boolean } = {}): string {
  const matrix = qrMatrix(text);
  const size = matrix.length;
  const color = colorEnabled(options.color);
  const at = (x: number, y: number): boolean => {
    if (x < 0 || x >= size || y < 0 || y >= size) return false; // quiet zone
    return matrix[y]?.[x] === true;
  };

  const width = size + QUIET_ZONE * 2;
  const lines: string[] = [];
  for (let y = -QUIET_ZONE; y < size + QUIET_ZONE; y++) {
    let line = color ? BLACK_FG : '';
    for (let x = -QUIET_ZONE; x < size + QUIET_ZONE; x++) {
      if (color) {
        line += at(x, y) ? `${BLACK_BG}  ` : `${WHITE_BG}  `;
      } else {
        line += at(x, y) ? '██' : '  ';
      }
    }
    if (color) line += RESET;
    lines.push(line);
  }
  return lines.join('\n');
}
