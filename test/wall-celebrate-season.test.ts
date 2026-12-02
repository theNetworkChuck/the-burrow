import { afterEach, describe, expect, test } from 'bun:test';
import { seasonPieces } from '../client/src/wall/celebrate.ts';
import { house, cleanupTasks } from './fixtures/tasks.ts';
import { userId } from '../server/seed.ts';

afterEach(cleanupTasks);

// The celebration's pictures follow the house day; outside a season it keeps its stars.
describe("the celebration's season pictures", () => {
  test('each season by its days, and the stars outside them', () => {
    expect(seasonPieces('2026-10-14')).toEqual(['leaf']);
    expect(seasonPieces('2026-10-15')).toEqual(['pumpkin', 'leaf']);
    expect(seasonPieces('2026-10-31')).toEqual(['pumpkin', 'leaf']);
    expect(seasonPieces('2026-11-30')).toEqual(['leaf']);
    expect(seasonPieces('2026-12-01')).toEqual(['tree', 'snowflake']);
    expect(seasonPieces('2026-12-31')).toEqual(['tree', 'snowflake']);
    expect(seasonPieces('2027-01-01')).toEqual([]);
    expect(seasonPieces('2027-02-07')).toEqual(['heart']);
    expect(seasonPieces('2027-02-15')).toEqual([]);
    // Easter 2027 is 28 March: the week before it to the Monday after.
    expect(seasonPieces('2027-03-20')).toEqual([]);
    expect(seasonPieces('2027-03-21')).toEqual(['egg']);
    expect(seasonPieces('2027-03-29')).toEqual(['egg']);
    expect(seasonPieces('2027-03-30')).toEqual([]);
    expect(seasonPieces('2026-04-05')).toEqual(['egg']);
    expect(seasonPieces('2027-07-04')).toEqual([]);
  });

  test("a family birthday brings the cake first, in or out of a season", () => {
    expect(seasonPieces('2027-07-04', true)).toEqual(['cake']);
    expect(seasonPieces('2026-12-02', true)).toEqual(['cake', 'tree', 'snowflake']);
  });

  test("the board says when one of the family has a birthday today, and never for a guest", async () => {
    const { app, call } = house();
    const board = async () => (await (await call('Nora', '/api/panel/m/tasks/today')).json()).birthday;
    app.db.query("UPDATE users SET birthday = NULL").run();
    expect(await board()).toBe(false);
    app.db.query("INSERT INTO users(id,slug,name,role,auth_kind,glyph,sort,created_at,username,birthday) VALUES ('user_guest_x','guestx','Guest','guest','password','🌻',50,'2026-01-01','guestx','1990-10-24')").run();
    expect(await board()).toBe(false);
    app.db.query('UPDATE users SET birthday = ? WHERE id = ?').run('2019-10-24', userId('Nora'));
    expect(await board()).toBe(true);
  });
});
