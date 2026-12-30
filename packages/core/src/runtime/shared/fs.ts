import fs from 'node:fs';
import path from 'node:path';
import type { RuntimeFsPort } from '../contracts';

export const sharedFsRuntime: RuntimeFsPort = {
  exists: (filePath) => fs.existsSync(filePath),
  readText: (filePath) => fs.readFileSync(filePath, 'utf8'),
  writeText: (filePath, content) => fs.writeFileSync(filePath, content, 'utf8'),
  writeBinary: (filePath, data) => fs.writeFileSync(filePath, data),
  readBinary: (filePath) => new Uint8Array(fs.readFileSync(filePath)),
  statKind: (filePath) => {
    if (!fs.existsSync(filePath)) return 'missing';
    const st = fs.statSync(filePath);
    if (st.isFile()) return 'file';
    if (st.isDirectory()) return 'directory';
    return 'other';
  },
  fileSize: (filePath) => fs.statSync(filePath).size,
  fileMtimeMs: (filePath) => fs.statSync(filePath).mtimeMs,
  listDir: (dirPath) =>
    fs.readdirSync(dirPath, { withFileTypes: true }).map((entry) => {
      const full = path.join(dirPath, entry.name);
      if (entry.isFile()) return { name: entry.name, kind: 'file' as const };
      if (entry.isDirectory()) return { name: entry.name, kind: 'directory' as const };
      if (entry.isSymbolicLink()) {
        try {
          const st = fs.statSync(full);
          if (st.isDirectory()) return { name: entry.name, kind: 'directory' as const };
          if (st.isFile()) return { name: entry.name, kind: 'file' as const };
        } catch {
          /* broken symlink */
        }
      }
      return { name: entry.name, kind: 'other' as const };
    }),
  mkdirp: (dirPath) => fs.mkdirSync(path.resolve(dirPath), { recursive: true }),
  deleteFile: (filePath) => fs.unlinkSync(filePath),
  removeDir: (dirPath) => fs.rmSync(dirPath, { recursive: true, force: true }),
  realpath: (filePath) => fs.realpathSync.native(filePath),
  appendText: (filePath, content) => fs.appendFileSync(filePath, content, 'utf8'),
  chmod: (filePath, mode) => {
    try {
      fs.chmodSync(filePath, mode);
    } catch {
      /* Windows and some filesystems do not support chmod */
    }
  },
  rename: (from, to) => fs.renameSync(from, to),
  createExclusive: (filePath, content) => {
    try {
      const fd = fs.openSync(filePath, 'wx');
      fs.writeFileSync(fd, content);
      fs.closeSync(fd);
      return true;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'EEXIST') return false;
      throw e;
    }
  },
};
