/**
 * The wall's outdoor camera routes (server/lib/frigate-wall.ts holds the
 * Frigate session and its allowlist). All of them answer only inside
 * BURROW_WALL_NETS, like the wall's other writes and album reads.
 *
 * - `GET /cameras`: the listed cameras' ids and labels; empty when the cameras
 *   are not configured, so the wall keeps its usual board.
 * - `GET /camera/<name>.jpg?h=360|540|720`: a still, with none of Frigate's headers.
 * - `GET /watch`: the alert in progress on a listed camera (its camera and id),
 *   or null, and the doorbell: whether its Home Assistant sensor
 *   (BURROW_DOORBELL_ENTITY) is on and when it last changed.
 *
 * The live view is the websocket upgrade in server/index.ts.
 */
import { sharedHomeAssistant, type HomeAssistantClient } from '../../ha.ts';
import { json, notFound } from '../../lib/http.ts';
import { currentAlert, frigateWall, isWallCamera, stillPath, STILL_HEIGHTS, type StillHeight, type WallAlert } from '../../lib/frigate-wall.ts';
import { inNets, wallNets } from '../../lib/nets.ts';
import type { PanelApiCtx } from '../../module.ts';

function fenced(ctx: PanelApiCtx): void {
  if (!inNets(ctx.ip || '127.0.0.1', wallNets() ?? '127.0.0.1,::1')) throw notFound();
}

/** The doorbell's Home Assistant sensor, when one is named (a binary_sensor that is on while someone presses). */
export function doorbellEntity(env: Record<string, string | undefined> = process.env): string | null {
  const id = env.BURROW_DOORBELL_ENTITY?.trim();
  return id && /^binary_sensor\.[a-z0-9_]+$/.test(id) ? id : null;
}

export type WallBell = { on: boolean; since: string | null };

/** The doorbell's sensor as the wall needs it: pressed now, and when it last changed. */
export function bellView(client: Pick<HomeAssistantClient, 'getState'> | undefined, entity: string | null = doorbellEntity()): WallBell {
  const state = entity ? client?.getState(entity) : undefined;
  return { on: state?.state === 'on', since: typeof state?.last_changed === 'string' ? state.last_changed : null };
}

/** The doorbell camera, when both it and the sensor are set; the wall opens it full screen on a press. */
function doorbellCamera(): string | null {
  return doorbellEntity() ? frigateWall()?.config.doorbell ?? null : null;
}

/** The camera routes; null passes the request on. */
export async function wallCamerasPanelApi(ctx: PanelApiCtx): Promise<Response | null> {
  if (ctx.method === 'GET' && ctx.subPath === '/cameras') {
    fenced(ctx);
    const wall = frigateWall();
    return json({ cameras: wall ? wall.config.cameras : [], doorbell: doorbellCamera() }, { headers: { 'cache-control': 'no-store' } });
  }
  if (ctx.method === 'GET' && ctx.subPath === '/watch') {
    fenced(ctx);
    const entity = doorbellCamera() ? doorbellEntity() : null;
    const [alert, house] = await Promise.all([
      currentAlert() as Promise<WallAlert | null>,
      entity ? sharedHomeAssistant().catch(() => undefined) : Promise.resolve(undefined),
    ]);
    return json({ alert, bell: bellView(house, entity) }, { headers: { 'cache-control': 'no-store' } });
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
