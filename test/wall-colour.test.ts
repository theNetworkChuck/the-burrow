import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { WallPerson } from '../client/src/api.ts';
import { colourStyle, eventColour, personColour, shortTitle } from '../client/src/wall/people/colour.ts';

const PEOPLE: WallPerson[] = [
  { id: 'u-alex', name: 'Alex', names: ['Dad'], face: null },
  { id: 'u-maya', name: 'Maya', names: [], face: null },
  { id: 'u-leo', name: 'Leo', names: [], face: null },
];

describe('each event in its person\'s colour', () => {
  test('a person\'s colour is a token, by their place in the family\'s order', () => {
    expect(personColour('u-alex', PEOPLE)).toBe('var(--person-1)');
    expect(personColour('u-leo', PEOPLE)).toBe('var(--person-3)');
    expect(personColour('u-nobody', PEOPLE)).toBeNull();
    const nine = Array.from({ length: 9 }, (_, i) => ({ id: `u-${i}`, name: `P${i}`, names: [], face: null }));
    expect(personColour('u-8', nine)).toBe('var(--person-1)');
    const tokens = readFileSync(join(import.meta.dir, '..', 'design/tokens.css'), 'utf8');
    for (let n = 1; n <= 8; n++) expect(tokens).toContain(`--person-${n}:`);
  });

  test('an event wears its first named person\'s colour; the whole family keeps the house colour', () => {
    expect(eventColour({ kind: 'people', ids: ['u-maya', 'u-alex'] }, PEOPLE)).toBe('var(--person-2)');
    expect(eventColour({ kind: 'people', ids: ['u-guest', 'u-leo'] }, PEOPLE)).toBe('var(--person-3)');
    expect(eventColour({ kind: 'family' }, PEOPLE)).toBeNull();
    expect(colourStyle(null, { left: 4 })).toEqual({ left: 4 });
    expect(colourStyle('var(--person-1)', { left: 4 })).toEqual({ left: 4, '--ec': 'var(--person-1)' } as never);
  });

  test('a leading name or nickname and its colon go, and the rest starts with a capital', () => {
    expect(shortTitle('Maya: swim', PEOPLE)).toBe('Swim');
    expect(shortTitle('Dad: work', PEOPLE)).toBe('Work');
    expect(shortTitle('maya:  Little Gym', PEOPLE)).toBe('Little Gym');
    expect(shortTitle('Swim with Maya', PEOPLE)).toBe('Swim with Maya');
    expect(shortTitle('Maya:', PEOPLE)).toBe('Maya:');
    expect(shortTitle('Ninja: Leo', PEOPLE)).toBe('Ninja: Leo');
  });
});
