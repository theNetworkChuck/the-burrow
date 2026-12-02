import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assistant, assistantAway, assistantInvite, askAssistant } from '../client/src/assistant.ts';
import { problemWords } from '../client/src/wall/timer-start/flow.ts';
import { timerHint } from '../client/src/wall/timers/model.ts';
import { PAT_LINES, PAT_WORDS } from '../client/src/wall/pat/machine.ts';
import { staticFile } from '../server/app.ts';
import { readAssistant } from '../server/seed.ts';

const KEYS = ['BURROW_ASSISTANT_NAME', 'BURROW_ASSISTANT_WAKE', 'BURROW_ASSISTANT_AWAY'] as const;
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
const doc = (globalThis as { document?: unknown });

afterEach(() => {
  for (const key of KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  delete doc.document;
});

/** The document's root as the server stamped it, for the client's words. */
function stamped(attrs: Record<string, string>) {
  doc.document = { documentElement: { getAttribute: (name: string) => attrs[name] ?? null } };
}

async function served(): Promise<string> {
  const dist = mkdtempSync(join(tmpdir(), 'burrow-assistant-'));
  try {
    writeFileSync(join(dist, 'index.html'), '<!doctype html><html lang="en"><body></body></html>');
    return await staticFile('/panel', dist).text();
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
}

describe("the voice assistant's name is the house's setting", () => {
  test('unset, she is Pat, "Hey Pat" wakes her, and every line is the old one', () => {
    for (const key of KEYS) delete process.env[key];
    expect(readAssistant()).toEqual({ name: 'Pat', wake: 'Hey Pat', away: '' });
    expect(assistant()).toEqual({ name: 'Pat', Name: 'Pat', title: 'Pat', wake: 'Hey Pat' });
    expect(assistantInvite()).toBe('say "Hey Pat" or tap');
    expect(assistantAway()).toBe('lives on the kitchen wall');
    expect(askAssistant('set a timer', 'set a timer')).toBe('Say “Hey Pat, set a timer”');
    expect(problemWords('not_set_up')).toBe('Timers by touch are not set up yet. Say “Hey Pat, set a timer”.');
    expect(PAT_LINES.error).toBe("Pat didn't catch that. Please try again.");
    expect(PAT_WORDS.speaking).toBe('Pat');
  });

  test('a name with no wake word is asked for by name, and her button drops "the"', () => {
    process.env.BURROW_ASSISTANT_NAME = 'the Owl';
    process.env.BURROW_ASSISTANT_WAKE = 'off';
    expect(readAssistant()).toEqual({ name: 'the Owl', wake: '', away: '' });
    stamped({ 'data-assistant': 'the Owl', 'data-assistant-wake': '' });
    expect(assistant()).toEqual({ name: 'the Owl', Name: 'The Owl', title: 'Owl', wake: null });
    expect(assistantInvite()).toBe('tap the Owl');
    expect(askAssistant('set a timer', 'set a timer', false)).toBe('ask the Owl to set a timer');
    expect(problemWords('house')).toBe('The house did not start it. Try again, or ask the Owl to set a timer.');
    expect(PAT_LINES.error).toBe("The Owl didn't catch that. Please try again.");
    expect(PAT_WORDS.speaking).toBe('Owl');
    expect(timerHint([])).toBe('Ask the Owl to cancel the timer, or to add five minutes to it');
  });

  test('a name with a wake phrase keeps the phrase in every line', () => {
    stamped({ 'data-assistant': 'Juniper', 'data-assistant-wake': 'Hey Juniper' });
    expect(assistantInvite()).toBe('say "Hey Juniper" or tap');
    expect(timerHint([])).toBe('Say “Hey Juniper, cancel the timer” or “add five minutes to the timer”');
  });

  test('the served document carries all three, escaped', async () => {
    process.env.BURROW_ASSISTANT_NAME = 'Pat "the" <Cat>';
    process.env.BURROW_ASSISTANT_WAKE = 'off';
    process.env.BURROW_ASSISTANT_AWAY = 'tap the cat';
    expect(await served()).toContain('data-assistant="Pat &quot;the&quot; &lt;Cat>" data-assistant-wake="" data-assistant-away="tap the cat"');
    stamped({ 'data-assistant-away': 'tap the cat' });
    expect(assistantAway()).toBe('tap the cat');
  });

  test('unset, the served document says Pat and carries no away line', async () => {
    for (const key of KEYS) delete process.env[key];
    const html = await served();
    expect(html).toContain('data-assistant="Pat" data-assistant-wake="Hey Pat"');
    expect(html).not.toContain('data-assistant-away');
  });
});
