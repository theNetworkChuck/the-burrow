import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { TaskPart, TasksBoard } from '../api.ts';
import { moreWords, useFitRows, type FitSelectors } from '../wall/views/fit-rows.ts';
import { grabsFromBoard, TASK_PART_LABEL, taskDayLabel, taskKey, taskPartGroups, wallListPages, type BoardGrab, type TaskPerson, type WallListPage } from '../tasks-client.ts';
import { TaskPersonMark, TaskPictureMark } from './TaskMarks.tsx';
import { Crown, PartPicture } from './TasksWallList.tsx';
import { KitPicture } from '../wall/kit/KitPicture.tsx';
type BoardItem=TasksBoard['lists'][number]['items'][number];
type BoardPerson=TasksBoard['lists'][number];
type BoardActions={onFace:(person:TaskPerson)=>void;onParent:(person:TaskPerson)=>void;/** An open up-for-grabs task tapped on FAMILY. */onGrab?:(grab:BoardGrab)=>void};
function BoardRow({item,showPart=false}:{item:BoardItem;showPart?:boolean}) {
  return <div className={`tasks-board-row${item.done?' is-done':''}`} data-done={item.done}>
    <span className="tasks-box" data-tick={item.done?'':undefined} aria-label={item.done?'done':'to do'}/><TaskPictureMark picture={item.picture} name={item.name} size={40}/><span className="tasks-name">{item.name}{showPart?<small className="tasks-meta">{TASK_PART_LABEL[item.part]}</small>:null}</span>
    {item.flame?<span className="tasks-flame" aria-label="habit, streak alive">streak</span>:null}{item.your_turn?<span className="chip">Your turn</span>:null}
  </div>;
}
/** On the wall a card never scrolls: the rows that fit, then the rest counted in words on the face button (ISC-2);
 *  a row taller than the whole card says "More below" there, and her open list shows it in full. */
