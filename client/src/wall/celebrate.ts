/**
 * The whole wall celebrates when a child's own tick finishes her day. A small child has to know it without
 * reading, so it is pictures: the wall dims, her face sits in the middle in a gold ring under the crown, and her
 * task pictures and gold stars rise from the bottom edge and fall. "Yay! All done!" and one short line under it are for the parents.
 *
 *   0 to 200 ms      the dim layer fades in (opacity only), to about two thirds dark
 *   0 to 400 ms      her face and the words grow in, 0.6 to 1 with a small overshoot
 *   0 to 2600 ms     26 pieces rise and fall across the whole width, each starting up to 0.5 s late
 *   2600 to 3000 ms  everything fades out and the layer is removed
 *
 * A tap anywhere ends it at once. The layer takes the tap on `click`, so the finger that ends it never lands on the
 * task under it. With reduced motion asked for nothing moves: the dim, her face, the crown and the words for 2 s.
 *
 * Light on purpose for an old tablet: the Web Animations API on transform and opacity only, no
 * canvas, no filter or shadow animated, at most 26 moving nodes plus the middle, `will-change` only on nodes that
 * live for the run. The pictures are the kit's files her list has already drawn, so nothing waits on the network.
 *
 * In a season the stars give way to its own pictures, drawn here as small inline SVG (self-made, a few paths each):
 * a pumpkin and leaves for Halloween, leaves in the fall, a tree and a snowflake for Christmas, a heart for
 * Valentine's, an egg around Easter, and a cake on any of the family's birthdays (seasonPieces). Her task pictures
 * stay in every season, and outside them the stars are as before.
 *
 * `host` is the wall's 1920 by 1080 stage (positioned); the layer covers it. Its CSS is in wall.css.
 */
