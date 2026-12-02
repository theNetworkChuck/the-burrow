// The KITCHEN door (the week's dinners and the grocery list on the wall).
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { houseDayOf, addDays } from '../server/modules/grocery/dinner.ts';
import { seedUsers, userId } from '../server/seed.ts';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WALL_BLOCK_PLACES, WALL_DOCK } from '../client/src/wall/contract.ts';
import { Dock } from '../client/src/wall/home/Dock.tsx';
import { chipsThatFit, dinnerTile, listPage, LIST_PAGE, typedLine } from '../client/src/wall/kitchen/kitchen.ts';

type App = ReturnType<typeof createApp>;
const ROOT = join(import.meta.dir, '..');
const PANEL = '/api/panel/m/grocery';
let tmp: string;

// The door is opt-in (BURROW_WALL_KITCHEN); these tests run with it on unless one says otherwise.
// The wall's routes answer only BURROW_WALL_NETS; requests here come from loopback unless a test says otherwise.
const KITCHEN_WAS = process.env.BURROW_WALL_KITCHEN;
const NETS_WAS = process.env.BURROW_WALL_NETS;
const AT_THE_WALL = '127.0.0.1';
beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'burrow-kitchen-'));
  process.env.BURROW_WALL_KITCHEN = '1';
  process.env.BURROW_WALL_NETS = '127.0.0.1,::1';
});
afterAll(() => {
  rmSync(tmp, { recursive: true, force: true });
  if (KITCHEN_WAS === undefined) delete process.env.BURROW_WALL_KITCHEN; else process.env.BURROW_WALL_KITCHEN = KITCHEN_WAS;
  if (NETS_WAS === undefined) delete process.env.BURROW_WALL_NETS; else process.env.BURROW_WALL_NETS = NETS_WAS;
});

function freshApp(): App {
  const app = createApp(join(tmp, `${rid('kitchen')}.sqlite`));
  seedUsers(app.db);
  return app;
}

