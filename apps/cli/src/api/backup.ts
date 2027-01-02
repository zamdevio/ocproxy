import { loadConfig } from '@ocproxy/core';
import type { SessionSurface } from '../auth/sessions';
import {
  BUNDLES,
  BUNDLE_SUMMARY,
  BackupPasswordRequired,
  type Bundle,
  DEFAULT_EXPORT,
  SENSITIVE_BUNDLES,
  applyRestore,
  createBackup,
  openBackup,
  planRestore,
} from '../backup';
import { ControlError } from '../control';
import { isRunning, readService } from '../service/services';
import type { CliContext } from '../types';
import { requireCapability } from './access';

const LOCAL_ONLY =
  'secrets and nodes hold credentials, so they can only be backed up or restored from the local dashboard (127.0.0.1)';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function bundleList(value: unknown): Bundle[] | null {
  if (!Array.isArray(value)) return null;
  const picked = value.filter((item): item is Bundle => (BUNDLES as readonly unknown[]).includes(item));
  return picked.length === value.length ? BUNDLES.filter((bundle) => picked.includes(bundle)) : null;
}

/**
 * `/api/backup*`. Credentials (secrets, nodes) never cross a remote surface:
 * a stolen tunnel session must not be able to download upstream keys or
 * replace them. The web never writes credentials unencrypted.
 */
export async function handleBackupApi(
  ctx: CliContext,
  req: Request,
  url: URL,
  surface: SessionSurface,
): Promise<Response | null> {
  const local = surface === 'local';

  if (url.pathname === '/api/backup' && req.method === 'GET') {
    return json(200, {
      local,
      bundles: BUNDLES.map((bundle) => ({
        name: bundle,
        default: DEFAULT_EXPORT.includes(bundle),
        sensitive: SENSITIVE_BUNDLES.has(bundle),
        available: local || !SENSITIVE_BUNDLES.has(bundle),
        summary: BUNDLE_SUMMARY[bundle],
      })),
    });
  }

  if (url.pathname === '/api/backup/export' && req.method === 'POST') {
    const body = (await req.json().catch(() => ({}))) as { bundles?: unknown; password?: unknown };
    const bundles = bundleList(body.bundles);
    if (!bundles?.length) return json(400, { error: `bundles must be a non-empty list of ${BUNDLES.join(', ')}` });
    if (!local && bundles.some((bundle) => SENSITIVE_BUNDLES.has(bundle))) return json(403, { error: LOCAL_ONLY });
    const password = typeof body.password === 'string' && body.password ? body.password : undefined;
    try {
      const backup = createBackup(ctx, { bundles, password });
      return new Response(backup.bytes, {
        headers: {
          'content-type': 'application/octet-stream',
          'content-disposition': `attachment; filename="${backup.filename}"`,
          'cache-control': 'no-store',
          'x-ocproxy-backup-files': String(backup.manifest.files.length),
          'x-ocproxy-backup-encrypted': backup.encrypted ? '1' : '0',
        },
      });
    } catch (e) {
      if (e instanceof ControlError) return json(400, { error: e.message });
      throw e;
    }
  }

  if (url.pathname === '/api/backup/import' && req.method === 'POST') {
    const body = (await req.json().catch(() => ({}))) as {
      data?: unknown;
      password?: unknown;
      only?: unknown;
      apply?: unknown;
    };
    if (typeof body.data !== 'string' || !body.data) return json(400, { error: 'data must be the archive in base64' });
    const only = body.only === undefined || body.only === null ? undefined : bundleList(body.only);
    if (only === null) return json(400, { error: `only must be a list of ${BUNDLES.join(', ')}` });
    try {
      const opened = openBackup(
        new Uint8Array(Buffer.from(body.data, 'base64')),
        typeof body.password === 'string' && body.password ? body.password : undefined,
      );
      const plan = planRestore(ctx, opened, only);
      if (!local && plan.some((item) => SENSITIVE_BUNDLES.has(item.bundle))) return json(403, { error: LOCAL_ONLY });
      if (body.apply === true && !local) {
        const touchesSettings = plan.some((item) => item.bundle === 'config');
        if (touchesSettings) {
          const denied = requireCapability(req, loadConfig(ctx.configFile, ctx.runtime), 'manage-settings');
          if (denied) return denied;
        }
      }
      const summary = {
        created: opened.manifest.created,
        ocproxy: opened.manifest.ocproxy,
        bundles: opened.manifest.bundles,
        encrypted: opened.encrypted,
        plan: plan.map(({ name, bundle, action, size }) => ({ name, bundle, action, size })),
      };
      if (body.apply !== true) return json(200, { ...summary, applied: false });
      const result = applyRestore(ctx, opened, plan);
      return json(200, {
        ...summary,
        applied: true,
        ...result,
        restart_suggested: isRunning(ctx, readService(ctx, 'proxy')),
      });
    } catch (e) {
      if (e instanceof BackupPasswordRequired) return json(400, { error: e.message, password_required: true });
      if (e instanceof ControlError) return json(400, { error: e.message });
      throw e;
    }
  }

  return null;
}
