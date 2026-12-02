/**
 * The family album full screen, opened by a tap on the home board's
 * photo card. The photo or clip fills the stage (letterboxed, never cropped);
 * a tap anywhere, or CLOSE, goes back to the board, and a sideways swipe moves
 * to the next or the one before. A video plays once with its sound: the tap
 * or the swipe that brought it is the gesture iOS needs, so its play() is
 * called inside that event (`playNow`), not from an effect after it. A motion
 * photo loops, muted, like a still that breathes.
 *
 * It is drawn on the stage (a portal), not inside the tilted card, so it fills
 * the 1920 by 1080 board under Pat and the timers (z-index 45, wall.css). While
 * it is up it holds the wall (no reload under it, no front page over it), the
 * card keeps its own clip still, and after VIEWER_IDLE_MS untouched with no
 * video playing it closes by itself.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ClipVideo, useClipStage, type AlbumItem } from '../album.ts';
import { useWallHold } from '../hold.ts';
import { useSwipe } from '../kit/swipe.ts';

export const VIEWER_IDLE_MS = 120_000;

/** Start the full-screen video now, with sound, inside the user's event; muted if iOS still says no. */
export function playNow(): void {
  const video = document.querySelector<HTMLVideoElement>('[data-album-full] video[data-album-sound]');
  if (!video) return;
  video.muted = false;
  void video.play().catch(() => { video.muted = true; void video.play().catch(() => {}); });
}

export function AlbumViewer({ items, at, onMove, onClose }: {
  items: readonly AlbumItem[];
  /** Which item shows (any whole number; it wraps). */
  at: number;
  /** Move by one: 1 the next, -1 the one before. The holder must update `at` synchronously (flushSync), then call playNow. */
  onMove: (way: 1 | -1) => void;
  onClose: () => void;
}) {
  const stage = document.querySelector<HTMLElement>('[data-wall="stage"]');
  const root = useRef<HTMLDivElement>(null);
  const item = items.length ? items[((at % items.length) + items.length) % items.length]! : null;
  const [touched, setTouched] = useState(0);
  const [playing, setPlaying] = useState(false);
  useClipStage(true);
  useWallHold(true, 'album viewer', touched);
  useSwipe(root, (way) => { setTouched((n) => n + 1); onMove(way); });
  useEffect(() => {
    if (playing) return;
    const timer = window.setTimeout(onClose, VIEWER_IDLE_MS);
    return () => window.clearTimeout(timer);
  }, [touched, playing, item, onClose]);
  if (!stage || !item) return null;
  const many = items.length > 1;
  return createPortal(
    <div ref={root} className="wall-album-full" data-album-full="" role="dialog" aria-modal="true" aria-label="Family photo, full screen"
      onPointerDown={() => setTouched((n) => n + 1)}
      // Any tap goes back; the swipe hook swallows the click a swipe's lift sends.
      onClick={onClose}>
      {item.type === 'photo'
        ? <img key={item.src} className="wall-album-full-pic" src={item.src} alt="" decoding="async" draggable={false} />
        : item.type === 'motion'
          ? <ClipVideo key={item.src} className="wall-album-full-pic" src={item.src} poster={item.poster} autoPlay muted loop playsInline preload="auto" />
          : <ClipVideo key={item.src} className="wall-album-full-pic" data-album-sound="" src={item.src} poster={item.poster} playsInline preload="auto"
              onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />}
      <button type="button" className="wall-album-full-close" aria-label="Close: back to the board" onClick={(event) => { event.stopPropagation(); onClose(); }}>
        <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d="M12 12l24 24M36 12L12 36" /></svg>
        CLOSE
      </button>
      {many ? <p className="wall-album-full-hint" aria-hidden="true"><span>‹</span> swipe for more <span>›</span></p> : null}
    </div>,
    stage,
  );
}
