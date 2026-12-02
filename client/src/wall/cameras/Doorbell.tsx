/**
 * The doorbell's full-screen view (optional: drawn only when the server names a
 * doorbell camera and its Home Assistant sensor; see .env.example).
 *
 * A press opens the doorbell camera full screen for a minute with the porch's
 * sound, and a tap anywhere closes it. Safari may refuse sound that a page
 * starts without a touch; then a large "Tap for sound" button turns it on.
 */
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { DOORBELL_MS, playLive, useBellReader, useDoorbellCamera, useDoorbellPress, type LiveState } from './cameras.ts';
import './wall-cameras.css';

/**
 * The doorbell's one <video>, kept for the life of the page. Safari lets an
 * element play with sound later once its play() has run inside a touch, so the
 * first touch anywhere on the wall plays this empty element unmuted and pauses
 * it at once. This follows WebKit's documented autoplay rules; the "Tap for
 * sound" button is the fallback where it does not hold.
 */
let bellVideo: HTMLVideoElement | null = null;
function doorbellVideo(): HTMLVideoElement {
  if (!bellVideo) {
    bellVideo = document.createElement('video');
    bellVideo.setAttribute('playsinline', '');
    bellVideo.setAttribute('autoplay', '');
    bellVideo.playsInline = true;
    bellVideo.autoplay = true;
  }
  return bellVideo;
}

function useDoorbellSoundUnlock(on: boolean): void {
  useEffect(() => {
    if (!on) return;
    let done = false;
    const unlock = () => {
      if (done) return;
      const video = doorbellVideo();
      if (video.srcObject || video.getAttribute('src')) return;
      video.muted = false;
      const played = video.play();
      video.pause();
      void played?.then(() => { done = true; }).catch(() => {});
    };
    window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
    return () => window.removeEventListener('pointerdown', unlock, { capture: true });
  }, [on]);
}

/** The full-screen view: the doorbell camera live with sound, a minute, or until a tap. */
export function DoorbellView({ camera, onClose }: { camera: string; onClose: () => void }) {
  const holder = useRef<HTMLSpanElement>(null);
  const [state, setState] = useState<LiveState>('connecting');
  const [heard, setHeard] = useState<boolean | null>(null);
  const [left, setLeft] = useState(Math.round(DOORBELL_MS / 1000));
  useEffect(() => {
    const timer = window.setInterval(() => setLeft((n) => Math.max(0, n - 1)), 1_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    const video = doorbellVideo();
    holder.current?.prepend(video);
    video.muted = false;
    const stop = playLive(video, camera, true, setState);
    video.play().then(() => setHeard(!video.muted)).catch(() => {
      video.muted = true;
      setHeard(false);
      void video.play().catch(() => {});
    });
    return () => { stop(); video.remove(); };
  }, [camera]);
  // Turning sound on from the button is a touch of its own, so Safari lets it play.
  const turnSoundOn = (event: MouseEvent) => {
    event.stopPropagation();
    const video = doorbellVideo();
    video.muted = false;
    void video.play().then(() => setHeard(true)).catch(() => setHeard(false));
  };
  return (
    <div className="wall-bell" role="dialog" aria-label="Someone is at the door" onClick={onClose}>
      <div className="wall-bell-video">
        <span ref={holder} className="wall-live" data-live={state}>
          {state !== 'playing' ? <span className="wall-live-wait">{state === 'failed' ? 'The doorbell camera is not answering' : 'Connecting…'}</span> : null}
        </span>
      </div>
      <div className="wall-bell-foot">
        <p><b>Someone is at the door</b><span>tap anywhere to close · closes in {left} s</span></p>
        {heard === false ? (
          <button type="button" className="wall-bell-sound" onClick={turnSoundOn}>
            <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M8 18h8l10-8v28l-10-8H8z" /><path d="M32 17a10 10 0 0 1 0 14M36 11a18 18 0 0 1 0 26" /></svg>
            Tap for sound
          </button>
        ) : heard ? <span className="wall-bell-heard">sound on</span> : null}
      </div>
    </div>
  );
}

/** The shell's doorbell layer: reads the sensor only when a doorbell is configured, and opens the view on a press. */
export function DoorbellLayer() {
  const camera = useDoorbellCamera();
  const bell = useBellReader(camera !== null);
  const press = useDoorbellPress(bell);
  useDoorbellSoundUnlock(camera !== null);
  return camera && press.open ? <DoorbellView camera={camera} onClose={press.close} /> : null;
}
