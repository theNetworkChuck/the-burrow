/**
 * The soft chime of a child's all-done moment. `client/public/wall/chime.wav` is synthesised for this wall: three
 * sine notes (C6, E6, G6, 0.1 s apart, each fading over about a second, a 12% second harmonic), about -9 dBFS,
 * 0.9 s, 22.05 kHz mono, 40 KB. No sample from anywhere else.
 *
 * iOS lets a page make sound only from a tap, so the chime is readied inside her tick's own tap (`primeChime`):
 * that wakes the page's audio and loads the sound once. The celebration then plays it (`playChime`) when it starts,
 * after the coins land. It stays silent:
 *   - at night, 20:00 to 07:00 on the house's clock;
 *   - when the iPad itself is silenced: the page asks iOS for an "ambient" audio session where Safari offers one
 *     (iPadOS 17+), and older iOS keeps Web Audio quiet under the mute switch the same way;
 *   - when anything fails: no audio support, a load that did not answer, a page that was never tapped;
 *   - while the wall's sounds are off: a parent's switch on the parents' page at the wall (Sounds on / off), held by
 *     the server and read with every panel (`setWallQuiet`). Any other sound the wall plays by itself asks `wallQuiet` too.
 */
import { houseTimeZone } from './home/header.ts';

const SRC = '/wall/chime.wav';
/** How loud, 0 to 1, on top of the file's own soft level. */
const VOLUME = 0.6;

type WebkitWindow = Window & { webkitAudioContext?: typeof AudioContext };
let ctx: AudioContext | null = null;
let buffer: AudioBuffer | null = null;
let loading = false;
let quiet = false;

/** The parents' switch for the wall's own sounds, as the server last said it. */
export function setWallQuiet(on: boolean): void {
  quiet = on;
}
export function wallQuiet(): boolean {
  return quiet;
}

/** The chime's quiet hours: 20:00 to 07:00 on the house's clock. */
export function chimeQuiet(now: number = Date.now()): boolean {
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: houseTimeZone(), hour: 'numeric', hourCycle: 'h23' }).format(now));
  return hour >= 20 || hour < 7;
}

/** Decode in either form Safari has had: the promise, or (older iOS) only the callbacks. */
function decode(audio: AudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise((done, failed) => {
    const promise = audio.decodeAudioData(data, done, failed) as Promise<AudioBuffer> | undefined;
    if (promise && typeof promise.then === 'function') promise.then(done, failed);
  });
}

/** Call inside a tap that may finish her day: wakes the page's audio (iOS) and loads the chime once. */
export function primeChime(): void {
  try {
    if (typeof window === 'undefined' || quiet || chimeQuiet()) return;
    const Context = window.AudioContext ?? (window as WebkitWindow).webkitAudioContext;
    if (!Context) return;
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session && session.type !== 'ambient') session.type = 'ambient';
    ctx ??= new Context();
    if (ctx.state === 'suspended') void ctx.resume();
    // An empty sound started inside the tap: older iOS Safari only opens its audio this way.
    const blank = ctx.createBufferSource();
    blank.buffer = ctx.createBuffer(1, 1, 22050);
    blank.connect(ctx.destination);
    blank.start(0);
    if (buffer || loading) return;
    loading = true;
    const audio = ctx;
    void fetch(SRC).then((answer) => answer.arrayBuffer()).then((data) => decode(audio, data)).then((decoded) => { buffer = decoded; })
      .catch(() => {}).finally(() => { loading = false; });
  } catch {
    // No sound is never a problem: the celebration is seen.
  }
}

/** The chime now, if the page's audio was woken by a tap, the sound is loaded and it is not the quiet hours. */
export function playChime(): void {
  try {
    if (!ctx || !buffer || ctx.state !== 'running' || quiet || chimeQuiet()) return;
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    gain.gain.value = VOLUME;
    source.buffer = buffer;
    source.connect(gain);
    gain.connect(ctx.destination);
    source.start(0);
  } catch {
    // As above: silence.
  }
}
