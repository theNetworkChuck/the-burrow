/**
 * The house's voice assistant in words: her name, as the screens say it, the phrase that wakes her,
 * and the line under her button while no voice service is connected.
 *
 * The server stamps these on the served document (BURROW_ASSISTANT_NAME, BURROW_ASSISTANT_WAKE and
 * BURROW_ASSISTANT_AWAY; server/app.ts `staticFile`), as it stamps the house's time zone, so the first
 * paint already says them. Unset, she is "Pat" and "Hey Pat" wakes her, as before. The name is written
 * as it reads inside a sentence ("Pat", "the Owl"); her button's title drops a leading "the". A wake of
 * "off" means she answers a tap only, and every line that named the phrase asks for her by name instead.
 */
export type Assistant = {
  /** Inside a sentence: "Pat", "the Owl". */
  name: string;
  /** At the start of a sentence: "Pat", "The Owl". */
  Name: string;
  /** On her button: "Pat", "Owl". */
  title: string;
  /** "Hey Pat", or null when only a tap wakes her. */
  wake: string | null;
};

export const DEFAULT_ASSISTANT = 'Pat';

function stamped(attr: string): string | null {
  return typeof document !== 'undefined' ? document.documentElement?.getAttribute?.(attr) ?? null : null;
}

export function assistant(): Assistant {
  const name = stamped('data-assistant')?.trim() || DEFAULT_ASSISTANT;
  const title = name.replace(/^the\s+/i, '');
  const wake = stamped('data-assistant-wake');
  return {
    name,
    Name: name.charAt(0).toUpperCase() + name.slice(1),
    title,
    wake: wake === null ? `Hey ${title}` : wake.trim() || null,
  };
}

/** The line under her button on a screen with no voice service (BURROW_ASSISTANT_AWAY); unset, "lives on the kitchen wall". */
export function assistantAway(): string {
  return stamped('data-assistant-away')?.trim() || 'lives on the kitchen wall';
}

/** The small line under her button when she is ready: 'say "Hey Pat" or tap', or "tap the Owl". */
export function assistantInvite(): string {
  const { name, wake } = assistant();
  return wake ? `say "${wake}" or tap` : `tap ${name}`;
}

/**
 * Asking her for something, in words: 'say “Hey Pat, set a timer”', or 'ask the Owl to set a timer'
 * when only a tap wakes her. `start` capitalises it for the head of a sentence.
 */
export function askAssistant(said: string, asked: string, start = true): string {
  const { name, wake } = assistant();
  const line = wake ? `say “${wake}, ${said}”` : `ask ${name} to ${asked}`;
  return start ? line.charAt(0).toUpperCase() + line.slice(1) : line;
}
