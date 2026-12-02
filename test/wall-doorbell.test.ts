/**
 * The wall's optional doorbell view: the doorbell camera's main stream (with
 * sound) is allowed only for the camera named BURROW_FRIGATE_DOORBELL_CAMERA,
 * the watch reports the Home Assistant sensor BURROW_DOORBELL_ENTITY, and only a
 * change to "on" opens the view.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { configureHomeAssistant, type HomeAssistantClient } from '../server/ha.ts';
import { FrigateWall, frigateConfig, frigatePathAllowed, livePath, setFrigateWall, type FrigateConfig } from '../server/lib/frigate-wall.ts';
import { bellView, doorbellEntity } from '../server/modules/map/wall-cameras.ts';
import { isNewPress } from '../client/src/wall/cameras/cameras.ts';

const CONFIG: FrigateConfig = {
  url: new URL('https://127.0.0.1:8971'), user: 'wall', password: 'x', streamSuffix: '_sub',
  cameras: [{ id: 'front_door', label: 'Front door' }, { id: 'driveway', label: 'Driveway' }], doorbell: 'front_door',
};

describe('the doorbell settings', () => {
  test('the doorbell camera must be one of the listed cameras', () => {
    const env = {
      BURROW_FRIGATE_URL: 'https://127.0.0.1:8971', BURROW_FRIGATE_USER: 'wall', BURROW_FRIGATE_PASSWORD: 'x',
      BURROW_FRIGATE_CAMERAS: 'front_door,driveway', BURROW_FRIGATE_DOORBELL_CAMERA: 'front_door',
    };
    expect(frigateConfig(env)?.doorbell).toBe('front_door');
    expect(frigateConfig({ ...env, BURROW_FRIGATE_DOORBELL_CAMERA: 'kitchen' })?.doorbell).toBeUndefined();
  });

  test('the sensor must be a binary_sensor', () => {
    expect(doorbellEntity({ BURROW_DOORBELL_ENTITY: 'binary_sensor.front_door_visitor' })).toBe('binary_sensor.front_door_visitor');
    expect(doorbellEntity({ BURROW_DOORBELL_ENTITY: 'lock.front_door' })).toBeNull();
    expect(doorbellEntity({})).toBeNull();
  });

  test('the doorbell streams its main stream (sound); the others keep the suffix', () => {
    expect(livePath(CONFIG, 'front_door')).toBe('/live/mse/api/ws?src=front_door');
    expect(livePath(CONFIG, 'driveway')).toBe('/live/mse/api/ws?src=driveway_sub');
    expect(frigatePathAllowed(CONFIG, 'GET', '/live/mse/api/ws?src=front_door')).toBe(true);
    expect(frigatePathAllowed(CONFIG, 'GET', '/live/mse/api/ws?src=front_door_sub')).toBe(false);
    expect(frigatePathAllowed(CONFIG, 'GET', '/live/mse/api/ws?src=driveway')).toBe(false);
  });
});

describe('a press', () => {
  test('the first reading is never a press; off to on is; a new change time while on is', () => {
    expect(isNewPress(null, { on: true, since: 'a' })).toBe(false);
    expect(isNewPress({ on: false, since: null }, { on: true, since: 'a' })).toBe(false);
    expect(isNewPress({ on: false, since: 'a' }, { on: true, since: 'b' })).toBe(true);
    expect(isNewPress({ on: true, since: 'b' }, { on: true, since: 'b' })).toBe(false);
    expect(isNewPress({ on: true, since: 'b' }, { on: true, since: 'c' })).toBe(true);
    expect(isNewPress({ on: true, since: 'c' }, { on: false, since: 'd' })).toBe(false);
  });

  test('the sensor in the wall\'s words', () => {
    const house = { getState: (id: string) => (id === 'binary_sensor.bell' ? { entity_id: id, state: 'on', attributes: {}, last_changed: '2026-03-10T15:00:00+00:00' } : undefined) };
    expect(bellView(house as never, 'binary_sensor.bell')).toEqual({ on: true, since: '2026-03-10T15:00:00+00:00' });
    expect(bellView(house as never, null)).toEqual({ on: false, since: null });
    expect(bellView(undefined, 'binary_sensor.bell')).toEqual({ on: false, since: null });
  });
});

describe('the routes', () => {
  let dir: string;
  let app: ReturnType<typeof createApp>;
  const saved = process.env.BURROW_DOORBELL_ENTITY;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'burrow-bell-'));
    app = createApp(join(dir, 'burrow.sqlite'));
    setFrigateWall(new FrigateWall(CONFIG, (async () => Response.json([])) as never));
    configureHomeAssistant({
      getState: (id: string) => (id === 'binary_sensor.front_door_visitor' ? { entity_id: id, state: 'on', attributes: {}, last_changed: '2026-03-10T15:00:00+00:00' } : undefined),
    } as unknown as HomeAssistantClient);
  });
  afterAll(() => {
    setFrigateWall(undefined);
    configureHomeAssistant(null);
    if (saved === undefined) delete process.env.BURROW_DOORBELL_ENTITY; else process.env.BURROW_DOORBELL_ENTITY = saved;
    app.db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const get = (path: string) => app.fetch(new Request(`http://localhost/api/panel/m/map${path}`), '127.0.0.1');

  test('with no sensor named there is no doorbell, and the watch reports none', async () => {
    delete process.env.BURROW_DOORBELL_ENTITY;
    expect((await (await get('/cameras')).json()).doorbell).toBeNull();
    expect((await (await get('/watch')).json()).bell).toEqual({ on: false, since: null });
  });

  test('with the sensor named, the wall learns the doorbell camera and its press', async () => {
    process.env.BURROW_DOORBELL_ENTITY = 'binary_sensor.front_door_visitor';
    expect((await (await get('/cameras')).json()).doorbell).toBe('front_door');
    expect((await (await get('/watch')).json()).bell).toEqual({ on: true, since: '2026-03-10T15:00:00+00:00' });
  });
});
