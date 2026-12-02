import { afterEach, expect, test } from 'bun:test';
import { installTinyDom, TinyElement, type TinyDom } from './fixtures/tiny-dom.ts';
import { celebrate, celebrateOnce } from '../client/src/wall/celebrate.ts';

/**
 * The all-done celebration (celebrate.ts). It draws nothing where the browser cannot animate, stands
 * still for a screen that asks for less motion, and plays once a day per child on a wall.
 */
let dom: TinyDom | null = null;
afterEach(() => { dom?.restore(); dom = null; Reflect.deleteProperty(TinyElement.prototype, 'animate'); });

const media = (reduce: boolean) => () => ({ matches: reduce });
const stage = () => { const host = dom!.document.createElement('div'); dom!.document.body.appendChild(host); return host as unknown as HTMLElement; };
const her = { name: 'Leo', colour: null, pictures: ['/wall/kit/task/bed.svg', '/wall/kit/task/teeth.svg'], face: null };

test('without the Web Animations API nothing is drawn', () => {
  dom = installTinyDom({ matchMedia: media(false) });
  const host = stage();
  // Another test file may have left an animate() on the tiny DOM's elements: this test needs none.
  for (let proto = Object.getPrototypeOf(host); proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) Reflect.deleteProperty(proto, 'animate');
  expect(celebrate(host, her)).toBeNull();
  expect((host as unknown as TinyElement).children).toHaveLength(0);
});

test('it covers the stage with the dim, her ring and crown, the words and 26 pieces, and a tap or its end removes it', () => {
  const runs: { keyframes: Keyframe[]; timing: KeyframeAnimationOptions }[] = [];
  Object.defineProperty(TinyElement.prototype, 'animate', { configurable: true, value(keyframes: Keyframe[], timing: KeyframeAnimationOptions) { runs.push({ keyframes, timing }); return { cancel() {}, onfinish: null }; } });
  dom = installTinyDom({ matchMedia: media(false) });
  const host = stage() as unknown as TinyElement;
  const end = celebrate(host as unknown as HTMLElement, her);
  expect(end).not.toBeNull();
  const layer = host.children[0]!;
  expect(layer.className).toBe('wall-celebrate');
  expect(layer.querySelectorAll('.wall-celebrate-piece')).toHaveLength(26);
  expect(layer.querySelectorAll('img.wall-celebrate-piece').length).toBe(13);
  expect(layer.querySelectorAll('.twl-crown')).toHaveLength(1);
  expect(JSON.stringify(runs.map((run) => run.keyframes))).not.toMatch(/left|top|width|height|filter|shadow/);
  // Pieces, the dim, the middle and the fade out; the fade ends at 3 s.
  expect(runs).toHaveLength(26 + 3);
  expect(Number(runs.at(-1)!.timing.delay) + Number(runs.at(-1)!.timing.duration)).toBe(3000);
  (layer as unknown as { onclick: () => void }).onclick();
  expect(host.children).toHaveLength(0);
});

test('with reduced motion it stands still: nothing animates, and it is there at once', () => {
  let animated = 0;
  Object.defineProperty(TinyElement.prototype, 'animate', { configurable: true, value() { animated++; return { cancel() {} }; } });
  dom = installTinyDom({ matchMedia: media(true) });
  const host = stage() as unknown as TinyElement;
  const end = celebrate(host as unknown as HTMLElement, her);
  expect(host.children[0]!.getAttribute('data-still')).toBe('true');
  expect(host.children[0]!.querySelectorAll('.wall-celebrate-piece')).toHaveLength(0);
  expect(animated).toBe(0);
  end!();
  expect(host.children).toHaveLength(0);
});

test('once a day per child on a wall; a storage that fails still celebrates', () => {
  const kept = new Map<string, string>();
  const storage = { get length() { return kept.size; }, key: (i: number) => [...kept.keys()][i] ?? null, getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } };
  dom = installTinyDom({ localStorage: storage });
  expect(celebrateOnce('leo', '2026-12-02')).toBe(true);
  expect(celebrateOnce('leo', '2026-12-02')).toBe(false);
  expect(celebrateOnce('maya', '2026-12-02')).toBe(true);
  expect(celebrateOnce('leo', '2026-12-03')).toBe(true);
  // A new day's key clears the days before it.
  expect([...kept.keys()]).toEqual(['celebrated:leo:2026-12-03']);
  dom.restore();
  dom = installTinyDom();
  Object.defineProperty((globalThis as unknown as { window: object }).window, 'localStorage', { configurable: true, get() { throw new Error('blocked'); } });
  expect(celebrateOnce('leo', '2026-12-02')).toBe(true);
  expect(celebrateOnce('leo', '2026-12-02')).toBe(true);
});
