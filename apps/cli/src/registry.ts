import { backupCommand } from './commands/backup';
import { captureCommand } from './commands/capture';
import { cloudflareCommand } from './commands/cloudflare';
import { completionsCommand } from './commands/completions';
import { configCommand } from './commands/config';
import { contextCommand } from './commands/context';
import { corsCommand } from './commands/cors';
import { doctorCommand } from './commands/doctor';
import { egressCommand } from './commands/egress';
import { failoverCommand } from './commands/failover';
import { inspectorCommand } from './commands/inspector';
import { modelsCommand } from './commands/models';
import { nodesCommand } from './commands/nodes';
import { pairCommand } from './commands/pair';
import { policyCommand } from './commands/policy';
import { selftestCommand } from './commands/selftest';
import { serveCommand, serviceCommand } from './commands/service';
import { sessionsCommand } from './commands/sessions';
import { settingsCommand } from './commands/settings';
import { storageCommand } from './commands/storage';
import { tailscaleCommand } from './commands/tailscale';
import { tokenCommand } from './commands/token';
import { tunnelCommand } from './commands/tunnel';
import { upgradeCommand } from './commands/upgrade';
import { upstreamCommand } from './commands/upstream';
import { usageCommand } from './commands/usage';
import { versionCommand } from './commands/version';
import { resolveCommand } from './help';
import type { CommandSpec, OptionSpec } from './types';

function leaf(name: string, summary: string, run?: CommandSpec['run'], options?: OptionSpec[]): CommandSpec {
  return { name, summary, run, options };
}

function group(name: string, summary: string, commands: CommandSpec[], run?: CommandSpec['run']): CommandSpec {
  return { name, summary, commands, run };
}

const PORT = { flags: '--port <n>', summary: 'Listen port', default: '7410' };
const HOST = { flags: '--host <addr>', summary: 'Listen address', default: '127.0.0.1' };
const YES = { flags: '--yes, -y', summary: 'Stop an ocproxy process that already holds the port' };
const FG = { flags: '--fg', summary: 'Run in the foreground' };
const REMOTE = {
  flags: '--remote <mode>',
  summary: 'Remote surface: auto, tailscale, cloudflared, or local',
  default: 'auto',
};
const DASH_PORT = { flags: '--port <n>', summary: 'Server port', default: '7410' };
const TUNNEL_ROTATE = {
  flags: '--tunnel',
  summary: 'Use the configured tunnel (named: keep it; quick: restart for a new URL)',
};
const PAIR_QUICK = { flags: '--quick', summary: 'Force a quick tunnel even when a named one is configured' };
const RULE_FIELDS = [
  { flags: '--token <glob>', summary: 'Match token names (* for all; default all)' },
  { flags: '--client <glob>', summary: 'Same as --token (older name)' },
  { flags: '--model <glob>', summary: 'Match model names (* for all; default all)' },
  { flags: '--rpm <n|none>', summary: 'Limit: requests per minute' },
  { flags: '--max-output <n|none>', summary: 'Limit: max output tokens' },
];

const CONTEXT_TOKEN = {
  flags: '--token <name>',
  summary: "One API token's override instead of the global settings (a field set to inherit drops it)",
};

const UPSTREAM_LIMITS = [
  { flags: '--rpm <n|none>', summary: 'Requests per minute; none clears it' },
  { flags: '--concurrency <n|none>', summary: 'Requests in flight at once; none clears it' },
];

const UPSTREAM_FORMATS = {
  flags: '--formats <list>',
  summary:
    'Declared wire formats as type:probe (openai|anthropic|gemini:untested|passed|failed; comma-separated; none clears)',
};

const PRESET_FLAG = { flags: '--preset <id>', summary: 'Curated provider preset; run provider presets for the list' };

const UPSTREAM_TYPE = {
  flags: '--type <type>',
  summary: 'Provider type (gemini maps to google; format is separate from type)',
};

