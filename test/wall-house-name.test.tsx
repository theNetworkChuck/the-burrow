import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { WallPanel } from '../client/src/wall/contract.ts';
import { HomeBoard } from '../client/src/wall/home/HomeBoard.tsx';
import { Masthead } from '../client/src/wall/front/Masthead.tsx';

const AT = new Date('2026-03-10T15:00:00Z');
const board = (branding?: { houseName: string; dailyTitle: string; coinName: string }) => renderToStaticMarkup(createElement(HomeBoard, {
  panel: { today: AT.toISOString(), branding, blocks: {} } as unknown as WallPanel,
  now: AT, lost: null, music: { busy: false, problem: '', onMedia: () => {} },
  onDoor: () => {}, onRing: () => {}, pat: null, places: [],
}));
const NO_KIT = { root: [], task: [], ground: [] } as never;

describe('the wall names the house from the panel branding', () => {
  test('the header and the photo card wear the configured house name', () => {
    const html = board({ houseName: 'The Hollow', dailyTitle: 'The Hollow Times', coinName: 'Acorns' });
    expect(html).toContain('THE HOLLOW');
    expect(html).not.toContain('THE BURROW');
    expect(html).toContain('<b>The Hollow</b><span>on this day</span>');
  });

  test('with no branding the wall keeps The Burrow', () => {
    const html = board(undefined);
    expect(html).toContain('THE BURROW');
    expect(html).toContain('<b>The Burrow</b><span>on this day</span>');
  });

  test('the front page title falls back to the configured daily title', () => {
    expect(renderToStaticMarkup(createElement(Masthead, { kit: NO_KIT, title: 'The Hollow Times' }))).toContain('The Hollow Times');
    expect(renderToStaticMarkup(createElement(Masthead, { kit: NO_KIT }))).toContain('The Daily Burrow');
  });
});
