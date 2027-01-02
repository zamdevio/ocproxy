import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createConfigStore, mintToken } from '../../packages/core/src/index.ts';
import { createBunRuntimeAdapters } from '../../packages/core/src/runtime/exports/bun.ts';

/**
 * Seed a throwaway ocproxy home for the demo recording and docs screenshots.
 *
 * Run with:
 *   OCPROXY_HOME=/tmp/ocproxy-demo-$$ bun scripts/demo/seed.ts
 *
 * It writes a config with a fake local provider endpoint, one API token, and
 * inspector capture on. Nothing touches a real ocproxy home or real provider
 * keys. The token printed here is for the recording only and is discarded with
 * the temporary home.
 */

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  if (index === -1) return undefined;
  return process.argv[index + 1];
}

const clean = process.argv.includes('--clean');
const port = Number(arg('--port') ?? process.env.OCPROXY_DEMO_PORT ?? '7410');
const providerPort = Number(arg('--provider-port') ?? process.env.OCPROXY_DEMO_PROVIDER_PORT ?? '7421');
const defaultHome = path.join(os.tmpdir(), `ocproxy-demo-${Date.now()}`);
const home = path.resolve(process.env.OCPROXY_HOME || defaultHome);

if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error('demo port must be a valid port');
if (!Number.isInteger(providerPort) || providerPort <= 0 || providerPort > 65535) {
  throw new Error('demo provider port must be a valid port');
}

if (fs.existsSync(home)) {
  const entries = fs.readdirSync(home);
  if (entries.length > 0 && !clean) {
    throw new Error(`${home} is not empty. Pass --clean or choose a fresh OCPROXY_HOME.`);
  }
  if (clean) fs.rmSync(home, { recursive: true, force: true });
}
fs.mkdirSync(home, { recursive: true, mode: 0o700 });
process.env.OCPROXY_HOME = home;

const runtime = createBunRuntimeAdapters();
const store = createConfigStore(path.join(home, 'config.json'), runtime);
const now = new Date(runtime.system.now()).toISOString();
const providerName = 'demo-openai';
const clientName = 'demo-laptop';
const namedTokens = [
  [clientName, 'demo-laptop'],
  ['worker-1', 'worker-1'],
  ['ci-bot', 'ci-bot'],
].map(([name, label]) => {
  const token = mintToken(runtime.crypto);
  return { name: name as string, label: label as string, token };
});
const demoToken = namedTokens[0].token;

const clients = Object.fromEntries(
  namedTokens.map(({ name, token }) => [
    name,
    {
      token_hash: token.token_hash,
      token_prefix: token.token_prefix,
      scopes: ['proxy'],
      protocol: 'openai',
      expires_at: 'never',
      issued_at: now,
      upstreams: [providerName],
      upstream: providerName,
    },
  ]),
);

store.write({
  schema_version: 7,
  port,
  host: '127.0.0.1',
  ui: { onboarded: true, timezone: 'UTC' },
  storage: { inspector: { enabled: true } },
  defaults: { upstream: providerName },
  upstreams: {
    [providerName]: {
      id: 'demoopenai',
      type: 'openai',
      base_url: `http://127.0.0.1:${providerPort}/v1`,
      api_key: 'demo-key',
      enabled: true,
      formats: [{ type: 'openai', probe: 'passed' }],
      default_model: 'demo-chat',
    },
  },
  clients,
  rules: [
    {
      id: 'limit-ci',
      match: { client: 'ci-bot' },
      action: 'limit',
      limit: { rpm: 60 },
    },
  ],
} as never);

const info = {
  home,
  port,
  providerPort,
  token: demoToken.token,
  tokens: Object.fromEntries(namedTokens.map(({ name, token }) => [name, token.token])),
  provider: providerName,
  client: clientName,
  dashboard: `http://127.0.0.1:${port}`,
};
fs.writeFileSync(path.join(home, 'demo-info.json'), `${JSON.stringify(info, null, 2)}\n`, { mode: 0o600 });

console.log(`Demo home ready: ${home}`);
console.log(`Demo token: ${demoToken.token}`);
console.log(`Provider: ${providerName} -> http://127.0.0.1:${providerPort}/v1`);
console.log('Next steps:');
console.log(`  1. Start the fake provider: DEMO_PROVIDER_PORT=${providerPort} bun scripts/demo/fake-provider.ts`);
console.log(`  2. Start ocproxy: OCPROXY_HOME=${home} bun apps/cli/src/index.ts service start`);
console.log(`  3. Open the dashboard: OCPROXY_HOME=${home} bun apps/cli/src/index.ts pair start --remote local`);
console.log(`  4. Send traffic with the token above to http://127.0.0.1:${port}/v1`);
