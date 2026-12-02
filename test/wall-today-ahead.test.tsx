import { afterEach, describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CalendarDayView, CalendarEvent, CalendarFeed } from '../client/src/api.ts';
import { TodayCard } from '../client/src/wall/home/TodayCard.tsx';
import { houseDay } from '../client/src/wall/home/header.ts';
import { aheadDays, aheadFit, TODAY_AHEAD_HEAD_PX, TODAY_AHEAD_ROW_PX } from '../client/src/wall/home/today.ts';
import { wallAheadDays } from '../server/modules/calendar/index.ts';

const NOW = new Date('2026-11-24T18:00:00Z');
const DAY = houseDay(NOW);
const next = (n: number) => new Date(Date.parse(`${DAY}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const FEED = { id: 'family', label: 'Family', person: null, state: 'connected', account_email: null, last_synced_at: NOW.toISOString(), last_error: null, stale: false } as CalendarFeed;
let n = 0;
const ev = (title: string, days: string[], allDay = false, label = '9:00 AM'): CalendarEvent => {
  n += 1;
  return {
    id: `family:a${n}`, feed: 'family', title, location: null, all_day: allDay,
    start: allDay ? null : `${days[0]}T15:00:00Z`, end: allDay ? null : `${days[0]}T16:00:00Z`,
    start_date: allDay ? days[0]! : null, end_date: allDay ? days[days.length - 1]! : null, days,
    start_label: allDay ? null : label, end_label: null,
  } as CalendarEvent;
};
const calendar = (events: CalendarEvent[], ahead?: CalendarEvent[]): CalendarDayView => ({
  date: DAY, events, pill: { kind: 'unknown', label: 'Dad', until: null, until_label: null, text: '' } as never,
  synced_at: NOW.toISOString(), stale: false, feeds: [FEED], ...(ahead ? { ahead } : {}),
});
const card = (view: CalendarDayView, onEvent?: () => void) =>
  renderToStaticMarkup(createElement(TodayCard, { calendar: view, now: NOW, places: [], onEvent }));

const saved = process.env.BURROW_WALL_AHEAD_DAYS;
afterEach(() => { if (saved === undefined) delete process.env.BURROW_WALL_AHEAD_DAYS; else process.env.BURROW_WALL_AHEAD_DAYS = saved; });

describe('the Today card lists the coming days in the room today leaves', () => {
  test('BURROW_WALL_AHEAD_DAYS is off by default, a whole number, and at most 7', () => {
    delete process.env.BURROW_WALL_AHEAD_DAYS;
    expect(wallAheadDays()).toBe(0);
    process.env.BURROW_WALL_AHEAD_DAYS = '3';
    expect(wallAheadDays()).toBe(3);
    process.env.BURROW_WALL_AHEAD_DAYS = '30';
    expect(wallAheadDays()).toBe(7);
    process.env.BURROW_WALL_AHEAD_DAYS = 'soon';
    expect(wallAheadDays()).toBe(0);
  });

  test('days group their events, all-day first; a multi-day event shows once with the day it runs through', () => {
    const trip = ev('Camping trip', [next(1), next(2), next(3)], true);
    const days = aheadDays([ev('Dentist', [next(1)]), trip, ev('Swim', [next(2)])], DAY);
    expect(days.map((d) => d.day)).toEqual([next(1), next(2)]);
    expect(days[0]!.rows.map((r) => r.title)).toEqual([expect.stringMatching(/^Camping trip \(through \w{3}\)$/), 'Dentist']);
    expect(days[0]!.rows[0]!.time).toBe('All day');
    expect(days[1]!.rows.map((r) => r.title)).toEqual(['Swim']);
  });

  test('only whole days and rows that fit are kept', () => {
    const days = [
      { day: next(1), rows: [{ id: 'a', time: '', title: 'A' }, { id: 'b', time: '', title: 'B' }] },
      { day: next(2), rows: [{ id: 'c', time: '', title: 'C' }] },
    ];
    expect(aheadFit(days, TODAY_AHEAD_HEAD_PX + TODAY_AHEAD_ROW_PX - 1)).toEqual([]);
    expect(aheadFit(days, TODAY_AHEAD_HEAD_PX + TODAY_AHEAD_ROW_PX)).toEqual([{ day: next(1), rows: [days[0]!.rows[0]!] }]);
    expect(aheadFit(days, 2 * TODAY_AHEAD_HEAD_PX + 3 * TODAY_AHEAD_ROW_PX)).toEqual(days);
  });

  test('a quiet day shows what is coming; without the panel field the card is as it was', () => {
    const ahead = [ev('Piano lesson', [next(1)], false, '4:00 PM')];
    const quiet = card(calendar([], ahead));
    expect(quiet).toContain('data-today-ahead="' + next(1) + '"');
    expect(quiet).toContain('<time>4:00 PM</time><span>Piano lesson</span>');
    expect(card(calendar([]))).not.toContain('data-today-ahead');
  });

  test('with onEvent, a today row and a coming day are presses that open THE DAY', () => {
    const html = card(calendar([ev('Bake sale', [DAY], true)], [ev('Piano lesson', [next(1)])]), () => {});
    expect(html.match(/data-today-open=""/g)).toHaveLength(2);
    expect(html).toContain('aria-label="Bake sale: open on the calendar"');
    expect(card(calendar([ev('Bake sale', [DAY], true)]))).not.toContain('data-today-open');
  });
});