const UPSTREAM_FIELDS = [
  { flags: '--id <id>', summary: 'Model-prefix id (lowercase letters/digits; derived from name by default)' },
  { flags: '--base-url <url|none>', summary: 'Base URL; none uses the adapter default' },
  { flags: '--api-key <key|none>', summary: 'API key (stored in secrets.json); none clears it' },
  { flags: '--header <pair|none>', summary: 'Custom header as "Name: value"; repeat for more; none drops all' },
  { flags: '--catalog-url <url|none>', summary: 'Model catalog URL for this provider; none uses base_url/models' },
  { flags: '--default-model <id|none>', summary: 'Default model id for probes and routing; none clears it' },
  { flags: '--session <value|none>', summary: 'Session credential; none clears it' },
  { flags: '--requires-session <true|false>', summary: 'Refuse requests until a session is set (bare = true)' },
  { flags: '--context-window <n|none>', summary: 'Context window in tokens; none clears it' },
  ...UPSTREAM_LIMITS,
  UPSTREAM_FORMATS,
  UPSTREAM_TYPE,
];

const TOKEN_LIMITS = [
  { flags: '--rpm <n|none>', summary: 'Requests per minute; none clears it' },
  { flags: '--allow <list>', summary: 'Allowed model globs (comma-separated); bare --allow clears' },
  { flags: '--deny <list>', summary: 'Denied model globs (comma-separated); bare --deny clears' },
  { flags: '--max-body <bytes|none>', summary: 'Request body cap; none clears it' },
  {
    flags: '--tools-mode <m>',
    summary: 'Free-lane tool roster: merge, template (chat-only clients), client, or default',
  },
];
const TOKEN_EXPIRES = { flags: '--expires <when>', summary: 'never, an ISO date, or 30d/12h/30m' };
const TOKEN_POLICY = [
  { flags: '--providers <list>', summary: 'Comma-separated provider names' },
  { flags: '--upstreams <list>', summary: 'Same as --providers (older name)' },
  TOKEN_EXPIRES,
  ...TOKEN_LIMITS,
];
const TOKEN_PROTOCOL = { flags: '--protocol <p>', summary: 'openai, anthropic, or google', default: 'openai' };
const SERVE_START = { flags: '--serve', summary: 'Point tailscale serve at this port and use the HTTPS URL' };
const NO_ONBOARDING = {
  flags: '--no-onboarding',
  summary: 'Do not reset first-run onboarding for this pairing link',
};
const WIDEN = {
  flags: '--widen',
  summary: 'Bind the proxy to the current tailnet IP for the direct tailnet link (loopback stays available)',
};
const PAIR_NO = { flags: '--no', summary: 'Decline the --widen bind prompt' };

