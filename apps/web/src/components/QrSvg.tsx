import { type ReactNode, memo } from 'react';
import { qrMatrix } from '../../../../packages/core/src/qr';

/** Compact SVG QR from the shared core encoder (no extra deps). Memoized so
 *  Pairing's surface chooser can keep every surface's QR mounted and reuse it. */
export const QrSvg = memo(function QrSvg({
  text,
  size = 180,
  title,
}: {
  text: string;
  size?: number;
  title?: string;
}) {
  let matrix: boolean[][];
  try {
    matrix = qrMatrix(text);
  } catch {
    return <p className="text-xs text-[var(--danger)]">QR payload too long to encode.</p>;
  }
  const n = matrix.length;
  const cells: ReactNode[] = [];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (matrix[y]?.[x]) {
        cells.push(<rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} />);
      }
    }
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${n} ${n}`}
      role="img"
      aria-label={title ?? 'QR code'}
      className="rounded border border-[var(--rule)] bg-white p-2"
    >
      <title>{title ?? 'QR code'}</title>
      <rect width={n} height={n} fill="#fff" />
      <g fill="#000">{cells}</g>
    </svg>
  );
});
