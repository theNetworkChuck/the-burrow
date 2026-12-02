/**
 * The outdoor camera card and its full-screen grid (optional: drawn only when
 * the server has Frigate cameras configured; see .env.example).
 *
 * - The card takes the Music card's box on the home board: the listed cameras'
 *   stills, read again every 30 s. While a Frigate alert is in progress on one
 *   of them it shows that camera live and silent instead.
 * - A tap on the card opens the grid: every camera full screen, stills every
 *   5 s; a tap on one shows it live. It closes itself after GRID_IDLE_MS.
 */
import { useEffect, useRef, useState } from 'react';
import { useWallHold } from '../hold.ts';
import { mosaicColumns, playLive, stillSrc, useCameraAlert, type LiveState, type WallCamera } from './cameras.ts';
import './wall-cameras.css';

const STILL_MS = 30_000;
const GRID_STILL_MS = 5_000;
const GRID_IDLE_MS = 120_000;

function useTurn(ms: number, on = true): number {
  const [turn, setTurn] = useState(() => Math.floor(Date.now() / ms));
  useEffect(() => {
    if (!on) return;
    const timer = window.setInterval(() => setTurn(Math.floor(Date.now() / ms)), ms);
    return () => window.clearInterval(timer);
  }, [ms, on]);
  return turn;
}

/** One camera live in a silent <video>. */
export function LiveVideo({ camera, className }: { camera: string; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<LiveState>('connecting');
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    video.muted = true;
    const stop = playLive(video, camera, false, setState);
    void video.play().catch(() => {});
    return stop;
  }, [camera]);
  return (
    <span className={`wall-live ${className ?? ''}`} data-live={state}>
      <video ref={ref} playsInline autoPlay muted />
      {state !== 'playing' ? <span className="wall-live-wait">{state === 'failed' ? 'The camera is not answering' : 'Connecting…'}</span> : null}
    </span>
  );
}

/** The home board's camera card, in the Music card's box. */
export function CamerasCard({ cameras, onOpen }: { cameras: WallCamera[]; onOpen: () => void }) {
  const alert = useCameraAlert(cameras.length > 0);
  const live = alert && cameras.some((c) => c.id === alert.camera) ? alert.camera : null;
  const turn = useTurn(STILL_MS, !live);
  const label = (id: string) => cameras.find((c) => c.id === id)?.label ?? id;
  const columns = mosaicColumns(cameras.length);
  return (
    <section className="wall-card wall-cameras" data-wall-card="cameras" data-live={live ? 'true' : undefined} aria-label="Outdoor cameras">
      <button type="button" className="wall-cameras-open" onClick={onOpen} aria-label="Open the outdoor cameras full screen">
        <span className="wall-label">Outside
          <em>{live ? <><span className="wall-live-dot" aria-hidden="true" />LIVE · {label(live)}</> : 'tap to see all'}</em>
        </span>
        <span className="wall-cameras-body">
          {live ? <LiveVideo key={live} camera={live} /> : (
            <span className="wall-cam-mosaic" style={{ gridTemplateColumns: `repeat(${columns}, 1fr)` }}>
              {cameras.map((c) => (
                <span key={c.id} className="wall-cam-tile"><img src={stillSrc(c.id, 360, turn)} alt="" decoding="async" draggable={false} /></span>
              ))}
            </span>
          )}
        </span>
      </button>
    </section>
  );
}

/** Every camera full screen; a tap on one shows it live, CLOSE or two minutes untouched shut it. */
export function CameraGrid({ cameras, onClose }: { cameras: WallCamera[]; onClose: () => void }) {
  const [one, setOne] = useState<string | null>(null);
  const turn = useTurn(GRID_STILL_MS, one === null);
  useWallHold(true, 'the cameras are open');
  const touched = useRef(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => { if (Date.now() - touched.current > GRID_IDLE_MS) onClose(); }, 5_000);
    return () => window.clearInterval(timer);
  }, [onClose]);
  const label = one ? cameras.find((c) => c.id === one)?.label ?? one : '';
  const columns = mosaicColumns(cameras.length);
  return (
    <div className="wall-cams" role="dialog" aria-label="Outdoor cameras" onPointerDown={() => { touched.current = Date.now(); }}>
      <header className="wall-cams-bar">
        <button type="button" className="wall-home-btn wall-cams-close" onClick={one ? () => setOne(null) : onClose}>
          <svg className="wall-door-icon" viewBox="0 0 48 48" aria-hidden="true"><path d="M30 10L16 24l14 14" /><path d="M17 24h24" /></svg>
          <span>{one ? 'ALL CAMERAS' : 'CLOSE'}</span>
        </button>
        <h1>{one ? label : 'OUTSIDE'}<small>{one ? 'live' : 'tap a camera to watch it live'}</small></h1>
      </header>
      {one ? (
        <div className="wall-cams-one"><LiveVideo key={one} camera={one} /></div>
      ) : (
        <div className="wall-cams-grid" style={{ gridTemplateColumns: `repeat(${columns}, 1fr)`, gridTemplateRows: `repeat(${Math.ceil(cameras.length / columns)}, 1fr)` }}>
          {cameras.map((c) => (
            <button type="button" key={c.id} className="wall-cams-cell" onClick={() => setOne(c.id)} aria-label={`${c.label}: watch live`}>
              <img src={stillSrc(c.id, 540, turn)} alt="" decoding="async" draggable={false} />
              <span>{c.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
