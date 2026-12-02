/**
 * The KITCHEN door: the week's dinners and the grocery list on the wall. Two
 * cream cards fill the body:
 *
 * - Dinner this week: today and the next seven days as tiles, tonight first
 *   and marked. A tap on a tile opens its sheet: whose PIN (once per visit),
 *   or with BURROW_WALL_DINNER_NO_PIN on, one tap on a face; then the dishes
 *   had before as one-tap buttons and the wall's keyboard, Save or Clear. The home board's Today card shows tonight's line from the same
 *   rows, so the panel is read again after each change.
 * - Groceries: one big row per item, ticked off with one tap. A tick waits
 *   four seconds, struck through and saying so, and a second tap keeps the
 *   item; only then is it sent. "Add" opens the keyboard with "buy again"
 *   buttons for what was ticked off before. Neither needs a PIN, as adding at
 *   the wall never has: the list is the house's.
 *
 * A sheet replaces the cards rather than covering them, as the Add event page
 * does, and holds the wall (no reload under a hand that is typing).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { GroceryPanelState } from '../../api.ts';
import { KitPicture } from '../kit/KitPicture.tsx';
import { Keyboard } from '../kit/Keyboard.tsx';
import { NumberPad } from '../kit/NumberPad.tsx';
import { useWallHold } from '../hold.ts';
import { WallViewBar } from '../views/WallViewBar.tsx';
import { WhoMark } from '../views/add-event/WallAddEvent.tsx';
import { wallCalls, type WallPerson } from '../views/add-event/calls.ts';
import {
  DISH_LETTERS, ITEM_LETTERS, chipsThatFit, dinnerTile, kitchenCalls, kitchenProblem, listPage, sessionEnded, typedLine,
  type DinnerSetter, type KitchenDinners,
} from './kitchen.ts';
import '../views/add-event/wall-add-event.css';
import './wall-kitchen.css';

/** Who is setting dinner: a PIN session, or the face tapped when the house asks no PIN. */
type Session = DinnerSetter;
type Sheet = { kind: 'dinner'; day: string } | { kind: 'add' } | null;

/** How long a ticked item waits, struck through, before it leaves the list. */
const TICK_WAIT_MS = 4000;

export function WallKitchen({ onHome, reload }: { onHome: () => void; reload: () => Promise<void> }) {
  const [dinners, setDinners] = useState<KitchenDinners | null>(null);
  const [dinnerNote, setDinnerNote] = useState('');
  const [list, setList] = useState<GroceryPanelState | null>(null);
  const [listNote, setListNote] = useState('');
  const [sheet, setSheet] = useState<Sheet>(null);
  const [session, setSession] = useState<Session | null>(null);
  const open = useRef<Session | null>(null);
  open.current = session;
  useWallHold(sheet !== null, 'the kitchen door is being written on');

  const readDinners = useCallback(async () => {
    try {
      setDinners(await kitchenCalls.dinners());
      setDinnerNote('');
    } catch {
      setDinnerNote('The wall could not read the dinners. It will try again.');
    }
  }, []);
  const readList = useCallback(async () => {
    try {
      setList(await kitchenCalls.groceries());
      setListNote('');
    } catch {
      setListNote('The grocery list lost the house. It will try again.');
    }
  }, []);
  useEffect(() => {
    void readDinners();
    void readList();
    const timer = window.setInterval(() => { void readDinners(); void readList(); }, 60_000);
    return () => window.clearInterval(timer);
  }, [readDinners, readList]);
  // A PIN's session goes with the door. Closing it is a courtesy: it ends by itself a minute after its last use.
  useEffect(() => () => { const s = open.current; if (s && 'wallSession' in s) wallCalls.close(s.wallSession).catch(() => undefined); }, []);

  const body = sheet?.kind === 'dinner' && dinners ? (
    <DinnerSheet
      day={sheet.day}
      dinners={dinners}
      session={session}
      onSession={setSession}
      onSaved={(next) => { setDinners(next); setSheet(null); void reload(); }}
      onCancel={() => setSheet(null)}
    />
  ) : sheet?.kind === 'add' ? (
    <AddSheet
      recent={list?.recent ?? []}
      onAdded={(next) => { if (next) setList(next); }}
      onDone={() => { setSheet(null); void readList(); }}
    />
  ) : (
    <div className="wk-kitchen">
      <DinnerWeek dinners={dinners} note={dinnerNote} onDay={(day) => setSheet({ kind: 'dinner', day })} />
      <GroceryCard list={list} note={listNote} onList={setList} onProblem={setListNote} onAdd={() => setSheet({ kind: 'add' })} />
    </div>
  );
  return (
    <>
      <WallViewBar door="kitchen" onHome={onHome} />
      <div className="wall-view-body">{body}</div>
    </>
  );
}

