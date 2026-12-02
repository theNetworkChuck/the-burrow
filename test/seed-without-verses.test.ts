import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../server/db.ts';
import { MODULES, allMigrations } from '../server/modules/index.ts';
import { FAMILY, seed } from '../server/seed.ts';

describe('seed() with the scriptorium module removed from MODULES', () => {
  test('seeds the family and skips the verse decks, whose tables do not exist', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'burrow-seed-noverses-'));
    const db = openDb(join(tmp, 'noverses.sqlite'), allMigrations(MODULES.filter((m) => m.id !== 'scriptorium')));
    try {
      expect(db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'decks'").get()).toBeNull();
      expect(seed(db)).toEqual({ verses: 0, catechism: 0 });
      const users = db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM users').get()!.n;
      expect(users).toBe(FAMILY.length);
    } finally {
      db.close();
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
