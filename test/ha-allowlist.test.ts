/**
 * The optional Home Assistant allowlist (server/lib/house-allowlist.ts) and its
 * gate on the HA client (server/ha.ts). Unlocking, disarming, an entity off the
 * list and a service the list does not name must all be refused before anything
 * reaches Home Assistant; with no list the client is ungated.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HAGateRefused, HomeAssistantClient, type HAState } from '../server/ha.ts';
import {
  environmentHouseGate, gateFor, houseAllowlistActive, parseHouseAllowlist, requestAllowed, serviceAllowed, socketAllowed,
} from '../server/lib/house-allowlist.ts';
import { isStandaloneTimers } from '../server/modules/map/timer-start.ts';

const LIST = parseHouseAllowlist(JSON.stringify({
  entities: {
    'light.kitchen': ['turn_on', 'turn_off'],
    'media_player.living_room': ['media_play_pause', 'volume_set', 'sonos.get_queue'],
    'script.dinner_bell': ['turn_on'],
    'weather.forecast_home': ['get_forecasts'],
    'lock.front_door': [],
    'alarm_control_panel.home': [],
  },
  volumeMost: 0.4,
}));

type Sent = { method: string; path: string; body: unknown };
const STATES: HAState[] = [
  { entity_id: 'light.kitchen', state: 'off', attributes: { supported_color_modes: ['brightness'] } },
  { entity_id: 'lock.front_door', state: 'locked', attributes: {} },
  { entity_id: 'light.basement', state: 'on', attributes: {} },
  { entity_id: 'camera.porch', state: 'idle', attributes: {} },
];

function client(sent: Sent[], gate = gateFor(LIST)): HomeAssistantClient {
  const fakeFetch = (async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = new URL(String(input));
    sent.push({ method: init?.method ?? 'GET', path: url.pathname + url.search, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url.pathname === '/api/states') return Response.json(STATES);
    return Response.json([]);
  }) as typeof fetch;
  // A socket that never opens: these tests read states over REST only.
  class QuietSocket { readyState = 3; onopen = null; onmessage = null; onerror = null; onclose = null; send() {} close() {} }
  return new HomeAssistantClient('http://house.test:8123', 'token', { fetch: fakeFetch, gate, WebSocket: QuietSocket as never });
}

describe('the allowlist file', () => {
  test('malformed files are refused with a reason', () => {
    expect(() => parseHouseAllowlist('[]')).toThrow(/object/);
    expect(() => parseHouseAllowlist('{"entities":{"Kitchen light":[]}}')).toThrow(/entity id/);
    expect(() => parseHouseAllowlist('{"entities":{"light.kitchen":"turn_on"}}')).toThrow(/services/);
    expect(() => parseHouseAllowlist('{"entities":{},"volumeMost":2}')).toThrow(/volumeMost/);
    expect(() => parseHouseAllowlist('{"entities":{},"extra":1}')).toThrow(/unknown key/);
  });

  test('the example file in data/ parses', () => {
    const list = parseHouseAllowlist(readFileSync(join(import.meta.dir, '..', 'data/ha-allowlist.example.json'), 'utf8'));
    expect(list.entities.has('lock.front_door')).toBe(true);
    expect(list.entities.get('lock.front_door')).toEqual([]);
  });
});

describe('the allowlist refuses what the file leaves off', () => {
  test('unlock, disarm and a cover are never callable; status entities call nothing', () => {
    expect(serviceAllowed(LIST, 'lock', 'unlock', { entity_id: 'lock.front_door' })).toBe(false);
    expect(serviceAllowed(LIST, 'alarm_control_panel', 'alarm_disarm', { entity_id: 'alarm_control_panel.home', code: '1234' })).toBe(false);
    expect(serviceAllowed(LIST, 'cover', 'open_cover', { entity_id: 'cover.garage' })).toBe(false);
    expect(requestAllowed(LIST, 'POST', '/api/services/lock/unlock', JSON.stringify({ entity_id: 'lock.front_door' }))).toBe(false);
  });

  test('another entity, a list of entities or another target is refused', () => {
    expect(serviceAllowed(LIST, 'light', 'turn_on', { entity_id: 'light.basement' })).toBe(false);
    expect(serviceAllowed(LIST, 'light', 'turn_on', { entity_id: ['light.kitchen', 'light.basement'] })).toBe(false);
    expect(serviceAllowed(LIST, 'light', 'turn_on', { entity_id: 'light.kitchen', area_id: 'basement' })).toBe(false);
    expect(serviceAllowed(LIST, 'light', 'turn_on', { entity_id: 'light.kitchen', target: { entity_id: 'lock.front_door' } })).toBe(false);
    expect(serviceAllowed(LIST, 'light', 'toggle', { entity_id: 'light.kitchen' })).toBe(false);
  });

  test('listed calls pass, volume stops at volumeMost, and cross-domain services are named in full', () => {
    expect(serviceAllowed(LIST, 'light', 'turn_on', { entity_id: 'light.kitchen', brightness: 128 })).toBe(true);
    expect(serviceAllowed(LIST, 'media_player', 'volume_set', { entity_id: 'media_player.living_room', volume_level: 0.4 })).toBe(true);
    expect(serviceAllowed(LIST, 'media_player', 'volume_set', { entity_id: 'media_player.living_room', volume_level: 0.41 })).toBe(false);
    expect(serviceAllowed(LIST, 'sonos', 'get_queue', { entity_id: 'media_player.living_room' })).toBe(true);
    expect(serviceAllowed(LIST, 'media_player', 'get_queue', { entity_id: 'media_player.living_room' })).toBe(false);
  });

  test('only state reads, album art and listed service calls leave; never an intent, camera proxy or template', () => {
    expect(requestAllowed(LIST, 'GET', '/api/states', null)).toBe(true);
    expect(requestAllowed(LIST, 'GET', '/api/states/lock.front_door', null)).toBe(true);
    expect(requestAllowed(LIST, 'GET', '/api/states/light.basement', null)).toBe(false);
    expect(requestAllowed(LIST, 'GET', '/api/media_player_proxy/media_player.living_room', null)).toBe(true);
    expect(requestAllowed(LIST, 'GET', '/api/camera_proxy/camera.porch', null)).toBe(false);
    expect(requestAllowed(LIST, 'GET', '/api/config', null)).toBe(false);
    expect(requestAllowed(LIST, 'POST', '/api/intent/handle', '{}')).toBe(false);
    expect(requestAllowed(LIST, 'POST', '/api/template', '{"template":"{{ states }}"}')).toBe(false);
    expect(requestAllowed(LIST, 'POST', '/api/services/weather/get_forecasts?return_response', JSON.stringify({ entity_id: 'weather.forecast_home', type: 'daily' }))).toBe(true);
    expect(requestAllowed(LIST, 'POST', '/api/services/weather/get_forecasts?other=1', JSON.stringify({ entity_id: 'weather.forecast_home' }))).toBe(false);
  });

  test('the socket carries sign-in, state changes and the heartbeat; registries only when the file allows', () => {
    expect(socketAllowed(LIST, JSON.stringify({ type: 'auth', access_token: 't' }))).toBe(true);
    expect(socketAllowed(LIST, JSON.stringify({ id: 2, type: 'subscribe_events', event_type: 'state_changed' }))).toBe(true);
    expect(socketAllowed(LIST, JSON.stringify({ id: 2, type: 'subscribe_events', event_type: 'call_service' }))).toBe(false);
    expect(socketAllowed(LIST, JSON.stringify({ id: 3, type: 'call_service', domain: 'lock', service: 'unlock' }))).toBe(false);
    expect(socketAllowed(LIST, JSON.stringify({ id: 4, type: 'config/entity_registry/list_for_display' }))).toBe(false);
    const withRegistries = parseHouseAllowlist('{"entities":{},"registries":true}');
    expect(socketAllowed(withRegistries, JSON.stringify({ id: 4, type: 'config/entity_registry/list_for_display' }))).toBe(true);
  });
});

describe('the gated HA client', () => {
  test('refused calls never leave the Burrow; intents throw', async () => {
    const sent: Sent[] = [];
    const house = client(sent);
    await house.start();
    house.stop();
    const before = sent.length;
    expect((await house.callService('panel', 'lock.front_door', 'lock', 'unlock')).ok).toBe(false);
    expect((await house.callService('panel', 'alarm_control_panel.home', 'alarm_control_panel', 'alarm_disarm')).ok).toBe(false);
    expect((await house.callService('panel', 'light.basement', 'light', 'turn_on')).ok).toBe(false);
    await expect(house.timerIntent({ name: 'HassStartTimer', data: { minutes: 5 } } as never)).rejects.toThrow();
    expect(sent.length).toBe(before);
  });

  test('the client keeps no state for an entity off the list', async () => {
    const house = client([]);
    await house.start();
    house.stop();
    expect(house.getState('light.kitchen')?.state).toBe('off');
    expect(house.getState('light.basement')).toBeUndefined();
    expect(house.getState('camera.porch')).toBeUndefined();
  });

  test('a listed call goes through with its body, and a listed script with variables', async () => {
    const sent: Sent[] = [];
    const house = client(sent);
    await house.start();
    house.stop();
    expect((await house.callService('panel', 'light.kitchen', 'light', 'turn_on', { data: { brightness: 51 }, momentary: true })).ok).toBe(true);
    expect(sent.at(-1)).toEqual({ method: 'POST', path: '/api/services/light/turn_on', body: { brightness: 51, entity_id: 'light.kitchen' } });
    expect((await house.runScript('script.dinner_bell', { who: 'everyone' })).ok).toBe(true);
    await expect(house.runScript('script.other', { who: 'x' })).rejects.toBeInstanceOf(HAGateRefused);
  });

  test('with no gate the client is as before', async () => {
    const sent: Sent[] = [];
    const house = new HomeAssistantClient('http://house.test:8123', 'token', {
      fetch: (async () => Response.json(STATES)) as unknown as typeof fetch,
      WebSocket: class { readyState = 3; onopen = null; onmessage = null; onerror = null; onclose = null; send() {} close() {} } as never,
    });
    await house.start();
    house.stop();
    expect(house.getState('light.basement')?.state).toBe('on');
    expect(sent).toEqual([]);
  });
});

describe('the environment setting', () => {
  const saved = process.env.BURROW_HASS_ALLOWLIST;
  afterEach(() => {
    if (saved === undefined) delete process.env.BURROW_HASS_ALLOWLIST;
    else process.env.BURROW_HASS_ALLOWLIST = saved;
  });

  test('unset means no gate; a broken file refuses everything', () => {
    delete process.env.BURROW_HASS_ALLOWLIST;
    expect(environmentHouseGate()).toBeUndefined();
    expect(houseAllowlistActive()).toBe(false);
    const tmp = mkdtempSync(join(tmpdir(), 'burrow-ha-allowlist-'));
    try {
      writeFileSync(join(tmp, 'broken.json'), '{ not json');
      process.env.BURROW_HASS_ALLOWLIST = join(tmp, 'broken.json');
      const gate = environmentHouseGate()!;
      expect(gate.request('GET', '/api/states', null)).toBe(false);
      expect(gate.socket(JSON.stringify({ type: 'auth', access_token: 't' }))).toBe(false);
      writeFileSync(join(tmp, 'good.json'), '{"entities":{"light.kitchen":["turn_on"]}}');
      process.env.BURROW_HASS_ALLOWLIST = join(tmp, 'good.json');
      expect(environmentHouseGate()!.request('POST', '/api/services/light/turn_on', '{"entity_id":"light.kitchen"}')).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('with the allowlist on, wall timers stay the wall\'s own', () => {
    process.env.BURROW_HASS_ALLOWLIST = '/nonexistent/allowlist.json';
    const demo = process.env.BURROW_DEMO_MODE;
    process.env.BURROW_DEMO_MODE = 'on';
    try {
      expect(isStandaloneTimers()).toBe(true);
    } finally {
      if (demo === undefined) delete process.env.BURROW_DEMO_MODE; else process.env.BURROW_DEMO_MODE = demo;
    }
  });
});
