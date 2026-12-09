import type { RuntimeAdapters } from './runtime/contracts';

/**
 * Log rotation and retention for the JSONL/text logs this tool writes.
 * Size-based rotation keeps `file`, `file.1` … `file.<keep>`; per-day files
 * (usage) are pruned by name, so no mtime is needed on any platform.
 */

export interface RotationOptions {
  /** Rotate once the file reaches this size. */
  maxBytes?: number;
  /** How many rotated copies to keep (file.1 … file.<keep>). */
  keep?: number;
}

export const DEFAULT_ROTATION: Required<RotationOptions> = {
  maxBytes: 5 * 1024 * 1024,
  keep: 3,
};

/** Rotate `file` if it is at or over the size limit. Returns whether it moved. */
export function rotateIfNeeded(runtime: RuntimeAdapters, file: string, options: RotationOptions = {}): boolean {
  const { maxBytes, keep } = { ...DEFAULT_ROTATION, ...options };
  try {
    if (runtime.fs.statKind(file) !== 'file') return false;
    if (runtime.fs.fileSize(file) < maxBytes) return false;
    const oldest = `${file}.${keep}`;
    if (runtime.fs.statKind(oldest) === 'file') runtime.fs.deleteFile(oldest);
    for (let i = keep - 1; i >= 1; i--) {
      const from = `${file}.${i}`;
      if (runtime.fs.statKind(from) === 'file') runtime.fs.rename(from, `${file}.${i + 1}`);
    }
    runtime.fs.rename(file, `${file}.1`);
    return true;
  } catch {
    return false;
  }
}

/**
 * Keep only the newest `keep` entries of per-day files named `YYYY-MM-DD.<ext>`
 * in `dir`; anything older is deleted. Returns the names removed.
 */
export function pruneDayFiles(runtime: RuntimeAdapters, dir: string, ext: string, keep: number): string[] {
  try {
    if (runtime.fs.statKind(dir) !== 'directory') return [];
    const days = runtime.fs
      .listDir(dir)
      .filter((entry) => entry.kind === 'file' && entry.name.endsWith(`.${ext}`))
      .filter((entry) => /^\d{4}-\d{2}-\d{2}$/.test(entry.name.slice(0, 10)))
      .map((entry) => entry.name.slice(0, 10))
      .sort();
    const stale = days.slice(0, Math.max(0, days.length - keep));
    for (const day of stale) runtime.fs.deleteFile(runtime.path.join(dir, `${day}.${ext}`));
    return stale;
  } catch {
    return [];
  }
}

export const USAGE_RETENTION_DAYS = 14;
export const AUDIT_RETENTION = { maxBytes: 5 * 1024 * 1024, keep: 3 } satisfies RotationOptions;
