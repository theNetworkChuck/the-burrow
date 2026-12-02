/**
 * The wall's side of the outdoor cameras (server/modules/map/wall-cameras.ts,
 * server/lib/frigate-wall.ts).
 *
 * The wall only ever talks to its own server: `/api/panel/m/map/...`. It never
 * sees a Frigate address or login. A camera's live view is a websocket on the
 * same server, which relays Frigate's go2rtc MSE stream.
 */
import { useEffect, useRef, useState } from 'react';
import { call } from '../../api.ts';

export type WallCamera = { id: string; label: string };
export type WallAlert = { camera: string; id: string };
export type WallBell = { on: boolean; since: string | null };

const BASE = '/api/panel/m/map';

export const cameraCalls = {
  cameras: () => call<{ cameras: WallCamera[]; doorbell?: string | null }>(`${BASE}/cameras`),
  watch: (signal?: AbortSignal) => call<{ alert: WallAlert | null; bell?: WallBell }>(`${BASE}/watch`, { signal }),
};

/** A camera's still on this server; `turn` changes the address so the image is read again. */
export function stillSrc(camera: string, height: 360 | 540 | 720, turn: number): string {
  return `${BASE}/camera/${encodeURIComponent(camera)}.jpg?h=${height}&t=${turn}`;
}

/** Columns for a mosaic of `count` stills: the smallest square grid that holds them. */
export function mosaicColumns(count: number): number {
  return Math.max(1, Math.ceil(Math.sqrt(count)));
}

/** The cameras the server offers; empty until read, and empty when the cameras are not configured. */
export function useWallCameras(): WallCamera[] {
  const [cameras, setCameras] = useState<WallCamera[]>([]);
  useEffect(() => {
    let live = true;
    const read = () => cameraCalls.cameras().then((answer) => { if (live) setCameras(answer.cameras); }).catch(() => {});
    void read();
    const timer = window.setInterval(read, 600_000);
    return () => { live = false; window.clearInterval(timer); };
  }, []);
  return cameras;
}

export const WATCH_MS = 2_000;

/** Reads the alert watch every WATCH_MS while the page is shown; a failed read keeps the last answer for 10 s, then none. */
export function useCameraAlert(on: boolean): WallAlert | null {
  const [alert, setAlert] = useState<WallAlert | null>(null);
  const goodAt = useRef(0);
  useEffect(() => {
    if (!on) { setAlert(null); return; }
    let live = true;
    let timer = 0;
    const read = async () => {
      if (document.visibilityState === 'visible') {
        try {
          const next = await cameraCalls.watch(AbortSignal.timeout(4_000));
          goodAt.current = Date.now();
          if (live) setAlert(next.alert);
        } catch {
          if (live && Date.now() - goodAt.current > 10_000) setAlert(null);
        }
      }
      if (live) timer = window.setTimeout(read, WATCH_MS);
    };
    void read();
    return () => { live = false; window.clearTimeout(timer); };
  }, [on]);
  return alert;
}

// ── the doorbell ──

/** The doorbell camera the server names (it needs both the camera and the sensor); null until read, or when unset. */
export function useDoorbellCamera(): string | null {
  const [camera, setCamera] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const read = () => cameraCalls.cameras().then((answer) => { if (live) setCamera(answer.doorbell ?? null); }).catch(() => {});
    void read();
    const timer = window.setInterval(read, 600_000);
    return () => { live = false; window.clearInterval(timer); };
  }, []);
  return camera;
}

/** Reads the doorbell from the watch every WATCH_MS while `on` and the page is shown. */
export function useBellReader(on: boolean): WallBell {
  const [bell, setBell] = useState<WallBell>({ on: false, since: null });
  useEffect(() => {
    if (!on) return;
    let live = true;
    let timer = 0;
    const read = async () => {
      if (document.visibilityState === 'visible') {
        try {
          const next = await cameraCalls.watch(AbortSignal.timeout(4_000));
          if (live && next.bell) setBell(next.bell);
        } catch { /* keep the last answer; a press is an edge, not a level */ }
      }
      if (live) timer = window.setTimeout(read, WATCH_MS);
    };
    void read();
    return () => { live = false; window.clearTimeout(timer); };
  }, [on]);
  return bell;
}

/**
 * Whether a change in the doorbell sensor is a new press: it went from off to
 * on, or turned on again with a new change time. The first reading is never a
 * press, so a sensor already on when the wall opens does not open the view.
 */
export function isNewPress(before: WallBell | null, now: WallBell): boolean {
  if (!before || before.since === null) return false;
  return now.on && (!before.on || before.since !== now.since);
}

export const DOORBELL_MS = 60_000;

