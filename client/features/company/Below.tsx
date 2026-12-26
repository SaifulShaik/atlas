import { memo, useRef, useState, type ReactNode } from 'react';
import { dueNow, weekFacts, whatHappened, type LogEvent } from '../../../shared/company.ts';
import type { Graph } from '../../../shared/links.ts';
import type { NoteMeta, Run } from '../../../shared/types.ts';
import { addDays, fromDay } from '../../../shared/dates.ts';
import { titleOf } from '../../../shared/paths.ts';
import { cx } from '../../lib/cx.ts';
import { ON_PHONE } from '../../lib/phone.ts';
import { plural } from '../../lib/words.ts';
import { A, NoteLink } from '../../ui/index.ts';
import { runTitle } from '../review/draft.ts';
import css from './below.module.css';
import own from './company.module.css';
import { TaskLine } from './TaskLine.tsx';
import { beforeText, weekText } from './words.ts';

const FEW = 5;

/** What only the founder can do: say yes to drafts and finish what is due. */
function Waiting({ notes, runs, today }: { notes: NoteMeta[]; runs: Run[]; today: string }) {
  const waiting = runs.filter((run) => run.status === 'waiting');
  const due = dueNow(notes, today);
  const tasks = [...due.late, ...due.today];
  return (
    <section className={css.waiting} aria-labelledby="waiting">
      <h2 id="waiting">Waiting for you</h2>
      <div hidden={ON_PHONE}>
        <h3>
          <A to={{ view: 'review' }}>{waiting.length ? `${plural(waiting.length, 'draft')} to approve` : 'No drafts to approve'}</A>
        </h3>
        <ul>
          {waiting.slice(0, FEW).map((run) => (
            <li key={run.id} className={own.line}>
              <A to={{ view: 'review', id: run.id }} className="truncate">
                {runTitle(run)}
              </A>
            </li>
          ))}
        </ul>
        {!waiting.length && <p>Skills write drafts. Nothing is saved without your yes.</p>}
      </div>
      <div>
        <h3>
          <A to={{ view: 'today' }}>{due.today.length ? `${plural(due.today.length, 'task')} for today` : 'Nothing due today'}</A>
          {due.late.length > 0 && <span className={own.late}>{due.late.length} late</span>}
        </h3>
        <ul>
          {tasks.slice(0, FEW).map((task) => (
            <TaskLine key={task.id} task={task} today={today} />
          ))}
        </ul>
        {!tasks.length && <p>Tasks with a date turn up here on their day.</p>}
      </div>
    </section>
  );
}

const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short' });
const shortDay = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });

const STATUS: Record<Run['status'], string> = { queued: 'in line', running: 'working', waiting: 'to approve', approved: 'approved', rejected: 'turned down', failed: 'failed', stopped: 'stopped' };

function Event({ event }: { event: LogEvent }) {
  const [open, setOpen] = useState(false);
  const time = event.at === null ? null : <time dateTime={new Date(event.at).toISOString()}>{clock.format(event.at)}</time>;
  const row = (what: ReactNode, status: string) => (
    <li className={cx(own.line, css.event)}>
      {time ?? <span />}
      {what}
      <span>{status}</span>
    </li>
  );
  if (event.kind === 'run') {
    return row(
      <A to={{ view: 'review', id: event.run.id }} className="truncate">
        {runTitle(event.run)}
      </A>,
      STATUS[event.run.status],
    );
  }
  if (event.kind === 'done') {
    return row(
      <NoteLink path={event.task.path} line={event.task.line} className="truncate" title={`${event.task.text} (${titleOf(event.task.path)})`}>
        {event.task.text}
      </NoteLink>,
      'done',
    );
  }
  if (event.kind !== 'many') return row(<NoteLink path={event.note.path} className="truncate" />, event.kind);
  return (
    <>
      {row(
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          {plural(event.notes.length, 'note')}
        </button>,
        event.what,
      )}
      {open && event.notes.map((note) => <Event key={note.path} event={{ kind: event.what, day: event.day, at: note.modified, note }} />)}
    </>
  );
}

interface BelowProps {
  notes: NoteMeta[];
  graph: Graph;
  runs: Run[];
  today: string;
}

/** The last seven days in numbers, and the log they come from. */
function Lately({ notes, graph, runs, today }: BelowProps) {
  const list = useRef<HTMLDivElement>(null);
  const week = weekFacts(notes, graph, today);
  const log = whatHappened(notes, runs, today, 120);
  const most = Math.max(...week.days.map((day) => day.notes + day.tasks));
  const before = beforeText(week);
  const dayName = (day: string): string => (day === today ? 'Today' : day === addDays(today, -1) ? 'Yesterday' : shortDay.format(fromDay(day)));

  const show = (day: string): void => {
    const part = list.current!.querySelector<HTMLElement>(`[data-day="${day}"]`)!;
    list.current!.scrollTop = part.offsetTop;
    part.querySelector<HTMLElement>('a, button')?.focus({ preventScroll: true });
  };

  return (
    <>
      <section aria-labelledby="week">
        <h2 id="week">This week</h2>
        <p className={css.numbers}>{weekText(week)}</p>
        <ul className={css.days} aria-label="Changed notes and finished tasks by day">
          {week.days.map(({ day, notes: changed, tasks }) => {
            const count = changed + tasks;
            const text = `${dayName(day)}: ${plural(changed, 'note')}${tasks ? `, ${plural(tasks, 'task')} done` : ''}`;
            return (
              <li key={day}>
                <button type="button" title={text} aria-label={text} disabled={!log.some((part) => part.day === day)} onClick={() => show(day)}>
                  <i style={{ height: count ? `${Math.max(12, (count / most) * 100)}%` : undefined }} data-none={count ? undefined : ''} />
                  <span aria-hidden>{weekday.format(fromDay(day)).slice(0, 2)}</span>
                </button>
              </li>
            );
          })}
        </ul>
        {before && <p>{before}</p>}
      </section>
      <section className={css.happened} aria-labelledby="happened">
        <h2 id="happened">What happened</h2>
        {log.length ? (
          <div ref={list} className={css.log}>
            {log.map(({ day, events }) => (
              <div key={day} data-day={day}>
                <h3>{dayName(day)}</h3>
                <ul>
                  {events.map((event) => (
                    <Event key={event.kind === 'done' ? event.task.id : event.kind === 'run' ? event.run.id : event.kind === 'many' ? `many ${event.at}` : `${event.kind} ${event.note.path}`} event={event} />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : (
          <p>Nothing yet. The first note you write shows up here.</p>
        )}
      </section>
    </>
  );
}

/** The calm band under the brain. It stays the same when nothing in it changed. */
export const Below = memo(function Below({ narrow, ...props }: BelowProps & { narrow: boolean }) {
  return (
    <div className={cx(css.below, narrow && css.tall)}>
      <div className={css.columns}>
        <Waiting notes={props.notes} runs={props.runs} today={props.today} />
        <Lately {...props} />
      </div>
    </div>
  );
});
