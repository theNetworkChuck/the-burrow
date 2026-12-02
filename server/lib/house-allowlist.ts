/**
 * An optional server-side allowlist for Home Assistant.
 *
 * Home Assistant has no per-entity permissions: even a non-admin token can call
 * `lock.unlock` or `alarm_control_panel.alarm_disarm`. When
 * BURROW_HASS_ALLOWLIST names a JSON file, the environment's one
 * HomeAssistantClient (server/ha.ts `sharedHomeAssistant`) asks the gate built
 * here before every REST request and every socket message, and keeps no state
 * for an entity the file does not name. No route, lane or future caller can then
 * reach a service, an entity or an endpoint that is not written in the file,
 * whatever it sends.
 *
 * The file (see data/ha-allowlist.example.json):
 *
 *   {
 *     "entities": {
 *       "light.kitchen": ["turn_on", "turn_off"],
 *       "media_player.living_room": ["media_play_pause", "volume_set", "volume_mute", "sonos.get_queue"],
 *       "lock.front_door": []
 *     },
 *     "volumeMost": 0.4,
 *     "registries": false
 *   }
 *
 * - `entities`: each entity the Burrow may read, with the services it may call
 *   on it. A bare service name is in the entity's own domain; `domain.service`
 *   names another domain. An empty list means status only.
 * - `volumeMost` (optional, 0 to 1): the highest `volume_level` a
 *   `volume_set` may send.
 * - `registries` (optional, default false): whether the entity and device
 *   registry reads (names only, used by the Map) may go over the socket.
 *
 * Unset, the client is ungated, exactly as before. Set to a file that cannot be
 * read or parsed, the gate refuses everything (fail closed) and says why once.
 * Intents (`/api/intent/handle`) are never allowed while the gate is on, so wall
 * timers stay the wall's own (server/modules/map/timer-start.ts).
 */
import { readFileSync } from 'node:fs';

export type HouseAllowlist = {
  /** entity_id -> the services it may call, as [domain, service] pairs. */
  entities: ReadonlyMap<string, readonly (readonly [string, string])[]>;
  volumeMost: number;
  registries: boolean;
};

export type HouseGate = {
  request: (method: string, path: string, body: unknown) => boolean;
  socket: (text: string) => boolean;
  entity: (entityId: string) => boolean;
};

const ENTITY_ID = /^[a-z0-9_]+\.[a-z0-9_]+$/;
const SERVICE = /^(?:([a-z0-9_]+)\.)?([a-z0-9_]+)$/;
/** Body keys that address other entities than entity_id names; never allowed. */
const TARGET_KEYS = ['area_id', 'device_id', 'floor_id', 'label_id', 'target'];

/** The allowlist from its JSON text; throws on anything malformed. */
export function parseHouseAllowlist(text: string): HouseAllowlist {
  const raw = JSON.parse(text) as unknown;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('the allowlist must be a JSON object');
  const r = raw as Record<string, unknown>;
  for (const key of Object.keys(r)) if (!['entities', 'volumeMost', 'registries'].includes(key)) throw new Error(`unknown key "${key}"`);
  if (!r.entities || typeof r.entities !== 'object' || Array.isArray(r.entities)) throw new Error('"entities" must be an object');
  const entities = new Map<string, (readonly [string, string])[]>();
  for (const [id, services] of Object.entries(r.entities as Record<string, unknown>)) {
    if (!ENTITY_ID.test(id)) throw new Error(`"${id}" is not an entity id`);
    if (!Array.isArray(services)) throw new Error(`"${id}" must list its services (an empty list for status only)`);
    const domain = id.split('.')[0]!;
    entities.set(id, services.map((s) => {
      const m = typeof s === 'string' ? SERVICE.exec(s) : null;
      if (!m) throw new Error(`"${String(s)}" on "${id}" is not a service name`);
      return [m[1] ?? domain, m[2]!] as const;
    }));
  }
  const volumeMost = r.volumeMost === undefined ? 1 : r.volumeMost;
  if (typeof volumeMost !== 'number' || !Number.isFinite(volumeMost) || volumeMost < 0 || volumeMost > 1) throw new Error('"volumeMost" must be a number from 0 to 1');
  if (r.registries !== undefined && typeof r.registries !== 'boolean') throw new Error('"registries" must be true or false');
  return { entities, volumeMost, registries: r.registries === true };
}

