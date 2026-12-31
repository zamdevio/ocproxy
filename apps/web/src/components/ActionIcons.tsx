/**
 * Compact inline action icons for tables and headers.
 * Every button using these must also carry a title + aria-label so the icon
 * never stands alone without an accessible name (see console-compact rules).
 */

interface IconProps {
  className?: string;
}

const base = (className?: string) => className ?? 'w-3.5 h-3.5';

export function IconEdit({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={base(className)}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.75}
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 4.5l3 3L8 19H5v-3L16.5 4.5z" />
    </svg>
  );
}

export function IconTest({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={base(className)}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.75}
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 12l5 5L20 6" />
    </svg>
  );
}

export function IconRotate({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={base(className)}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.75}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M4 4v6h6M20 20v-6h-6M5.5 15a8 8 0 0013-2.5M18.5 9a8 8 0 00-13 2.5"
      />
    </svg>
  );
}

export function IconDelete({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={base(className)}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.75}
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
    </svg>
  );
}

export function IconProbe({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={base(className)}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.75}
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 12h4l3-7 4 14 3-7h4" />
    </svg>
  );
}

export function IconWake({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={base(className)}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.75}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M18 6l-2.5 2.5M8.5 15.5L6 18"
      />
    </svg>
  );
}

export function IconPower({ className, on = true }: IconProps & { on?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      className={base(className)}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.75}
    >
      {on ? (
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v9M7 6.5a8 8 0 1010 0" />
      ) : (
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v9M7 6.5a8 8 0 1010 0M5 5l14 14" />
      )}
    </svg>
  );
}

export function IconCopy({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={base(className)}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.75}
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 9h10v10H9V9zM5 15V5h10" />
    </svg>
  );
}

export function IconMint({ className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={base(className)}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.75}
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14M5 12h14" />
    </svg>
  );
}

/** Square icon-only button chrome shared by row + header actions. */
export const ICON_BTN = 'btn-secondary p-1.5 inline-flex items-center justify-center min-w-7 min-h-7';
export const ICON_BTN_GHOST = 'btn-ghost p-1.5 inline-flex items-center justify-center min-w-7 min-h-7';
export const ICON_BTN_DANGER = 'btn-danger p-1.5 inline-flex items-center justify-center min-w-7 min-h-7';
