import { afterEach, beforeEach, expect, test } from 'bun:test';
import { house, cleanupTasks } from './fixtures/tasks.ts';
import { userId } from '../server/seed.ts';

const ENV = 'BURROW_WALL_CHILD_NO_PIN';
// The wall's routes answer only BURROW_WALL_NETS, which tests leave unset; these requests come from loopback.
const NETS_WAS = process.env.BURROW_WALL_NETS;
beforeEach(() => { process.env.BURROW_WALL_NETS = '127.0.0.1,::1'; });
afterEach(() => {
  delete process.env[ENV];
  if (NETS_WAS === undefined) delete process.env.BURROW_WALL_NETS; else process.env.BURROW_WALL_NETS = NETS_WAS;
  cleanupTasks();
});

test('with the setting off (the default) a list opens only with a PIN', async () => {
  const { call } = house(), girl = userId('Nora');
  expect((await call('Nora', '/api/panel/m/tasks/open', 'POST', { user_id: girl })).status).toBe(400);
  expect((await (await call('Nora', '/api/panel/m/tasks/today')).json()).no_pin).toBeUndefined();
});

test('with BURROW_WALL_CHILD_NO_PIN=1 a child opens and ticks her own list, and nothing more', async () => {
  process.env[ENV] = '1';
  const { app, call } = house(), girl = userId('Nora');
  expect((await (await call('Nora', '/api/panel/m/tasks/today')).json()).no_pin).toBe(true);

  // A parent's list never opens without a PIN.
  expect((await call('Nora', '/api/panel/m/tasks/open', 'POST', { user_id: userId('Sam') })).status).toBe(403);

  const opened = await (await call('Nora', '/api/panel/m/tasks/open', 'POST', { user_id: girl })).json();
  expect(opened).toMatchObject({ state: 'open', parent: false, user_id: girl, pinless: true });
  expect(app.db.query('SELECT pinless FROM tasks_wall_sessions').get()).toEqual({ pinless: 1 });
  const headers = { 'x-burrow-wall-session': opened.wall_session };

  expect((await call('Nora', '/api/panel/m/tasks/list', 'GET', undefined, headers)).status).toBe(200);
  expect((await call('Nora', '/api/panel/m/tasks/marks', 'POST', { task_id: 'task_seed_bed', part: 'morning', done: true }, headers)).status).toBe(200);
  expect((await call('Nora', '/api/panel/m/tasks/marks', 'POST', { task_id: 'task_seed_bed', part: 'morning', done: true, user_id: userId('Leo') }, headers)).status).toBe(403);
  expect((await call('Nora', '/api/panel/m/tasks/koin/shop', 'GET', undefined, headers)).status).toBe(200);

  // Spending Koin and Zone Mode still need a PIN session.
  expect((await call('Nora', '/api/panel/m/tasks/koin/requests', 'POST', { item_id: 'x', request_key: 'abcdefgh12' }, headers)).status).toBe(403);
  expect((await call('Nora', '/api/panel/m/tasks/zone-mode/start', 'POST', {}, headers)).status).toBe(403);
});
