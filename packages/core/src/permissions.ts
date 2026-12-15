import fs from 'node:fs';

/** Refuse a config or secrets file that other users can read. Windows ACLs are not POSIX modes. */
export function assertPrivateFile(filePath: string, platform: string = process.platform): void {
  if (platform === 'win32') return;
  let mode: number;
  try {
    mode = fs.statSync(filePath).mode & 0o777;
  } catch {
    return;
  }
  if ((mode & 0o077) === 0) return;
  throw new Error(
    `${filePath} is readable by other users (mode ${mode.toString(8).padStart(3, '0')}); run chmod 600 ${filePath}`,
  );
}
