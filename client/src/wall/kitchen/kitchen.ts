/**
 * The KITCHEN door's requests and its small pure rules. The door puts the
 * week's dinners on the wall as tiles, and the grocery list with a tick per
 * item. Every write is a route the server fences to the wall's networks
 * (server/modules/grocery/index.ts). A dinner also names who set it: a family
 * member's PIN session, or, when the house turns on
 * BURROW_WALL_DINNER_NO_PIN, the face tapped.
 */
import { call, type GroceryPanelState } from '../../api.ts';
import type { WallPerson } from '../views/add-event/calls.ts';

export type DinnerVia = 'phone' | 'voice' | 'wall';
export type KitchenDinnerDay = { day: string; dish: string | null; via: DinnerVia | null };
/**
 * GET /api/panel/m/grocery/dinner: today and the next seven days, the dishes had before, and whether
 * setting one asks for a PIN (true unless the house set BURROW_WALL_DINNER_NO_PIN).
 */
export type KitchenDinners = { today: string; days: KitchenDinnerDay[]; recent: string[]; pin?: boolean };
/** Who is setting dinner: a PIN session, or the face tapped when no PIN is asked. */
export type DinnerSetter = { name: string } & ({ wallSession: string } | { id: string });

const BASE = '/api/panel/m/grocery';
const session = (token: string) => ({ 'X-Burrow-Wall-Session': token });
/** The address and headers that name who is setting a day's dinner. */
function dinnerCall(by: DinnerSetter, day: string): { url: string; headers: Record<string, string> } {
  return 'wallSession' in by
    ? { url: `${BASE}/dinner/${day}`, headers: session(by.wallSession) }
    : { url: `${BASE}/dinner/${day}?by=${encodeURIComponent(by.id)}`, headers: {} };
}

export const kitchenCalls = {
  groceries: () => call<GroceryPanelState>(`${BASE}/state`),
  add: (name: string) => call<{ id: string }>(`${BASE}/items`, { method: 'POST', body: JSON.stringify({ name }) }),
  tick: (id: string) => call<GroceryPanelState>(`${BASE}/items/${encodeURIComponent(id)}/done`, { method: 'POST' }),
  /** Delete an item added by mistake, and take a name off "buy again". */
  remove: (id: string) => call<GroceryPanelState>(`${BASE}/items/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  forget: (name: string) => call<GroceryPanelState>(`${BASE}/recent/forget`, { method: 'POST', body: JSON.stringify({ name }) }),
  dinners: () => call<KitchenDinners>(`${BASE}/dinner`),
  /** The faces offered when no PIN is asked (BURROW_WALL_DINNER_NO_PIN). */
  dinnerPeople: () => call<{ people: WallPerson[] }>(`${BASE}/dinner/people`),
  setDinner: (by: DinnerSetter, day: string, dish: string) => {
    const { url, headers } = dinnerCall(by, day);
    return call<KitchenDinners>(url, { method: 'PUT', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ dish }) });
  },
  clearDinner: (by: DinnerSetter, day: string) => {
    const { url, headers } = dinnerCall(by, day);
    return call<KitchenDinners>(url, { method: 'DELETE', headers });
  },
};

/** The longest dinner line the server keeps (DISH_MAX) and the longest grocery name the wall types. */
export const DISH_LETTERS = 60;
export const ITEM_LETTERS = 60;

const SHORT = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;
const LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** A YYYY-MM-DD day's tile words, by the calendar alone: TONIGHT, TOMORROW, or WED with its date under it. */
export function dinnerTile(day: string, today: string): { big: string; small: string; long: string; full: string } {
  const at = new Date(`${day}T00:00:00.000Z`);
  const weekday = at.getUTCDay();
  const date = `${LONG[weekday]} ${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]}`;
  const ahead = Math.round((at.getTime() - Date.parse(`${today}T00:00:00.000Z`)) / 86_400_000);
  if (ahead === 0) return { big: 'TONIGHT', small: date, long: 'Tonight', full: `Tonight, ${date}` };
  if (ahead === 1) return { big: 'TOMORROW', small: date, long: 'Tomorrow', full: `Tomorrow, ${date}` };
  // The capitals already name the weekday, so the line under them gives only the date.
  return { big: SHORT[weekday]!, small: `${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]}`, long: `${LONG[weekday]} ${at.getUTCDate()}`, full: date };
}

/** A typed line as the server keeps it: spaces collapsed and trimmed; empty is no line. */
export function typedLine(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/**
 * The chips that fit one row beside their label, by an estimate of each chip's width at 28 px
 * (about 15 px a letter, 70 for its padding, 400 at most): the row clips, so a chip that would be
 * cut off is left out whole instead.
 */
export function chipsThatFit(names: readonly string[], room = 1480): string[] {
  const shown: string[] = [];
  let used = 0;
  for (const name of names) {
    const width = Math.min(400, name.length * 15 + 70) + 12;
    if (used + width > room) break;
    used += width;
    shown.push(name);
  }
  return shown;
}

/** How many grocery rows one page of the list holds: seven rows of 92 px fit the card under its head. */
export const LIST_PAGE = 7;

/** The page of the list that shows, kept inside the list as it shrinks. */
export function listPage<T>(items: readonly T[], from: number): { shown: T[]; from: number; more: number } {
  const start = items.length === 0 ? 0 : Math.min(from, Math.floor((items.length - 1) / LIST_PAGE) * LIST_PAGE);
  const shown = items.slice(start, start + LIST_PAGE);
  return { shown, from: start, more: Math.max(0, items.length - start - shown.length) };
}

/** The HTTP status an api error carries (api.ts's ApiError is not exported), or null. */
function statusOf(error: unknown): number | null {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : null;
}

/** The error a request ended in, as words for the door. */
export function kitchenProblem(error: unknown, fallback: string): string {
  if (statusOf(error) === 400 && error instanceof Error && error.message) return error.message;
  return fallback;
}

/** True when a request was refused because the PIN's session ended (it lapses a minute after its last use). */
export function sessionEnded(error: unknown): boolean {
  return statusOf(error) === 403;
}
