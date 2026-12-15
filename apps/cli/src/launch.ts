/** True when argv[1] is a script. A compiled binary reports a virtual bunfs path instead. */
export function runsFromScript(entry: string): boolean {
  return /\.(?:[cm]?js|ts)$/.test(entry);
}

/** Arguments that re-launch this CLI. A compiled binary must not receive its own path as a command. */
export function launchArgs(entry: string, args: string[]): string[] {
  return runsFromScript(entry) ? [entry, ...args] : args;
}