/** The screen asks for less motion (or there is no window to ask). */
function stillScreen(): boolean {
  return typeof window === 'undefined' || typeof window.matchMedia !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const CELEBRATE_MS = 3000;
/** How long the still version stands when the screen asks for less motion. */
export const CELEBRATE_STILL_MS = 2000;
const FADE_OUT_AT = 2600;
const PIECES = 26;
const PIECE_PX = 72;

export type Celebration = {
  /** Her name, for the words a reader hears. */
  name: string;
  /** Her colour, or null: then gold. */
  colour: string | null;
  /** Her task pictures' addresses (the kit's files already on the page). */
  pictures: readonly string[];
  /** Her face as her list draws it, copied into the middle; null draws the ring and crown alone. */
  face: Element | null;
  /** The season's pictures in place of the stars (seasonPieces); none or absent: the stars. */
  season?: readonly SeasonPiece[];
};

let birthdayToday = false;
/** Whether one of the family has a birthday today, as the board last said it (WallPage, with every panel read). */
export function setWallBirthday(on: boolean): void {
  birthdayToday = on;
}
export function wallBirthday(): boolean {
  return birthdayToday;
}

export type SeasonPiece = 'pumpkin' | 'leaf' | 'tree' | 'snowflake' | 'heart' | 'egg' | 'cake';

/** Easter Sunday of `year` (the Gregorian computus), as days since 1970-01-01. */
function easterDay(year: number): number {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return Date.UTC(year, month - 1, day) / 86_400_000;
}

/**
 * The season's pictures for the house day `day` (YYYY-MM-DD), the cake first on a family birthday: Halloween is
 * 15 to 31 October, the fall 22 September to 30 November, Christmas all of December, Valentine's 7 to 14 February,
 * Easter its week before to the Monday after. Empty outside them: the stars.
 */
export function seasonPieces(day: string, birthday = false): SeasonPiece[] {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  const md = month * 100 + date, at = Date.UTC(year, month - 1, date) / 86_400_000, easter = easterDay(year);
  const out: SeasonPiece[] = birthday ? ['cake'] : [];
  if (md >= 1015 && md <= 1031) out.push('pumpkin', 'leaf');
  else if (md >= 922 && md <= 1130) out.push('leaf');
  else if (md >= 1201) out.push('tree', 'snowflake');
  else if (md >= 207 && md <= 214) out.push('heart');
  else if (at >= easter - 7 && at <= easter + 1) out.push('egg');
  return out;
}

/** Each season picture as [class, path] pairs on a 72 by 72 box; wall.css colours them by class. */
const SEASON: Record<SeasonPiece, [string, string][]> = {
  pumpkin: [
    ['s-orange', 'M36 20c-6-3-12-2-15 1-10-1-17 7-17 19 0 13 8 22 18 22 5 0 8-2 9-3 1 1 3 2 5 2s4-1 5-2c1 1 4 3 9 3 10 0 18-9 18-22 0-12-7-20-17-19-3-3-9-4-15-1z'],
    ['s-line', 'M27 23c-6 6-6 32 0 38M45 23c6 6 6 32 0 38'],
    ['s-green', 'M33 21c0-7 2-12 8-15l3 4c-4 2-5 6-5 11z'],
  ],
  leaf: [
    ['s-leaf', 'M36 6l5 13 11-6-3 14 13 1-10 10 6 10-13-1-3 14-6-11-6 11-3-14-13 1 6-10L10 28l13-1-3-14 11 6z'],
    ['s-line', 'M36 22v46'],
  ],
  tree: [
    ['s-green', 'M36 8L16 34h9L9 54h54L47 34h9z'],
    ['s-brown', 'M31 54h10v12H31z'],
    ['s-gold', 'M36 2l3 6 6 1-5 4 1 6-5-3-5 3 1-6-5-4 6-1z'],
    ['s-red', 'M28 40a3 3 0 1 0 6 0a3 3 0 1 0-6 0zM40 47a3 3 0 1 0 6 0a3 3 0 1 0-6 0zM36 27a3 3 0 1 0 6 0a3 3 0 1 0-6 0z'],
  ],
  snowflake: [
    ['s-snow', 'M36 6v60M10 21l52 30M10 51l52-30M28 10l8 8 8-8M28 62l8-8 8 8M9 31l11 3-3 11M63 41l-11-3 3-11M9 41l11-3-3-11M63 31l-11 3 3 11'],
  ],
  heart: [
    ['s-red', 'M36 64C15 49 6 38 6 25c0-9 7-16 15-16 6 0 11 3 15 9 4-6 9-9 15-9 8 0 15 7 15 16 0 13-9 24-30 39z'],
    ['s-line s-pink-line', 'M18 20c-3 2-5 5-5 9'],
  ],
  egg: [
    ['s-sky', 'M36 5C22 5 12 29 12 44c0 14 10 23 24 23s24-9 24-23C60 29 50 5 36 5z'],
    ['s-line s-pink-line', 'M13 38l6-5 6 5 6-5 6 5 6-5 6 5 6-5 5 4'],
    ['s-pink', 'M25 52a3 3 0 1 0 6 0a3 3 0 1 0-6 0zM41 52a3 3 0 1 0 6 0a3 3 0 1 0-6 0zM33 22a3 3 0 1 0 6 0a3 3 0 1 0-6 0z'],
  ],
  cake: [
    ['s-cream', 'M10 38h52v26H10z'],
    ['s-pink', 'M10 38h52v7c-4 5-9 5-13 0-4 5-9 5-13 0-4 5-9 5-13 0-4 5-9 5-13 0z'],
    ['s-sky', 'M24 22h5v16h-5zM43 22h5v16h-5z'],
    ['s-gold', 'M26.5 8c4 4 4 9 0 11-4-2-4-7 0-11zM45.5 8c4 4 4 9 0 11-4-2-4-7 0-11z'],
  ],
};

/**
 * Once a day per child on this wall: `celebrated:<user>:<day>` in this browser's storage, so a poll, a parent's
 * untick and her tick again, or a reload never celebrates twice. A storage that cannot be read or written never
 * stops the celebration: it then celebrates. Keys of other days are cleared as a new one is written.
 */
export function celebrateOnce(user: string, day: string): boolean {
  const key = `celebrated:${user}:${day}`;
  let store: Storage;
  try {
    store = window.localStorage;
    if (store.getItem(key)) return false;
  } catch {
    return true;
  }
  try {
    for (let i = store.length - 1; i >= 0; i--) {
      const old = store.key(i);
      if (old && old.startsWith('celebrated:') && !old.endsWith(`:${day}`)) store.removeItem(old);
    }
    store.setItem(key, '1');
  } catch {
    // Not remembered: at worst she is celebrated again today.
  }
  return true;
}

const SVG = 'http://www.w3.org/2000/svg';
function node(doc: Document, tag: string, className: string): HTMLElement {
  const el = doc.createElement(tag);
  el.className = className;
  return el;
}
function shape(doc: Document, className: string, viewBox: string, paths: [string, string][]): SVGSVGElement {
  const svg = doc.createElementNS(SVG, 'svg') as SVGSVGElement;
  svg.setAttribute('class', className);
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const [cls, d] of paths) {
    const path = doc.createElementNS(SVG, 'path');
    if (cls) path.setAttribute('class', cls);
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}
/** The open list's drawn crown (TasksWallList Crown), its gems as small circles drawn as paths. */
const CROWN: [string, string][] = [
  ['body', 'M10 62 L4 18 L32 38 L60 6 L88 38 L116 18 L110 62 Z'],
  ['gem', 'M53 40a7 7 0 1 0 14 0a7 7 0 1 0-14 0z'],
  ['gem is-side', 'M25 50a5 5 0 1 0 10 0a5 5 0 1 0-10 0z'],
  ['gem is-side', 'M85 50a5 5 0 1 0 10 0a5 5 0 1 0-10 0z'],
];
const STAR = 'M36 3l9.7 21.3 23.3 2.6-17.4 15.8 4.8 23L36 54 15.6 65.7l4.8-23L3 26.9l23.3-2.6z';

/**
 * Celebrate on `host`. Returns what ends it early (it also ends by itself), or null when nothing is drawn: a
 * browser with no Web Animations, unless the screen asks for less motion (the still version needs none).
 */
export function celebrate(host: HTMLElement, c: Celebration): (() => void) | null {
  const doc = host.ownerDocument ?? document;
  const still = stillScreen();
  const layer = node(doc, 'div', 'wall-celebrate');
  if (!still && typeof layer.animate !== 'function') return null;
  layer.setAttribute('role', 'status');
  layer.setAttribute('aria-label', `${c.name}: all done today`);
  layer.setAttribute('data-still', still ? 'true' : 'false');
  if (c.colour) layer.style.setProperty('--kc', c.colour);

  const dim = node(doc, 'div', 'wall-celebrate-dim');
  const middle = node(doc, 'div', 'wall-celebrate-middle');
  const grow = node(doc, 'div', 'wall-celebrate-grow');
  const ring = node(doc, 'div', 'wall-celebrate-ring');
  if (c.face) ring.appendChild(c.face);
  ring.appendChild(shape(doc, 'twl-crown', '0 0 120 72', CROWN));
  const words = node(doc, 'p', 'wall-celebrate-words');
  words.appendChild(doc.createTextNode('Yay! All done!'));
  const line = node(doc, 'small', '');
  line.appendChild(doc.createTextNode('You finished all your tasks today'));
  words.appendChild(line);
  grow.appendChild(ring);
  grow.appendChild(words);
  middle.appendChild(grow);
  layer.appendChild(dim);

  const runs: Animation[] = [];
  const timers: ReturnType<typeof setTimeout>[] = [];
  let over = false;
  const finish = () => {
    if (over) return;
    over = true;
    for (const timer of timers) clearTimeout(timer);
    for (const run of runs) run.cancel();
    layer.parentNode?.removeChild(layer);
  };
  // A tap ends it: on click, so the tap is spent on the layer and nothing under it is pressed.
  layer.onclick = finish;

  if (still) {
    layer.appendChild(middle);
    host.appendChild(layer);
    timers.push(setTimeout(finish, CELEBRATE_STILL_MS));
    return finish;
  }

  // The pieces: her task pictures (about half) and stars in her colour and gold (or the season's pictures), across the width.
  const season = c.season ?? [];
  const width = host.offsetWidth || 1920, height = host.offsetHeight || 1080;
  for (let i = 0; i < PIECES; i++) {
    const picture = c.pictures.length && i % 2 === 0 ? c.pictures[(i / 2) % c.pictures.length] : null;
    let piece: Element;
    if (picture) {
      const img = node(doc, 'img', 'wall-celebrate-piece');
      img.setAttribute('src', picture);
      img.setAttribute('alt', '');
      img.setAttribute('width', String(PIECE_PX));
      img.setAttribute('height', String(PIECE_PX));
      img.setAttribute('draggable', 'false');
      piece = img;
    } else if (season.length) {
      const which = season[Math.floor(i / 2) % season.length]!;
      piece = shape(doc, `wall-celebrate-piece is-season is-${which}`, '0 0 72 72', SEASON[which]);
    } else {
      piece = shape(doc, `wall-celebrate-piece is-star${i % 3 === 0 ? ' is-gold' : ''}`, '0 0 72 72', [['', STAR]]);
    }
    const left = ((i + Math.random() * 0.8) / PIECES) * (width - PIECE_PX);
    (piece as HTMLElement).style.setProperty('left', `${Math.round(left)}px`);
    (piece as HTMLElement).style.setProperty('will-change', 'transform, opacity');
    layer.appendChild(piece);
    // Up from below the bottom edge to somewhere in the top two thirds, a little sideways and turning, then down and out.
    const rise = height * (0.45 + Math.random() * 0.45), drift = (Math.random() - 0.5) * 260, spin = (Math.random() < 0.5 ? -1 : 1) * (90 + Math.random() * 270);
    const ms = 1700 + Math.random() * 400;
    runs.push((piece as HTMLElement).animate([
      { transform: 'translate(0, 0) rotate(0deg)', opacity: 1, easing: 'cubic-bezier(.2, .7, .4, 1)' },
      { offset: 0.5, transform: `translate(${drift / 2}px, ${-rise}px) rotate(${spin / 2}deg)`, opacity: 1, easing: 'cubic-bezier(.6, 0, .8, .4)' },
      { transform: `translate(${drift}px, ${PIECE_PX}px) rotate(${spin}deg)`, opacity: 0.6 },
    ], { duration: ms, delay: Math.random() * 500, fill: 'both' }));
  }
  layer.appendChild(middle);
  host.appendChild(layer);

  runs.push(dim.animate([{ opacity: 0 }, { opacity: 0.85 }], { duration: 200, fill: 'both' }));
  runs.push(grow.animate([
    { transform: 'scale(.6)', opacity: 0 },
    { offset: 0.7, transform: 'scale(1.06)', opacity: 1 },
    { transform: 'scale(1)', opacity: 1 },
  ], { duration: 400, easing: 'ease-out', fill: 'both' }));
  const out = layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: CELEBRATE_MS - FADE_OUT_AT, delay: FADE_OUT_AT, fill: 'both' });
  runs.push(out);
  out.onfinish = finish;
  // However the animations end, the layer is gone just after.
  timers.push(setTimeout(finish, CELEBRATE_MS + 300));
  return finish;
}