/** True for DOORBELL_MS after a press, until `close`. */
export function useDoorbellPress(bell: WallBell): { open: boolean; close: () => void } {
  const [openUntil, setOpenUntil] = useState(0);
  const last = useRef<WallBell | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    const before = last.current;
    last.current = bell;
    if (isNewPress(before, bell)) setOpenUntil(Date.now() + DOORBELL_MS);
  }, [bell.on, bell.since]);
  useEffect(() => {
    if (openUntil <= Date.now()) return;
    const timer = window.setTimeout(() => tick((n) => n + 1), openUntil - Date.now() + 50);
    return () => window.clearTimeout(timer);
  }, [openUntil]);
  return { open: openUntil > Date.now(), close: () => setOpenUntil(0) };
}

// ── the live player (go2rtc's MSE protocol over this server's relay) ──

const CODECS = ['avc1.640029', 'avc1.64002A', 'avc1.640033', 'avc1.4D0029', 'avc1.42E01E', 'mp4a.40.2', 'mp4a.40.5'];

type MSCtor = { new (): MediaSource; isTypeSupported(type: string): boolean };

/** iPadOS 17.1+ has ManagedMediaSource (MediaSource is desktop only there); everything else MediaSource. */
function mediaSourceCtor(): { Ctor: MSCtor; managed: boolean } | null {
  const w = window as unknown as { ManagedMediaSource?: MSCtor; MediaSource?: MSCtor };
  if (w.ManagedMediaSource) return { Ctor: w.ManagedMediaSource, managed: true };
  if (w.MediaSource) return { Ctor: w.MediaSource, managed: false };
  return null;
}

export type LiveState = 'connecting' | 'playing' | 'failed';

/**
 * Plays one camera live into `video`. With `audio` the codec list offers AAC;
 * without it only video is asked for, so a silent card costs no audio. Keeps a
 * few seconds buffered and stays at the live edge. Returns the stop.
 */
export function playLive(video: HTMLVideoElement, camera: string, audio: boolean, onState: (state: LiveState) => void): () => void {
  const found = mediaSourceCtor();
  if (!found) { onState('failed'); return () => {}; }
  const { Ctor, managed } = found;
  const ms = new Ctor();
  let ws: WebSocket | null = null;
  let stopped = false;
  let url: string | null = null;
  const fail = () => { if (!stopped) onState('failed'); };
  ms.addEventListener('sourceopen', () => {
    if (stopped) return;
    const codecs = CODECS.filter((c) => (audio || !c.startsWith('mp4a')) && Ctor.isTypeSupported(`video/mp4; codecs="${c}"`)).join(',');
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${BASE}/live/${encodeURIComponent(camera)}`);
    ws.binaryType = 'arraybuffer';
    let sb: SourceBuffer | null = null;
    const queue: ArrayBuffer[] = [];
    const pump = () => {
      if (!sb || sb.updating) return;
      const buffered = video.buffered;
      if (buffered.length) {
        const start = buffered.start(0), end = buffered.end(buffered.length - 1);
        if (end - start > 15) { try { sb.remove(start, end - 8); return; } catch { /* next round */ } }
        if (video.currentTime < end - 2 || video.currentTime > end) video.currentTime = Math.max(start, end - 0.5);
      }
      // Everything that arrived while the buffer was busy goes in as one append (as go2rtc's own player does).
      if (!queue.length) return;
      const size = queue.reduce((n, b) => n + b.byteLength, 0);
      const joined = new Uint8Array(size);
      let at = 0;
      for (const b of queue.splice(0)) { joined.set(new Uint8Array(b), at); at += b.byteLength; }
      try { sb.appendBuffer(joined); } catch { fail(); }
    };
    ws.onopen = () => ws?.send(JSON.stringify({ type: 'mse', value: codecs }));
    ws.onmessage = (event) => {
      if (typeof event.data === 'string') {
        try {
          const m = JSON.parse(event.data) as { type?: string; value?: string };
          if (m.type === 'mse' && m.value && !sb) {
            sb = ms.addSourceBuffer(m.value);
            sb.mode = 'segments';
            sb.addEventListener('updateend', pump);
          }
        } catch { fail(); }
        return;
      }
      queue.push(event.data as ArrayBuffer);
      pump();
    };
    ws.onclose = fail;
  }, { once: true });
  // WebKit can run the clock well before it fires 'playing'; the first frames shown count as playing too.
  const shown = () => { if (!stopped) onState('playing'); };
  video.addEventListener('playing', shown);
  video.addEventListener('loadeddata', shown);
  video.addEventListener('timeupdate', () => { if (video.currentTime > 0.3) shown(); });
  if (managed) {
    (video as HTMLVideoElement & { disableRemotePlayback: boolean }).disableRemotePlayback = true;
    video.srcObject = ms as unknown as MediaProvider;
  } else {
    url = URL.createObjectURL(ms);
    video.src = url;
  }
  onState('connecting');
  return () => {
    stopped = true;
    if (ws) { ws.onclose = null; ws.close(); }
    video.pause();
    video.removeAttribute('src');
    video.srcObject = null;
    video.load();
    if (url) URL.revokeObjectURL(url);
  };
}
