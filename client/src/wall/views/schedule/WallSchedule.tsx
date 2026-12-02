/**
 * THE DAY's Schedule page: today and the next four days side by side, one
 * column each, every event a card in its person's colour (people/colour.ts)
 * with its time, a short title and the face of whose it is; all-day ones
 * first. No hour grid. A day with more cards than its column holds shows the
 * ones that fit and "+N more", never a card cut in half. Tonight's dinner sits
 * at a day's foot when one is set. It reads the same week route as the Week
 * page, starting at today.
 */
import { useLayoutEffect, useRef } from 'react';
import type { CalendarEvent, GroceryDinner } from '../../../api.ts';
import { DayDinner } from '../../dinner/DayDinner.tsx';
import { EventRings } from '../../people/EventRings.tsx';
import { facesChosen, useWallPeople } from '../../people/faces.tsx';
import { colourStyle, eventColour, shortTitle } from '../../people/colour.ts';
import { eventFaces } from '../../people/match.ts';
import { addDays, wallToday } from '../month.ts';
import { useWallWeek } from '../week/WallWeek.tsx';
import './wall-schedule.css';

/** The page's code switch. The house's own switch is BURROW_WALL_SCHEDULE (off by default), read by the server into the calendar block. */
export const READY: boolean = true;

/** How many days the page shows: five keep a card's words big on the 1920 px stage. */
export const SCHEDULE_DAYS = 5;

const SHORT = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** A column's head: TODAY, TOMORROW or the weekday, and the date. */
export function scheduleHead(day: string, today: string): { big: string; small: string } {
  const at = new Date(`${day}T12:00:00Z`);
  const small = `${SHORT[at.getUTCDay()]} ${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]}`;
  if (day === today) return { big: 'Today', small };
  if (day === addDays(today, 1)) return { big: 'Tomorrow', small };
  return { big: SHORT[at.getUTCDay()]!.charAt(0) + SHORT[at.getUTCDay()]!.slice(1).toLowerCase(), small: `${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]}` };
}

/** One day's events in the order a card column lists them: all-day (and several-day) first, then by start. */
export function dayEvents(events: readonly CalendarEvent[], day: string): CalendarEvent[] {
  return events
    .filter((event) => event.days.includes(day))
    .sort((a, b) => Number(b.all_day) - Number(a.all_day) || (a.start ?? '').localeCompare(b.start ?? '') || a.title.localeCompare(b.title));
}

/** A card's time line: "All day", "Wed–Fri" for one running several days, or "10:00 AM – 11:00 AM" cut to "10–11 AM". */
export function cardTime(event: CalendarEvent): string {
  if (event.all_day || !event.start_label) {
    if (event.days.length > 1) {
      const first = new Date(`${event.days[0]}T12:00:00Z`).getUTCDay();
      const last = new Date(`${event.days[event.days.length - 1]}T12:00:00Z`).getUTCDay();
      const word = (n: number) => SHORT[n]!.charAt(0) + SHORT[n]!.slice(1).toLowerCase();
      return `${word(first)}–${word(last)}`;
    }
    return 'All day';
  }
  return event.start_label;
}

function Card({ event, past }: { event: CalendarEvent; past: boolean }) {
  const people = useWallPeople();
  const faces = eventFaces(event.title, people);
  const colour = eventColour(faces, people);
  const title = facesChosen(people) ? shortTitle(event.title, people) : event.title;
  return (
    <li className={`wall-sched-card${event.all_day ? ' is-allday' : ''}${past ? ' is-past' : ''}`} style={colourStyle(colour)} aria-label={`${cardTime(event)}: ${event.title}`} data-sched-card="">
      <span className="wall-sched-time">{cardTime(event)}</span>
      <b className="wall-sched-title">{title}</b>
      <span className="wall-sched-face"><EventRings faces={faces} size="bar" /></span>
    </li>
  );
}

/**
 * After layout, leaves out whole any card that would run past its column's
 * foot and says how many on the column's "+N more" line.
 */
function useFitCards(deps: string) {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    for (const column of element.querySelectorAll<HTMLElement>('[data-sched-day]')) {
      const list = column.querySelector<HTMLElement>('.wall-sched-list');
      const more = column.querySelector<HTMLElement>('.wall-sched-more');
      if (!list || !more) continue;
      const cards = [...list.querySelectorAll<HTMLElement>('[data-sched-card]')];
      for (const card of cards) card.style.display = '';
      more.hidden = true;
      const floor = () => list.getBoundingClientRect().bottom + 1;
      let hidden = 0;
      if (cards.some((card) => card.getBoundingClientRect().bottom > floor())) {
        // Room for the more line too: drop cards from the end until the last one shown clears the foot.
        more.hidden = false;
        for (let index = cards.length - 1; index >= 0; index -= 1) {
          if (cards[index]!.getBoundingClientRect().bottom <= floor()) break;
          cards[index]!.style.display = 'none';
          hidden += 1;
        }
        more.textContent = `+${hidden} more`;
      }
    }
  }, [deps]);
  return root;
}

export function WallSchedule({ now, dinner, visible }: { now: number; dinner?: GroceryDinner[]; visible: boolean }) {
  const today = wallToday(now);
  const read = useWallWeek(today);
  const events = read.data?.events ?? [];
  const days = Array.from({ length: SCHEDULE_DAYS }, (_, index) => addDays(today, index));
  const root = useFitCards(`${visible}|${today}|${events.map((event) => event.id).join(',')}`);
  return (
    <div className="wall-sched" ref={root}>
      {days.map((day) => {
        const head = scheduleHead(day, today);
        const list = dayEvents(events, day);
        return (
          <section key={day} className={`wall-sched-day${day === today ? ' is-today' : ''}`} data-sched-day={day} aria-label={`${head.big}, ${head.small}`}>
            <header className="wall-sched-head"><b>{head.big}</b><span>{head.small}</span></header>
            <ul className="wall-sched-list">
              {list.map((event) => (
                <Card key={event.id} event={event} past={!event.all_day && event.end !== null && Date.parse(event.end) <= now} />
              ))}
              {read.data && list.length === 0 ? <li className="wall-sched-free">Nothing planned</li> : null}
              {!read.data ? <li className="wall-sched-free">{read.failed ? 'The calendar did not answer' : 'Reading…'}</li> : null}
            </ul>
            <p className="wall-sched-more" hidden />
            <footer className="wall-sched-dinner"><DayDinner dinner={dinner} day={day} on="card" /></footer>
          </section>
        );
      })}
    </div>
  );
}