export function buildRegistry(): CommandSpec {
  const root: CommandSpec = {
    name: 'ocproxy',
    summary: 'Local proxy with API tokens, providers, policies, tunnels, and a dashboard.',
    commands: [
      group(
        'service',
        'The unified background service (dashboard + data plane on one port)',
        [
          leaf('start', 'Start the service', undefined, [PORT, HOST, FG, YES]),
          leaf('stop', 'Stop the service'),
          leaf('restart', 'Restart the service', undefined, [PORT, HOST, YES]),
          leaf('status', 'Show service status'),
          leaf('enable', 'Start the service automatically at login'),
          leaf('disable', 'Stop starting the service at login'),
          leaf('logs', 'Read service logs (proxy, cloudflared)', undefined, [
            { flags: '--follow, -f', summary: 'Keep streaming new lines' },
            { flags: '--lines <n>, -n <n>', summary: 'How many lines to tail', default: '50' },
            { flags: '--clear', summary: 'Delete the log files' },
          ]),
        ],
        serviceCommand,
      ),
      group(
        'token',
        'Manage API tokens',
        [
          leaf('add', 'Create a token', undefined, [
            { flags: '--scopes <list>', summary: 'proxy,usage', default: 'proxy' },
            { flags: '--expires <when>', summary: 'never, an ISO date, or 30d/12h/30m', default: 'never' },
            {
              flags: '--providers <list>',
              summary: 'Comma-separated provider names (default: the default provider, else all enabled)',
            },
            { flags: '--provider <name>', summary: 'Single provider name' },
            {
              flags: '--upstreams <list>',
              summary: 'Same as --providers (older name)',
            },
            { flags: '--upstream <name>', summary: 'Same as --provider (older name)' },
            TOKEN_PROTOCOL,
            ...TOKEN_LIMITS,
          ]),
          leaf('list', 'List tokens'),
          leaf('get', 'Show one token'),
          leaf('remove', 'Remove a token'),
          leaf('rename', 'Rename a token'),
          leaf('update', 'Update token settings', undefined, [
            { flags: '--scopes <list>', summary: 'proxy,usage' },
            { flags: '--protocol <p>', summary: 'openai, anthropic, or google' },
            ...TOKEN_POLICY,
          ]),
          leaf('rotate', 'Rotate a token (old one keeps a grace window)', undefined, [
            { flags: '--grace <hours>', summary: 'How long the old token stays valid', default: '24' },
            { flags: '--no-grace', summary: 'Invalidate the old token immediately' },
          ]),
          leaf('migrate', 'Hash any legacy plaintext tokens'),
          leaf('audit', 'Show the token/provider audit trail (optionally for one NAME)', undefined, [
            { flags: '--lines <n>', summary: 'How many recent entries', default: '50' },
          ]),
        ],
        tokenCommand,
      ),
      group(
        'provider',
        'Manage providers',
        [
          leaf('add', 'Add a provider', undefined, [PRESET_FLAG, ...UPSTREAM_FIELDS]),
          leaf('probe', 'Prove one wire format with a real 1-token completion', undefined, [
            { flags: '--format <type>', summary: 'Wire format: openai, anthropic, or gemini', default: 'openai' },
            { flags: '--model <id>', summary: 'Model id sent by the format probe' },
            { flags: '--all', summary: 'Re-probe all stale (untested/failed) formats' },
          ]),
          leaf('list', 'List providers'),
          leaf('presets', 'List curated provider presets'),
          leaf('get', 'Show one provider (credentials masked)'),
          leaf('set', 'Update a provider; none clears a value', undefined, UPSTREAM_FIELDS),
          leaf('remove', 'Remove a provider (built-ins refuse)'),
          leaf('enable', 'Enable a provider'),
          leaf('disable', 'Disable a provider (requests get 403)'),
          leaf('default', 'Set the default provider, or clear it', undefined, [
            { flags: '--clear', summary: 'No default: tokens without providers get every enabled one' },
          ]),
          leaf('test', 'Test a provider (models endpoint, its own credentials)'),
        ],
        upstreamCommand,
      ),
      {
        ...group(
          'upstream',
          'Same as provider (older name)',
          [
            leaf('add', 'Add a provider', undefined, [PRESET_FLAG, ...UPSTREAM_FIELDS]),
            leaf('probe', 'Prove one wire format with a real 1-token completion', undefined, [
              { flags: '--format <type>', summary: 'Wire format: openai, anthropic, or gemini', default: 'openai' },
              { flags: '--model <id>', summary: 'Model id sent by the format probe' },
              { flags: '--all', summary: 'Re-probe all stale (untested/failed) formats' },
            ]),
            leaf('list', 'List providers'),
            leaf('presets', 'List curated provider presets'),
            leaf('get', 'Show one provider (credentials masked)'),
            leaf('set', 'Update a provider; none clears a value', undefined, UPSTREAM_FIELDS),
            leaf('remove', 'Remove a provider (built-ins refuse)'),
            leaf('enable', 'Enable a provider'),
            leaf('disable', 'Disable a provider (requests get 403)'),
            leaf('default', 'Set the default provider, or clear it', undefined, [
              { flags: '--clear', summary: 'No default: tokens without providers get every enabled one' },
            ]),
            leaf('test', 'Test a provider (models endpoint, its own credentials)'),
          ],
          upstreamCommand,
        ),
        hidden: true,
      },
      group(
        'policy',
        'Limits, allowlists, and rules',
        [
          leaf('token', 'Token policy: show or update one API token', undefined, TOKEN_POLICY),
          { ...leaf('client', 'Same as policy token (older name)', undefined, TOKEN_POLICY), hidden: true },
          leaf('provider', 'Provider policy: show or update one provider', undefined, UPSTREAM_LIMITS),
          {
            ...leaf('upstream', 'Same as policy provider (older name)', undefined, UPSTREAM_LIMITS),
            hidden: true,
          },
          group('rule', 'Ordered rules (first match wins)', [
            leaf('list', 'Show the ordered rules'),
            leaf('add', 'Append a rule', undefined, [
              { flags: '--action <a>', summary: 'allow, deny, or limit', default: 'deny' },
              { flags: '--id <id>', summary: 'Rule id (default: generated)' },
              ...RULE_FIELDS,
            ]),
            leaf('set', 'Edit a rule in place', undefined, [
              { flags: '--action <a>', summary: 'allow, deny, or limit' },
              { flags: '--id <id>', summary: 'New id for the rule' },
              ...RULE_FIELDS,
            ]),
            leaf('move', 'Move a rule to a position (0 = evaluated first)', undefined, [
              { flags: '--to <position>', summary: 'Target position, as shown by policy rule list' },
            ]),
            leaf('rm', 'Remove a rule by id'),
          ]),
        ],
        policyCommand,
      ),
      leaf('models', 'List model catalogs', modelsCommand, [
        { flags: '--refresh', summary: 'Fetch model lists from providers again' },
      ]),
      group(
        'context',
        'Context budget and trimming',
        [
          leaf('show', 'Show context settings', undefined, [CONTEXT_TOKEN]),
          leaf('set', 'Update context settings', undefined, [
            CONTEXT_TOKEN,
            { flags: '--on | --off', summary: 'Turn trimming on or off' },
            {
              flags: '--strategy <name>',
              summary: 'passthrough, drop-tool-results, trim-oldest, or truncate-middle',
            },
            {
              flags: '--max-tokens <n|auto>',
              summary: 'Token budget; auto uses the provider window (with --token: inherit the global value)',
            },
            { flags: '--reserve-output <n>', summary: 'Tokens kept free for the reply' },
            { flags: '--safety-margin <n>', summary: 'Extra tokens kept free for estimate error' },
            { flags: '--keep-turns <n>', summary: 'Recent turns truncate-middle always keeps' },
            { flags: '--keep-tail <n>', summary: 'Newest messages never dropped' },
          ]),
          leaf('reset', 'Reset context settings (with --token: drop that override)', undefined, [CONTEXT_TOKEN]),
        ],
        contextCommand,
      ),
      leaf('usage', 'Show counters and quotas', usageCommand, [
        { flags: '--since <duration>', summary: 'Time window for counters (e.g. 7d, 24h)' },
      ]),
      group(
        'storage',
        'Disk usage, retention, and orphan inspector media',
        [
          leaf('status', 'Show bytes used by config, usage, inspector, media, logs, and audit'),
          leaf('sweep', 'Remove inspector media folders whose traces are gone'),
          leaf('clear', 'Delete stored records older than a window, or all of one store', undefined, [
            { flags: '--store <name>', summary: 'usage, logs, audit, inspector, or all' },
            { flags: '--older-than <preset>', summary: '7d, 14d, 30d, 90d, or 6mo' },
            { flags: '--all', summary: 'Delete the whole store instead of an age window' },
          ]),
        ],
        storageCommand,
      ),
      group(
        'settings',
        'Dashboard, session, and network settings',
        [
          leaf('show', 'Show settings'),
          leaf('set', 'Update settings', undefined, [
            { flags: '--port <n>', summary: 'Listen port' },
            { flags: '--host <host>', summary: 'Listen host' },
            { flags: '--metrics <true|false>', summary: 'Expose /metrics' },
            { flags: '--expose <true|false>', summary: 'Show the dashboard on public tunnel hosts' },
            { flags: '--expose-tailscale <true|false>', summary: 'Allow the dashboard on the tailnet' },
            { flags: '--expose-cloudflared <true|false>', summary: 'Allow the dashboard through the tunnel' },
            { flags: '--session-ttl-ms <n|none>', summary: 'Local session sliding lifetime' },
            { flags: '--session-ttl-remote-ms <n|none>', summary: 'Remote session sliding lifetime' },
            { flags: '--session-max-age-ms <n|none>', summary: 'Absolute session cap' },
            { flags: '--session-max <n|none>', summary: 'Maximum active dashboard sessions' },
            { flags: '--revoke-on-unexpose <true|false>', summary: "End a surface's sessions when it is turned off" },
            { flags: '--tools-mode <merge|template|client>', summary: 'Global free-lane tools mode' },
            { flags: '--catalog-url <none>', summary: 'Clear the unused global catalog URL' },
            { flags: '--timezone <zone|local>', summary: 'Dashboard timezone, or local' },
          ]),
        ],
        settingsCommand,
      ),
      group(
        'cors',
        'Manage browser origins allowed to call the data plane',
        [
          leaf('list', 'List allowed origins'),
          leaf('get', 'Show the CORS policy'),
          leaf('set', 'Replace the allowed origins'),
          leaf('add', 'Add allowed origins'),
          leaf('remove', 'Remove allowed origins'),
          leaf('reset', 'Allow any origin'),
        ],
        corsCommand,
      ),
      group(
        'config',
        'Read and validate configuration',
        [
          leaf('get', 'Read a value'),
          leaf('set', 'Write a value'),
          leaf('unset', 'Remove a value'),
          leaf('list', 'Show the config'),
          leaf('path', 'Print the config path'),
          leaf('edit', 'Open the config'),
          leaf('validate', 'Validate the config'),
          leaf('migrate', 'Migrate an old config'),
          leaf('export', 'Print a redacted config (no secrets)', undefined, [
            { flags: '--save-to <path>', summary: 'Write the JSON to a file instead of stdout' },
          ]),
          leaf('import', 'Import a config file; *** keeps the current secret', undefined, [
            { flags: '--merge', summary: 'Merge into the current config instead of replacing it' },
            { flags: '--dry-run', summary: 'Show which keys would change; write nothing' },
          ]),
        ],
        configCommand,
      ),
      group(
        'backup',
        'Back up and restore config, secrets, nodes, and state',
        [
          leaf('bundles', 'List the bundles a backup can hold'),
          leaf('export', 'Write a backup archive', undefined, [
            {
              flags: '--include <list>',
              summary: 'Bundles: config, secrets, nodes, state, logs, or all',
              default: 'config,state',
            },
            { flags: '--all', summary: 'Every bundle (same as --include all)' },
            {
              flags: '--save-to <path>',
              summary: 'Archive path (default: ocproxy-backup-<time> in the current directory)',
            },
            { flags: '--encrypt', summary: 'Password-protect even without secrets or nodes' },
            { flags: '--plaintext', summary: 'Write secrets or nodes without a password' },
            {
              flags: '--password-file <path>',
              summary: 'Read the password from a file (else $OCPROXY_BACKUP_PASSWORD or a prompt)',
            },
          ]),
          leaf('import', 'Restore selected bundles from a backup archive', undefined, [
            { flags: '--only <list>', summary: 'Restore only these bundles (default: every bundle in the archive)' },
            { flags: '--dry-run', summary: 'Show what would be created or overwritten' },
            { flags: '--yes, -y', summary: 'Apply without asking' },
            {
              flags: '--password-file <path>',
              summary: 'Read the password from a file (else $OCPROXY_BACKUP_PASSWORD or a prompt)',
            },
          ]),
        ],
        backupCommand,
      ),
      group(
        'tailscale',
        'Tailnet access',
        [
          leaf('status', 'Show tailnet, serve, and proxy bind (read-only)'),
          leaf('login', 'Interactive tailscale login'),
          leaf('ip', 'Show the tailnet IPv4'),
          leaf('serve', 'Serve the proxy on the tailnet', undefined, [
            { flags: '--local-port <n>', summary: 'Local proxy port to serve' },
            { flags: '--http <port>', summary: 'Tailscale serve HTTP port' },
          ]),
          leaf('serve-stop', "Remove ocproxy's serve handler (other serve config stays)"),
          leaf('serve-start', 'Start tailscale serve'),
          leaf('reset', 'Wipe ALL tailscale serve config on this machine'),
          leaf('on', 'Connect the tailnet (does not re-publish serve)'),
          leaf('off', "Remove ocproxy's serve, disconnect, and rebind the proxy", undefined, [
            { flags: '--keep-tailnet', summary: "Only remove ocproxy's exposure; leave the tailnet connected" },
            { flags: '--keep-bind', summary: 'Leave the proxy on its current bind address' },
            { flags: '--revoke-sessions', summary: 'End dashboard sessions created over the tailnet' },
          ]),
        ],
        tailscaleCommand,
      ),
      group(
        'cloudflare',
        'cloudflared binary',
        [
          leaf('check', 'Check cloudflared (installed, logged in)'),
          leaf('version', 'Print cloudflared version'),
          leaf('login', 'Interactive cloudflared login'),
          leaf('install', 'Install cloudflared'),
        ],
        cloudflareCommand,
      ),
      group(
        'tunnel',
        'Manage cloudflared tunnels',
        [
          leaf('login', 'Log in to Cloudflare'),
          leaf('check', 'Check the login and tunnels'),
          leaf('list', 'List tunnels'),
          leaf('use', 'Use a tunnel; ends dashboard sessions on the previous tunnel', undefined, [
            { flags: '--hostname <url>', summary: 'Public hostname, checked against the login zone' },
          ]),
          leaf('create', 'Create a tunnel', undefined, [
            { flags: '--use', summary: 'Select the new tunnel as the configured one' },
            { flags: '--hostname <url>', summary: 'Public hostname (implies --use)' },
          ]),
          leaf('set', 'Set tunnel options'),
          leaf('clear', 'Clear the tunnel setting; ends dashboard sessions on its hostname'),
          leaf('status', 'Show tunnel status'),
          leaf('dns', 'Route the hostname to the tunnel (same as route)', undefined, [
            { flags: '--dry-run', summary: 'Show the zone, the existing record, and what would change' },
            { flags: '--force, -f', summary: 'Overwrite an existing DNS record for this hostname' },
          ]),
          leaf('route', 'Route the hostname to the tunnel', undefined, [
            { flags: '--dry-run', summary: 'Show the zone, the existing record, and what would change' },
            { flags: '--force, -f', summary: 'Overwrite an existing DNS record for this hostname' },
          ]),
          leaf('start', 'Start the tunnel', undefined, [
            { flags: '--quick', summary: 'Anonymous quick tunnel even when a named one is configured' },
            { flags: '--fg', summary: 'Run in the foreground' },
            { flags: '--proxy-port <n>', summary: 'Local proxy port', default: '7410' },
          ]),
          leaf('stop', 'Stop the tunnel', undefined, [
            { flags: '--revoke-sessions', summary: 'End dashboard sessions created through the tunnel' },
          ]),
          leaf('rotate', 'Restart the quick tunnel and print the new URL', undefined, [
            { flags: '--quick', summary: 'Replace a configured named tunnel with a quick one' },
            { flags: '--proxy-port <n>', summary: 'Local proxy port', default: '7410' },
          ]),
          leaf('url', 'Print the current tunnel URL'),
        ],
        tunnelCommand,
      ),
      group(
        'nodes',
        'Proxy nodes (shared quota pool)',
        [
          leaf('list', 'List nodes'),
          leaf('add', 'Add a node', undefined, [
            { flags: '--token <token>', summary: 'Bearer token for this node' },
            { flags: '--label <text>', summary: 'Optional display label' },
            { flags: '--cap <n>', summary: 'Soft daily request cap', default: '150' },
          ]),
          leaf(
            'rotate',
            'Mint a new worker node-session token (coexists; show-once + QR). Optional FROM copies allowlist',
            undefined,
            [
              { flags: '--url <url>', summary: 'Worker URL written into the enrollment' },
              { flags: '--providers <list>', summary: 'Comma-separated provider allowlist' },
              { flags: '--provider <name>', summary: 'Single provider name' },
              { flags: '--upstreams <list>', summary: 'Same as --providers (older name)' },
              { flags: '--upstream <name>', summary: 'Same as --provider (older name)' },
              { flags: '--label <text>', summary: 'Optional label in the enrollment' },
              {
                flags: '--expires <when>',
                summary: 'never, ISO date, or 30d/12h/30m (default 30d)',
                default: '30d',
              },
              { flags: '--never-expires', summary: 'Same as --expires never (service credential)' },
            ],
          ),
          leaf('enroll', 'Add a token to a node from enrollment JSON (same host_id merges)', undefined, [
            { flags: '--enrollment <json>', summary: 'Enrollment payload' },
            { flags: '--name <name>', summary: 'Override node name on the primary' },
            { flags: '--cap <n>', summary: 'Soft daily request cap', default: '150' },
          ]),
          leaf('rm', 'Remove a node'),
          leaf('enable', 'Enable a node'),
          leaf('disable', 'Disable a node'),
          leaf('probe', 'Probe reachability'),
          leaf('wake', 'Probe and warm a node'),
          leaf('status', 'Show ready/cooling/capped'),
          leaf('reset', 'Reset soft-cap usage counters and cooldown'),
          leaf('set', 'Update node fields', undefined, [
            { flags: '--url <url>', summary: 'Replace node URL' },
            { flags: '--token <token>', summary: 'Replace bearer token' },
            { flags: '--label <text>', summary: 'Replace display label' },
            { flags: '--cap <n>', summary: 'Soft daily request cap' },
          ]),
        ],
        nodesCommand,
      ),
      group(
        'egress',
        'Egress endpoints (exit rotation)',
        [
          leaf('list', 'List egresses'),
          leaf('add', 'Add an egress'),
          leaf('set', 'Replace an egress URL', undefined, [
            { flags: '--from <url>', summary: 'Existing egress target' },
            { flags: '--to <url>', summary: 'New egress target' },
          ]),
          leaf('rm', 'Remove an egress'),
          leaf('probe', 'Probe an egress'),
          leaf('reset', 'Reset cooldowns'),
        ],
        egressCommand,
      ),
      group(
        'pair',
        'Pair a browser with the dashboard',
        [
          leaf('start', 'Start the dashboard and print a pairing link', undefined, [
            REMOTE,
            DASH_PORT,
            HOST,
            TUNNEL_ROTATE,
            PAIR_QUICK,
            SERVE_START,
            WIDEN,
            PAIR_NO,
            NO_ONBOARDING,
            YES,
          ]),
          leaf('status', 'Show dashboard status'),
          leaf('stop', 'Stop the dashboard'),
          leaf('logout', 'Revoke dashboard sessions (alias of sessions revoke all)'),
          leaf('rotate', 'Print a fresh pairing link', undefined, [
            REMOTE,
            DASH_PORT,
            HOST,
            TUNNEL_ROTATE,
            PAIR_QUICK,
            SERVE_START,
            WIDEN,
            PAIR_NO,
            NO_ONBOARDING,
            YES,
          ]),
          leaf('restart', 'Print a fresh pairing link and refresh tunnel or serve', undefined, [
            REMOTE,
            DASH_PORT,
            HOST,
            TUNNEL_ROTATE,
            PAIR_QUICK,
            SERVE_START,
            WIDEN,
            PAIR_NO,
            NO_ONBOARDING,
            YES,
          ]),
          leaf('token', 'Get a dashboard token (bare shows help; --new mints one)', undefined, [
            { flags: '--new [token]', summary: 'Mint (or set) a fresh dashboard token; shown once' },
            { flags: '--remove', summary: 'Clear the dashboard token' },
            { flags: '--revoke-sessions', summary: 'End existing dashboard sessions after changing the token' },
          ]),
          leaf('url', 'Print the dashboard URLs', undefined, [TUNNEL_ROTATE, PAIR_QUICK, SERVE_START]),
          leaf('assets', 'Check or reinstall the dashboard files', undefined, [
            { flags: '--install', summary: 'Reinstall the dashboard files' },
          ]),
        ],
        pairCommand,
      ),
      group(
        'sessions',
        'Dashboard auth sessions',
        [
          leaf('list', 'List dashboard sessions with the surface they came from'),
          leaf('revoke', 'Revoke all, remote, cloudflared, tailscale, outside, host=<host|*.suffix>, or one public id'),
        ],
        sessionsCommand,
      ),
      group(
        'inspector',
        'Request inspector (traces + replay)',
        [
          leaf('list', 'List recent request traces'),
          leaf('show', 'Show one trace (prompt, status, latency)'),
          leaf('replay', 'Re-send a captured trace to its provider with its own credentials'),
          leaf('clear', 'Delete stored traces'),
        ],
        inspectorCommand,
      ),
      group(
        'failover',
        'Provider failover',
        [
          leaf('show', 'Show failover settings'),
          leaf('set', 'Update failover settings', undefined, [
            { flags: '--enabled <true|false>', summary: 'Enable or disable failover' },
            { flags: '--max-retries <n>', summary: 'Maximum candidate providers to try (1–20)' },
          ]),
        ],
        failoverCommand,
      ),
      leaf('capture', 'Refresh the free-lane fingerprint', captureCommand),
      leaf('selftest', 'Offline fingerprint check', selftestCommand),
      group(
        'doctor',
        'Environment checks',
        [
          leaf('check', 'Check the environment', undefined, [
            { flags: '--refresh-formats', summary: 'Re-probe stale provider formats during the check' },
          ]),
          leaf('install', 'Create missing directories'),
        ],
        doctorCommand,
      ),
      group('completions', 'Shell completions and man page', [
        leaf('guide', 'Per-shell Tab notes, load examples, and capability table'),
        leaf('auto', 'Detect the shell, check it, and install completions'),
        leaf('status', 'Show what is installed and where'),
        leaf('bash', 'Bash'),
        leaf('zsh', 'Zsh'),
        leaf('fish', 'Fish'),
        leaf('powershell', 'PowerShell'),
        leaf('man', 'Install the man page, or print it when redirected'),
      ]),
      leaf('upgrade', 'Check for updates', upgradeCommand, [
        { flags: '--apply', summary: 'Download the latest release, verify it, and restart if the service was running' },
      ]),
      leaf('version', 'Print the version', versionCommand),
      leaf('help', 'Show help'),
      {
        name: '__serve',
        summary: 'Internal: run the unified server in the foreground',
        hidden: true,
        run: serveCommand,
      },
    ],
  };

  const completions = resolveCommand(root, ['completions'])?.spec;
  if (completions) {
    completions.run = (ctx, args) => completionsCommand(ctx, args, root);
  }
  return root;
}
