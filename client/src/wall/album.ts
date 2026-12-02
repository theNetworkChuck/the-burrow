/**
 * The family album mirrored from a Google Photos shared album (tools/album-sync.ts
 * writes BURROW_ALBUM_DIR/manifest.json, served to the wall as /album/manifest.json
 * by server/lib/album-file.ts). The photo card reads it here when the day has no
 * Pensieve photo: shuffled once per read, re-read hourly. With no album set up the
 * manifest is a 404 and the list stays empty, so the card is as it always was.
 *
 * The manifest lists `photos` as file names (stills), and `items` as
 * `{ file, type, poster? }`: type 'photo', 'video' (a clip up to 90 s) or
 * 'motion' (a motion photo's second or two), each clip an MP4 with its still
 * as `poster`. Clips play muted on the card; full screen
 * (AlbumViewer.tsx) a video plays with sound.
 *
 * The iPad has 2 GB: one clip plays at a time. A full-screen layer that plays
 * clips (the full-screen viewer) says so with `useClipStage`, and the photo
 * card shows its clip's still while one is up (`useCardMayPlay`). Every clip
 * goes through `ClipVideo`, which lets go of its file when it leaves the page.
 */
import { createElement, useEffect, useRef, useState, useSyncExternalStore, type VideoHTMLAttributes } from 'react';

export type AlbumItem = { src: string; type: 'photo' | 'video' | 'motion'; poster?: string };

type Manifest = { photos?: unknown; items?: unknown };

const FILE = /^[A-Za-z0-9._-]+$/;

/** The manifest's entries as wall addresses; anything malformed is skipped. */
export function albumItems(manifest: Manifest): AlbumItem[] {
  if (Array.isArray(manifest.items)) {
    return manifest.items.flatMap((entry): AlbumItem[] => {
      const e = entry as { file?: unknown; type?: unknown; poster?: unknown };
      if (typeof e?.file !== 'string' || !FILE.test(e.file)) return [];
      const poster = typeof e.poster === 'string' && FILE.test(e.poster) ? `/album/${e.poster}` : undefined;
      if ((e.type === 'video' || e.type === 'motion') && e.file.endsWith('.mp4')) return [{ src: `/album/${e.file}`, type: e.type, ...(poster ? { poster } : {}) }];
      return e.file.endsWith('.jpg') ? [{ src: `/album/${e.file}`, type: 'photo' }] : [];
    });
  }
  if (Array.isArray(manifest.photos)) {
    return manifest.photos.flatMap((file): AlbumItem[] => (typeof file === 'string' && FILE.test(file) ? [{ src: `/album/${file}`, type: 'photo' }] : []));
  }
  return [];
}

function shuffled<T>(list: T[]): T[] {
  const out = [...list];
  for (let k = out.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [out[k], out[j]] = [out[j]!, out[k]!]; }
  return out;
}

const REREAD_MS = 3_600_000;

/** A clip as a still, for a place that shows photos only: its poster, or nothing. */
const asStill = (item: AlbumItem): AlbumItem[] => (item.type === 'photo' ? [item] : item.poster ? [{ src: item.poster, type: 'photo' }] : []);

/** The album, shuffled, while `on`; empty until it has been read (or when it cannot be). With `videos` false, clips show as their stills. */
export function useAlbumItems(on: boolean, videos = true): AlbumItem[] {
  const [list, setList] = useState<AlbumItem[]>([]);
  useEffect(() => {
    if (!on) return;
    let live = true;
    const load = () => fetch('/album/manifest.json', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : {}))
      .then((m: Manifest) => { if (live) setList(shuffled(videos ? albumItems(m) : albumItems(m).flatMap(asStill))); })
      .catch(() => {});
    void load();
    const reread = window.setInterval(load, REREAD_MS);
    return () => { live = false; window.clearInterval(reread); };
  }, [on, videos]);
  return on ? list : [];
}

/** A turn counter that moves every `ms` while `on`. */
export function useTurn(on: boolean, ms: number): number {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (!on) return;
    const timer = window.setInterval(() => setI((n) => n + 1), ms);
    return () => window.clearInterval(timer);
  }, [on, ms]);
  return i;
}

/**
 * Warm the browser's cache with the album item after the one showing, so the next turn starts at
 * once instead of waiting on a slow first read of a clip. The album's files are served immutable
 * (server/lib/album-file.ts), so a finished fetch stays in the cache. A clip is read through and
 * dropped chunk by chunk, never held whole in the iPad's memory; a photo or a clip's poster is
 * simply loaded as an image. One warm-up at a time: a newer one stops the last.
 */
export function useWarmNext(next: AlbumItem | null): void {
  const src = next?.src ?? null;
  const poster = next?.type === 'photo' ? next.src : next?.poster ?? null;
  useEffect(() => {
    if (!src) return;
    if (poster) { const image = new Image(); image.decoding = 'async'; image.src = poster; }
    if (!src.endsWith('.mp4')) return;
    const stop = new AbortController();
    const wait = window.setTimeout(() => {
      void fetch(src, { signal: stop.signal }).then(async (r) => {
        const reader = r.body?.getReader();
        if (!reader) return;
        while (!(await reader.read()).done) { /* read through: the cache keeps it, this page does not */ }
      }).catch(() => {});
    }, 2_000);
    return () => { window.clearTimeout(wait); stop.abort(); };
  }, [src, poster]);
}

// ── one clip at a time ──

let stages = 0;
const stageListeners = new Set<() => void>();
const tellStages = () => { for (const listener of [...stageListeners]) listener(); };

/** A full-screen layer that plays clips is up while `on`: the photo card holds its clip still. */
export function useClipStage(on: boolean): void {
  useEffect(() => {
    if (!on) return;
    stages += 1; tellStages();
    return () => { stages -= 1; tellStages(); };
  }, [on]);
}

/** False while a full-screen layer plays clips. */
export function useCardMayPlay(): boolean {
  return useSyncExternalStore((listener) => { stageListeners.add(listener); return () => { stageListeners.delete(listener); }; }, () => stages === 0, () => true);
}

/**
 * A clip's <video>. Leaving the page it is paused and its file let go (src
 * removed, then load()), which is what makes iOS Safari free the decoder and
 * its buffers at once rather than whenever it collects the element.
 */
export function ClipVideo({ videoRef, ...props }: VideoHTMLAttributes<HTMLVideoElement> & { videoRef?: (video: HTMLVideoElement | null) => void }) {
  const own = useRef<HTMLVideoElement | null>(null);
  useEffect(() => () => {
    const video = own.current;
    if (!video) return;
    video.pause();
    video.removeAttribute('src');
    video.load();
  }, []);
  return createElement('video', { ...props, ref: (video: HTMLVideoElement | null) => { own.current = video; videoRef?.(video); } });
}
