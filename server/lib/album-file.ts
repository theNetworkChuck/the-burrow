/**
 * The mirrored photo album (tools/album-sync.ts), served to the wall at
 * /album/*. Opt-in: nothing is served until the sync has written a manifest
 * into the album directory.
 *
 * - The directory is BURROW_ALBUM_DIR, or `album/` beside the database.
 * - Only the wall reads it: a request from outside BURROW_WALL_NETS (unset
 *   means closed), or one carrying an untrusted reverse-proxy header, gets a
 *   404, the same as the wall's panel routes. The album is the family's own
 *   photos, so it is never public.
 * - A photo or clip's file name is a hash the sync derives from the item (16
 *   hex digits, sometimes with a suffix such as `-s` for a smaller
 *   re-encode). The sync writes a name once and never rewrites it: a changed
 *   item, or a re-encoded clip, gets a new name. So each file is cached for a
 *   year as immutable, and the wall's second showing of a clip costs nothing.
 * - Range requests are answered (206), which Safari uses for every video: it
 *   asks for the first bytes, then the parts it needs, instead of waiting for
 *   a whole 30 MB file.
 * - Files are streamed from disk, never read whole into memory.
 * - manifest.json changes with every sync and is served no-cache.
 */
import { existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { defaultDbPath } from '../db.ts';
import { hasUntrustedProxyHeader, inNets } from './nets.ts';

const ALBUM_FILE = /^\/album\/([0-9a-f]{16}(?:-[a-z0-9]{1,8})?\.(jpg|mp4))$/;

/** The album directory: BURROW_ALBUM_DIR, else `album/` beside the database. */
export function albumDir(): string {
  const set = process.env.BURROW_ALBUM_DIR?.trim();
  return set ? set : join(dirname(defaultDbPath()), 'album');
}

/** The album file a path names, or null for anything else (the manifest, other names, traversal). */
export function albumFileName(path: string): { name: string; type: string } | null {
  const m = ALBUM_FILE.exec(path);
  return m ? { name: m[1]!, type: m[2] === 'mp4' ? 'video/mp4' : 'image/jpeg' } : null;
}

/** A single byte range from a Range header against a file of `size` bytes: [start, end] inclusive, 'bad', or null for none. */
export function byteRange(header: string | null, size: number): [number, number] | 'bad' | null {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === '' && m[2] === '')) return 'bad';
  if (m[1] === '') {
    const last = Math.min(Number(m[2]), size);
    return last > 0 ? [size - last, size - 1] : 'bad';
  }
  const start = Number(m[1]);
  const end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  return start < size && start <= end ? [start, end] : 'bad';
}

export const ALBUM_CACHE = 'public, max-age=31536000, immutable';

const notFound = () => new Response('not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });

/**
 * The answer for a path under /album/, or null when the path is not the album's
 * (the static server answers it). `dir` and `nets` default to the settings.
 */
export function albumFile(
  req: Request,
  path: string,
  ip: string,
  dir: string = albumDir(),
  nets: string | undefined = process.env.BURROW_WALL_NETS,
): Response | null {
  if (path !== '/album' && !path.startsWith('/album/')) return null;
  if (req.method !== 'GET' && req.method !== 'HEAD') return notFound();
  if (hasUntrustedProxyHeader(req) || !inNets(ip, nets)) return notFound();
  if (path === '/album/manifest.json') {
    const manifest = join(dir, 'manifest.json');
    if (!existsSync(manifest) || !statSync(manifest).isFile()) return notFound();
    return new Response(req.method === 'HEAD' ? null : Bun.file(manifest), {
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache' },
    });
  }
  const file = albumFileName(path);
  if (!file) return notFound();
  const full = join(dir, file.name);
  if (!existsSync(full) || !statSync(full).isFile()) return notFound();
  const size = statSync(full).size;
  const headers = { 'content-type': file.type, 'cache-control': ALBUM_CACHE, 'accept-ranges': 'bytes' };
  const range = byteRange(req.headers.get('range'), size);
  if (range === 'bad') return new Response(null, { status: 416, headers: { ...headers, 'content-range': `bytes */${size}` } });
  const body = req.method === 'HEAD' ? null : range ? Bun.file(full).slice(range[0], range[1] + 1) : Bun.file(full);
  if (range) {
    return new Response(body, { status: 206, headers: { ...headers, 'content-range': `bytes ${range[0]}-${range[1]}/${size}`, 'content-length': String(range[1] - range[0] + 1) } });
  }
  return new Response(body, { headers: { ...headers, 'content-length': String(size) } });
}
