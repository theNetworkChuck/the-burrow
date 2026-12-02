import { describe, expect, test } from 'bun:test';
import type { TaskItem } from '../client/src/api.ts';
import { WALL_TICK_HOLD_MS, heldOrder } from '../client/src/screens/TasksWallList.tsx';
import { taskKey } from '../client/src/tasks-client.ts';

const item = (id: string, done = false): TaskItem => ({
  id, name: id, picture: '', part: 'morning', day: '2026-03-10', done, state: done ? 'done' : 'to_do',
  steps: [], note: null, habit: false, streak: null, your_turn: true, repeat: 'daily',
} as TaskItem);

describe('a ticked task keeps its place on the wall for a few seconds', () => {
  test('the hold is four seconds', () => {
    expect(WALL_TICK_HOLD_MS).toBe(4000);
  });

  test('held order keeps the drawn order even though the server moved the done task last', () => {
    const drawn = ['bed', 'teeth', 'shoes'].map((id) => taskKey(item(id)));
    const served = [item('teeth'), item('shoes'), item('bed', true)];
    expect(heldOrder(served, drawn).map((i) => i.id)).toEqual(['bed', 'teeth', 'shoes']);
  });

  test('a task new to the list goes at the end', () => {
    const drawn = ['bed', 'teeth'].map((id) => taskKey(item(id)));
    expect(heldOrder([item('lunch'), item('teeth'), item('bed')], drawn).map((i) => i.id)).toEqual(['bed', 'teeth', 'lunch']);
  });
});
