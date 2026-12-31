import { createHash } from 'node:crypto';
import type { CliContext } from '../types';
import { json as jsonResponse } from './util';

/**
 * Custom provider icons: user-uploaded raster/SVG images stored under
 * `data/provider-icons/<hash>.<ext>` and served back at
 * `GET /api/providers/:name/icon`. Presence of the file is the whole state —
 * no config writes, nothing to migrate.
 */

const MAX_BYTES = 262_144; // 256 KiB is plenty for an avatar
const EXT_BY_KIND = { png: 'png', jpeg: 'jpg', webp: 'webp', svg: 'svg' } as const;
type ImageKind = keyof typeof EXT_BY_KIND;

function iconsDir(ctx: CliContext): string {
  return ctx.runtime.path.join(ctx.paths.data, 'provider-icons');
}

function iconStem(name: string): string {
  return createHash('sha256').update(`provider-icon:${name}`).digest('hex').slice(0, 16);
}

function iconPath(ctx: CliContext, name: string, ext: string): string {
  return ctx.runtime.path.join(iconsDir(ctx), `${iconStem(name)}.${ext}`);
}

function existingIconPath(ctx: CliContext, name: string): string | null {
  for (const ext of Object.values(EXT_BY_KIND)) {
    const file = iconPath(ctx, name, ext);
    if (ctx.runtime.fs.statKind(file) === 'file') return file;
  }
  return null;
}

/** Magic-byte sniff over header claims — extensions lie, bytes do not. */
function sniffImage(bytes: Uint8Array, contentType: string): ImageKind | null {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes.subarray(8, 12).every((_, i) => bytes[8 + i] === 'WEBP'.charCodeAt(i))
  )
    return 'webp';
  // SVG only when the declared type agrees and the payload looks like markup.
  if (contentType.includes('svg') || contentType.includes('xml')) {
    const head = new TextDecoder().decode(bytes.subarray(0, 512)).trimStart();
    if (head.startsWith('<') && head.includes('<svg')) return 'svg';
  }
  return null;
}

const CONTENT_TYPES: Record<ImageKind, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  svg: 'image/svg+xml',
};

/** Upload/inspect/remove one provider's custom icon. */
export async function handleProviderIconApi(ctx: CliContext, req: Request, url: URL): Promise<Response | null> {
  const match = url.pathname.match(/^\/api\/(?:providers|upstreams)\/([^/]+)\/icon$/);
  if (!match) return null;
  const name = decodeURIComponent(match[1] ?? '');

  if (req.method === 'GET') {
    const file = existingIconPath(ctx, name);
    if (!file) {
      // Cache misses briefly: tables render many icons per page and each one
      // probes this endpoint once.
      return new Response(JSON.stringify({ error: 'no custom icon for this provider' }), {
        status: 404,
        headers: { 'content-type': 'application/json', 'cache-control': 'private, max-age=60' },
      });
    }
    const ext = file.split('.').pop() ?? 'png';
    const kind = (Object.entries(EXT_BY_KIND).find(([, value]) => value === ext)?.[0] ?? 'png') as ImageKind;
    const bytes = ctx.runtime.fs.readBinary(file);
    // Copy into a plain ArrayBuffer: Uint8Array views vary by host lib caps.
    const body = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const headers: Record<string, string> = {
      'content-type': CONTENT_TYPES[kind],
      'cache-control': 'private, max-age=60',
    };
    if (kind === 'svg') {
      // Uploaded SVG runs with scripts stripped and sandboxed away from the
      // dashboard origin: avatars should draw, never execute.
      headers['content-security-policy'] = "default-src 'none'; style-src 'unsafe-inline'; script-src 'none'; sandbox";
    }
    return new Response(body, { status: 200, headers });
  }

  if (req.method === 'PUT') {
    const raw = await req.arrayBuffer();
    if (raw.byteLength === 0) return jsonResponse(400, { error: 'empty body: send the image bytes' });
    if (raw.byteLength > MAX_BYTES) {
      return jsonResponse(413, { error: `icon must be at most ${MAX_BYTES / 1024} KiB` });
    }
    const bytes = new Uint8Array(raw);
    const kind = sniffImage(bytes, req.headers.get('content-type') ?? '');
    if (!kind) {
      return jsonResponse(415, { error: 'unsupported image: use PNG, JPEG, WebP, or SVG' });
    }
    ctx.runtime.fs.mkdirp(iconsDir(ctx));
    // Clear sibling extensions so exactly one icon answers.
    for (const ext of Object.values(EXT_BY_KIND)) {
      const stale = iconPath(ctx, name, ext);
      if (stale !== iconPath(ctx, name, EXT_BY_KIND[kind]) && ctx.runtime.fs.statKind(stale) === 'file') {
        ctx.runtime.fs.deleteFile(stale);
      }
    }
    ctx.runtime.fs.writeBinary(iconPath(ctx, name, EXT_BY_KIND[kind]), bytes);
    return jsonResponse(200, { name, icon_url: `/api/providers/${encodeURIComponent(name)}/icon` });
  }

  if (req.method === 'DELETE') {
    let removed = false;
    for (const ext of Object.values(EXT_BY_KIND)) {
      const file = iconPath(ctx, name, ext);
      if (ctx.runtime.fs.statKind(file) === 'file') {
        ctx.runtime.fs.deleteFile(file);
        removed = true;
      }
    }
    return jsonResponse(removed ? 200 : 404, { name, removed });
  }

  return jsonResponse(405, { error: 'method not allowed' });
}
