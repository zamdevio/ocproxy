import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { configFile, loadConfig } from '@ocproxy/core';
/**
 * Demo seed script for the polish phase recording.
 *
 * Run with: OCPROXY_HOME=/tmp/ocproxy-demo-$$ bun scripts/demo/seed.ts
 *
 * This sets up a minimal ocproxy instance with a fake provider and token
 * so a recording can capture a user flow: add provider → send request → inspect.
 *
 * After running this, start the server and send requests to generate traffic,
 * then use the recording script to capture the video.
 */
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Use a throwaway home directory
const defaultHome = path.join(require('node:os').tmpdir(), `ocproxy-demo-${Date.now()}`);
const home = process.env.OCPROXY_HOME || defaultHome;
process.env.OCPROXY_HOME = home;

// Clean and recreate the home directory
if (fs.existsSync(home)) {
  fs.rmSync(home, { recursive: true, force: true });
}
fs.mkdirSync(home, { recursive: true });

// Initialize runtime adapters with the demo home
const runtime = createBunRuntimeAdapters({ home });

// Configure the inspector to be enabled (so we can show it in the recording)
const config = {
  schema_version: 7,
  storage: {
    inspector: {
      enabled: true,
      // Default trace cap of 200 (set in config.ts D6)
    },
    // Other storage settings can be added here
  },
  upstreams: {}, // Will be populated below
};

// Write initial config
fs.writeFileSync(
  configFile(runtime, {
    homePaths: {
      home,
      data: path.join(home, 'data'),
      state: path.join(home, 'state'),
      cache: path.join(home, 'cache'),
      logs: path.join(home, 'logs'),
      runtime: path.join(home, 'runtime'),
    },
  }),
  JSON.stringify(config),
  { mode: 0o600 },
);

// Define a fake OpenAI-compatible provider (no real API keys needed for demo)
// This provider will be added via the CLI or API during the recording
const demoProvider = {
  type: 'openai-compatible' as const,
  name: 'Demo Provider',
  base_url: 'https://api.openai.com/v1',
  // No auth headers needed — the demo records fake traffic only
};

// Export for use by the recording workflow
export { home, runtime, demoProvider };

console.log(`Demo seed ready at OCPROXY_HOME=${home}`);
console.log('Next steps:');
console.log('  1. Start the server: bun packages/proxy/src/index.ts');
console.log('  2. Add the demo provider via CLI or API');
console.log('  3. Send some test requests to generate traces');
console.log('  4. Record the screen (OCPROXY_HOME set)');
console.log('  5. Stop recording and edit the footage for README/docs');
