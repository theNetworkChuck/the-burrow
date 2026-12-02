import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { WallPanel } from '../client/src/wall/contract.ts';
import { HomeBoard } from '../client/src/wall/home/HomeBoard.tsx';
import { createApp } from '../server/app.ts';
import { MODULES } from '../server/modules/index.ts';
import { seedUsers } from '../server/seed.ts';

const tmp = mkdtempSync(join(tmpdir(), 'burrow-removed-modules-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const AT = new Date('2026-03-10T15:00:00Z');
const board = (panel: WallPanel | null) => renderToStaticMarkup(createElement(HomeBoard, {
  panel, now: AT, lost: null, music: { busy: false, problem: '', onMedia: () => {} },
  onDoor: () => {}, onRing: () => {}, pat: null, places: [],
}));
const panelWith = (modules?: string[]) => ({ today: AT.toISOString(), modules, blocks: {} } as unknown as WallPanel);

describe('the wall leaves out the cards of a module removed from MODULES', () => {
  test('GET /api/panel names the registered modules', async () => {
    const app = createApp(join(tmp, 'panel.sqlite'));
    seedUsers(app.db);
    const res = await app.fetch(new Request('http://burrow.local/api/panel', { headers: { host: 'burrow.local' } }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { modules: string[] };
    expect(body.modules).toEqual(MODULES.map((m) => m.id));
  });

  test('the Music and This week cards are drawn only for registered modules', () => {
    const all = board(panelWith(['music', 'scriptorium', 'tasks']));
    expect(all).toContain('data-wall-card="music"');
    expect(all).toContain('data-wall-card="verse"');
    const without = board(panelWith(['tasks', 'calendar']));
    expect(without).not.toContain('data-wall-card="music"');
    expect(without).not.toContain('data-wall-card="verse"');
    expect(without).toContain('data-wall-card="tasks"');
  });

  test('before the first read, or from a server without the list, every card is drawn', () => {
    for (const html of [board(null), board(panelWith(undefined))]) {
      expect(html).toContain('data-wall-card="music"');
      expect(html).toContain('data-wall-card="verse"');
    }
  });
});
