/**
 * Whose colour an event wears on the Week and Month pages, and its title
 * without the name its face and colour already say. Each family member takes a
 * colour from the --person-1 to --person-8 tokens (design/tokens.css) by their
 * place in the family's order, as the panel lists them; an event wears the
 * colour of the first person it names, and the whole family's events keep the
 * house colour. Who it is is told by the face on it too, never by colour alone.
 */
import type { CSSProperties } from 'react';
import type { WallPerson } from '../../api.ts';
import type { EventFaces } from './match.ts';

/** How many person colours the tokens hold; a ninth person starts the palette again. */
export const PERSON_COLOUR_COUNT = 8;

/** A person's colour, by their place in the family's order, as a CSS value. */
export function personColour(id: string, people: readonly WallPerson[]): string | null {
  const at = people.findIndex((one) => one.id === id);
  return at < 0 ? null : `var(--person-${(at % PERSON_COLOUR_COUNT) + 1})`;
}

/** The colour of the first person an event names, or null for the whole family's (it keeps the house colour). */
export function eventColour(faces: EventFaces, people: readonly WallPerson[]): string | null {
  if (faces.kind !== 'people') return null;
  for (const id of faces.ids) {
    const colour = personColour(id, people);
    if (colour) return colour;
  }
  return null;
}

/** The style that sets `--ec` (the event's colour) for the CSS, merged into what the element already sets. */
export function colourStyle(colour: string | null, base: CSSProperties = {}): CSSProperties {
  return colour ? ({ ...base, ['--ec' as string]: colour } as CSSProperties) : base;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The title less a leading "Name:" (any name a family member goes by), once
 * the event's face and colour say who it is: "Maya: swim" is "Swim". A title
 * that is nothing but the name keeps it.
 */
export function shortTitle(title: string, people: readonly WallPerson[]): string {
  for (const person of people) {
    for (const name of [person.name, ...person.names]) {
      if (!name.trim()) continue;
      const match = new RegExp(`^\\s*${escape(name.trim())}\\s*:\\s*(\\S.*)$`, 'iu').exec(title);
      if (match) {
        const rest = match[1]!;
        return rest.charAt(0).toLocaleUpperCase('en-US') + rest.slice(1);
      }
    }
  }
  return title;
}