function request(app: App, path: string, init: { method?: string; body?: unknown; wall?: string; ip?: string } = {}): Promise<Response> {
  const headers: Record<string, string> = { host: 'burrow.local' };
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  if (init.wall) headers['x-burrow-wall-session'] = init.wall;
  return app.fetch(new Request(`http://burrow.local${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  }), init.ip ?? AT_THE_WALL);
}

/** Runs `body` with BURROW_WALL_DINNER_NO_PIN set as given, then puts it back. */
async function withNoPin(value: string | undefined, body: () => Promise<void>): Promise<void> {
  const was = process.env.BURROW_WALL_DINNER_NO_PIN;
  if (value === undefined) delete process.env.BURROW_WALL_DINNER_NO_PIN; else process.env.BURROW_WALL_DINNER_NO_PIN = value;
  try {
    await body();
  } finally {
    if (was === undefined) delete process.env.BURROW_WALL_DINNER_NO_PIN; else process.env.BURROW_WALL_DINNER_NO_PIN = was;
  }
}

/** A PIN session as the Tasks wall's open route writes it, for `user`. */
function wallSession(app: App, user: string, parent = false): string {
  const wallToken = `kitchen-${crypto.randomUUID()}`;
  app.db.query('INSERT INTO tasks_wall_sessions (token_hash, user_id, by_person, parent, expires_at) VALUES (?, ?, ?, ?, ?)')
    .run(sha256(wallToken), user, user, parent ? 1 : 0, Date.now() + 60_000);
  return wallToken;
}

describe('the KITCHEN door on the wall', () => {
  test('door: the dock opens it, and it is where the grocery block is drawn', () => {
    expect(WALL_DOCK.map((door) => door.id)).toContain('kitchen');
    expect(WALL_BLOCK_PLACES.grocery).toContain('kitchen');
  });

  test('off by default: with BURROW_WALL_KITCHEN unset the dock has three doors, the block and state are as before, and the routes are 404', async () => {
    process.env.BURROW_WALL_KITCHEN = '';
    try {
      const app = freshApp();
      const panel = await (await request(app, '/api/panel')).json() as { blocks: { grocery: Record<string, unknown> } };
      expect(panel.blocks.grocery.kitchen).toBeUndefined();
      const state = await (await request(app, `${PANEL}/state`)).json() as Record<string, unknown>;
      expect(Object.keys(state).sort()).toEqual(['items', 'needs']);
      expect((await request(app, `${PANEL}/dinner`)).status).toBe(404);
      expect((await request(app, `${PANEL}/items/gri_x/done`, { method: 'POST' })).status).toBe(404);
      expect((await request(app, `${PANEL}/items/gri_x`, { method: 'DELETE' })).status).toBe(404);
      expect((await request(app, `${PANEL}/recent/forget`, { method: 'POST', body: { name: 'Eggs' } })).status).toBe(404);
      const dock = (kitchen: boolean) => renderToStaticMarkup(createElement(Dock, { onDoor: () => {}, pat: null, kitchen }));
      expect(dock(false)).not.toContain('data-wall-door="kitchen"');
      expect(dock(false)).not.toContain('data-doors="4"');
      expect(dock(true)).toContain('data-wall-door="kitchen"');
      expect(dock(true)).toContain('data-doors="4"');
    } finally {
      process.env.BURROW_WALL_KITCHEN = '1';
    }
  });

  test('on: the wall\'s grocery block says so, so the dock draws the door', async () => {
    const app = freshApp();
    const panel = await (await request(app, '/api/panel')).json() as { blocks: { grocery: Record<string, unknown> } };
    expect(panel.blocks.grocery.kitchen).toBe(true);
  });

  test('groceries: a tick at the wall takes the item off the list, and it comes back as "buy again"', async () => {
    const app = freshApp();
    const added = await (await request(app, `${PANEL}/items`, { method: 'POST', body: { name: 'Milk' } })).json() as { id: string };
    const ticked = await request(app, `${PANEL}/items/${added.id}/done`, { method: 'POST' });
    expect(ticked.status).toBe(200);
    expect(await ticked.json()).toEqual({ needs: 0, items: [], recent: ['Milk'] });
    // On the list again, it is no longer offered to buy again.
    await request(app, `${PANEL}/items`, { method: 'POST', body: { name: 'milk' } });
    const state = await (await request(app, `${PANEL}/state`)).json() as { recent: string[]; needs: number };
    expect(state.needs).toBe(1);
    expect(state.recent).toEqual([]);
    const audit = app.db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'grocery.panel.item.done'").get();
    expect(audit?.n).toBe(1);
  });

  test('dinner: by default the wall sets a day only behind a PIN, and the row says it was set at the wall', async () => withNoPin(undefined, async () => {
    const app = freshApp();
    const today = houseDayOf(new Date());
    const day = addDays(today, 2);
    expect(((await (await request(app, `${PANEL}/dinner`)).json()) as { pin: boolean }).pin).toBe(true);
    expect((await request(app, `${PANEL}/dinner/${day}`, { method: 'PUT', body: { dish: 'Tacos' } })).status).toBe(403);
    // Naming a face is not enough while the PIN rule is on, and the no-PIN faces are not offered.
    expect((await request(app, `${PANEL}/dinner/${day}?by=${userId('Maya')}`, { method: 'PUT', body: { dish: 'Soup' } })).status).toBe(403);
    expect((await request(app, `${PANEL}/dinner/people`)).status).toBe(404);
    const kid = wallSession(app, userId('Maya'));
    const set = await request(app, `${PANEL}/dinner/${day}`, { method: 'PUT', body: { dish: '  Tacos   night ' }, wall: kid });
    expect(set.status).toBe(200);
    const state = await set.json() as { days: { day: string; dish: string | null; via: string | null }[] };
    expect(state.days.find((one) => one.day === day)).toEqual({ day, dish: 'Tacos night', via: 'wall' });
    const row = app.db.query<{ set_by: string; via: string }, [string]>('SELECT set_by, via FROM grocery_dinners WHERE day = ?').get(day);
    expect(row).toEqual({ set_by: userId('Maya'), via: 'wall' });
    // The home board reads the same rows.
    const panel = await (await request(app, '/api/panel')).json() as { blocks: { grocery: { dinner?: { day: string; dish: string }[] } } };
    expect(panel.blocks.grocery.dinner).toEqual([{ day, dish: 'Tacos night' }]);
    // A day gone by is refused in words; a clear takes the row away.
    expect((await request(app, `${PANEL}/dinner/${addDays(today, -1)}`, { method: 'PUT', body: { dish: 'Soup' }, wall: kid })).status).toBe(400);
    expect((await request(app, `${PANEL}/dinner/${day}`, { method: 'DELETE', wall: kid })).status).toBe(200);
    expect(app.db.query('SELECT 1 FROM grocery_dinners').get()).toBeNull();
  }));

  test('dinner: with BURROW_WALL_DINNER_NO_PIN on, a face tapped names who set it', async () => withNoPin('1', async () => {
    const app = freshApp();
    const day = addDays(houseDayOf(new Date()), 1);
    expect(((await (await request(app, `${PANEL}/dinner`)).json()) as { pin: boolean }).pin).toBe(false);
    const people = (await (await request(app, `${PANEL}/dinner/people`)).json()) as { people: { id: string }[] };
    expect(people.people.map((one) => one.id)).toContain(userId('Maya'));
    // Nobody named is refused in words.
    expect((await request(app, `${PANEL}/dinner/${day}`, { method: 'PUT', body: { dish: 'Tacos' } })).status).toBe(400);
    const byFace = await request(app, `${PANEL}/dinner/${day}?by=${userId('Maya')}`, { method: 'PUT', body: { dish: 'Soup' } });
    expect(byFace.status).toBe(200);
    expect(app.db.query<{ set_by: string; via: string }, [string]>('SELECT set_by, via FROM grocery_dinners WHERE day = ?').get(day))
      .toEqual({ set_by: userId('Maya'), via: 'wall' });
    const audit = app.db.query<{ actor: string }, []>("SELECT actor FROM audit_log WHERE action = 'grocery.dinner.set'").get();
    expect(audit).not.toBeNull();
  }));

  test('groceries: a mistaken item is deleted and never offered to buy again; a name can be taken off buy again', async () => {
    const app = freshApp();
    const typo = await (await request(app, `${PANEL}/items`, { method: 'POST', body: { name: 'Mlik' } })).json() as { id: string };
    const deleted = await request(app, `${PANEL}/items/${typo.id}`, { method: 'DELETE' });
    expect(deleted.status).toBe(200);
    // (With nothing left, demo mode may show its sample list; the deleted row is gone either way.)
    const after = await deleted.json() as { items: { name: string }[]; recent: string[] };
    expect(after.items.map((item) => item.name)).not.toContain('Mlik');
    expect(after.recent).toEqual([]);
    expect(app.db.query("SELECT 1 FROM grocery_items WHERE name = 'Mlik'").get()).toBeNull();
    const eggs = await (await request(app, `${PANEL}/items`, { method: 'POST', body: { name: 'Eggs' } })).json() as { id: string };
    await request(app, `${PANEL}/items/${eggs.id}/done`, { method: 'POST' });
    expect(((await (await request(app, `${PANEL}/state`)).json()) as { recent: string[] }).recent).toEqual(['Eggs']);
    const forgot = await request(app, `${PANEL}/recent/forget`, { method: 'POST', body: { name: 'eggs' } });
    expect(forgot.status).toBe(200);
    expect(((await forgot.json()) as { recent: string[] }).recent).toEqual([]);
  });

  test('nets: the door\'s routes answer only the wall\'s own networks', async () => {
    const app = freshApp();
    const outside = '203.0.113.9';
    expect((await request(app, `${PANEL}/dinner`, { ip: outside })).status).toBe(404);
    expect((await request(app, `${PANEL}/items/gri_x/done`, { method: 'POST', ip: outside })).status).toBe(404);
    expect((await request(app, `${PANEL}/items/gri_x`, { method: 'DELETE', ip: outside })).status).toBe(404);
    expect((await request(app, `${PANEL}/recent/forget`, { method: 'POST', body: { name: 'Eggs' }, ip: outside })).status).toBe(404);
  });

  test('no demo dinner: with demo mode off and nothing set, the wall block carries no dinner at all', async () => {
    const was = process.env.BURROW_DEMO_MODE;
    process.env.BURROW_DEMO_MODE = 'off';
    try {
      const app = freshApp();
      const panel = await (await request(app, '/api/panel')).json() as { blocks: { grocery: Record<string, unknown> } };
      expect(panel.blocks.grocery).toEqual({ needs: 0, kitchen: true });
    } finally {
      if (was === undefined) delete process.env.BURROW_DEMO_MODE; else process.env.BURROW_DEMO_MODE = was;
    }
  });

  test('words: tiles name tonight and tomorrow, then the weekday once', () => {
    expect(dinnerTile('2026-12-01', '2026-12-01')).toMatchObject({ big: 'TONIGHT', small: 'Tuesday 1 Dec' });
    expect(dinnerTile('2026-12-02', '2026-12-01')).toMatchObject({ big: 'TOMORROW', small: 'Wednesday 2 Dec' });
    expect(dinnerTile('2026-12-03', '2026-12-01')).toMatchObject({ big: 'THU', small: '3 Dec', full: 'Thursday 3 Dec' });
    expect(typedLine('  a   b ')).toBe('a b');
    // Chips that would be cut off at the row's end are left out whole.
    expect(chipsThatFit(['Salmon and roast potatoes', 'Leftover turkey sandwiches', 'Butter chicken', 'Mac and cheese', 'Tacos'], 1200)).toEqual(['Salmon and roast potatoes', 'Leftover turkey sandwiches', 'Butter chicken']);
  });

  test('list pages: seven rows a page, kept inside the list as it shrinks', () => {
    const items = Array.from({ length: 9 }, (_, index) => index);
    expect(listPage(items, 0)).toEqual({ shown: items.slice(0, LIST_PAGE), from: 0, more: 2 });
    expect(listPage(items, 7)).toEqual({ shown: [7, 8], from: 7, more: 0 });
    expect(listPage(items.slice(0, 5), 7)).toEqual({ shown: items.slice(0, 5), from: 0, more: 0 });
  });

  test('css: tokens only, no colour transition, no text under 20 px', () => {
    const css = readFileSync(join(ROOT, 'client/src/wall/kitchen/wall-kitchen.css'), 'utf8');
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|transition/);
    const sizes = [...css.matchAll(/font-size:\s*(\d+)px/g)].map((m) => Number(m[1]));
    expect(sizes.filter((px) => px < 20)).toEqual([]);
  });
});
