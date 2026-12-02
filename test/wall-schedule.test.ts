import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { rid } from '../server/lib/ids.ts';
import { seedUsers } from '../server/seed.ts';
import type { CalendarEvent } from '../client/src/api.ts';
import { cardTime, dayEvents, scheduleHead, SCHEDULE_DAYS } from '../client/src/wall/views/schedule/WallSchedule.tsx';
import { wallDayPageFor, wallDayPages } from '../client/src/wall/views/WallDayDoor.tsx';

const ev = (id: string, days: string[], title: string, start: string | null, label: string | null = null): CalendarEvent => ({
  id, feed: 'family', title, location: null, all_day: start === null, start, end: null, start_date: null, end_date: null, days, start_label: label, end_label: null,
});

describe('THE DAY\'s Schedule page', () => {
  test('a Schedule button sits after Today, and opens its page', () => {
    expect(wallDayPages(true, true).map((p) => p.id)).toEqual(['today', 'schedule', 'week', 'month']);
    expect(wallDayPages(true, false).map((p) => p.id)).toEqual(['today', 'week', 'month']);
    expect(wallDayPageFor('schedule', true, true)).toBe('schedule');
    expect(wallDayPageFor('schedule', true, false)).toBe('month');
    // Off unless the panel says it is on.
    expect(wallDayPages(true).map((p) => p.id)).toEqual(['today', 'week', 'month']);
    expect(wallDayPageFor('schedule', true)).toBe('month');
  });

  describe('the setting', () => {
    let tmp: string;
    const was = process.env.BURROW_WALL_SCHEDULE;
    beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'burrow-schedule-')); });
    afterAll(() => {
      rmSync(tmp, { recursive: true, force: true });
      if (was === undefined) delete process.env.BURROW_WALL_SCHEDULE; else process.env.BURROW_WALL_SCHEDULE = was;
    });
    async function calendarBlock(): Promise<Record<string, unknown>> {
      const app = createApp(join(tmp, `${rid('schedule')}.sqlite`));
      seedUsers(app.db);
      const res = await app.fetch(new Request('http://burrow.local/api/panel', { headers: { host: 'burrow.local' } }));
      return ((await res.json()) as { blocks: { calendar: Record<string, unknown> } }).blocks.calendar;
    }

    test('BURROW_WALL_SCHEDULE unset: the calendar block carries no schedule, so THE DAY has no Schedule page', async () => {
      delete process.env.BURROW_WALL_SCHEDULE;
      expect('schedule' in (await calendarBlock())).toBe(false);
    });

    test('BURROW_WALL_SCHEDULE=1: the calendar block carries schedule: true', async () => {
      process.env.BURROW_WALL_SCHEDULE = '1';
      expect((await calendarBlock()).schedule).toBe(true);
    });
  });

  test('heads: Today, Tomorrow, then the weekday; five days', () => {
    expect(SCHEDULE_DAYS).toBe(5);
    expect(scheduleHead('2026-12-02', '2026-12-02')).toEqual({ big: 'Today', small: 'WED 2 Dec' });
    expect(scheduleHead('2026-12-03', '2026-12-02')).toEqual({ big: 'Tomorrow', small: 'THU 3 Dec' });
    expect(scheduleHead('2026-12-05', '2026-12-02')).toEqual({ big: 'Sat', small: '5 Dec' });
  });

  test('order: all-day and several-day events first, then by start; times in short words', () => {
    const events = [
      ev('b', ['2026-12-02'], 'Maya: swim', '2026-12-02T15:00:00Z', '10:00 AM'),
      ev('a', ['2026-12-02'], 'Leo: piano', '2026-12-02T14:00:00Z', '9:00 AM'),
      ev('c', ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'], 'Dad: work trip', null),
      ev('d', ['2026-12-03'], 'Elsewhere', null),
    ];
    expect(dayEvents(events, '2026-12-02').map((e) => e.id)).toEqual(['c', 'a', 'b']);
    expect(cardTime(events[2]!)).toBe('Mon–Fri');
    expect(cardTime(events[3]!)).toBe('All day');
    expect(cardTime(events[0]!)).toBe('10:00 AM');
  });
});
