/**
 * The wall's outdoor camera routes (server/lib/frigate-wall.ts holds the
 * Frigate session and its allowlist). All of them answer only inside
 * BURROW_WALL_NETS, like the wall's other writes and album reads.
 *
 * - `GET /cameras`: the listed cameras' ids and labels; empty when the cameras
 *   are not configured, so the wall keeps its usual board.
 * - `GET /camera/<name>.jpg?h=360|540|720`: a still, with none of Frigate's headers.
 * - `GET /watch`: the alert in progress on a listed camera (its camera and id), or null.
 *
 * The live view is the websocket upgrade in server/index.ts.
 */
import { json, notFound } from '../../lib/http.ts';
import { currentAlert, frigateWall, isWallCamera, stillPath, STILL_HEIGHTS, type StillHeight, type WallAlert } from '../../lib/frigate-wall.ts';
import { inNets, wallNets } from '../../lib/nets.ts';
import type { PanelApiCtx } from '../../module.ts';

function fenced(ctx: PanelApiCtx): void {
  if (!inNets(ctx.ip || '127.0.0.1', wallNets() ?? '127.0.0.1,::1')) throw notFound();
}

/** The camera routes; null passes the request on. */
export async function wallCamerasPanelApi(ctx: PanelApiCtx): Promise<Response | null> {
  if (ctx.method === 'GET' && ctx.subPath === '/cameras') {
    fenced(ctx);
    const wall = frigateWall();
    return json({ cameras: wall ? wall.config.cameras : [] }, { headers: { 'cache-control': 'no-store' } });
  }
  if (ctx.method === 'GET' && ctx.subPath === '/watch') {
    fenced(ctx);
    const alert: WallAlert | null = await currentAlert();
    return json({ alert }, { headers: { 'cache-control': 'no-store' } });
  }
  const still = /^\/camera\/([A-Za-z0-9_-]+)\.jpg$/.exec(ctx.subPath);
  if (ctx.method === 'GET' && still) {
    fenced(ctx);
    const wall = frigateWall();
    const camera = still[1]!;
    const height = Number(new URL(ctx.req.url).searchParams.get('h') ?? 360);
    if (!wall || !isWallCamera(wall.config, camera) || !(STILL_HEIGHTS as readonly number[]).includes(height)) throw notFound('no such camera');
    const answer = await wall.get(stillPath(camera, height as StillHeight)).catch(() => null);
    if (!answer?.ok || !answer.headers.get('content-type')?.startsWith('image/jpeg')) {
      return new Response(null, { status: 502, headers: { 'cache-control': 'no-store' } });
    }
    // Only the picture's bytes go on: none of Frigate's headers (cookies, server) reach the wall.
    return new Response(await answer.arrayBuffer(), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'no-store' } });
  }
  return null;
}
