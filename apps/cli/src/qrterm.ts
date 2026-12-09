import { qrMatrix } from '@ocproxy/core';

/**
 * Renders a URL as a scannable terminal QR code using half-block characters:
 * one character holds two module rows, which keeps the symbol roughly square.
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

  const lines: string[] = [];
  for (let y = -QUIET_ZONE; y < size + QUIET_ZONE; y += 2) {
    let line = color ? BLACK_FG : '';
    for (let x = -QUIET_ZONE; x < size + QUIET_ZONE; x++) {
      const top = at(x, y);
      const bottom = at(x, y + 1);
      if (color) {
        // Foreground paints the upper half (▀) or the whole block (█); the
        // background paints the lower half. Background follows the bottom
        // module, foreground is always black.
        const bg = bottom ? BLACK_BG : WHITE_BG;
        const glyph = top && bottom ? '█' : top ? '▀' : bottom ? '▄' : ' ';
        line += `${bg}${glyph}`;
      } else {
        line += top && bottom ? '██' : top ? '▀▀' : bottom ? '▄▄' : '  ';
      }
    }
    if (color) line += RESET;
    lines.push(line);
  }
  return lines.join('\n');
}
