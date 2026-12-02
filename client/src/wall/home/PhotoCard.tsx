import { useCallback, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import type { PensievePanelBlock } from '../../api.ts';
import { ClipVideo, useAlbumItems, useCardMayPlay, useWarmNext, type AlbumItem } from '../album.ts';
import { AlbumViewer, playNow } from './AlbumViewer.tsx';
import { NO_PHOTO_FAILURES, photoCard, photoShows, PHOTO_RETRY_MS, stillWaiting, withFailure, type PhotoFailures, type PhotoView } from './photo.ts';

/**
 * The tilted photo card: one of the family's Pensieve photos with its year and
 * how long ago (ISC-22). A photo that will not load, or a day with none, shows
 * a designed fallback in words, never a broken image or an empty frame
 * (ISC-24). A photo that would not load is tried again after PHOTO_RETRY_MS.
 *
 * While it shows a photo the whole card is one control: a tap opens the
 * memories viewer on that photo (run ISA burrow-wall-memories, ISC-1). The
 * fallback is not a control and opens nothing (ISC-4).
 *
 * On a day with no Pensieve photo, a house that mirrors a Google Photos shared
 * album (tools/album-sync.ts) sees that album instead, clips included, and a tap
 * opens it full screen (AlbumViewer.tsx). With no album the fallback is unchanged.
 */
export function PhotoCard({ block, index, onOpen }: {
  block: PensievePanelBlock | null | undefined;
  index: number;
  /** Open the memories viewer on the photo at this address. */
  onOpen?: (src: string) => void;
}) {
  // Each failed photo with its own retry deadline (photo.ts): one failing never moves another's.
  const [failures, setFailures] = useState<PhotoFailures>(NO_PHOTO_FAILURES);
  useEffect(() => {
    if (failures.size === 0) return;
    // When the soonest wait is over, drop the waits that are over and draw
    // again, so a one-slide day brings its photo back. A failed photo's <img>
    // left the page with its fallback, so it returns as a fresh <img> that asks again.
    const due = Math.min(...failures.values()) + PHOTO_RETRY_MS - Date.now();
    const timer = window.setTimeout(() => {
      const now = Date.now();
      setFailures((current) => stillWaiting(current, now));
    }, Math.max(0, due));
    return () => window.clearTimeout(timer);
  }, [failures]);
  const view = photoCard(block, index);
  const [full, setFull] = useState<number | null>(null);
  const mayPlay = useCardMayPlay();
  // The card holds still (no turn, a clip's still) while a full-screen layer plays.
  const album = useAlbum(view.kind !== 'photo', full !== null || !mayPlay);
  // Open full screen inside the tap, so a video's play() with sound is still the tap's (AlbumViewer.tsx).
  const openFull = () => { flushSync(() => setFull(album.at)); playNow(); };
  const moveFull = useCallback((way: 1 | -1) => { flushSync(() => setFull((at) => (at ?? 0) + way)); playNow(); }, []);
  const closeFull = useCallback(() => setFull(null), []);
  const showing = view.kind === 'photo' && photoShows(view.src, failures, Date.now());
  const failed = (src: string) => {
    // Read the address and the time now, never inside the updater (CLAUDE.md, React event lifetime).
    const at = Date.now();
    setFailures((current) => withFailure(current, src, at));
  };
  return (
    <section className="wall-card wall-photo" data-wall-card="photo" aria-label="A family photo">
      {showing ? (
        // One photo per address: a new address is a new image, which has not loaded yet.
        <Photo key={view.src} view={view} onOpen={onOpen} onError={() => failed(view.src)} />
      ) : album.item ? (
        // The album. A video plays muted, once, and the card turns when it ends; a motion photo loops for a
        // photo's turn. While a full-screen layer plays clips the card shows the clip's still (one clip at a time).
        // The whole card is the press that opens it full screen.
        <>
          <button type="button" className="wall-photo-open" data-photo-open="" aria-label="Open this photo full screen" onClick={openFull}>
            <span className="wall-pic">{album.item.type === 'photo' || !mayPlay || full !== null
              ? <img key={`still:${album.item.src}`} src={album.item.type === 'photo' ? album.item.src : album.item.poster ?? ''} alt="" decoding="async" draggable={false} />
              : <ClipVideo key={album.item.src} src={album.item.src} poster={album.item.poster} autoPlay muted loop={album.item.type === 'motion'} playsInline preload="auto"
                  onEnded={album.next} onError={album.next} />}</span>
            <span className="wall-cap"><b>Photos</b><span>{album.item.type === 'video' ? 'a video · tap to watch' : 'tap to see it big'}</span></span>
          </button>
          {full !== null ? <AlbumViewer items={album.list} at={full} onMove={moveFull} onClose={closeFull} /> : null}
        </>
      ) : (
        <>
          <div className="wall-pic wall-pic-none" data-photo-fallback="">
            <span className="wall-pic-seal" aria-hidden="true" />
            <p>{view.kind === 'empty' ? view.line : 'That photo would not open.'}</p>
          </div>
          <div className="wall-cap"><b>The Burrow</b><span>on this day</span></div>
        </>
      )}
    </section>
  );
}

/**
 * One photo on the card. The card opens it only once this image has loaded: a
 * photo still on its way is drawn, but its control is switched off and its
 * Open word hidden (wall.css), so a tap never opens the viewer on a photo the
 * card is not showing.
 */
function Photo({ view, onOpen, onError }: {
  view: Extract<PhotoView, { kind: 'photo' }>;
  onOpen: ((src: string) => void) | undefined;
  onError: () => void;
}) {
  const [loaded, setLoaded] = useState(false);
  const photo = (
    <>
      <span className="wall-pic">
        <img src={view.src} alt="" decoding="async" draggable={false} onLoad={() => setLoaded(true)} onError={onError} />
      </span>
      <span className="wall-cap"><b>{view.caption}</b><span>{view.ago}</span></span>
      {/* The same word THE DAY's photo carries: this card opens. Only on the card that is a control. */}
      {onOpen ? <span className="wall-photo-word">Open</span> : null}
    </>
  );
  if (!onOpen) return photo;
  return (
    <button type="button" className="wall-photo-open" data-photo-open="" aria-label={`${view.caption}, ${view.ago}. Open the photos from this day.`} disabled={!loaded} onClick={() => onOpen(view.src)}>
      {photo}
    </button>
  );
}

/**
 * With no Pensieve photo, cycle the mirrored album (../album.ts), clips
 * included, in a shuffled order. A photo or a motion photo stays
 * ALBUM_TURN_MS; a video stays until it ends (the card calls `next`), so a
 * clip is never cut off, with CLIP_MOST_MS as the backstop for one that never
 * says it ended. While `frozen` (the full-screen viewer is up) the card does
 * not turn.
 */
const ALBUM_TURN_MS = 30_000;
const CLIP_MOST_MS = 100_000;
function useAlbum(on: boolean, frozen: boolean): { item: AlbumItem | null; at: number; list: AlbumItem[]; next: () => void } {
  const list = useAlbumItems(on);
  const [at, setAt] = useState(0);
  const item = on && list.length ? list[at % list.length]! : null;
  const next = useCallback(() => setAt((n) => n + 1), []);
  // The next turn's file is fetched while this one shows (album.ts useWarmNext), unless the card is held.
  useWarmNext(on && !frozen && list.length > 1 ? list[(at + 1) % list.length]! : null);
  useEffect(() => {
    if (!item || frozen || list.length < 2) return;
    const timer = window.setTimeout(next, item.type === 'video' ? CLIP_MOST_MS : ALBUM_TURN_MS);
    return () => window.clearTimeout(timer);
  }, [item, at, frozen, list.length, next]);
  return { item, at: at % Math.max(1, list.length), list, next };
}
