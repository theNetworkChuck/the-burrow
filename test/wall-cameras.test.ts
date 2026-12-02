/**
 * The wall's optional Frigate relay (server/lib/frigate-wall.ts) and its routes
 * (server/modules/map/wall-cameras.ts). The server may ask Frigate for three
 * things only (a listed camera's still, the listed cameras' alert list, a listed
 * camera's MSE stream) and never sends a Frigate address, cookie or password to
 * the browser. Unconfigured, the wall has no cameras.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createApp } from '../server/app.ts';
import {
  activeAlert, FrigateRefused, FrigateWall, frigateConfig, frigatePathAllowed, liveCameraFromPath, liveMessageAllowed, liveUpgradeRefusal,
  parseWallCameras, reviewPath, setFrigateWall, stillPath, type FrigateConfig,
} from '../server/lib/frigate-wall.ts';
import type { WallPanel } from '../client/src/wall/contract.ts';
import { HomeBoard } from '../client/src/wall/home/HomeBoard.tsx';
import { mosaicColumns } from '../client/src/wall/cameras/cameras.ts';

/** The test login's word: a marker the leak checks below look for in every answer. */
const WORD = 'fixture-login-word';
const FRIGATE = 'https://127.0.0.1:8971';
const CONFIG: FrigateConfig = {
  url: new URL(FRIGATE), user: 'wall', password: WORD, streamSuffix: '',
  cameras: [{ id: 'front_door', label: 'Front door' }, { id: 'driveway', label: 'Driveway' }, { id: 'backyard', label: 'Back yard' }],
};

type Asked = { method: string; path: string };

function fakeFrigate(asked: Asked[], config: FrigateConfig = CONFIG): FrigateWall {
  const fetchFn = (async (url: URL, init: RequestInit) => {
    asked.push({ method: String(init.method), path: url.pathname + url.search });
    if (url.pathname === '/api/login') return new Response('{}', { headers: { 'set-cookie': 'frigate_token=abc.def.ghi; Path=/; HttpOnly' } });
    if (url.pathname.endsWith('/latest.jpg')) {
      return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), { headers: { 'content-type': 'image/jpeg', 'set-cookie': 'frigate_token=refreshed', server: 'nginx' } });
    }
    if (url.pathname === '/api/review') {
      return Response.json([
        { id: '1.5-abc', camera: 'backyard', severity: 'alert', end_time: null, data: { metadata: { scene: 'GenAI text that stays behind' } } },
      ]);
    }
    return new Response('not for the wall', { status: 403 });
  });
  return new FrigateWall(config, fetchFn as never);
}

describe('the camera settings', () => {
  test('cameras come from a comma list, with optional labels; bad names are dropped', () => {
    expect(parseWallCameras('front_door=Front door, driveway ,backyard,../config,driveway')).toEqual([
      { id: 'front_door', label: 'Front door' }, { id: 'driveway', label: 'Driveway' }, { id: 'backyard', label: 'Backyard' },
    ]);
    expect(parseWallCameras(undefined)).toEqual([]);
  });

  test('all four settings are needed, or the cameras are off', () => {
    const env = { BURROW_FRIGATE_URL: FRIGATE, BURROW_FRIGATE_USER: 'wall', BURROW_FRIGATE_PASSWORD: WORD, BURROW_FRIGATE_CAMERAS: 'driveway' };
    expect(frigateConfig(env)?.cameras).toEqual([{ id: 'driveway', label: 'Driveway' }]);
    for (const key of Object.keys(env)) expect(frigateConfig({ ...env, [key]: undefined })).toBeNull();
    // A login written into the address itself is refused.
    const withLogin = new URL(FRIGATE);
    withLogin.username = 'wall';
    withLogin.password = WORD;
    expect(frigateConfig({ ...env, BURROW_FRIGATE_URL: withLogin.href })).toBeNull();
    expect(frigateConfig({ ...env, BURROW_FRIGATE_STREAM_SUFFIX: '&src=other' })).toBeNull();
  });
});

