import fs from 'node:fs';
import type { CliContext } from '../types';

export interface PortOwner {
  pid: number;
  command: string;
  ocproxy: boolean;
}

export function looksLikeOcproxy(command: string): boolean {
  const text = command.toLowerCase();
  return (
    /\bocproxy\b/.test(text) ||
    text.includes('__serve') ||
    text.includes('@zamdevio/ocproxy') ||
    text.includes('apps/cli/src/index.ts') ||
    text.includes('apps/cli/dist/cli.js') ||
    text.includes('apps\\cli\\src\\index.ts') ||
    text.includes('apps\\cli\\dist\\cli.js')
  );
}

export function parseSsPids(output: string): number[] {
  const pids = new Set<number>();
  for (const match of output.matchAll(/pid=(\d+)/g)) pids.add(Number(match[1]));
  return [...pids];
}

export function parseLsofPids(output: string): number[] {
  const pids = new Set<number>();
  for (const line of output.split('\n')) {
    if (line.startsWith('p')) {
      const pid = Number(line.slice(1));
      if (Number.isInteger(pid) && pid > 0) pids.add(pid);
    }
  }
  return [...pids];
}

export function parseNetstatPids(output: string, port: number): number[] {
  const pids = new Set<number>();
  for (const line of output.split(/\r?\n/)) {
    if (!/LISTEN/i.test(line)) continue;
    const cols = line.trim().split(/\s+/);
    const local = cols[1] ?? '';
    const pid = Number(cols[cols.length - 1]);
    if (!local.endsWith(`:${port}`) && !local.endsWith(`]:${port}`)) continue;
    if (Number.isInteger(pid) && pid > 0) pids.add(pid);
  }
  return [...pids];
}

function linuxListenInodes(port: number): Set<string> {
  const inodes = new Set<string>();
  const hexPort = port.toString(16).toUpperCase().padStart(4, '0');
  for (const file of ['/proc/net/tcp', '/proc/net/tcp6']) {
    let text = '';
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    for (const line of text.split('\n').slice(1)) {
      const cols = line.trim().split(/\s+/);
      const local = cols[1] ?? '';
      const state = cols[3] ?? '';
      const inode = cols[9] ?? '';
      if (state !== '0A') continue;
      if (!local.toUpperCase().endsWith(`:${hexPort}`)) continue;
      if (inode) inodes.add(inode);
    }
  }
  return inodes;
}

function linuxPidsForInodes(inodes: Set<string>): number[] {
  if (inodes.size === 0) return [];
  const pids: number[] = [];
  let procDirs: string[] = [];
  try {
    procDirs = fs.readdirSync('/proc');
  } catch {
    return [];
  }
  for (const name of procDirs) {
    if (!/^\d+$/.test(name)) continue;
    let fds: string[] = [];
    try {
      fds = fs.readdirSync(`/proc/${name}/fd`);
    } catch {
      continue;
    }
    for (const fd of fds) {
      let target = '';
      try {
        target = fs.readlinkSync(`/proc/${name}/fd/${fd}`);
      } catch {
        continue;
      }
      const match = /^socket:\[(\d+)\]$/.exec(target);
      if (match?.[1] && inodes.has(match[1])) {
        pids.push(Number(name));
        break;
      }
    }
  }
  return pids;
}

async function commandLine(ctx: CliContext, pid: number): Promise<string> {
  const platform = ctx.runtime.system.platform;
  if (platform === 'linux') {
    try {
      return fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').replace(/\0/g, ' ').trim();
    } catch {
      return '';
    }
  }
  if (platform === 'win32') {
    const result = await ctx.runtime.process.run(
      'powershell',
      ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`],
      { timeoutMs: 8000 },
    );
    return result.stdout.trim();
  }
  const result = await ctx.runtime.process.run('ps', ['-p', String(pid), '-o', 'command='], { timeoutMs: 4000 });
  return result.stdout.trim();
}

async function listenerPids(ctx: CliContext, port: number): Promise<number[]> {
  const platform = ctx.runtime.system.platform;
  if (platform === 'linux') {
    const fromProc = linuxPidsForInodes(linuxListenInodes(port));
    if (fromProc.length > 0) return fromProc;
    const ss = await ctx.runtime.process.run('ss', ['-H', '-ltnp', `sport = :${port}`], { timeoutMs: 4000 });
    return parseSsPids(ss.stdout);
  }
  if (platform === 'win32') {
    const netstat = await ctx.runtime.process.run('netstat', ['-ano', '-p', 'tcp'], { timeoutMs: 8000 });
    return parseNetstatPids(netstat.stdout, port);
  }
  const lsof = await ctx.runtime.process.run('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-F', 'p'], {
    timeoutMs: 4000,
  });
  return parseLsofPids(lsof.stdout);
}

export async function findPortOwners(ctx: CliContext, port: number): Promise<PortOwner[]> {
  const pids = await listenerPids(ctx, port);
  const owners: PortOwner[] = [];
  for (const pid of pids) {
    const command = await commandLine(ctx, pid);
    owners.push({ pid, command, ocproxy: looksLikeOcproxy(command) });
  }
  return owners;
}

export function stopInstructions(platform: string, pid: number | null, port: number): string[] {
  const lines: string[] = [];
  if (pid) {
    if (platform === 'win32') {
      lines.push(`  taskkill /PID ${pid}`);
      lines.push(`  if it stays up: taskkill /F /PID ${pid}`);
    } else {
      lines.push(`  kill ${pid}`);
      lines.push(`  if it stays up: kill -9 ${pid}`);
      lines.push(`  if permission is denied: sudo kill -9 ${pid}`);
    }
  } else if (platform === 'win32') {
    lines.push(`  netstat -ano | findstr :${port}`);
  } else if (platform === 'darwin') {
    lines.push(`  lsof -nP -iTCP:${port} -sTCP:LISTEN`);
  } else {
    lines.push(`  ss -ltnp | grep ${port}`);
  }
  lines.push('  or choose another port: ocproxy service start --port <n>');
  lines.push('  or save one: ocproxy config set port <n>');
  return lines;
}
