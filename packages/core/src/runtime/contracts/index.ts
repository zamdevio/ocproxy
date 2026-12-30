/** Runtime host contracts: ports every package codes against. */

export type RuntimeKind = 'bun' | 'node';

export interface RuntimeDirEntry {
  name: string;
  kind: 'file' | 'directory' | 'other';
}

export interface RuntimeFsPort {
  exists(filePath: string): boolean;
  readText(filePath: string): string;
  writeText(filePath: string, content: string): void;
  /** Binary capture support (inspector media snapshots). */
  writeBinary(filePath: string, data: Uint8Array): void;
  readBinary(filePath: string): Uint8Array;
  statKind(filePath: string): 'missing' | 'file' | 'directory' | 'other';
  fileSize(filePath: string): number;
  /** Modification time in epoch milliseconds. */
  fileMtimeMs(filePath: string): number;
  listDir(dirPath: string): RuntimeDirEntry[];
  mkdirp(dirPath: string): void;
  deleteFile(filePath: string): void;
  /** Recursively remove a directory and everything under it. Missing paths are ignored. */
  removeDir(dirPath: string): void;
  realpath(filePath: string): string;
  appendText(filePath: string, content: string): void;
  chmod(filePath: string, mode: number): void;
  rename(from: string, to: string): void;
  createExclusive(filePath: string, content: string): boolean;
}

export interface RuntimePathPort {
  join(...parts: string[]): string;
  resolve(...parts: string[]): string;
  isAbsolute(value: string): boolean;
  dirname(value: string): string;
  basename(value: string): string;
  extname(value: string): string;
}

export interface RuntimeSystemPort {
  execPath: string;
  cwd(): string;
  now(): number;
  homedir(): string;
  env(key: string): string | undefined;
  platform: string;
  argv: string[];
  exit(code?: number): never;
  pid: number;
}

export interface RuntimeProcessResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface RuntimeProcessPort {
  run(
    command: string,
    args: string[],
    options?: {
      timeoutMs?: number;
      /**
       * Windows: `start /b` helpers deadlock if the parent pipes stdout/stderr —
       * the background job inherits the pipes and `run` waits forever. Use
       * `ignore` for trampolines that must return while a grandchild keeps running.
       */
      stdio?: 'pipe' | 'ignore';
    },
  ): Promise<RuntimeProcessResult>;
  /** Run interactively with inherited stdio (login flows); resolves the exit code. */
  runInherit(command: string, args: string[]): Promise<number>;
  spawnDetached(
    command: string,
    args: string[],
    options?: {
      cwd?: string;
      logFile?: string;
      /** Windows: hide the console window (default true). */
      windowsHide?: boolean;
    },
  ): number;
  kill(pid: number, signal?: 'SIGTERM' | 'SIGKILL' | 'SIGINT' | 0): boolean;
  isAlive(pid: number): boolean;
}

export interface RuntimeCryptoPort {
  sha256(input: string): string;
  randomToken(bytes?: number): string;
  timingSafeEqual(a: string, b: string): boolean;
}

export interface RuntimeNetworkPort {
  fetch(input: string | URL | Request, init?: RequestInit): Promise<Response>;
  /** Optional: route through an HTTP proxy. Bun supports it; Node may not. */
  fetchViaProxy?(input: string | URL | Request, init: RequestInit | undefined, proxyUrl: string): Promise<Response>;
}

export interface ServerHandle {
  url: string;
  stop(): void | Promise<void>;
}

export interface RuntimeServerPort {
  isPortAvailable(port: number, host: string): Promise<boolean>;
  serve(options: {
    port: number;
    host: string;
    fetch(request: Request): Response | Promise<Response>;
  }): ServerHandle;
}

export interface RuntimeAdapters {
  kind: RuntimeKind;
  fs: RuntimeFsPort;
  path: RuntimePathPort;
  system: RuntimeSystemPort;
  network: RuntimeNetworkPort;
  crypto: RuntimeCryptoPort;
  process: RuntimeProcessPort;
  server: RuntimeServerPort;
}