/** One service call: a listed service on a listed entity, no other target, and a volume under the ceiling. */
export function serviceAllowed(list: HouseAllowlist, domain: string, service: string, body: unknown): boolean {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.getPrototypeOf(body) !== Object.prototype) return false;
  const data = body as Record<string, unknown>;
  if (typeof data.entity_id !== 'string') return false;
  const services = list.entities.get(data.entity_id);
  if (!services?.some(([d, s]) => d === domain && s === service)) return false;
  if (TARGET_KEYS.some((key) => key in data)) return false;
  if ('volume_level' in data && (typeof data.volume_level !== 'number' || !Number.isFinite(data.volume_level)
    || data.volume_level < 0 || data.volume_level > list.volumeMost)) return false;
  return true;
}

/**
 * One REST request: the state reads (the whole-state bootstrap is filtered on
 * arrival), album art for a listed entity, and listed service calls, with
 * `?return_response` allowed only on a listed call. Nothing else: no intents,
 * templates, history, camera proxies or config.
 */
export function requestAllowed(list: HouseAllowlist, method: string, path: string, body: unknown): boolean {
  let url: URL;
  try { url = new URL(path, 'http://house.invalid'); } catch { return false; }
  if (url.hash) return false;
  const parts = url.pathname.split('/').map((part) => { try { return decodeURIComponent(part); } catch { return '\u0000'; } });
  const verb = method.toUpperCase();
  if (verb === 'GET') {
    if (url.search) return false;
    if (url.pathname === '/api/states') return true;
    if (parts.length === 4 && parts[1] === 'api' && parts[2] === 'states') return list.entities.has(parts[3]!);
    if (parts.length === 4 && parts[1] === 'api' && parts[2] === 'media_player_proxy') return list.entities.has(parts[3]!);
    return false;
  }
  if (verb === 'POST' && parts.length === 5 && parts[1] === 'api' && parts[2] === 'services') {
    if (url.search && url.search !== '?return_response') return false;
    let data: unknown = body;
    if (typeof body === 'string') { try { data = JSON.parse(body); } catch { return false; } }
    return serviceAllowed(list, parts[3]!, parts[4]!, data);
  }
  return false;
}

/** One socket message: sign in, follow state changes, the heartbeat, and the registries when the file allows them. */
export function socketAllowed(list: HouseAllowlist, text: string): boolean {
  let message: unknown;
  try { message = JSON.parse(text); } catch { return false; }
  if (!message || typeof message !== 'object' || Array.isArray(message)) return false;
  const m = message as Record<string, unknown>;
  const keys = Object.keys(m).toSorted().join();
  if (m.type === 'auth') return keys === 'access_token,type';
  if (m.type === 'ping') return keys === 'id,type';
  if (m.type === 'subscribe_events') return keys === 'event_type,id,type' && m.event_type === 'state_changed';
  if (m.type === 'config/entity_registry/list_for_display' || m.type === 'config/device_registry/list') return list.registries && keys === 'id,type';
  return false;
}

export function gateFor(list: HouseAllowlist | null): HouseGate {
  // A file that could not be read is a gate that refuses everything.
  if (!list) return { request: () => false, socket: () => false, entity: () => false };
  return {
    request: (method, path, body) => requestAllowed(list, method, path, body),
    socket: (text) => socketAllowed(list, text),
    entity: (entityId) => list.entities.has(entityId),
  };
}

/** Whether BURROW_HASS_ALLOWLIST is set (the gate is on, even if its file is broken). */
export function houseAllowlistActive(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.BURROW_HASS_ALLOWLIST?.trim());
}

/** The gate for the environment's client: undefined when BURROW_HASS_ALLOWLIST is unset. */
export function environmentHouseGate(env: Record<string, string | undefined> = process.env): HouseGate | undefined {
  const path = env.BURROW_HASS_ALLOWLIST?.trim();
  if (!path) return undefined;
  try {
    return gateFor(parseHouseAllowlist(readFileSync(path, 'utf8')));
  } catch (err) {
    console.error(`BURROW_HASS_ALLOWLIST (${path}) could not be used, so Home Assistant is refused everything: ${(err as Error).message}`);
    return gateFor(null);
  }
}
