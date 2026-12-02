import { afterEach, beforeEach, expect, test } from 'bun:test';
import { house, cleanupTasks } from './fixtures/tasks.ts';
import { userId } from '../server/seed.ts';

// The route answers only BURROW_WALL_NETS, which tests leave unset; these requests come from loopback.
const NETS_WAS = process.env.BURROW_WALL_NETS;
beforeEach(() => { process.env.BURROW_WALL_NETS = '127.0.0.1,::1'; });
afterEach(() => {
  if (NETS_WAS === undefined) delete process.env.BURROW_WALL_NETS; else process.env.BURROW_WALL_NETS = NETS_WAS;
  cleanupTasks();
});

// The parents' switch for the wall's own sounds, held in tasks_meta and read with the board.
test("a parent's wall session switches the wall's sounds; a child's cannot; the board says it", async () => {
  const { app, call } = house(), girl = userId('Nora'), parent = userId('Sam');
  await call('Sam', `/api/m/tasks/people/${girl}/pin`, 'POST', { pin: '1234' });
  await call('Sam', `/api/m/tasks/people/${parent}/pin`, 'POST', { pin: '5678' });
  const open = async (user: string, pin: string) => (await (await call('Nora', '/api/panel/m/tasks/open', 'POST', { user_id: user, pin })).json()).wall_session as string;
  const board = async () => (await (await call('Nora', '/api/panel/m/tasks/today')).json()).quiet;
  expect(await board()).toBe(false);

  const child = { 'x-burrow-wall-session': await open(girl, '1234') };
  expect((await call('Nora', '/api/panel/m/tasks/sounds', 'POST', { quiet: true }, child)).status).toBe(403);
  expect((await call('Nora', '/api/panel/m/tasks/sounds', 'POST', { quiet: true })).status).toBe(403);

  const mom = { 'x-burrow-wall-session': await open(girl, '5678') };
  expect((await call('Nora', '/api/panel/m/tasks/sounds', 'POST', { quiet: 'yes' }, mom)).status).toBe(400);
  expect(await (await call('Nora', '/api/panel/m/tasks/sounds', 'POST', { quiet: true }, mom)).json()).toEqual({ quiet: true });
  expect(await board()).toBe(true);
  expect(app.db.query("SELECT actor, meta FROM audit_log WHERE action = 'tasks.wall.sounds'").get()).toEqual({ actor: `user:${parent}`, meta: JSON.stringify({ quiet: true }) });
  expect(await (await call('Nora', '/api/panel/m/tasks/sounds', 'POST', { quiet: false }, mom)).json()).toEqual({ quiet: false });
  expect(await board()).toBe(false);
}, 30_000);
