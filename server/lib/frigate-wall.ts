/**
 * The wall's outdoor cameras, relayed from Frigate (optional).
 *
 * The Frigate login (`BURROW_FRIGATE_URL`, `BURROW_FRIGATE_USER`,
 * `BURROW_FRIGATE_PASSWORD`) stays on this server. Best practice is a Frigate
 * user whose role may see only the cameras in `BURROW_FRIGATE_CAMERAS`
 * (Frigate 0.16+ roles), but that role can still read /api/config and more, so
 * this server asks Frigate for exactly three things and nothing else:
 *
 * - a still of one listed camera (`/api/<camera>/latest.jpg?height=<h>`);
 * - the alert review list filtered to the listed cameras (`/api/review`);
 * - the MSE live stream of one listed camera (`/live/mse/api/ws?src=<stream>`).
 *
 * Every address is built here from a camera name checked against the list and
 * then checked again by `frigatePathAllowed` in the one function that talks to
 * Frigate, so /api/config, /api/go2rtc/*, logs and every other endpoint are
 * unreachable from the wall whatever it sends. The browser only ever sees
 * `/api/panel/m/map/...` addresses on this server: no Frigate URL, cookie or
 * password reaches it, and a review comes back as its camera and id alone.
 *
 * With any of the four settings unset, the cameras are off and the wall looks
 * exactly as it does without them.
 */
import type { ServerWebSocket } from 'bun';
import { hasUntrustedProxyHeader, inNets, wallNets } from './nets.ts';

/** Frigate's own rule for camera names. */
const CAMERA_NAME = /^[A-Za-z0-9_-]{1,64}$/;

export type WallCamera = { id: string; label: string };

/** Still heights the wall asks for (the card, the grid, a full screen). */
export const STILL_HEIGHTS = [360, 540, 720] as const;
export type StillHeight = (typeof STILL_HEIGHTS)[number];

export type FrigateConfig = {
  url: URL;
  user: string;
  password: string;
  cameras: readonly WallCamera[];
  /** Appended to a camera's name for its go2rtc live stream (for example `_sub`); empty by default. */
  streamSuffix: string;
  /** The listed camera at the front door (BURROW_FRIGATE_DOORBELL_CAMERA): its live stream is the main one, with sound. */
  doorbell?: string;
};

function labelOf(id: string): string {
  return id.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * `BURROW_FRIGATE_CAMERAS`: a comma-separated list of Frigate camera names in
 * the wall's order, each optionally with its label (`driveway=Driveway`).
 * Names that are not Frigate camera names are dropped.
 */
export function parseWallCameras(raw: string | undefined): WallCamera[] {
  const seen = new Set<string>();
  const cameras: WallCamera[] = [];
  for (const part of (raw ?? '').split(',')) {
    const [name = '', ...rest] = part.split('=');
    const id = name.trim();
    const label = rest.join('=').trim() || labelOf(id);
    if (!CAMERA_NAME.test(id) || seen.has(id) || label.length > 40) continue;
    seen.add(id);
    cameras.push({ id, label });
  }
  return cameras;
}

/** The Frigate login and cameras from the environment, or null when any is not set. */
export function frigateConfig(env: Record<string, string | undefined> = process.env): FrigateConfig | null {
  const raw = env.BURROW_FRIGATE_URL?.trim();
  const user = env.BURROW_FRIGATE_USER?.trim();
  const pass = env.BURROW_FRIGATE_PASSWORD;
  const cameras = parseWallCameras(env.BURROW_FRIGATE_CAMERAS);
  const streamSuffix = env.BURROW_FRIGATE_STREAM_SUFFIX?.trim() ?? '';
  const bell = env.BURROW_FRIGATE_DOORBELL_CAMERA?.trim();
  const doorbell = bell && cameras.some((c) => c.id === bell) ? bell : undefined;
  if (!raw || !user || !pass || cameras.length === 0) return null;
  if (streamSuffix && !CAMERA_NAME.test(streamSuffix)) return null;
  try {
    const url = new URL(raw);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password || url.pathname !== '/') return null;
    return { url, user, password: pass, cameras, streamSuffix, ...(doorbell ? { doorbell } : {}) };
  } catch { return null; }
}

export function isWallCamera(config: Pick<FrigateConfig, 'cameras'>, value: unknown): value is string {
  return typeof value === 'string' && config.cameras.some((c) => c.id === value);
}

export function reviewPath(config: Pick<FrigateConfig, 'cameras'>): string {
  return `/api/review?cameras=${config.cameras.map((c) => c.id).join(',')}&severity=alert&limit=10`;
}

export function stillPath(camera: string, height: StillHeight): string {
  return `/api/${camera}/latest.jpg?height=${height}`;
}

/**
 * The go2rtc stream for a camera's live view: its name plus the configured
 * suffix. The doorbell camera always uses its own name, the main stream, which
 * carries the porch's sound.
 */
export function liveStream(config: Pick<FrigateConfig, 'streamSuffix' | 'doorbell'>, camera: string): string {
  return camera === config.doorbell ? camera : `${camera}${config.streamSuffix}`;
}

