/**
 * A sideways swipe on the wall, for any page that turns. A swipe is a clear
 * horizontal move: at least SWIPE_MIN_PX of the 1920 px stage, well more
 * sideways than up or down, and quick; anything less
 * stays a tap, so every button under the finger keeps working. The click a
 * swipe's lift may still send is swallowed, so a swipe that starts on a day
 * tile never also opens the day.
 *
 * Touch events, not pointer events, for a finger: with the page's
 * `touch-action: pan-x pan-y`, iOS Safari may send pointercancel as soon as it
 * reads a sideways move as a pan, and the pointerup never comes. A mouse (a
 * desk, the tests) goes through pointer events.
 */
import { useEffect, useRef, type RefObject } from 'react';

/** How far a swipe must travel, in stage px (about 75 CSS px on the iPad at 0.53). */
export const SWIPE_MIN_PX = 140;
/** Sideways must be this many times the vertical move. */
const SWIPE_SLOPE = 1.6;
/** A slower drag is not a swipe. */
const SWIPE_MAX_MS = 900;
/** How long after a swipe a stray click is swallowed. */
const SWALLOW_MS = 450;

/** -1: the finger went right (the period before); 1: it went left (the next). */
export type SwipeWay = -1 | 1;

/** Decide from a start and an end, both in client px, with the stage's scale (client px per stage px). */
export function swipeWay(dx: number, dy: number, ms: number, scale: number): SwipeWay | null {
  const x = dx / (scale || 1);
  const y = dy / (scale || 1);
  if (ms > SWIPE_MAX_MS || Math.abs(x) < SWIPE_MIN_PX || Math.abs(x) < Math.abs(y) * SWIPE_SLOPE) return null;
  return x < 0 ? 1 : -1;
}

/** The stage's scale at this element: its drawn width over its layout width. */
function scaleAt(element: HTMLElement): number {
  return element.offsetWidth > 0 ? element.getBoundingClientRect().width / element.offsetWidth : 1;
}

/**
 * Call `onSwipe` when a swipe lands on `ref`'s element. `skip(target)` lets the
 * holder ignore a swipe that starts on something of its own (an open card).
 */
export function useSwipe(ref: RefObject<HTMLElement | null>, onSwipe: (way: SwipeWay) => void, options: { on?: boolean; skip?: (target: Element) => boolean } = {}) {
  const latest = useRef({ onSwipe, skip: options.skip });
  latest.current = { onSwipe, skip: options.skip };
  const on = options.on ?? true;
  useEffect(() => {
    const element = ref.current;
    if (!on || !element) return;
    let start: { x: number; y: number; at: number } | null = null;
    let swallowUntil = 0;
    const begin = (x: number, y: number, target: EventTarget | null) => {
      start = target instanceof Element && latest.current.skip?.(target) ? null : { x, y, at: Date.now() };
    };
    const end = (x: number, y: number) => {
      if (!start) return;
      const way = swipeWay(x - start.x, y - start.y, Date.now() - start.at, scaleAt(element));
      start = null;
      if (way === null) return;
      swallowUntil = Date.now() + SWALLOW_MS;
      latest.current.onSwipe(way);
    };
    const touchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) { start = null; return; }
      const touch = event.touches[0]!;
      begin(touch.clientX, touch.clientY, event.target);
    };
    const touchEnd = (event: TouchEvent) => {
      const touch = event.changedTouches[0];
      if (touch) end(touch.clientX, touch.clientY);
    };
    const touchCancel = () => { start = null; };
    const pointerDown = (event: PointerEvent) => { if (event.pointerType === 'mouse') begin(event.clientX, event.clientY, event.target); };
    const pointerUp = (event: PointerEvent) => { if (event.pointerType === 'mouse') end(event.clientX, event.clientY); };
    const click = (event: MouseEvent) => {
      if (Date.now() < swallowUntil) { event.preventDefault(); event.stopPropagation(); swallowUntil = 0; }
    };
    element.addEventListener('touchstart', touchStart, { passive: true });
    element.addEventListener('touchend', touchEnd, { passive: true });
    element.addEventListener('touchcancel', touchCancel, { passive: true });
    element.addEventListener('pointerdown', pointerDown);
    element.addEventListener('pointerup', pointerUp);
    element.addEventListener('click', click, true);
    return () => {
      element.removeEventListener('touchstart', touchStart);
      element.removeEventListener('touchend', touchEnd);
      element.removeEventListener('touchcancel', touchCancel);
      element.removeEventListener('pointerdown', pointerDown);
      element.removeEventListener('pointerup', pointerUp);
      element.removeEventListener('click', click, true);
    };
  }, [ref, on]);
}