// ── dinner this week ──

function DinnerWeek({ dinners, note, onDay }: { dinners: KitchenDinners | null; note: string; onDay: (day: string) => void }) {
  const set = dinners?.days.filter((one) => one.dish).length ?? 0;
  return (
    <section className="wk-kitchen-card wk-dinners" aria-label="Dinner this week">
      <p className="wall-label">Dinner this week<em>{dinners === null ? (note || 'reading…') : `${set} of 8 days planned · tap a day`}</em></p>
      <div className="wk-dinner-grid">
        {(dinners?.days ?? []).map((one) => {
          const tile = dinnerTile(one.day, dinners!.today);
          return (
            <button type="button" key={one.day} className="wk-dinner-day" data-today={one.day === dinners!.today ? 'true' : undefined}
              data-set={one.dish ? 'true' : undefined} aria-label={`${tile.long}: ${one.dish ?? 'no dinner yet'}. Tap to ${one.dish ? 'change it' : 'set it'}.`}
              onClick={() => onDay(one.day)}>
              <span className="wk-dinner-when"><b>{tile.big}</b><small>{tile.small}</small></span>
              <span className="wk-dinner-dish">
                {one.dish ? <><span className="wk-dinner-mark" aria-hidden="true"><KitPicture place="mark" name="dinner" on="card" size={40} /></span><span className="wk-dinner-words">{one.dish}</span></>
                  : <span className="wk-dinner-empty">Not planned · tap to add</span>}
              </span>
            </button>
          );
        })}
      </div>
      {dinners !== null && note ? <p className="wk-kitchen-note" role="status">{note}</p> : null}
    </section>
  );
}

