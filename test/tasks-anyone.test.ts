// "Anyone can do it" tasks (model.ts anyoneTask), shown on the wall's FAMILY board as up for grabs.
import { afterEach, expect, test } from 'bun:test';
import { house, cleanupTasks } from './fixtures/tasks.ts';
import { userId } from '../server/seed.ts';
import { exportTasks, restoreTasks } from '../server/modules/tasks/restore.ts';
import { peopleInDb } from '../server/lib/restore.ts';
import { TextNormalization } from '../server/lib/text.ts';
import type { TasksBoard } from '../client/src/api.ts';
import { grabsFromBoard, wallListFirst } from '../client/src/tasks-client.ts';

afterEach(cleanupTasks);

type Item = { id: string; part: string; done: boolean; anyone?: boolean };
const today = async (call: ReturnType<typeof house>['call'], who: string) => (await (await call(who, '/api/m/tasks/today')).json()) as { items: Item[] };

test('an anyone task sits on each listed list until one ticks it, then leaves the others and cannot be ticked twice', async () => {
  const { call } = house();
  const nora = userId('Nora'), leo = userId('Leo');
  const made = await call('Sam', '/api/m/tasks/tasks', 'POST', { name: 'Feed the cat', parts: 0, who: [nora, leo], mode: 'anyone' });
  expect(made.status).toBe(200);
  const task = await made.json() as { id: string; mode: string };
  expect(task.mode).toBe('anyone');
  for (const who of ['Nora', 'Leo']) {
    const item = (await today(call, who)).items.find((i) => i.id === task.id);
    expect(item, who).toMatchObject({ anyone: true, done: false });
  }
  expect((await call('Leo', '/api/m/tasks/marks', 'POST', { task_id: task.id, part: 'anytime', done: true })).status).toBe(200);
  expect((await today(call, 'Leo')).items.find((i) => i.id === task.id)).toMatchObject({ done: true });
  expect((await today(call, 'Nora')).items.find((i) => i.id === task.id)).toBeUndefined();
  expect((await call('Nora', '/api/m/tasks/marks', 'POST', { task_id: task.id, part: 'anytime', done: true })).status).toBe(400);
  // Leo unticks: it is back on both lists.
  expect((await call('Leo', '/api/m/tasks/marks', 'POST', { task_id: task.id, part: 'anytime', done: false })).status).toBe(200);
  expect((await today(call, 'Nora')).items.find((i) => i.id === task.id)).toMatchObject({ done: false });
  // Switching to each clears the flag.
  const each = await (await call('Sam', `/api/m/tasks/tasks/${task.id}`, 'PATCH', { mode: 'each' })).json() as { mode: string };
  expect(each.mode).toBe('each');
  expect((await today(call, 'Nora')).items.find((i) => i.id === task.id)?.anyone).toBe(false);
});

test('the flag survives export and restore', async () => {
  const { app, call } = house();
  const made = await (await call('Sam', '/api/m/tasks/tasks', 'POST', { name: 'Feed the cat', who: [userId('Nora'), userId('Leo')], mode: 'anyone' })).json() as { id: string };
  const original = exportTasks(app.db);
  expect(original.find((f) => f.path === 'tasks/state.json')?.content).toContain(`anyone:${made.id}`);
  // Restore into a second, empty Burrow (a Burrow that holds Koin rows refuses a restore).
  const fresh = house();
  expect(() => restoreTasks(fresh.app.db, original, peopleInDb(fresh.app.db), new TextNormalization())).not.toThrow();
  expect(exportTasks(fresh.app.db)).toEqual(original);
  expect((await today(fresh.call, 'Nora')).items.find((i) => i.id === made.id)?.anyone).toBe(true);
});

type BoardItem = TasksBoard['lists'][number]['items'][number];
const boardItem = (id: string, part: BoardItem['part'], done: boolean, anyone = false): BoardItem => ({
  id, name: id, picture: 'bed', part, day: '2026-03-10', done, state: done ? 'done' : 'to_do',
  steps: [], note: null, habit: false, flame: false, your_turn: false, repeat: 'every day', anyone,
} as BoardItem);

test("anyone tasks leave the children's columns for one up-for-grabs row each, with who took it", () => {
  const board: Pick<TasksBoard, 'lists'> = { lists: [
    { id: 'm', name: 'Maya', glyph: 'M', items: [boardItem('bed', 'morning', false), boardItem('cat', 'morning', false, true), boardItem('cat', 'evening', false, true), boardItem('wipe', 'morning', true, true)] },
    // Leo took nothing; the wipe Maya ticked has left his list (the server takes it off), the cat is on both.
    { id: 'l', name: 'Leo', glyph: 'L', items: [boardItem('cat', 'morning', false, true), boardItem('cat', 'evening', false, true), boardItem('shoes', 'anytime', true)] },
  ] } as Pick<TasksBoard, 'lists'>;
  const { grabs, lists } = grabsFromBoard(board);
  expect(lists.map((list) => list.items.map((item) => item.id))).toEqual([['bed'], ['shoes']]);
  expect(grabs.map((grab) => [grab.key, grab.done, grab.by?.id ?? null, grab.eligible.map((person) => person.id)])).toEqual([
    ['cat:morning', false, null, ['m', 'l']], ['cat:evening', false, null, ['m', 'l']], ['wipe:morning', true, 'm', ['m']]]);
  // The column pages them as a child's column does.
  expect(wallListFirst({ current_part: 'morning', items: grabs })?.items.map((grab) => grab.key)).toEqual(['cat:morning', 'wipe:morning']);
});