export function livePath(config: Pick<FrigateConfig, 'streamSuffix' | 'doorbell'>, camera: string): string {
  return `/live/mse/api/ws?src=${encodeURIComponent(liveStream(config, camera))}`;
}

/** The only Frigate addresses this server may ask for. */
export function frigatePathAllowed(config: Pick<FrigateConfig, 'cameras' | 'streamSuffix' | 'doorbell'>, method: string, path: string): boolean {
  if (method === 'POST') return path === '/api/login';
  if (method !== 'GET') return false;
  if (path === reviewPath(config)) return true;
  for (const { id } of config.cameras) {
    if (path === livePath(config, id)) return true;
    for (const height of STILL_HEIGHTS) if (path === stillPath(id, height)) return true;
  }
  return false;
}

/** Frigate's own certificate on 8971 is self-signed: accepted only when Frigate is this host. */
function tlsFor(url: URL): { rejectUnauthorized: boolean } | undefined {
  if (url.protocol !== 'https:') return undefined;
  return { rejectUnauthorized: !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) };
}

export class FrigateRefused extends Error {
  constructor() { super('That camera address is not on the wall’s list.'); }
}

export type FrigateFetch = (url: URL, init: RequestInit & { tls?: { rejectUnauthorized: boolean } }) => Promise<Response>;

/**
 * The wall's one Frigate session: logs in on first use and again after a 401
 * or 12 hours (Frigate's token lasts 24 by default), and only ever asks for an
 * address `frigatePathAllowed` passes.
 */
export class FrigateWall {
  private cookie: string | null = null;
  private loggedInAt = 0;
  private login: Promise<string> | null = null;
  constructor(readonly config: FrigateConfig, private readonly fetchFn: FrigateFetch = fetch as FrigateFetch, private readonly now: () => number = Date.now) {}

  private async session(fresh = false): Promise<string> {
    if (!fresh && this.cookie && this.now() - this.loggedInAt < 12 * 3_600_000) return this.cookie;
    this.login ??= (async () => {
      const { user, password } = this.config;
      const response = await this.raw('POST', '/api/login', {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ user, password }),
      });
      const issued = response.headers.getSetCookie().map((c) => /^frigate_token=([^;]+)/.exec(c)?.[1]).find(Boolean);
      if (!response.ok || !issued) throw new Error(`Frigate login failed (${response.status})`);
      this.cookie = `frigate_token=${issued}`;
      this.loggedInAt = this.now();
      return this.cookie;
    })().finally(() => { this.login = null; });
    return this.login;
  }

  private raw(method: string, path: string, init: RequestInit = {}): Promise<Response> {
    if (!frigatePathAllowed(this.config, method, path)) throw new FrigateRefused();
    const url = new URL(path, this.config.url);
    if (url.origin !== this.config.url.origin) throw new FrigateRefused();
    return this.fetchFn(url, { ...init, method, redirect: 'error', tls: tlsFor(this.config.url), signal: AbortSignal.timeout(8_000) });
  }

  /** One allowed GET with the session cookie; one fresh login on a 401. */
  async get(path: string): Promise<Response> {
    if (!frigatePathAllowed(this.config, 'GET', path)) throw new FrigateRefused();
    let response = await this.raw('GET', path, { headers: { cookie: await this.session() } });
    if (response.status === 401) response = await this.raw('GET', path, { headers: { cookie: await this.session(true) } });
    return response;
  }

  /** The cookie and address for one camera's live socket (the relay below opens it). */
  async live(camera: string): Promise<{ url: URL; cookie: string; tls?: { rejectUnauthorized: boolean } }> {
    const path = livePath(this.config, camera);
    if (!isWallCamera(this.config, camera) || !frigatePathAllowed(this.config, 'GET', path)) throw new FrigateRefused();
    const url = new URL(path, this.config.url);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    return { url, cookie: await this.session(), tls: tlsFor(this.config.url) };
  }
}

let shared: { key: string; wall: FrigateWall } | null = null;
let handedIn: FrigateWall | null | undefined;

/** The environment's Frigate session, or null when the cameras are not configured. */
export function frigateWall(): FrigateWall | null {
  if (handedIn !== undefined) return handedIn;
  const config = frigateConfig();
  if (!config) return null;
  const key = JSON.stringify([config.url.href, config.user, config.cameras, config.streamSuffix, config.doorbell ?? null]);
  if (shared?.key !== key) shared = { key, wall: new FrigateWall(config) };
  return shared.wall;
}

/** Tests: hand in a session, null for none, undefined to go back to the environment's. */
export function setFrigateWall(wall: FrigateWall | null | undefined): void {
  handedIn = wall;
  forgetAlert();
}

// ── the alert watch ──

export type WallAlert = { camera: string; id: string };

const REVIEW_FRESH_MS = 2_500;
let review: { at: number; alert: WallAlert | null; reading: Promise<WallAlert | null> | null } = { at: 0, alert: null, reading: null };