describe('the Frigate endpoint allowlist', () => {
  test('config, go2rtc, logs, users and unlisted cameras are not on it', () => {
    for (const path of ['/api/config', '/api/config/raw', '/api/go2rtc/streams', '/api/go2rtc/webrtc', '/api/logs/frigate', '/api/users',
      '/api/kitchen/latest.jpg?height=360', '/api/review', '/api/review?cameras=kitchen&severity=alert&limit=10',
      '/live/mse/api/ws?src=kitchen', '/live/mse/api/ws?src=driveway&src=kitchen', '/api/events', '/api/stats', '/api/restart']) {
      expect(frigatePathAllowed(CONFIG, 'GET', path)).toBe(false);
    }
    expect(frigatePathAllowed(CONFIG, 'POST', '/api/config/set')).toBe(false);
  });

  test('the listed stills, the filtered review list and their live streams are', () => {
    for (const { id } of CONFIG.cameras) expect(frigatePathAllowed(CONFIG, 'GET', stillPath(id, 360))).toBe(true);
    expect(frigatePathAllowed(CONFIG, 'GET', reviewPath(CONFIG))).toBe(true);
    expect(frigatePathAllowed(CONFIG, 'GET', '/live/mse/api/ws?src=front_door')).toBe(true);
    expect(frigatePathAllowed({ ...CONFIG, streamSuffix: '_sub' }, 'GET', '/live/mse/api/ws?src=driveway_sub')).toBe(true);
    expect(frigatePathAllowed({ ...CONFIG, streamSuffix: '_sub' }, 'GET', '/live/mse/api/ws?src=driveway')).toBe(false);
  });

  test('the session refuses an address off the list before anything is sent', async () => {
    const asked: Asked[] = [];
    const wall = fakeFrigate(asked);
    await expect(wall.get('/api/config')).rejects.toBeInstanceOf(FrigateRefused);
    await expect(wall.get('/api/go2rtc/streams')).rejects.toBeInstanceOf(FrigateRefused);
    await expect(wall.live('kitchen')).rejects.toBeInstanceOf(FrigateRefused);
    expect(asked).toEqual([]);
  });

  test('an alert in progress comes back as its camera and id alone', () => {
    expect(activeAlert(CONFIG, [{ id: 'a', camera: 'kitchen', severity: 'alert', end_time: null }])).toBeNull();
    expect(activeAlert(CONFIG, [{ id: 'a', camera: 'backyard', severity: 'detection', end_time: null }])).toBeNull();
    expect(activeAlert(CONFIG, [{ id: 'a', camera: 'backyard', severity: 'alert', end_time: 12 }])).toBeNull();
    expect(activeAlert(CONFIG, [{ id: 'a', camera: 'backyard', severity: 'alert', end_time: null, data: { x: 1 } }])).toEqual({ camera: 'backyard', id: 'a' });
  });
});

describe('the wall routes', () => {
  let dir: string;
  let app: ReturnType<typeof createApp>;
  const asked: Asked[] = [];
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'burrow-cams-'));
    app = createApp(join(dir, 'burrow.sqlite'));
    setFrigateWall(fakeFrigate(asked));
  });
  afterAll(() => {
    setFrigateWall(undefined);
    app.db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const get = (path: string, ip = '127.0.0.1') => app.fetch(new Request(`http://localhost/api/panel/m/map${path}`), ip);
  const leaks = (text: string) => text.includes(WORD) || text.includes('8971') || text.includes('frigate_token') || text.includes('127.0.0.1:');

  test('an unlisted camera or a made-up address is not found, and Frigate is never asked', async () => {
    const before = asked.length;
    expect((await get('/camera/kitchen.jpg')).status).toBe(404);
    expect((await get('/camera/..%2Fconfig.jpg')).status).toBe(404);
    expect((await get('/camera/backyard.jpg?h=4000')).status).toBe(404);
    expect(asked.length).toBe(before);
  });

  test('a still carries the picture and none of Frigate\'s headers', async () => {
    const answer = await get('/camera/backyard.jpg?h=360');
    expect(answer.status).toBe(200);
    expect(answer.headers.get('content-type')).toBe('image/jpeg');
    expect(answer.headers.get('set-cookie')).toBeNull();
    expect(answer.headers.get('server')).toBeNull();
    expect(asked.at(-1)).toEqual({ method: 'GET', path: '/api/backyard/latest.jpg?height=360' });
  });

  test('the camera list and the watch name no Frigate address or login, and the watch drops the GenAI text', async () => {
    const cameras = await (await get('/cameras')).text();
    expect(leaks(cameras)).toBe(false);
    expect(JSON.parse(cameras).cameras).toEqual(CONFIG.cameras);
    const watch = await (await get('/watch')).text();
    expect(leaks(watch)).toBe(false);
    expect(watch).not.toContain('GenAI');
    expect(JSON.parse(watch).alert).toEqual({ camera: 'backyard', id: '1.5-abc' });
  });

  test('outside the wall nets the cameras are not found', async () => {
    expect((await get('/camera/backyard.jpg', '203.0.113.9')).status).toBe(404);
    expect((await get('/watch', '203.0.113.9')).status).toBe(404);
    expect((await get('/cameras', '203.0.113.9')).status).toBe(404);
  });

  test('every address the server asked Frigate for was on the list', () => {
    for (const one of asked) expect(frigatePathAllowed(CONFIG, one.method, one.path)).toBe(true);
  });

  test('with no cameras configured the list is empty and stills are not found', async () => {
    setFrigateWall(null);
    try {
      expect(await (await get('/cameras')).json()).toEqual({ cameras: [], doorbell: null });
      expect((await get('/camera/backyard.jpg')).status).toBe(404);
      expect((await (await get('/watch')).json()).alert).toBeNull();
    } finally {
      setFrigateWall(fakeFrigate(asked));
    }
  });
});

