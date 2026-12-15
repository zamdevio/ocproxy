import type { PathSet, RuntimeAdapters } from '@ocproxy/core';

export interface OutputOpts {
  json?: boolean;
  verbose?: boolean;
  quiet?: boolean;
  command?: string;
  silent?: boolean;
  jsonErrors?: boolean;
}

export interface CliContext {
  runtime: RuntimeAdapters;
  paths: PathSet;
  configFile: string;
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
  hidden?: boolean;
  options?: OptionSpec[];
  commands?: CommandSpec[];
  examples?: string[];
  related?: string[];
  json?: boolean;
  run?: (ctx: CliContext, args: string[]) => void | Promise<void>;
}
