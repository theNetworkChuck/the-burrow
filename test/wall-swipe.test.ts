import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SWIPE_MIN_PX, swipeWay } from '../client/src/wall/kit/swipe.ts';

describe('a sideways swipe pages THE DAY\'s month and week', () => {
  test('a clear, quick sideways move is a swipe; anything less stays a tap', () => {
    // Finger to the left: the next period. To the right: the one before.
    expect(swipeWay(-300, 20, 200, 1)).toBe(1);
    expect(swipeWay(300, -20, 200, 1)).toBe(-1);
    // Too short, too slow, or too steep is not a swipe.
    expect(swipeWay(-(SWIPE_MIN_PX - 1), 0, 200, 1)).toBeNull();
    expect(swipeWay(-300, 0, 1200, 1)).toBeNull();
    expect(swipeWay(-300, 250, 200, 1)).toBeNull();
  });

  test('distances are measured in stage px, so a scaled stage needs less finger travel', () => {
    // At a 0.5 scale, 80 client px is 160 stage px: a swipe.
    expect(swipeWay(-80, 0, 200, 0.5)).toBe(1);
    expect(swipeWay(-80, 0, 200, 1)).toBeNull();
  });

  test('the door wires the swipe to the month and the week bodies', () => {
    const door = readFileSync(join(import.meta.dir, '..', 'client/src/wall/views/WallDayDoor.tsx'), 'utf8');
    expect(door).toContain("useSwipe(monthBody, (way) => setPaged((at) => moveMonth(at ?? cursor, way))");
    expect(door).toContain("useSwipe(weekBody, (way) => weekStore.set({ offset: weekStore.get().offset + way })");
    expect(door).toContain('<div ref={monthBody} className="wall-view-body wall-month-body"');
  });
});