describe('the live socket', () => {
  beforeAll(() => setFrigateWall(fakeFrigate([])));
  afterAll(() => setFrigateWall(undefined));
  const upgrade = (headers: Record<string, string> = {}) => new Request('http://wall.example:7780/api/panel/m/map/live/front_door', {
    headers: { upgrade: 'websocket', connection: 'Upgrade', host: 'wall.example:7780', ...headers },
  });

  test('only a listed camera has a live path', () => {
    expect(liveCameraFromPath('/api/panel/m/map/live/front_door')).toBe('front_door');
    expect(liveCameraFromPath('/api/panel/m/map/live/kitchen')).toBeNull();
    expect(liveCameraFromPath('/live/mse/api/ws')).toBeNull();
    expect(liveCameraFromPath('/api/panel/m/map/live/front_door', null)).toBeNull();
  });

  test('the upgrade keeps the panel\'s gates: wall nets, no proxy header, same origin', () => {
    expect(liveUpgradeRefusal(upgrade(), '127.0.0.1')).toBeNull();
    expect(liveUpgradeRefusal(upgrade(), '203.0.113.9')).toBe(404);
    expect(liveUpgradeRefusal(upgrade({ 'x-forwarded-for': '198.51.100.4' }), '127.0.0.1')).toBe(404);
    expect(liveUpgradeRefusal(upgrade({ 'cf-connecting-ip': '198.51.100.4' }), '127.0.0.1')).toBe(404);
    expect(liveUpgradeRefusal(upgrade({ origin: 'http://evil.example' }), '127.0.0.1')).toBe(403);
    expect(liveUpgradeRefusal(upgrade({ 'sec-fetch-site': 'cross-site' }), '127.0.0.1')).toBe(403);
    expect(liveUpgradeRefusal(new Request('http://wall.example/api/panel/m/map/live/front_door'), '127.0.0.1')).toBe(400);
  });

  test('the wall may only send go2rtc\'s MSE request up the socket', () => {
    expect(liveMessageAllowed(JSON.stringify({ type: 'mse', value: 'avc1.640029,mp4a.40.2' }))).toBe(true);
    expect(liveMessageAllowed(JSON.stringify({ type: 'webrtc/offer', value: 'v=0' }))).toBe(false);
    expect(liveMessageAllowed(JSON.stringify({ type: 'mse', value: 'x', src: 'kitchen' }))).toBe(false);
    expect(liveMessageAllowed('not json')).toBe(false);
  });
});

describe('the home board', () => {
  const AT = new Date('2026-03-10T15:00:00Z');
  const board = (cameras: { id: string; label: string }[]) => renderToStaticMarkup(createElement(HomeBoard, {
    panel: { today: AT.toISOString(), blocks: {} } as unknown as WallPanel,
    now: AT, lost: null, music: { busy: false, problem: '', onMedia: () => {} },
    onDoor: () => {}, onRing: () => {}, pat: null, places: [], cameras,
  }));

  test('with no cameras the board is as before: the Music card, no Outside card', () => {
    const html = board([]);
    expect(html).toContain('data-wall-card="music"');
    expect(html).not.toContain('data-wall-card="cameras"');
  });

  test('with cameras the Outside card takes the Music card\'s box, one still per camera', () => {
    const html = board(CONFIG.cameras.map((c) => ({ ...c })));
    expect(html).toContain('data-wall-card="cameras"');
    expect(html).not.toContain('data-wall-card="music"');
    expect(html.match(/class="wall-cam-tile"/g)?.length).toBe(3);
    expect(html).toContain('/api/panel/m/map/camera/front_door.jpg?h=360');
    expect(html).not.toContain('8971');
  });

  test('the mosaic is the smallest square grid that holds the cameras', () => {
    expect([1, 2, 4, 5, 9, 10].map(mosaicColumns)).toEqual([1, 2, 2, 3, 3, 4]);
  });
});