function DinnerSheet({ day, dinners, session, onSession, onSaved, onCancel }: {
  day: string;
  dinners: KitchenDinners;
  session: Session | null;
  onSession: (session: Session | null) => void;
  onSaved: (next: KitchenDinners) => void;
  onCancel: () => void;
}) {
  const now = dinners.days.find((one) => one.day === day)?.dish ?? '';
  const tile = dinnerTile(day, dinners.today);
  const [dish, setDish] = useState(now);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const line = typedLine(dish);
  // The server says whether a PIN is asked; an older answer without the word is read as the PIN rule.
  const pin = dinners.pin !== false;

  const send = async (what: 'save' | 'clear', s: Session, chosen = line) => {
    setBusy(true);
    setWords(what === 'save' ? 'Saving…' : 'Clearing…');
    try {
      const next = what === 'save' ? await kitchenCalls.setDinner(s, day, chosen) : await kitchenCalls.clearDinner(s, day);
      onSaved(next);
    } catch (error) {
      if ('wallSession' in s && sessionEnded(error)) {
        // The PIN's minute ran out: ask for it again, keeping what was typed.
        onSession(null);
        setWords('Your PIN timed out. Tap your name and enter it again.');
      } else {
        setWords(kitchenProblem(error, 'The wall could not reach the Burrow. Try again.'));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="wall-add wk-kitchen-sheet" aria-label={`Dinner for ${tile.long}`}>
      <header className="wall-add-card">
        <span className="wk-sheet-mark" aria-hidden="true"><KitPicture place="mark" name="dinner" on="card" size={64} /></span>
        <div className="wall-add-what">
          <small>Dinner · {tile.full}</small>
          <strong className={line ? '' : 'is-empty'}>{line || 'What is for dinner? · not yet'}</strong>
          <span>{words || (session ? `Set by ${session.name}` : pin ? 'A PIN puts your name on it' : 'Tap your face, then type or tap a dish')}</span>
        </div>
        <div className="wall-add-actions">
          <button type="button" className="wall-add-btn" onClick={onCancel}>Cancel</button>
          {session && now ? <button type="button" className="wall-add-btn" disabled={busy} onClick={() => void send('clear', session)}>Clear</button> : null}
          {session ? <button type="button" className="wall-add-btn is-go" disabled={busy || !line || line === now} onClick={() => void send('save', session)}>Save</button> : null}
        </div>
      </header>
      <div className="wk-sheet-body">
        {session ? (
          <div className="wk-sheet-type">
            {dinners.recent.length ? (
              <div className="wk-chips" role="group" aria-label="Had before">
                <span className="wall-kit-ask">Had before · one tap sets it</span>
                {/* A dish had before is one tap: it is saved for this day at once. */}
                {chipsThatFit(dinners.recent).map((one) => (
                  <button type="button" key={one} className="wk-chip" aria-pressed={line === one} disabled={busy} onClick={() => { setDish(one); void send('save', session, one); }}><span>{one}</span></button>
                ))}
              </div>
            ) : null}
            <Keyboard value={dish} onChange={setDish} max={DISH_LETTERS} label="Keyboard for the dinner" />
          </div>
        ) : pin
          ? <WhoPin onOpen={(s) => { onSession(s); setWords(''); }} />
          : <WhoPick onPick={(s) => { onSession(s); setWords(''); }} />}
      </div>
    </section>
  );
}

/** Whose PIN: the family's faces, then the PIN pad for the one tapped. */
function WhoPin({ onOpen }: { onOpen: (session: Session) => void }) {
  const [people, setPeople] = useState<WallPerson[] | null>(null);
  const [note, setNote] = useState('');
  const [person, setPerson] = useState<WallPerson | null>(null);
  const [pin, setPin] = useState('');
  const [pinWords, setPinWords] = useState('');
  const [resting, setResting] = useState(false);
  const asked = useRef(0);
  useEffect(() => {
    let live = true;
    wallCalls.people().then((answer) => { if (live) setPeople(answer.people); }, () => { if (live) setNote('The wall could not read the family. Try again in a minute.'); });
    return () => { live = false; };
  }, []);
  const check = async (value: string) => {
    if (!person) return;
    const seq = ++asked.current;
    setPinWords('Checking…');
    try {
      const answer = await wallCalls.openPin(person.id, value);
      if (seq !== asked.current) return;
      setPin('');
      if (answer.state === 'open') { onOpen({ wallSession: answer.wall_session, name: person.name }); return; }
      setPinWords(answer.state === 'wait' ? `Take a breath. Try again in ${answer.wait_seconds} seconds.` : 'That PIN did not match. Try again.');
      if (answer.state === 'wait') {
        setResting(true);
        window.setTimeout(() => { if (seq === asked.current) { setResting(false); setPinWords(''); } }, answer.wait_seconds * 1000);
      }
    } catch {
      if (seq !== asked.current) return;
      setPin('');
      setPinWords('The wall could not reach the Burrow. Try again.');
    }
  };
  return (
    <div className="wall-add-who">
      <div className="wall-add-people" role="group" aria-label="Who is setting dinner?">
        <span className="wall-kit-ask">Who is setting dinner?</span>
        <div className="wall-add-faces">
          {(people ?? []).map((one) => (
            <button type="button" key={one.id} className={`wall-add-face${person?.id === one.id ? ' is-on' : ''}`} aria-pressed={person?.id === one.id}
              onClick={() => { asked.current += 1; setPerson(one); setPin(''); setPinWords(''); }}>
              <WhoMark person={one} />
              <span>{one.name}{person?.id === one.id ? ' · picked' : ''}</span>
            </button>
          ))}
        </div>
        {people === null ? <p className="wall-add-note">{note || 'Reading the family…'}</p> : null}
        <p className="wall-add-note">One PIN sets every day while this door is open.</p>
      </div>
      {person ? (
        <NumberPad value={pin} onChange={(value) => { setPin(value); setPinWords(''); }} onComplete={(value) => void check(value)}
          heading={`${person.name}, your PIN`} disabled={resting} note={pinWords || 'After 3 wrong PINs the pad rests for 10 seconds.'} />
      ) : <p className="wall-add-pick">Tap your name for your PIN.</p>}
    </div>
  );
}

/** Who is setting dinner with no PIN asked (BURROW_WALL_DINNER_NO_PIN): the household's faces, one tap. */
function WhoPick({ onPick }: { onPick: (session: Session) => void }) {
  const [people, setPeople] = useState<WallPerson[] | null>(null);
  const [note, setNote] = useState('');
  useEffect(() => {
    let live = true;
    kitchenCalls.dinnerPeople().then((answer) => { if (live) setPeople(answer.people); }, () => { if (live) setNote('The wall could not read the family. Try again in a minute.'); });
    return () => { live = false; };
  }, []);
  return (
    <div className="wall-add-who">
      <div className="wall-add-people" role="group" aria-label="Who is setting dinner?">
        <span className="wall-kit-ask">Who is setting dinner?</span>
        <div className="wall-add-faces">
          {(people ?? []).map((one) => (
            <button type="button" key={one.id} className="wall-add-face" onClick={() => onPick({ id: one.id, name: one.name })}>
              <WhoMark person={one} />
              <span>{one.name}</span>
            </button>
          ))}
        </div>
        {people === null ? <p className="wall-add-note">{note || 'Reading the family…'}</p> : null}
      </div>
    </div>
  );
}

// ── groceries ──

function GroceryCard({ list, note, onList, onProblem, onAdd }: {
  list: GroceryPanelState | null;
  note: string;
  onList: (next: GroceryPanelState) => void;
  onProblem: (words: string) => void;
  onAdd: () => void;
}) {
  const [from, setFrom] = useState(0);
  const [ticking, setTicking] = useState<Record<string, number>>({});
  // The item whose delete is being asked about ("Delete it?" in its row).
  const [asking, setAsking] = useState<string | null>(null);
  const timers = useRef(new Map<string, number>());
  useEffect(() => () => { for (const timer of timers.current.values()) window.clearTimeout(timer); }, []);
  const items = list?.items ?? [];
  const page = listPage(items, from);

  const send = async (id: string) => {
    timers.current.delete(id);
    try {
      onList(await kitchenCalls.tick(id));
    } catch {
      onProblem('That item did not tick off. Try again.');
    }
    setTicking((all) => { const next = { ...all }; delete next[id]; return next; });
  };
  const remove = async (id: string) => {
    setAsking(null);
    try {
      onList(await kitchenCalls.remove(id));
    } catch {
      onProblem('That item was not deleted. Try again.');
    }
  };
  // What still needs buying: an item struck through and waiting to leave no longer counts.
  const needed = items.filter((item) => ticking[item.id] === undefined).length;
  const tap = (id: string) => {
    const waiting = timers.current.get(id);
    if (waiting !== undefined) {
      // A second tap keeps the item.
      window.clearTimeout(waiting);
      timers.current.delete(id);
      setTicking((all) => { const next = { ...all }; delete next[id]; return next; });
      return;
    }
    timers.current.set(id, window.setTimeout(() => void send(id), TICK_WAIT_MS));
    setTicking((all) => ({ ...all, [id]: Date.now() }));
  };

  return (
    <section className="wk-kitchen-card wk-groceries" aria-label="Groceries">
      <div className="wk-groceries-head">
        <p className="wall-label">Groceries<em>{list === null ? 'reading…' : needed === 0 ? 'nothing needed' : `${needed} needed`}</em></p>
        <button type="button" className="wall-add-btn is-go wk-add-item" onClick={onAdd}>
          <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d="M24 10v28M10 24h28" /></svg>Add
        </button>
      </div>
      <ul className="wk-grocery-list">
        {page.shown.map((item) => {
          const on = ticking[item.id] !== undefined;
          return (
            <li key={item.id} className="wk-grocery-item">
              {asking === item.id ? (
                <div className="wk-grocery-ask" role="group" aria-label={`Delete ${item.name}?`}>
                  <span className="wk-grocery-name">Delete {item.name}?</span>
                  <button type="button" className="wall-add-btn" onClick={() => setAsking(null)}>Keep</button>
                  <button type="button" className="wall-add-btn is-go" onClick={() => void remove(item.id)}>Delete</button>
                </div>
              ) : <>
                <button type="button" className="wk-grocery-row" aria-pressed={on} data-ticked={on ? 'true' : undefined}
                  aria-label={on ? `${item.name}, ticked off. Tap to keep it.` : `${item.name}. Tap when it is in the basket.`} onClick={() => tap(item.id)}>
                  <span className="wk-tick" aria-hidden="true">{on ? <svg viewBox="0 0 48 48"><path d="M11 25l9 9 17-19" /></svg> : null}</span>
                  <span className="wk-grocery-name">{item.name}</span>
                  {on ? <span className="wk-grocery-keep">tap to keep it</span> : item.qty_note ? <span className="wk-grocery-qty">{item.qty_note}</span> : null}
                </button>
                {on ? null : (
                  <button type="button" className="wk-grocery-x" aria-label={`Delete ${item.name} from the list`} onClick={() => setAsking(item.id)}>
                    <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d="M14 14l20 20M34 14L14 34" /></svg>
                  </button>
                )}
              </>}
            </li>
          );
        })}
        {list !== null && items.length === 0 ? <li className="wk-grocery-none">The list is empty. Tap Add when something runs out.</li> : null}
      </ul>
      <div className="wk-groceries-foot">
        {note ? <p className="wk-kitchen-note" role="status">{note}</p>
          : items.length > 0 ? <p className="wk-kitchen-note">Tap an item when it is in the basket.</p> : null}
        {page.from > 0 || page.more > 0 ? (
          <div className="wk-pager">
            <button type="button" className="wall-add-btn" disabled={page.from === 0} onClick={() => setFrom(Math.max(0, page.from - 7))}>Back</button>
            <button type="button" className="wall-add-btn" disabled={page.more === 0} onClick={() => setFrom(page.from + 7)}>{page.more > 0 ? `${page.more} more` : 'More'}</button>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function AddSheet({ recent, onAdded, onDone }: { recent: string[]; onAdded: (next: GroceryPanelState | null) => void; onDone: () => void }) {
  const [name, setName] = useState('');
  const [added, setAdded] = useState<string[]>([]);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  // A name taken off "buy again" (a typo bought once).
  const forget = async (value: string) => {
    if (busy) return;
    setBusy(true);
    try {
      onAdded(await kitchenCalls.forget(value));
      setWords(`${value} is off Buy again.`);
    } catch (error) {
      setWords(kitchenProblem(error, 'The wall could not reach the Burrow. Try again.'));
    } finally {
      setBusy(false);
    }
  };
  const add = async (value: string) => {
    const line = typedLine(value);
    if (!line || busy) return;
    setBusy(true);
    setWords('Adding…');
    try {
      await kitchenCalls.add(line);
      setAdded((all) => [...all, line]);
      setName('');
      setWords('');
      onAdded(await kitchenCalls.groceries().catch(() => null));
    } catch (error) {
      setWords(kitchenProblem(error, 'The wall could not reach the Burrow. Try again.'));
    } finally {
      setBusy(false);
    }
  };
  const again = chipsThatFit(recent.filter((one) => !added.some((done) => done.toLowerCase() === one.toLowerCase())).map((one) => `+ ${one}`));
  return (
    <section className="wall-add wk-kitchen-sheet" aria-label="Add to the grocery list">
      <header className="wall-add-card">
        <span className="wk-sheet-mark wk-sheet-plus" aria-hidden="true"><svg viewBox="0 0 48 48"><path d="M24 10v28M10 24h28" /></svg></span>
        <div className="wall-add-what">
          <small>Add to the grocery list</small>
          <strong className={name ? '' : 'is-empty'}>{name || 'What ran out? · not yet'}</strong>
          <span>{words || (added.length ? `Added: ${added.join(', ')}` : 'Type it, or tap one bought before')}</span>
        </div>
        <div className="wall-add-actions">
          <button type="button" className="wall-add-btn" onClick={onDone}>Done</button>
          <button type="button" className="wall-add-btn is-go" disabled={busy || !typedLine(name)} onClick={() => void add(name)}>Add</button>
        </div>
      </header>
      <div className="wk-sheet-body">
        <div className="wk-sheet-type">
          {again.length ? (
            <div className="wk-chips" role="group" aria-label="Buy again">
              <span className="wall-kit-ask">Buy again</span>
              {again.map((one) => (
                <span key={one} className="wk-chip-pair">
                  <button type="button" className="wk-chip" disabled={busy} onClick={() => void add(one.slice(2))}><span>{one}</span></button>
                  <button type="button" className="wk-chip-x" disabled={busy} aria-label={`Take ${one.slice(2)} off Buy again`} onClick={() => void forget(one.slice(2))}>
                    <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d="M14 14l20 20M34 14L14 34" /></svg>
                  </button>
                </span>
              ))}
            </div>
          ) : null}
          <Keyboard value={name} onChange={setName} max={ITEM_LETTERS} label="Keyboard for the grocery item" />
        </div>
      </div>
    </section>
  );
}