/** The newest confirmed alert (severity alert) still in progress on a listed camera, from a review list. */
export function activeAlert(config: Pick<FrigateConfig, 'cameras'>, list: unknown): WallAlert | null {
  if (!Array.isArray(list)) return null;
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (r.severity !== 'alert' || r.end_time !== null || !isWallCamera(config, r.camera) || typeof r.id !== 'string' || !/^[A-Za-z0-9._-]{1,64}$/.test(r.id)) continue;
    return { camera: r.camera, id: r.id };
  }
  return null;
}

/** The alert in progress now, read at most every REVIEW_FRESH_MS however many walls ask; null on any failure. */
export async function currentAlert(wall: FrigateWall | null = frigateWall(), now = Date.now()): Promise<WallAlert | null> {
  if (!wall) return null;
  if (now - review.at < REVIEW_FRESH_MS) return review.alert;
  review.reading ??= (async () => {
    try {
      const response = await wall.get(reviewPath(wall.config));
      return response.ok ? activeAlert(wall.config, await response.json()) : null;
    } catch { return null; }
  })().then((alert) => { review = { at: Date.now(), alert, reading: null }; return alert; });
  return review.reading;
}

export function forgetAlert(): void {
  review = { at: 0, alert: null, reading: null };
}

// ── the live relay ──

/** One wall socket's data: the camera it asked for and its Frigate socket once open. */
export type LiveSocketData = { kind: 'frigate-live'; camera: string; upstream?: WebSocket; queue: (string | ArrayBuffer | Uint8Array)[] };

/** What the wall may send up the stream: go2rtc's MSE request with a codec list, nothing else. */
export function liveMessageAllowed(text: string): boolean {
  if (text.length > 1_000) return false;
  try {
    const m = JSON.parse(text) as Record<string, unknown>;
    return !!m && typeof m === 'object' && Object.keys(m).toSorted().join() === 'type,value' && m.type === 'mse'
      && typeof m.value === 'string' && /^[A-Za-z0-9.,_ -]{0,800}$/.test(m.value);
  } catch { return false; }
}

/** The wall's live path for a camera: `/api/panel/m/map/live/<camera>`; null for anything else. */
export function liveCameraFromPath(path: string, wall: FrigateWall | null = frigateWall()): string | null {
  const m = /^\/api\/panel\/m\/map\/live\/([A-Za-z0-9_-]+)$/.exec(path);
  return m && wall && isWallCamera(wall.config, m[1]) ? m[1]! : null;
}

/**
 * Whether a request may open a camera's live socket: a websocket upgrade from
 * the wall's own networks, with no untrusted proxy header, the same origin, and
 * a host on BURROW_ALLOWED_HOSTS when that is set (the gates /api/panel has).
 * Answers the HTTP status to refuse with, or null to upgrade.
 */
export function liveUpgradeRefusal(req: Request, ip: string): number | null {
  if (req.method !== 'GET' || req.headers.get('upgrade')?.toLowerCase() !== 'websocket') return 400;
  if (req.headers.has('cf-connecting-ip') || hasUntrustedProxyHeader(req)) return 404;
  const site = req.headers.get('sec-fetch-site');
  if (site === 'same-site' || site === 'cross-site') return 403;
  const origin = req.headers.get('origin');
  const host = req.headers.get('host');
  try { if (origin && new URL(origin).host !== host) return 403; } catch { return 403; }
  const allowedHosts = process.env.BURROW_ALLOWED_HOSTS;
  if (allowedHosts !== undefined && !allowedHosts.split(',').map((h) => h.trim().toLowerCase()).includes((host ?? '').toLowerCase())) return 421;
  if (!inNets(ip, wallNets() ?? '127.0.0.1,::1')) return 404;
  if (!frigateWall()) return 404;
  return null;
}

/** Bun's websocket handlers for the live relay: each wall socket opens one Frigate socket and passes MSE through. */
export const liveSocket = {
  async open(ws: ServerWebSocket<LiveSocketData>) {
    const wall = frigateWall();
    if (!wall) { ws.close(1011, 'no cameras'); return; }
    try {
      const { url, cookie, tls } = await wall.live(ws.data.camera);
      // Bun's WebSocket takes headers and tls (not in the DOM type).
      const Ctor = WebSocket as unknown as new (url: URL, options: unknown) => WebSocket;
      const upstream = new Ctor(url, { headers: { cookie }, tls });
      upstream.binaryType = 'arraybuffer';
      ws.data.upstream = upstream;
      upstream.onopen = () => { for (const m of ws.data.queue.splice(0)) upstream.send(m); };
      upstream.onmessage = (event) => { ws.send(event.data as string | ArrayBuffer); };
      upstream.onclose = () => ws.close();
      upstream.onerror = () => ws.close();
    } catch { ws.close(1011, 'camera unavailable'); }
  },
  message(ws: ServerWebSocket<LiveSocketData>, message: string | Buffer) {
    if (typeof message !== 'string' || !liveMessageAllowed(message)) { ws.close(1008, 'not allowed'); return; }
    const upstream = ws.data.upstream;
    if (upstream?.readyState === WebSocket.OPEN) upstream.send(message);
    else ws.data.queue.push(message);
  },
  close(ws: ServerWebSocket<LiveSocketData>) {
    ws.data.upstream?.close();
  },
};
