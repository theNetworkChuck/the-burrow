import { afterEach, beforeEach, expect, test } from 'bun:test';
import { house, cleanupTasks } from './fixtures/tasks.ts';
import { userId } from '../server/seed.ts';

const ENV = 'BURROW_WALL_GUEST_PIN';
// The wall's routes answer only BURROW_WALL_NETS, which tests leave unset; these requests come from loopback.
const NETS_WAS = process.env.BURROW_WALL_NETS;
beforeEach(() => { process.env.BURROW_WALL_NETS = '127.0.0.1,::1'; });
const DEMO_WAS = process.env.BURROW_DEMO_MODE;
afterEach(() => {
  delete process.env[ENV];
  if (DEMO_WAS === undefined) delete process.env.BURROW_DEMO_MODE; else process.env.BURROW_DEMO_MODE = DEMO_WAS;
  if (NETS_WAS === undefined) delete process.env.BURROW_WALL_NETS; else process.env.BURROW_WALL_NETS = NETS_WAS;
  cleanupTasks();
});

// A guest's wall PIN (BURROW_WALL_GUEST_PIN=1) opens a session that adds a calendar event and nothing else.
function withGuest() {
  const h = house(), guest = 'user_guest_sitter';
  h.app.db.query("INSERT INTO users(id,slug,name,role,auth_kind,glyph,sort,created_at,username) VALUES (?,?,?,'guest','password','🌻',50,?,?)")
    .run(guest, 'sitter', 'Sitter', new Date().toISOString(), 'sitter');
  return { ...h, guest };
}

test('with the setting off (the default) a guest cannot hold a wall PIN', async () => {
  const { call, guest } = withGuest();
  expect((await call('Sam', `/api/m/tasks/people/${guest}/pin`, 'POST', { pin: '2468' })).status).not.toBe(200);
  const people = (await (await call('Nora', '/api/panel/m/calendar/wall/people')).json()).people as { id: string }[];
  expect(people.some((p) => p.id === guest)).toBe(false);
});

test("a parent sets a guest's PIN; it opens her own name only, and the wall shows her as Guest", async () => {
  process.env[ENV] = '1';
  const { app, call, guest } = withGuest();
  expect((await call('Sam', `/api/m/tasks/people/${userId('Sam')}/pin`, 'POST', { pin: '5678' })).status).toBe(200);
  expect((await call('Sam', `/api/m/tasks/people/${guest}/pin`, 'POST', { pin: '5678' })).status).toBe(400);
  expect((await call('Nora', `/api/m/tasks/people/${guest}/pin`, 'POST', { pin: '2468' })).status).toBe(403);
  expect((await call('Sam', `/api/m/tasks/people/${guest}/pin`, 'POST', { pin: '2468' })).status).toBe(200);
  const open = async (user: string, pin: string) => (await call('Nora', '/api/panel/m/tasks/open', 'POST', { user_id: user, pin })).json();
  expect(await open(guest, '2468')).toMatchObject({ state: 'open', parent: false, user_id: guest });
  // A parent's PIN does not open her name, and hers opens no child's list.
  expect((await open(guest, '5678')).state).toBe('wrong_pin');
  expect((await open(userId('Nora'), '2468')).state).toBe('wrong_pin');
  const people = (await (await call('Nora', '/api/panel/m/calendar/wall/people')).json()).people as { id: string; name: string; initial: string; parent: boolean }[];
  expect(people.find((p) => p.id === guest)).toEqual({ id: guest, name: 'Guest', initial: 'G', parent: false });
  expect(JSON.stringify(people)).not.toContain('Sitter');
  expect(JSON.stringify(app.db.query('SELECT * FROM audit_log').all())).not.toContain('2468');
}, 30_000);
// PIN hashing (Bun.password) runs several times above; give it room on a slow machine.

test("a guest's session reaches the calendar add, its keepalive and close, and nothing else", async () => {
  process.env[ENV] = '1';
  // With no Google keys the add is saved in the standalone calendar, which tests turn on by naming a demo mode.
  process.env.BURROW_DEMO_MODE = 'off';
  const { call, guest } = withGuest();
  await call('Sam', `/api/m/tasks/people/${guest}/pin`, 'POST', { pin: '2468' });
  const opened = await (await call('Nora', '/api/panel/m/tasks/open', 'POST', { user_id: guest, pin: '2468' })).json();
  const headers = { 'x-burrow-wall-session': opened.wall_session };
  for (const [path, method, body] of [
    ['/api/panel/m/tasks/list', 'GET', undefined],
    ['/api/panel/m/tasks/marks', 'POST', { task_id: 'task_seed_bed', part: 'morning', done: true }],
    ['/api/panel/m/tasks/koin/requests', 'POST', { item_id: 'x', request_key: 'abcdefgh', price: 1 }],
    ['/api/panel/m/tasks/koin/shop', 'GET', undefined],
    ['/api/panel/m/tasks/keeper', 'GET', undefined],
    ['/api/panel/m/tasks/zone-mode/start', 'POST', undefined],
    ['/api/panel/m/calendar/wall/events/b0aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'PATCH', { title: 'x' }],
    ['/api/panel/m/calendar/wall/events/b0aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'DELETE', undefined],
  ] as const) expect([path, (await call('Nora', path, method, body, headers)).status]).toEqual([path, 403]);
  expect((await call('Nora', '/api/panel/m/tasks/touch', 'POST', {}, headers)).status).toBe(200);
  // The add passes the PIN check and is saved (here in the standalone calendar), added by the guest.
  const add = await call('Nora', '/api/panel/m/calendar/wall/events', 'POST', { title: 'Test', day: '2026-10-25', all_day: true, key: 'guest-test-key-0001' }, headers);
  expect(add.status).toBe(200);
  expect((await add.json()).state).toBe('saved');
  expect((await call('Nora', '/api/panel/m/tasks/close', 'DELETE', undefined, headers)).status).toBe(200);
}, 30_000);
