import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CalendarCountdown } from '../client/src/api.ts';
import { CountdownView } from '../client/src/wall/countdowns/CountdownLine.tsx';
import { countdownDate, FLIP_EVERY_MS, FLIP_SHOW_MS, TURN_EVERY_MS } from '../client/src/wall/countdowns/countdowns.ts';

const XMAS: CalendarCountdown = { id: 'christmas:2026-12-25', label: 'Christmas', date: '2026-12-25', days_left: 33, words: '33 days', auto: true };
const view = (showDate: boolean) => renderToStaticMarkup(createElement(CountdownView, { countdown: XMAS, index: 0, count: 1, showDate }));

describe('a countdown turns over to show its date', () => {
  test('the date reads as a short weekday, month and day', () => {
    expect(countdownDate('2026-12-25')).toBe('Fri, Dec 25');
    expect(countdownDate('2027-01-01')).toBe('Fri, Jan 1');
  });

  test('the time left shows the date while turned, and the spoken label keeps the words', () => {
    expect(view(false)).toContain('<strong class="wall-countdown-left" aria-hidden="true">33 days</strong>');
    expect(view(true)).toContain('<strong class="wall-countdown-left" aria-hidden="true">Fri, Dec 25</strong>');
    expect(view(true)).toContain('aria-label="Christmas: 33 days"');
  });

  test('the date shows briefly, less often than the line turns, as a plain swap', () => {
    expect(FLIP_SHOW_MS).toBeLessThan(FLIP_EVERY_MS);
    expect(FLIP_EVERY_MS).toBeGreaterThan(TURN_EVERY_MS);
    const css = readFileSync(join(import.meta.dir, '..', 'client/src/wall/countdowns/wall-countdowns.css'), 'utf8');
    expect(css.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/transition|animation/);
  });
});
