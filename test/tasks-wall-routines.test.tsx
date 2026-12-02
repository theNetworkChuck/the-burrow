import { expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { TasksBoard } from '../client/src/api.ts';
import { wallListFirst, wallListPages } from '../client/src/tasks-client.ts';
import { TasksBoardView } from '../client/src/screens/TasksBoard.tsx';

type BoardItem = TasksBoard['lists'][number]['items'][number];
const item = (id: string, part: BoardItem['part'], done: boolean): BoardItem => ({
  id, name: id, picture: 'bed', part, day: '2026-03-10', done, state: done ? 'done' : 'to_do',
  steps: [], note: null, habit: false, flame: false, your_turn: false, repeat: 'every day',
} as BoardItem);

test('a FAMILY column pages board items by part of the day as her open list does, opening on now', () => {
  const items = [item('bed', 'morning', true), item('teeth', 'evening', false), item('read', 'anytime', false), item('toys', 'morning', false)];
  const morning = wallListPages({ current_part: 'morning', items });
  expect(morning.first).toBe('morning');
  expect(morning.pages.map((page) => [page.part, page.items.map((i) => i.id), page.done, page.total, page.when]))
    .toEqual([['morning', ['bed', 'toys', 'read'], 1, 3, 'now'], ['evening', ['teeth'], 0, 1, 'later']]);
  // Nothing of hers in the afternoon but any-time tasks: they stand on the afternoon's page.
  expect(wallListFirst({ current_part: 'afternoon', items })?.items.map((i) => i.id)).toEqual(['read']);
  // Nothing at all now: the next part with something to do, else the first part.
  expect(wallListPages({ current_part: 'afternoon', items: [item('bed', 'morning', true), item('teeth', 'evening', false)] }).first).toBe('evening');
  expect(wallListPages({ current_part: 'afternoon', items: [item('bed', 'morning', true)] }).first).toBe('morning');
  expect(wallListFirst({ current_part: 'morning', items: [] })).toBeNull();
});

test('on the wall a column shows only the routine for now, with a button per part; the desk board is unchanged', () => {
  const board: TasksBoard = {
    day: '2026-03-10', current_part: 'morning',
    lists: [{ id: 'u-nora', name: 'Nora', glyph: 'N', items: [item('bed', 'morning', true), item('teeth', 'evening', false)] }],
  } as TasksBoard;
  const wall = renderToStaticMarkup(createElement(TasksBoardView, { board, fit: true, onFace: () => {}, onParent: () => {} }));
  expect(wall).toContain('data-routine="morning"');
  expect(wall).toContain('aria-label="Morning, now, all done"');
  expect(wall).toContain('aria-label="Evening"');
  expect(wall).not.toContain('>teeth<');
  const desk = renderToStaticMarkup(createElement(TasksBoardView, { board, onFace: () => {}, onParent: () => {} }));
  expect(desk).not.toContain('data-routine');
  expect(desk).toContain('teeth');
});