const BOARD_FIT:FitSelectors={item:'.tasks-board-row, .label',label:'.label',group:'.tasks-board-part, .tasks-board-done, .tasks-board-done > div',done:'.is-done'};
function BoardCard({person,board,onFace,fit=false}:{person:BoardPerson;board:TasksBoard;onFace:BoardActions['onFace'];fit?:boolean}) {
  const items=useRef<HTMLDivElement>(null),{hiddenRows,hiddenDone,more}=useFitRows(items,BOARD_FIT,fit);
  const left=person.items.filter(item=>!item.done).length;
  const open=taskPartGroups(person.items.filter(item=>!item.done),board.current_part),done=taskPartGroups(person.items.filter(item=>item.done),board.current_part);
  const shown=new Set(open.map(group=>group.part));
  return <article className="card tasks-board-card">
    <button className="btn btn-quiet tasks-who" aria-label={`Open ${person.name}’s list with a PIN`} onClick={()=>onFace(person)}><TaskPersonMark id={person.id} name={person.name} size={56}/><span>{person.name}</span><span className="tasks-own-count"><b>{left} left</b><small>of {person.items.length} today</small></span></button>
    <div className="tasks-board-items" ref={items} tabIndex={fit?undefined:0} aria-label={`${person.name}’s tasks`}>
      {open.map(group=><section key={group.part} className="tasks-board-part"><p className={`label tasks-part${group.part===board.current_part?' tasks-part-now':''}`}>{TASK_PART_LABEL[group.part]}{group.part===board.current_part?' · now':''}</p>{group.items.map(item=><BoardRow key={taskKey(item)} item={item}/>)}</section>)}
      {done.length?<section className="tasks-board-done" aria-label="Done today"><p className="label">Done today</p>{done.map(group=><div key={group.part}>{!shown.has(group.part)?<p className="label tasks-part">{TASK_PART_LABEL[group.part]}</p>:null}{group.items.map(item=><BoardRow key={taskKey(item)} item={item} showPart={shown.has(group.part)}/>)}</div>)}</section>:null}
      {!person.items.length?<p className="tasks-meta">Nothing on your list today.</p>:null}
    </div><button className="btn btn-quiet tasks-tap" onClick={()=>onFace(person)}>{hiddenRows?`${moreWords(hiddenRows-hiddenDone,hiddenDone)} · tap my face ›`:more?'More below · tap my face ›':'Tap my face to open ›'}</button>
  </article>;
}
/** How long a part of the day tapped in a FAMILY column stays shown before the column goes back to now. */
export const BOARD_PART_HOLD_MS = 30_000;
/** The part a column was turned to, for BOARD_PART_HOLD_MS after the last tap (each tap starts the time again); null is now. */
function useHeldPart(): [TaskPart | null, (part: TaskPart) => void] {
  const [held, setHeld] = useState<{ part: TaskPart; at: number } | null>(null);
  useEffect(() => {
    if (!held) return;
    const timer = window.setTimeout(() => setHeld(null), BOARD_PART_HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [held]);
  return [held?.part ?? null, (part) => setHeld({ part, at: Date.now() })];
}
/** A part of the day in words, for a reader: the round buttons themselves are pictures. */
const partWords = (part: TaskPart) => (part === 'anytime' ? 'Any time' : TASK_PART_LABEL[part]);
/**
 * The round part-of-day buttons over a column, one per part she has tasks in: the part's picture, pressed while
 * it is the part shown, with a small tick once that part is all done. The part's name is said only to a reader.
 */
export function PartButtons<T extends { part: TaskPart; done: boolean }>({ pages, shown, onPick }: { pages: WallListPage<T>[]; shown: TaskPart | null; onPick: (part: TaskPart) => void }) {
  return <div className="tasks-part-btns" role="group" aria-label="Parts of the day">
    {pages.map((page) => {
      const all = page.done === page.total;
      return <button key={page.part} type="button" className="btn btn-quiet tasks-part-btn" data-part={page.part} aria-pressed={page.part === shown}
        aria-label={`${partWords(page.part)}${page.when === 'now' ? ', now' : ''}${all ? ', all done' : ''}`} onClick={() => onPick(page.part)}>
        <PartPicture part={page.part} size={64}/>{all ? <i className="tasks-part-tick" aria-hidden="true"/> : null}
      </button>;
    })}
  </div>;
}
/** The part of a column to show: the one tapped (for BOARD_PART_HOLD_MS), else the one her open list opens on. */
function usePagedColumn<T extends {part:TaskPart;done:boolean}>(current:TaskPart,items:readonly T[]) {
  const {first,pages}=wallListPages({current_part:current,items});
  const [held,hold]=useHeldPart();
  return {pages,page:pages.find(each=>each.part===held)??pages.find(each=>each.part===first)??null,hold};
}
/** A row on a FAMILY column: a done row fills with the accent colour, with a light tick, and keeps its place. */
function WallRow({item}:{item:BoardItem}) {
  return <div className={`tasks-board-row${item.done?' is-done':''}`} data-done={item.done}>
    <span className="tasks-box" data-tick={item.done?'':undefined} aria-label={item.done?'done':'to do'}/><TaskPictureMark picture={item.picture} name={item.name} size={64}/><span className="tasks-name">{item.name}</span>
    {item.flame?<span className="tasks-flame" aria-label="habit, streak alive">streak</span>:null}{item.your_turn?<span className="chip">Your turn</span>:null}
  </div>;
}
/**
 * A child's column on the wall's FAMILY board, headed by one button that opens her list: her face in a ring that
 * fills as the part shown is done, her name, and a count such as "2/3"; the ring turns gold under a crown once her
 * whole day is done. It shows her routine for now, as her open list does (wallListPages): the part of the day that
 * is now with her any-time tasks, else the next part with something to do; the round buttons turn it to another
 * part for half a minute. A ticked task keeps its place. Up-for-grabs tasks are in their own column, not hers
 * (`full` is her whole list, for the crown).
 */
function WallColumn({person,full,board,onFace}:{person:BoardPerson;full:BoardPerson;board:TasksBoard;onFace:BoardActions['onFace']}) {
  const items=useRef<HTMLDivElement>(null);
  const {pages,page,hold}=usePagedColumn(board.current_part,person.items);
  const {hiddenRows,hiddenDone,more}=useFitRows(items,BOARD_FIT,true);
  const day=full.items.length>0&&full.items.every(item=>item.done);
  const pct=page&&page.total?Math.round((page.done/page.total)*100):0;
  const count=page?`${page.done} of ${page.total} done ${partWords(page.part).toLowerCase()}`:'nothing today';
  return <article className="card tasks-board-card tasks-col" data-routine={page?.part}>
    <button className="btn btn-quiet tasks-who tasks-col-head" aria-label={`${person.name}: ${day?'all done today':count}. Open ${person.name}’s list with a PIN`} onClick={()=>onFace(person)}>
      <span className="tasks-col-ring" data-done={day?'true':undefined} style={{'--p':day?100:pct} as CSSProperties} aria-hidden="true"><TaskPersonMark id={person.id} name={person.name} size={112}/>{day?<Crown/>:null}</span>
      <span className="tasks-col-words" aria-hidden="true"><b className="tasks-col-name">{person.name}</b>{page?<span className="tasks-col-count"><i className="tasks-col-tick"/>{page.done}/{page.total}</span>:null}</span>
    </button>
    {pages.length?<PartButtons pages={pages} shown={page?.part??null} onPick={hold}/>:null}
    <div className="tasks-board-items" ref={items} aria-label={`${person.name}’s tasks${page?`, ${partWords(page.part).toLowerCase()}`:''}`}>
      {page?page.items.map(item=><WallRow key={taskKey(item)} item={item}/>):<p className="tasks-meta">Nothing on your list today.</p>}
    </div>
    {hiddenRows||more?<button className="btn btn-quiet tasks-tap" onClick={()=>onFace(person)}>{hiddenRows?`${moreWords(hiddenRows-hiddenDone,hiddenDone)} · tap my face ›`:'More below · tap my face ›'}</button>:null}
  </article>;
}
/**
 * FAMILY's up-for-grabs column, first, in gold: each "anyone can do it" task once, for the part shown (the same
 * routine-for-now rule and part buttons as a child's column). An open one is a button with the faces of the
 * children who may take it: a tap asks who is doing it, then opens her list on it. A taken one shows the face of
 * who took it beside the tick, and keeps its place.
 */
function GrabsColumn({grabs,board,onGrab}:{grabs:BoardGrab[];board:TasksBoard;onGrab?:(grab:BoardGrab)=>void}) {
  const rows=useRef<HTMLDivElement>(null);
  const {pages,page,hold}=usePagedColumn(board.current_part,grabs);
  const {hiddenRows}=useFitRows(rows,BOARD_FIT,true);
  return <article className="card tasks-board-card tasks-col tasks-grabs" data-routine={page?.part}>
    <header className="tasks-col-head tasks-grabs-head">
      <span className="tasks-grabs-pic" aria-hidden="true"><KitPicture place="root" name="family" on="card" size={104}/><i className="tasks-grabs-star"/></span>
      <span className="tasks-col-words"><b className="tasks-col-name">Up for grabs</b>{page?<span className="tasks-col-count" aria-label={`${page.done} of ${page.total} taken`}><i className="tasks-col-tick"/>{page.done}/{page.total}</span>:null}</span>
    </header>
    {pages.length?<PartButtons pages={pages} shown={page?.part??null} onPick={hold}/>:null}
    <div className="tasks-board-items tasks-grabs-rows" ref={rows} aria-label={`Up for grabs${page?`, ${partWords(page.part).toLowerCase()}`:''}`}>
      {page?.items.map(grab=>grab.done
        ?<div key={grab.key} className="tasks-board-row tasks-grab is-done" data-done="true">
          <span className="tasks-box" data-tick="" aria-label="done"/><TaskPictureMark picture={grab.item.picture} name={grab.item.name} size={64}/><span className="tasks-name">{grab.item.name}</span>
          {grab.by?<span className="tasks-grab-who" aria-label={`done by ${grab.by.name}`}><TaskPersonMark id={grab.by.id} name={grab.by.name} size={48}/></span>:null}
        </div>
        :<button key={grab.key} type="button" className="btn btn-quiet tasks-board-row tasks-grab" aria-label={`${grab.item.name}: anyone can do it. Who is doing it?`} onClick={()=>onGrab?.(grab)}>
          <span className="tasks-box" aria-hidden="true"/><TaskPictureMark picture={grab.item.picture} name={grab.item.name} size={64}/><span className="tasks-name">{grab.item.name}</span>
          <span className="tasks-grab-who" aria-hidden="true">{grab.eligible.map(person=><TaskPersonMark key={person.id} id={person.id} name={person.name} size={48}/>)}</span>
        </button>)}
    </div>
    {hiddenRows?<p className="tasks-meta tasks-grabs-more">+{hiddenRows} more</p>:null}
  </article>;
}
function BoardSummary({board,onFace}:{board:TasksBoard;onFace:BoardActions['onFace']}) {
  return <section className="tasks-summary" aria-label="Tasks summary"><header className="tasks-bar"><h2 className="page-title">Tasks</h2><a className="btn tasks-ground-button" href="/panel/tasks">Open board ›</a></header><div className="tasks-summary-grid">
    {board.lists.map(person=>{const open=taskPartGroups(person.items.filter(item=>!item.done),board.current_part).flatMap(group=>group.items);return <button key={person.id} className="card btn btn-quiet tasks-summary-person" onClick={()=>onFace(person)}><TaskPersonMark id={person.id} name={person.name} size={48}/><span className="tasks-summary-copy"><span className="tasks-summary-name">{person.name}<b>{open.length} left</b></span><span className="tasks-summary-next">{open[0]?<><TaskPictureMark picture={open[0].picture} name={open[0].name} size={32}/>{open[0].name}</>:'All done today'}</span></span></button>;})}
  </div></section>;
}
/** `fit`: drawn on the wall behind FAMILY, where no card scrolls; everywhere else the board is as it was. */
export function TasksBoardView({board,compact=false,clock,onFace,onParent,onGrab,fit=false}:{board:TasksBoard;compact?:boolean;clock?:string;fit?:boolean}&BoardActions) {
  if(compact)return <BoardSummary board={board} onFace={onFace}/>;
  // On the wall, "anyone can do it" tasks leave the children's columns for an up-for-grabs column, first.
  const {grabs,lists}=fit?grabsFromBoard(board):{grabs:[],lists:board.lists};
  return <section className="tasks-board" aria-label="Tasks board" data-wall-fit={fit?'':undefined}><header className="tasks-bar"><h2 className="page-title">The Burrow</h2><span className="tasks-sub">{taskDayLabel(board.day)}</span><div className="tasks-now"><span className="chip">{TASK_PART_LABEL[board.current_part]} · now</span>{clock?<time>{clock}</time>:null}</div></header>
    <div className="tasks-board-grid">{grabs.length?<GrabsColumn grabs={grabs} board={board} onGrab={onGrab}/>:null}{lists.map((person,i)=>fit?<WallColumn key={person.id} person={person} full={board.lists[i]!} board={board} onFace={onFace}/>:<BoardCard key={person.id} person={person} board={board} onFace={onFace} fit={fit}/>)}{board.lists.length?null:<p className="tasks-sub">No task lists today.</p>}</div>
    <footer className="tasks-board-foot"><p>Tap your face, then your PIN, to tick your list.</p><span className="tasks-key"><span><span className="tasks-box" aria-hidden="true"/>to do</span><span><span className="tasks-box" data-tick="" aria-hidden="true"/>done</span><span><span className="tasks-flame" aria-hidden="true">streak</span>habit, streak alive</span></span><div className="tasks-parents"><span className="label">Parent</span>{[{id:'mum',name:'Mommy',glyph:'M'},{id:'dad',name:'Daddy',glyph:'D'}].map(person=><button key={person.id} className="btn tasks-ground-button" aria-label={`Open with ${person.name}’s PIN`} onClick={()=>onParent(person)}><span aria-hidden="true">{person.name[0]}</span></button>)}</div></footer>
  </section>;
}
