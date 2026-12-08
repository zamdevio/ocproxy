import type { RuntimeAdapters } from '@ocproxy/core';

export interface OutputOpts {
  json?: boolean;
  verbose?: boolean;
  quiet?: boolean;
}

export interface CliContext {
  runtime: RuntimeAdapters;
  configFile: string;
  dataDir: string;
  flags: Record<string, string | boolean>;
  opts: OutputOpts;
}

export interface OptionSpec {
  flags: string;
  summary: string;
  value?: string;
  default?: string;
}

export interface CommandSpec {
  name: string;
  summary: string;
  usage?: string;
  options?: OptionSpec[];
  commands?: CommandSpec[];
  run?: (ctx: CliContext, args: string[]) => void | Promise<void>;
}
